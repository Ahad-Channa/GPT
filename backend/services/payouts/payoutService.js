// Sends a withdrawal through Tremendous. One withdrawal can never be paid twice or be paid and refunded:
// every action first claims the transaction atomically, and the order carries the transaction id as external_id.
// State lives in metadata.payout.state (sending, sent, failed, unknown); the transaction status enum is unchanged.
const Transaction = require('../../models/Transaction');
const { createTremendousClient } = require('./tremendousClient');

const STALE_SENDING_MS = 2 * 60 * 1000; // a "sending" older than this was interrupted (server restart)
const IN_FLIGHT = ['sending', 'sent', 'unknown']; // money may be on its way
const PAYABLE_METHODS = ['paypal', 'giftcard', 'bank', 'visa'];
// Answers that prove Tremendous did not take the order.
const REFUSED = [400, 401, 402, 403, 404, 422, 429];

class PayoutError extends Error {}

// Admin approve / reject: only one of them, once, and never while a payout is in flight.
// Crypto (NOWPayments) states that block an admin action. `failed` and `unknown` may still turn out paid,
// so only a person who checked the NOWPayments dashboard may release them (`release: ['failed', 'unknown']`).
const CRYPTO_IN_FLIGHT = ['sending', 'converting', 'created', 'verifying', 'sent', 'unknown', 'failed'];

function claimAdminAction(txId, action, { release = [] } = {}) {
  const blocked = CRYPTO_IN_FLIGHT.filter((state) => !release.includes(state) || !['failed', 'unknown'].includes(state));
  return Transaction.findOneAndUpdate(
    {
      _id: txId,
      transactionType: 'withdrawal',
      status: 'pending',
      'metadata.adminAction': { $exists: false },
      'metadata.payout.state': { $nin: IN_FLIGHT },
      'metadata.cryptoPayout.state': { $nin: blocked },
    },
    { $set: { 'metadata.adminAction': action } },
    { returnDocument: 'after' }
  );
}

// Only for a claimed action that failed before anything changed.
function releaseAdminAction(txId) {
  return Transaction.updateOne({ _id: txId }, { $unset: { 'metadata.adminAction': 1 } });
}

function usdOf(tx) {
  const rate = Number(tx.metadata?.coinsPerUSD);
  if (!(rate > 0)) return 0;
  return Math.floor((Math.abs(tx.amount) * 100) / rate) / 100; // amount is already net of the fee
}

async function claimPayout(txId, now) {
  const before = await Transaction.findOneAndUpdate(
    {
      _id: txId,
      transactionType: 'withdrawal',
      status: 'pending',
      method: { $in: PAYABLE_METHODS },
      'metadata.adminAction': { $exists: false },
      $or: [
        { 'metadata.payout.state': { $in: [null, 'failed', 'unknown'] } },
        { 'metadata.payout.state': 'sending', 'metadata.payout.claimedAt': { $lt: new Date(now - STALE_SENDING_MS) } },
      ],
    },
    { $set: { 'metadata.payout.state': 'sending', 'metadata.payout.claimedAt': new Date(now) } },
    { returnDocument: 'before' }
  ).populate('userId', 'email displayName');
  return before;
}

async function savePayout(tx, payout, status) {
  if (status) tx.status = status;
  tx.metadata = { ...tx.metadata, payout: { ...tx.metadata?.payout, ...payout } };
  // The day the payout really happened (tax export). Set once, when the withdrawal completes.
  if (status === 'completed' && !tx.metadata.paidAt) tx.metadata.paidAt = new Date().toISOString();
  await tx.save();
}

async function sendPayout(txId, { productId, client, delivery, campaignId, env = process.env, now = Date.now() } = {}) {
  if (!productId) throw new PayoutError('No Tremendous product chosen');
  const tremendous = client || createTremendousClient(); // fails before anything is claimed

  const tx = await claimPayout(txId, now);
  if (!tx) throw new PayoutError('This withdrawal cannot be sent (already handled, being sent, or not payable)');
  const previous = tx.metadata?.payout?.state; // 'unknown' or an old 'sending': the order may already exist
  const attempts = (tx.metadata?.payout?.attempts || 0) + 1;
  // 'failed' is proof that nothing was paid. Tremendous may still hold the failed order under its id,
  // so a new try gets a new one. In every other case the id of the last try is kept (never pay twice).
  const externalId = previous === 'failed' ? `${tx._id}-r${attempts}` : tx.metadata?.payout?.externalId || String(tx._id);
  const base = { externalId, attempts, claimedAt: new Date(now), error: null };

  // A withdrawal made through the Tremendous options names its product, amount and currency itself.
  const chosen = tx.metadata?.tremendous;
  const amountUSD = usdOf(tx);
  const email = chosen || tx.method === 'paypal' ? tx.payoutDestination : tx.userId?.email;
  if (!(amountUSD > 0) || !email) {
    await savePayout(tx, { ...base, state: 'failed', error: 'Missing amount or recipient email' });
    return { state: 'failed', tx };
  }

  // Written down before sending: after a crash this exact id is looked up.
  await savePayout(tx, { ...base, state: 'sending' });

  let order;
  try {
    if (previous === 'unknown' || previous === 'sending') order = await tremendous.getOrder(externalId);
    if (!order) {
      ({ order } = await tremendous.createOrder({
        externalId,
        amountUSD,
        ...(chosen && { value: chosen.value, currency: chosen.currency }),
        productId,
        // The sandbox only e-mails members of the Tremendous account; a link order works for any test address and sends no e-mail.
        // TREMENDOUS_SANDBOX_DELIVERY=EMAIL (staging .env) makes the sandbox send the real e-mail to a team member's address.
        delivery: delivery || (tremendous.sandbox ? (env.TREMENDOUS_SANDBOX_DELIVERY === 'EMAIL' ? 'EMAIL' : 'LINK') : undefined),
        campaignId,
        recipient: { name: tx.userId?.displayName || email, email },
      }));
    }
    if (!order?.id) throw new Error('Answer without an order');
  } catch (err) {
    // A refusal is only proof when no earlier attempt could have created the order.
    const refused = REFUSED.includes(err.status) && previous !== 'unknown' && previous !== 'sending';
    const state = refused ? 'failed' : 'unknown';
    await savePayout(tx, { ...base, state, error: err.message });
    return { state, tx };
  }

  const details = { ...base, orderId: order.id, rewardId: order.rewards?.[0]?.id || null, orderStatus: order.status, amountUSD };
  if (order.status === 'EXECUTED') {
    await savePayout(tx, { ...details, state: 'sent' }, 'completed');
    return { state: 'sent', completed: true, tx };
  }
  if (order.status === 'FAILED' || order.status === 'CANCELED') {
    await savePayout(tx, { ...details, state: 'failed', error: `Order ${order.status}` });
    return { state: 'failed', tx };
  }
  // Waiting for approval at Tremendous: not paid yet, but it must not be refunded or sent again.
  await savePayout(tx, { ...details, state: 'sent' });
  return { state: 'sent', completed: false, tx };
}

// An order that waits at Tremendous: ask again and complete the withdrawal once it went through.
async function refreshPayout(txId, { client } = {}) {
  const tremendous = client || createTremendousClient();
  const tx = await Transaction.findOne({ _id: txId, status: 'pending', 'metadata.payout.state': 'sent' });
  if (!tx) return null;
  const order = await tremendous.getOrder(tx.metadata.payout.externalId || String(tx._id));
  if (!order) return { state: 'sent', completed: false, tx };
  if (order.status === 'EXECUTED') {
    await savePayout(tx, { orderStatus: order.status }, 'completed');
    return { state: 'sent', completed: true, tx };
  }
  const failed = order.status === 'FAILED' || order.status === 'CANCELED';
  await savePayout(tx, { orderStatus: order.status, ...(failed && { state: 'failed', error: `Order ${order.status}` }) });
  return { state: failed ? 'failed' : 'sent', completed: false, tx };
}

module.exports = { refreshPayout, sendPayout, claimAdminAction, releaseAdminAction, usdOf, PayoutError, IN_FLIGHT, CRYPTO_IN_FLIGHT, STALE_SENDING_MS };
