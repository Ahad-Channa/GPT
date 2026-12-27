const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Transaction = require('../models/Transaction');
const { createTremendousClient, TremendousError } = require('../services/payouts/tremendousClient');
const { sendPayout, usdOf } = require('../services/payouts/payoutService');

const env = { TREMENDOUS_API_KEY: 'TEST_key', TREMENDOUS_BASE_URL: 'https://testflight.tremendous.com/api/v2' };

// A withdrawal document and the claim the service makes on it.
function withdrawal(payout) {
  const tx = {
    _id: 'tx1', method: 'paypal', amount: -4750, status: 'pending', payoutDestination: 'u@test.local',
    userId: { email: 'u@test.local', displayName: 'U' }, metadata: { coinsPerUSD: 1000, ...(payout && { payout }) },
    saved: 0, async save() { this.saved += 1; },
  };
  Transaction.findOneAndUpdate = () => ({ populate: async () => tx });
  return tx;
}
const client = (createOrder, getOrder = async () => null) => ({ createOrder, getOrder });
const ok = (status) => async () => ({ httpStatus: 200, order: { id: 'o1', status, rewards: [{ id: 'r1' }] } });

test('the live API is blocked unless the live server allows it', () => {
  const live = { ...env, TREMENDOUS_BASE_URL: 'https://api.tremendous.com/api/v2' };
  assert.throws(() => createTremendousClient({ env: live }), TremendousError);
  assert.equal(createTremendousClient({ env: { ...live, TREMENDOUS_ALLOW_LIVE: 'true' } }).sandbox, false);
  assert.equal(createTremendousClient({ env }).sandbox, true);
  assert.throws(() => createTremendousClient({ env: {} }), TremendousError);
});

test('the order carries the transaction id, and a lookup miss is null', async () => {
  const sent = [];
  const tremendous = createTremendousClient({
    env,
    fetchImpl: async (url, options) => {
      sent.push({ url, options });
      if (options.method === 'GET') return new Response('{"errors":{"message":"Not found"}}', { status: 404 });
      return new Response('{"order":{"id":"o1","status":"EXECUTED"}}', { status: 200 });
    },
  });
  await tremendous.createOrder({ externalId: 'tx1', amountUSD: 4.75, productId: 'P', recipient: { name: 'n', email: 'e@x.y' } });
  const body = JSON.parse(sent[0].options.body);
  assert.equal(body.external_id, 'tx1');
  assert.equal(body.reward.value.denomination, 4.75);
  assert.equal(await tremendous.getOrder('tx1'), null);
});

test('dollars are the net coins at the rate of the request, cut to cents', () => {
  assert.equal(usdOf({ amount: -4750, metadata: { coinsPerUSD: 1000 } }), 4.75);
  assert.equal(usdOf({ amount: -1999, metadata: { coinsPerUSD: 3000 } }), 0.66);
  assert.equal(usdOf({ amount: -500, metadata: {} }), 0);
});

test('an executed order completes the withdrawal; an approval wait keeps it pending', async () => {
  let tx = withdrawal();
  await sendPayout('tx1', { productId: 'P', client: client(ok('EXECUTED')) });
  assert.equal(tx.status, 'completed');
  assert.equal(tx.metadata.payout.orderId, 'o1');
  tx = withdrawal();
  await sendPayout('tx1', { productId: 'P', client: client(ok('PENDING APPROVAL')) });
  assert.equal(tx.status, 'pending');
  assert.equal(tx.metadata.payout.state, 'sent');
});

test('a clear refusal is failed, no answer is unknown', async () => {
  let tx = withdrawal();
  await sendPayout('tx1', { productId: 'P', client: client(async () => { throw new TremendousError('no funds', 402); }) });
  assert.equal(tx.metadata.payout.state, 'failed');
  for (const status of [null, 500, 502, 409]) {
    tx = withdrawal();
    await sendPayout('tx1', { productId: 'P', client: client(async () => { throw new TremendousError('?', status); }) });
    assert.equal(tx.metadata.payout.state, 'unknown', String(status));
    assert.equal(tx.status, 'pending');
  }
});

test('after an unknown result the order is looked up and not created again', async () => {
  const tx = withdrawal({ state: 'unknown', attempts: 1 });
  let created = 0;
  await sendPayout('tx1', {
    productId: 'P',
    client: client(async () => { created += 1; }, async () => ({ id: 'o1', status: 'EXECUTED' })),
  });
  assert.equal(created, 0);
  assert.equal(tx.status, 'completed');
});

test('a withdrawal that cannot be claimed is never sent', async () => {
  Transaction.findOneAndUpdate = () => ({ populate: async () => null });
  let created = 0;
  await assert.rejects(sendPayout('tx1', { productId: 'P', client: client(async () => { created += 1; }) }));
  assert.equal(created, 0);
});

test('admin approve and reject claim the withdrawal before changing anything', () => {
  const source = fs.readFileSync(path.join(__dirname, '../routes/admin.js'), 'utf8');
  const approve = source.slice(source.indexOf("router.put('/withdrawals/:id/approve'"), source.indexOf("router.put('/withdrawals/:id/reject'"));
  const reject = source.slice(source.indexOf("router.put('/withdrawals/:id/reject'"), source.indexOf('PLATFORM SETTINGS SECTION'));
  // the second argument is the crypto release list (Phase 3): failed / unknown rows are released only after a person checked NOWPayments
  assert.ok(approve.indexOf("claimAdminAction(tx._id, 'approve'") > 0);
  assert.ok(approve.indexOf('claimAdminAction') < approve.indexOf('tx.save()'));
  assert.ok(reject.indexOf("claimAdminAction(tx._id, 'reject'") > 0);
  assert.ok(reject.indexOf('claimAdminAction') < reject.indexOf('$inc'));
});

test('paidAt: saved once when a payout completes, never for pending, failed or unknown', async () => {
  let tx = withdrawal();
  await sendPayout('tx1', { productId: 'P', client: client(ok('EXECUTED')) });
  assert.match(tx.metadata.paidAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  tx = withdrawal();
  await sendPayout('tx1', { productId: 'P', client: client(ok('PENDING APPROVAL')) });
  assert.equal(tx.metadata.paidAt, undefined, 'waiting at Tremendous is not paid yet');
  tx = withdrawal();
  await sendPayout('tx1', { productId: 'P', client: client(async () => { throw new TremendousError('no funds', 402); }) });
  assert.equal(tx.metadata.paidAt, undefined, 'failed');
  tx = withdrawal({ state: 'unknown', attempts: 1 });
  tx.metadata.paidAt = '2026-12-01T00:00:00.000Z';
  await sendPayout('tx1', { productId: 'P', client: client(async () => {}, async () => ({ id: 'o1', status: 'EXECUTED' })) });
  assert.equal(tx.metadata.paidAt, '2026-12-01T00:00:00.000Z', 'an existing date is kept');
});

test('manual approve saves paidAt and demands a TXID for a crypto payout before anything is claimed', () => {
  const source = fs.readFileSync(path.join(__dirname, '../routes/admin.js'), 'utf8');
  const approve = source.slice(source.indexOf("router.put('/withdrawals/:id/approve'"), source.indexOf("router.put('/withdrawals/:id/reject'"));
  assert.ok(approve.indexOf("tx.method === 'litecoin' || tx.method === 'crypto'") > 0); // Litecoin and the other coins
  assert.ok(approve.indexOf('TXID') > 0 && approve.indexOf('TXID') < approve.indexOf('claimAdminAction'), 'TXID check comes first');
  assert.match(approve, /paidAt: paidAtNow/);
  assert.match(approve, /\.\.\.\(isCryptoPayout && \{ txid \}\)/);
});

test('a delivered book order saves the payout date once', () => {
  const source = fs.readFileSync(path.join(__dirname, '../routes/books.js'), 'utf8');
  const at = source.indexOf("status === 'delivered' && order.transactionId");
  const block = source.slice(at, at + 700);
  assert.match(block, /'metadata\.paidAt': \{ \$in: \[null, ''\] \}/, 'only when not set yet');
  assert.match(block, /status: 'completed'/);
});

// ---- phase 5: branded e-mail ----
const { normalizeCampaignId } = require('../services/payouts/tremendousClient');

test('campaign id: only 4-20 capital letters / digits are sent, as reward.campaign_id, beside our own product and amount', async () => {
  assert.equal(normalizeCampaignId(' abcd1234 '), 'ABCD1234');
  for (const bad of ['', 'abc', 'A'.repeat(21), 'AB CD12', 'AB-CD12', null, undefined, 5]) assert.equal(normalizeCampaignId(bad), '', String(bad));
  const sent = [];
  const tremendous = createTremendousClient({ env, fetchImpl: async (url, options) => { sent.push(JSON.parse(options.body)); return new Response('{"order":{"id":"o1","status":"EXECUTED"}}', { status: 200 }); } });
  const order = { externalId: 'tx1', amountUSD: 4.75, productId: 'P', recipient: { name: 'n', email: 'e@x.y' } };
  await tremendous.createOrder({ ...order, campaignId: 'abcd1234' });
  await tremendous.createOrder({ ...order, campaignId: 'no good' });
  await tremendous.createOrder(order);
  assert.equal(sent[0].reward.campaign_id, 'ABCD1234');
  assert.deepEqual(sent[0].reward.products, ['P'], 'the chosen product stays');
  assert.equal(sent[0].reward.value.denomination, 4.75);
  assert.equal('campaign_id' in sent[1].reward, false);
  assert.deepEqual(sent[1], sent[2], 'without a valid id the request is the same as before');
});

test('delivery: sandbox sends a link (no e-mail) unless the staging env asks for e-mail; production e-mails', async () => {
  const deliveryOf = async (sandbox, envVars, extra = {}) => {
    withdrawal();
    let seen;
    await sendPayout('tx1', {
      productId: 'P', env: envVars, ...extra,
      client: { sandbox, getOrder: async () => null, createOrder: async (o) => { seen = o; return { httpStatus: 200, order: { id: 'o1', status: 'EXECUTED', rewards: [] } }; } },
    });
    return seen;
  };
  assert.equal((await deliveryOf(true, {})).delivery, 'LINK');
  assert.equal((await deliveryOf(true, { TREMENDOUS_SANDBOX_DELIVERY: 'EMAIL' })).delivery, 'EMAIL');
  assert.equal((await deliveryOf(true, { TREMENDOUS_SANDBOX_DELIVERY: 'link' })).delivery, 'LINK');
  assert.equal((await deliveryOf(false, {})).delivery, undefined, 'production: the client default EMAIL applies');
  assert.equal((await deliveryOf(true, { TREMENDOUS_SANDBOX_DELIVERY: 'EMAIL' }, { delivery: 'LINK' })).delivery, 'LINK', 'an explicit choice wins');
  assert.equal((await deliveryOf(true, {}, { campaignId: 'ABCD1234' })).campaignId, 'ABCD1234');
});

test('campaign id setting: read by the payout config, saved clean by the admin, used by approve and the automatic send', () => {
  const { payoutConfig } = require('../services/payouts/withdrawal');
  assert.equal(payoutConfig({ tremendousPayouts: { campaignId: 'abcd1234' } }).campaignId, 'ABCD1234');
  assert.equal(payoutConfig({ tremendousPayouts: { campaignId: 'bad id!' } }).campaignId, '');
  assert.equal(payoutConfig({}).campaignId, '');
  const admin = fs.readFileSync(path.join(__dirname, '../routes/admin.js'), 'utf8');
  assert.match(admin, /sendPayout\(tx\._id, \{ productId, campaignId: payoutConfig\(await Settings\.getSingleton\(\)\)\.campaignId \}\)/);
  assert.match(admin, /normalizeCampaignId\(tremendousPayouts\.campaignId\) \|\| current\.campaignId/);
  const auto = fs.readFileSync(path.join(__dirname, '../services/payouts/withdrawal.js'), 'utf8');
  assert.match(auto, /productId: option\.id, campaignId: config\.campaignId/);
});
