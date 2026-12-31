// Sends a crypto withdrawal through NOWPayments (Phase 3). One withdrawal can never be paid twice:
// every action first claims the transaction atomically, and the payout carries the transaction id as unique_external_id.
// State lives in metadata.cryptoPayout.state (never in metadata.payout, that belongs to Tremendous):
//   sending   claimed, written BEFORE the call to NOWPayments
//   converting only when NOWPAYMENTS_FUNDING_COIN is set: the balance held in that coin is changed into the payout coin first
//             (POST /v1/conversion), the payout is created only after the conversion is FINISHED; a retry resumes it, never converts twice
//   created  NOWPayments has the payout, the 2FA confirmation is still to do (a retry only confirms, never creates)
//   verifying a confirmation is running
//   sent      confirmed, waiting for FINISHED
//   refused   NOWPayments proved nothing was created or it was REJECTED: the only state that may be sent again (new external id)
//   failed    NOWPayments says FAILED: it may still be processed, so NEVER a second payout. The admin checks the dashboard.
//   unknown   no usable answer (timeout): the payout may exist. Same rule as failed.
// Completed, paidAt and the TXID are written only when NOWPayments says FINISHED.
const Transaction = require('../../models/Transaction');
const { createNowPaymentsClient, describeStatus, NowPaymentsError } = require('./nowpaymentsClient');
const { usdOf, PayoutError, CRYPTO_IN_FLIGHT } = require('./payoutService');

const STALE_MS = 2 * 60 * 1000;
const CRYPTO_METHODS = ['litecoin', 'crypto'];
// Answers that prove NOWPayments did not take the payout.
// Any 4xx answer (except 408 "request timeout") is NOWPayments saying "no": nothing was created. No answer, a network error or a 5xx stays `unknown`.
const isRefusal = (err) => err instanceof NowPaymentsError && Number.isInteger(err.status) && err.status >= 400 && err.status < 500 && err.status !== 408;

const POLL_TRIES = 8;
const POLL_MS = 3000;
const DEFAULT_BUFFER_PERCENT = 3; // covers the 0.5 % conversion fee, a small rate move and the network fee of the payout

const stateOf = (tx) => tx?.metadata?.cryptoPayout?.state;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The coin the NOWPayments balance is held in (for example a stable coin). Empty = no conversion: every coin needs its own balance.
function fundingCoin(env, coin) {
  const fund = String(env.NOWPAYMENTS_FUNDING_COIN || '').trim().toLowerCase();
  return fund && fund !== String(coin).toLowerCase() ? fund : null;
}

function bufferPercent(env) {
  const raw = String(env.NOWPAYMENTS_CONVERSION_BUFFER_PERCENT ?? '').trim();
  const value = Number(raw);
  return raw && value >= 0 && value <= 20 ? value : DEFAULT_BUFFER_PERCENT;
}

// Only requests made through the coin list carry metadata.crypto; older Litecoin rows stay manual.
const isNewStyleCrypto = (tx) => CRYPTO_METHODS.includes(tx?.method) && Boolean(tx?.metadata?.crypto?.coin);

async function save(tx, patch, { status, txid, approvedBy } = {}) {
  const metadata = { ...tx.metadata, cryptoPayout: { ...tx.metadata?.cryptoPayout, ...patch } };
  if (status) tx.status = status;
  if (status === 'completed') {
    const stamp = new Date().toISOString();
    if (!metadata.paidAt) metadata.paidAt = stamp;
    if (!metadata.approvedAt) metadata.approvedAt = stamp;
    if (!metadata.approvedBy) metadata.approvedBy = approvedBy || metadata.cryptoPayout.approvedBy || 'automatic';
    if (txid) metadata.txid = txid;
    metadata.cryptoPayout.txidPending = !metadata.txid;
  } else if (txid) {
    metadata.txid = txid;
  }
  tx.metadata = metadata;
  await tx.save();
}

function claim(txId, now, { verifyOnly }) {
  const stale = new Date(now - STALE_MS);
  return Transaction.findOneAndUpdate(
    {
      _id: txId,
      transactionType: 'withdrawal',
      status: 'pending',
      method: { $in: CRYPTO_METHODS },
      'metadata.crypto.coin': { $exists: true },
      'metadata.adminAction': { $exists: false },
      ...(verifyOnly
        ? { 'metadata.cryptoPayout.state': 'created' }
        : { 'metadata.cryptoPayout.state': { $in: [null, 'refused', 'converting'] } }),
    },
    { $set: { 'metadata.cryptoPayout.state': verifyOnly ? 'verifying' : 'sending', 'metadata.cryptoPayout.claimedAt': new Date(now) } },
    { returnDocument: 'before' }
  );
}

// Looks at what NOWPayments says and writes it down. `shaped` comes from the client (payout status).
async function applyStatus(tx, shaped) {
  const base = { status: shaped.status, payoutId: shaped.payoutId || tx.metadata?.cryptoPayout?.payoutId, error: shaped.error || null, checkedAt: new Date() };
  if (shaped.state === 'paid') {
    await save(tx, { ...base, state: 'sent', providerFee: shaped.fee }, { status: 'completed', txid: shaped.txid });
    return { state: 'sent', completed: true, tx };
  }
  if (shaped.state === 'refused') {
    await save(tx, { ...base, state: 'refused' });
    return { state: 'refused', tx };
  }
  if (shaped.state === 'failed') {
    await save(tx, { ...base, state: 'failed' });
    return { state: 'failed', tx };
  }
  if (shaped.state === 'in_progress') {
    await save(tx, { ...base, state: 'sent' });
    return { state: 'sent', completed: false, tx };
  }
  await save(tx, { ...base, state: 'unknown' });
  return { state: 'unknown', tx };
}

// Confirms a created payout with the 2FA code and looks at the status once.
async function confirm(tx, api, base) {
  const batchId = tx.metadata?.cryptoPayout?.batchId;
  await save(tx, { ...base, state: 'verifying' });
  try {
    await api.verifyPayout(batchId);
  } catch (err) {
    // Not confirmed yet: it stays `created` and the job tries again in the next 30 second window. Never create again.
    await save(tx, { ...base, state: 'created', error: err.message });
    return { state: 'created', tx };
  }
  await save(tx, { ...base, state: 'sent', error: null });
  try {
    return await applyStatus(tx, await api.getPayout(tx.metadata.cryptoPayout.payoutId));
  } catch {
    return { state: 'sent', completed: false, tx }; // the job asks again
  }
}

// Changes the funding balance into the payout coin and waits (a few seconds) for FINISHED.
// Returns null when the funds are there, otherwise the result to hand back (`converting` = still waiting, the job resumes it).
async function convertFirst(tx, api, base, { usd, coin, fund, env, sleep }) {
  let conv = tx.metadata?.cryptoPayout?.conversion || null;
  let latest = null;
  if (!conv?.id) {
    const fromAmount = Math.ceil(usd * (1 + bufferPercent(env) / 100) * 100) / 100;
    conv = { from: fund, to: coin, fromAmount };
    // Stays `sending` (claimed) while we work: `converting` means "waiting, anybody may resume", and only exists once the conversion has an id.
    await save(tx, { ...base, state: 'sending', conversion: conv }); // written before the call: a crash leaves it visible (sweep -> unknown)
    try {
      latest = await api.createConversion({ from: fund, to: coin, amount: fromAmount });
    } catch (err) {
      const proven = isRefusal(err);
      await save(tx, { ...base, state: proven ? 'refused' : 'unknown', conversion: proven ? null : conv, error: `Conversion: ${err.message}${proven ? '' : ' (it may exist: check the NOWPayments conversions)'}` });
      return { state: proven ? 'refused' : 'unknown', tx };
    }
    conv = { ...conv, id: latest.conversionId, status: latest.status };
    await save(tx, { conversion: conv });
  }
  for (let i = 0; i < POLL_TRIES; i += 1) {
    if (!latest) {
      try { latest = await api.getConversion(conv.id); } catch { latest = null; } // no answer: ask again
    }
    if (latest?.state === 'finished') {
      await save(tx, { conversion: { ...conv, status: 'FINISHED', toAmount: latest.toAmount, finishedAt: new Date() } });
      return null;
    }
    if (latest?.state === 'rejected') {
      await save(tx, { ...base, state: 'refused', conversion: null, rejectedConversionId: conv.id, error: 'NOWPayments rejected the conversion (amount too small or balance too low?)' });
      return { state: 'refused', tx };
    }
    latest = null;
    if (i < POLL_TRIES - 1) await sleep(POLL_MS);
  }
  await save(tx, { state: 'converting', checkedAt: new Date(), error: null });
  return { state: 'converting', tx };
}

async function sendCryptoPayout(txId, { client, env = process.env, now = Date.now(), approvedBy, sleep = wait } = {}) {
  const api = client || createNowPaymentsClient({ env }); // fails before anything is claimed

  // A payout that is `created` is only confirmed, never created a second time.
  let tx = await claim(txId, now, { verifyOnly: true });
  if (tx) return confirm(tx, api, { attempts: tx.metadata?.cryptoPayout?.attempts || 1 });

  tx = await claim(txId, now, { verifyOnly: false });
  if (!tx) throw new PayoutError('This withdrawal cannot be sent (already handled, being sent, or not payable)');
  const previous = stateOf(tx);
  const attempts = (tx.metadata?.cryptoPayout?.attempts || 0) + 1;
  // `refused` is proof that nothing was created; a new try still gets a new id.
  const externalId = previous === 'refused' ? `${tx._id}-r${attempts}` : String(tx._id);
  const base = { externalId, attempts, claimedAt: new Date(now), error: null, ...(approvedBy && { approvedBy }) };

  const crypto = tx.metadata.crypto;
  const usd = usdOf(tx);
  if (!(usd > 0) || !crypto.address || !crypto.coin) {
    await save(tx, { ...base, state: 'refused', error: 'Missing amount, coin or address' });
    return { state: 'refused', tx };
  }

  // Written down before sending: after a crash this row is never sent again by itself.
  await save(tx, { ...base, state: 'sending' });

  // Balance held in one funding coin: change it into the payout coin first (the payout is created only after FINISHED).
  const fund = fundingCoin(env, crypto.coin);
  if (fund) {
    const stopped = await convertFirst(tx, api, base, { usd, coin: crypto.coin, fund, env, sleep });
    if (stopped) return stopped;
    await save(tx, { ...base, state: 'sending' });
  }

  let created;
  try {
    created = await api.createPayout({ externalId, address: crypto.address, currency: crypto.coin, usd, description: `TaskMint withdrawal ${tx._id}` });
  } catch (err) {
    const proven = isRefusal(err);
    await save(tx, { ...base, state: proven ? 'refused' : 'unknown', error: err.message });
    return { state: proven ? 'refused' : 'unknown', tx };
  }

  const described = describeStatus(created.status);
  const details = { ...base, payoutId: created.payoutId, batchId: created.batchId, status: described.status, amountUSD: usd };
  if (described.state === 'refused' || described.state === 'failed') {
    await save(tx, { ...details, state: described.state, error: created.error || null });
    return { state: described.state, tx };
  }
  await save(tx, { ...details, state: 'created' });
  return confirm(tx, api, details);
}

// A payout that waits at NOWPayments: ask again and complete the withdrawal when it is FINISHED (or fill the TXID later).
async function refreshCryptoPayout(txId, { client, env = process.env } = {}) {
  const tx = await Transaction.findOne({
    _id: txId,
    $or: [
      { status: 'pending', 'metadata.cryptoPayout.state': 'sent' },
      { status: 'completed', 'metadata.cryptoPayout.txidPending': true },
    ],
  });
  if (!tx) return null;
  const api = client || createNowPaymentsClient({ env });
  let shaped;
  try {
    shaped = await api.getPayout(tx.metadata.cryptoPayout.payoutId);
  } catch {
    return { state: stateOf(tx), completed: tx.status === 'completed', tx }; // no answer: nothing changes
  }
  if (tx.status === 'completed') {
    if (shaped.txid) await save(tx, { txidPending: false }, { txid: shaped.txid });
    return { state: 'sent', completed: true, tx };
  }
  return applyStatus(tx, shaped);
}

// Rows interrupted by a restart: a half-done create may exist (-> unknown, a person checks), a half-done confirm is retried.
async function sweepStale({ now = Date.now() } = {}) {
  const stale = new Date(now - STALE_MS);
  const unknown = await Transaction.updateMany(
    { status: 'pending', 'metadata.cryptoPayout.state': 'sending', 'metadata.cryptoPayout.claimedAt': { $lt: stale } },
    { $set: { 'metadata.cryptoPayout.state': 'unknown', 'metadata.cryptoPayout.error': 'Interrupted while sending: check NOWPayments before doing anything' } }
  );
  const created = await Transaction.updateMany(
    { status: 'pending', 'metadata.cryptoPayout.state': 'verifying', 'metadata.cryptoPayout.claimedAt': { $lt: stale } },
    { $set: { 'metadata.cryptoPayout.state': 'created' } }
  );
  return { unknown: unknown?.modifiedCount || 0, created: created?.modifiedCount || 0 };
}

module.exports = { sendCryptoPayout, refreshCryptoPayout, sweepStale, isNewStyleCrypto, CRYPTO_IN_FLIGHT, CRYPTO_METHODS };
