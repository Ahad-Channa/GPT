process.env.NODE_ENV = 'test'; // the job file must not start its cron timer here
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Transaction = require('../models/Transaction');
const { NowPaymentsError, describeStatus } = require('../services/payouts/nowpaymentsClient');
const { sendCryptoPayout, refreshCryptoPayout, sweepStale, isNewStyleCrypto } = require('../services/payouts/cryptoPayout');
const { claimAdminAction, PayoutError } = require('../services/payouts/payoutService');
const { createCryptoWithdrawal } = require('../services/payouts/cryptoCoins');
const { runCryptoPayoutJob } = require('../utils/cryptoPayoutJob');
const { rowOf } = require('../services/payouts/export');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const ADDRESS = 'LbTjMGN7gELw4KbeyQf6cTCq859hD18guE';
const HASH = 'a'.repeat(64);

// ---- a tiny in-memory Transaction: understands exactly the query operators the service uses ----
const getPath = (o, p) => p.split('.').reduce((v, k) => (v === null || v === undefined ? undefined : v[k]), o);
function setPath(o, p, value) {
  const keys = p.split('.');
  const last = keys.pop();
  const parent = keys.reduce((v, k) => (v[k] = v[k] || {}), o);
  parent[last] = value;
}
const hit = (list, v) => list.some((a) => (a === null ? v === null || v === undefined : a === v));
function matches(doc, filter) {
  return Object.entries(filter).every(([key, cond]) => {
    if (key === '$or') return cond.some((f) => matches(doc, f));
    const v = getPath(doc, key);
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && !Array.isArray(cond)) {
      return Object.entries(cond).every(([op, arg]) => {
        if (op === '$in') return hit(arg, v);
        if (op === '$nin') return !hit(arg, v);
        if (op === '$exists') return (v !== undefined) === arg;
        if (op === '$lt') return v !== undefined && v !== null && v < arg;
        throw new Error(`operator ${op} not supported by the test store`);
      });
    }
    return v === cond;
  });
}

function makeStore() {
  const docs = [];
  const view = (data) => {
    const v = structuredClone(data);
    Object.defineProperty(v, 'save', {
      enumerable: false,
      value: async function save() { data.status = this.status; data.metadata = structuredClone(this.metadata); },
    });
    return v;
  };
  const apply = (data, update) => Object.entries(update.$set || {}).forEach(([k, val]) => setPath(data, k, val));
  Transaction.findOne = async (filter) => { const d = docs.find((x) => matches(x, filter)); return d ? view(d) : null; };
  Transaction.findOneAndUpdate = async (filter, update, opts = {}) => {
    const d = docs.find((x) => matches(x, filter));
    if (!d) return null;
    const before = view(d);
    apply(d, update);
    return opts.returnDocument === 'after' ? view(d) : before;
  };
  Transaction.updateMany = async (filter, update) => {
    const found = docs.filter((x) => matches(x, filter));
    found.forEach((d) => apply(d, update));
    return { modifiedCount: found.length };
  };
  return {
    docs,
    add(over = {}) {
      const doc = {
        _id: 'tx1', transactionType: 'withdrawal', status: 'pending', method: 'litecoin', amount: -4750, payoutDestination: ADDRESS, userId: 'u1',
        metadata: { coinsPerUSD: 1000, crypto: { coin: 'ltc', symbol: 'LTC', label: 'Litecoin', network: 'Litecoin', address: ADDRESS }, ...over.metadata },
        ...over.fields,
      };
      docs.push(doc);
      return doc;
    },
  };
}

// ---- a fake NOWPayments client with call counters ----
function fakeClient(o = {}) {
  const calls = { create: 0, verify: 0, get: 0, createArgs: [], verifyArgs: [] };
  const shaped = (status, extra = {}) => ({ payoutId: 'p1', batchId: 'b1', ...describeStatus(status), txid: null, error: null, fee: 0.01, ...extra });
  return {
    calls,
    async validateAddress() { return true; },
    async createPayout(args) {
      calls.create += 1;
      calls.createArgs.push(args);
      if (o.create) return o.create(calls.create, args);
      return shaped('WAITING');
    },
    async verifyPayout(batchId) {
      calls.verify += 1;
      calls.verifyArgs.push(batchId);
      if (o.verify) return o.verify(calls.verify);
      return true;
    },
    async getPayout() {
      calls.get += 1;
      if (o.get) return o.get(calls.get);
      return shaped('FINISHED', { txid: HASH });
    },
    shaped,
  };
}

test('an automatic payout is created, confirmed with 2FA and completed only when FINISHED', async () => {
  const store = makeStore();
  const doc = store.add();
  const client = fakeClient();
  const result = await sendCryptoPayout('tx1', { client, approvedBy: 'automatic' });
  assert.equal(result.completed, true);
  assert.equal(doc.status, 'completed');
  assert.equal(doc.metadata.txid, HASH);
  assert.ok(doc.metadata.paidAt);
  assert.equal(doc.metadata.approvedBy, 'automatic');
  assert.equal(doc.metadata.cryptoPayout.state, 'sent');
  assert.equal(client.calls.create, 1);
  assert.equal(client.calls.createArgs[0].externalId, 'tx1');
  assert.equal(client.calls.createArgs[0].currency, 'ltc');
  assert.equal(client.calls.createArgs[0].usd, 4.75);
  assert.equal(client.calls.createArgs[0].address, ADDRESS);
  assert.deepEqual(client.calls.verifyArgs, ['b1']);
  // the export reads the same row: a Krypto line with the TXID
  const row = rowOf({ ...doc, userId: { _id: 'u1', email: 'u@x.y' } }, { coinsPerUSD: 1000, rates: new Map() });
  assert.ok(row.includes(HASH));
});

test('while NOWPayments is still working the withdrawal stays pending; FINISHED completes it later, the TXID may come last', async () => {
  const store = makeStore();
  const doc = store.add();
  let answer = 'PROCESSING';
  const client = fakeClient({ get: () => ({ ...fakeClient().shaped(answer), txid: answer === 'FINISHED' ? null : null }) });
  const first = await sendCryptoPayout('tx1', { client });
  assert.equal(first.completed, false);
  assert.equal(doc.status, 'pending');
  assert.equal(doc.metadata.cryptoPayout.state, 'sent');
  assert.equal(doc.metadata.txid, undefined);

  answer = 'FINISHED'; // finished but no hash yet
  const second = await refreshCryptoPayout('tx1', { client });
  assert.equal(second.completed, true);
  assert.equal(doc.status, 'completed');
  assert.equal(doc.metadata.cryptoPayout.txidPending, true);
  const paidAt = doc.metadata.paidAt;

  const hashed = fakeClient({ get: () => ({ ...fakeClient().shaped('FINISHED'), txid: HASH }) });
  await refreshCryptoPayout('tx1', { client: hashed });
  assert.equal(doc.metadata.txid, HASH);
  assert.equal(doc.metadata.cryptoPayout.txidPending, false);
  assert.equal(doc.metadata.paidAt, paidAt); // paidAt is set once
  assert.equal(await refreshCryptoPayout('tx1', { client: hashed }), null); // nothing left to ask
});

test('no answer from NOWPayments: state unknown, and there is never a second create', async () => {
  const store = makeStore();
  const doc = store.add();
  const client = fakeClient({ create: () => { throw new NowPaymentsError('No answer from NOWPayments (TimeoutError)'); } });
  const result = await sendCryptoPayout('tx1', { client });
  assert.equal(result.state, 'unknown');
  assert.equal(doc.status, 'pending');
  await assert.rejects(() => sendCryptoPayout('tx1', { client }), PayoutError);
  await assert.rejects(() => sendCryptoPayout('tx1', { client }), PayoutError);
  assert.equal(client.calls.create, 1);
  // a 500 is not proof either
  const other = makeStore();
  const doc2 = other.add();
  await sendCryptoPayout('tx1', { client: fakeClient({ create: () => { throw new NowPaymentsError('boom', 500); } }) });
  assert.equal(doc2.metadata.cryptoPayout.state, 'unknown');
});

test('a clear refusal is proof: refused, and only then a resend with a new external id', async () => {
  const store = makeStore();
  const doc = store.add();
  const client = fakeClient({ create: (n) => { if (n === 1) throw new NowPaymentsError('whitelist', 403); return client.shaped('WAITING'); } });
  const first = await sendCryptoPayout('tx1', { client });
  assert.equal(first.state, 'refused');
  const second = await sendCryptoPayout('tx1', { client });
  assert.equal(second.completed, true);
  assert.deepEqual(client.calls.createArgs.map((a) => a.externalId), ['tx1', 'tx1-r2']);
  assert.equal(doc.metadata.cryptoPayout.attempts, 2);
});

test('FAILED at NOWPayments is never resent, and a plain reject is blocked until a person confirms "not sent"', async () => {
  const store = makeStore();
  const doc = store.add();
  const client = fakeClient({ create: () => client.shaped('FAILED', { error: 'x' }) });
  const result = await sendCryptoPayout('tx1', { client });
  assert.equal(result.state, 'failed');
  await assert.rejects(() => sendCryptoPayout('tx1', { client }), PayoutError);
  assert.equal(client.calls.create, 1);

  assert.equal(await claimAdminAction('tx1', 'reject'), null);
  assert.equal(await claimAdminAction('tx1', 'approve'), null);
  const released = await claimAdminAction('tx1', 'reject', { release: ['failed', 'unknown'] });
  assert.ok(released);
  assert.equal(doc.metadata.adminAction, 'reject');
});

test('a payout that is in flight (created, sent) can never be released by an admin', async () => {
  for (const state of ['sending', 'created', 'verifying', 'sent']) {
    const store = makeStore();
    store.add({ metadata: { cryptoPayout: { state } } });
    assert.equal(await claimAdminAction('tx1', 'reject', { release: ['failed', 'unknown', state] }), null, state);
    assert.equal(await claimAdminAction('tx1', 'approve', { release: ['failed', 'unknown', state] }), null, state);
  }
  // a refused payout and a request that was never sent can be rejected normally
  for (const state of ['refused', undefined]) {
    const store = makeStore();
    store.add({ metadata: state ? { cryptoPayout: { state } } : {} });
    assert.ok(await claimAdminAction('tx1', 'reject'), String(state));
  }
});

test('a payout that was created but not confirmed is only confirmed again, never created twice', async () => {
  const store = makeStore();
  const doc = store.add();
  const client = fakeClient({ verify: (n) => { if (n === 1) throw new NowPaymentsError('code refused', 400); return true; } });
  const first = await sendCryptoPayout('tx1', { client });
  assert.equal(first.state, 'created');
  assert.equal(doc.metadata.cryptoPayout.state, 'created');
  const second = await sendCryptoPayout('tx1', { client });
  assert.equal(second.completed, true);
  assert.equal(client.calls.create, 1);
  assert.equal(client.calls.verify, 2);
  assert.deepEqual(client.calls.verifyArgs, ['b1', 'b1']);
});

test('two sends at the same moment create one payout', async () => {
  const store = makeStore();
  store.add();
  const client = fakeClient();
  const results = await Promise.allSettled([sendCryptoPayout('tx1', { client }), sendCryptoPayout('tx1', { client })]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(client.calls.create, 1);
});

test('only requests from the coin list are paid by the provider; old Litecoin rows and wrong rows are not', async () => {
  const store = makeStore();
  store.add({ metadata: { crypto: undefined } });
  const client = fakeClient();
  await assert.rejects(() => sendCryptoPayout('tx1', { client }), PayoutError);
  assert.equal(client.calls.create, 0);
  assert.equal(isNewStyleCrypto({ method: 'litecoin', metadata: {} }), false);
  assert.equal(isNewStyleCrypto({ method: 'crypto', metadata: { crypto: { coin: 'eth' } } }), true);
  assert.equal(isNewStyleCrypto({ method: 'paypal', metadata: { crypto: { coin: 'eth' } } }), false);
  const done = makeStore();
  done.add({ fields: { status: 'completed' } });
  await assert.rejects(() => sendCryptoPayout('tx1', { client }), PayoutError);
  const bad = makeStore();
  const badDoc = bad.add({ fields: { amount: 0 } });
  assert.equal((await sendCryptoPayout('tx1', { client })).state, 'refused');
  assert.equal(badDoc.metadata.cryptoPayout.state, 'refused');
  assert.equal(client.calls.create, 0);
});

test('interrupted rows: a half-done create becomes unknown, a half-done confirm is retried', async () => {
  const store = makeStore();
  const old = new Date(Date.now() - 10 * 60 * 1000);
  const a = store.add({ metadata: { cryptoPayout: { state: 'sending', claimedAt: old } } });
  const b = store.add({ fields: { _id: 'tx2' }, metadata: { cryptoPayout: { state: 'verifying', claimedAt: old } } });
  const c = store.add({ fields: { _id: 'tx3' }, metadata: { cryptoPayout: { state: 'sending', claimedAt: new Date() } } });
  const result = await sweepStale({});
  assert.deepEqual(result, { unknown: 1, created: 1 });
  assert.equal(a.metadata.cryptoPayout.state, 'unknown');
  assert.equal(b.metadata.cryptoPayout.state, 'created');
  assert.equal(c.metadata.cryptoPayout.state, 'sending'); // still fresh
});

test('the job does nothing without NOWPayments and never touches failed or unknown rows', async () => {
  assert.deepEqual(await runCryptoPayoutJob({ env: {} }), { skipped: true });
  const env = { NOWPAYMENTS_API_KEY: 'k', NOWPAYMENTS_EMAIL: 'e', NOWPAYMENTS_PASSWORD: 'p', NOWPAYMENTS_2FA_SECRET: 's' };
  const seen = { send: [], refresh: [], filter: null };
  const rows = [
    { _id: 'a', status: 'pending', metadata: { cryptoPayout: { state: 'created' } } },
    { _id: 'b', status: 'pending', metadata: { cryptoPayout: { state: 'sent' } } },
    { _id: 'c', status: 'completed', metadata: { cryptoPayout: { state: 'sent' } } },
  ];
  const result = await runCryptoPayoutJob({
    env,
    deps: {
      sweepStale: async () => ({ unknown: 0, created: 0 }),
      Transaction: { find: (filter) => { seen.filter = filter; return { select: () => ({ lean: async () => rows }) }; } },
      sendCryptoPayout: async (id) => seen.send.push(id),
      refreshCryptoPayout: async (id) => seen.refresh.push(id),
    },
  });
  assert.equal(result.checked, 3);
  assert.deepEqual(seen.send, ['a']);
  assert.deepEqual(seen.refresh, ['b', 'c']);
  const text = JSON.stringify(seen.filter);
  assert.ok(!text.includes('failed') && !text.includes('unknown'));
});

// ---- the request: automatic or left for the admin ----
const settings = (extra = {}) => ({
  coinsPerUSD: 1000,
  newUserManual: { manualPayouts: 0, manualUSD: 0 }, // the new-user rule is tested in phase69
  cryptoPayouts: { enabled: true, autoLimitUSD: 5, autoDailyUSD: 10, coins: [{ id: 'ltc', enabled: true, minUSD: 1, feePercent: 5 }], ...extra },
});

function requestDeps({ today = [], client = fakeClient() } = {}) {
  const sent = [];
  const updated = [];
  const User = { async findOneAndUpdate(filter, update) { return { _id: filter._id, walletBalance: 100000 + update.$inc.walletBalance }; } };
  const Tx = {
    async create(docs) { return docs.map((d, i) => ({ ...d, _id: `n${i + 1}` })); },
    find: () => ({ select: () => ({ lean: async () => today }) }),
    async updateOne(filter, update) { updated.push(update); },
  };
  const session = { async withTransaction(fn) { await fn(); }, async endSession() {} };
  return {
    sent,
    updated,
    deps: {
      User, Transaction: Tx, startSession: async () => session, env: {}, client,
      sendCryptoPayout: async (id, opts) => { sent.push({ id, opts }); return { state: 'sent', completed: true }; },
    },
  };
}
const body = (amount) => ({ coin: 'ltc', amount, payoutDestination: ADDRESS });
const person = (extra = {}) => ({ _id: 'u1', walletBalance: 100000, fraudStatus: 'clean', ...extra });

test('under the limit, for a clean user, the request is sent at once and marked automatic', async () => {
  const { sent, deps } = requestDeps();
  const result = await createCryptoWithdrawal({ req: {}, settings: settings(), user: person(), body: body(3000) }, deps); // 2850 net = $2.85
  assert.equal(sent.length, 1);
  assert.equal(sent[0].opts.approvedBy, 'automatic');
  assert.equal(result.completed, true);
  assert.equal(result.transaction.metadata.crypto.auto, true);
  assert.equal(result.transaction.metadata.crypto.usd, 2.85);
});

test('above the limit, with a flagged user, with limit 0 or without NOWPayments the request waits for an admin', async () => {
  const cases = [
    ['above the limit', { user: person(), body: body(10000) }],
    ['flagged user', { user: person({ fraudStatus: 'flagged' }), body: body(3000) }],
    ['flagged by the request', { user: person(), body: body(3000), req: { fraud: { flagged: true } } }],
    ['limit 0', { user: person(), body: body(3000), settings: settings({ autoLimitUSD: 0 }) }],
    ['no NOWPayments', { user: person(), body: body(3000), noClient: true }],
  ];
  for (const [name, c] of cases) {
    const { sent, deps } = requestDeps();
    if (c.noClient) delete deps.client;
    const result = await createCryptoWithdrawal({ req: c.req || {}, settings: c.settings || settings(), user: c.user, body: c.body }, deps);
    assert.equal(sent.length, 0, name);
    assert.equal(result.completed, false, name);
    assert.equal(result.transaction.status, 'pending', name);
    assert.equal(result.transaction.metadata.crypto.auto, false, name);
  }
});

test('the daily cap per user turns the request into a manual one and says so', async () => {
  const { sent, updated, deps } = requestDeps({ today: [{ metadata: { crypto: { usd: 8 } } }, { metadata: { crypto: { usd: 2.85 } } }] });
  const result = await createCryptoWithdrawal({ req: {}, settings: settings(), user: person(), body: body(3000) }, deps);
  assert.equal(result.dailyCapReached, true);
  assert.equal(sent.length, 0);
  assert.deepEqual(updated, [{ $set: { 'metadata.crypto.auto': false } }]);
});

test('a failing automatic send never loses the request: the coins are taken and it stays pending for the admin', async () => {
  const { deps } = requestDeps();
  deps.sendCryptoPayout = async () => { throw new Error('boom'); };
  const result = await createCryptoWithdrawal({ req: {}, settings: settings(), user: person(), body: body(3000) }, deps);
  assert.equal(result.completed, false);
  assert.equal(result.transaction.status, 'pending');
});

test('wiring: admin approve and reject, the wallet route, the job and the secrets', () => {
  const admin = read('routes/admin.js');
  assert.ok(admin.includes('sendCryptoPayout(tx._id, { approvedBy: req.dbUser.email })'));
  assert.ok(admin.includes('confirmedNotSent === true'));
  assert.ok(admin.includes("['failed', 'unknown']"));
  const wallet = read('routes/wallet.js');
  assert.ok(wallet.includes('createCryptoWithdrawal({ req, settings'));
  assert.ok(read('server.js').includes("require('./utils/cryptoPayoutJob')"));
  const service = read('services/payouts/cryptoPayout.js');
  assert.ok(!/console\./.test(service), 'the sending code never logs');
  assert.ok(!/NOWPAYMENTS_(PASSWORD|2FA_SECRET|API_KEY)/.test(service), 'secrets stay inside the client');
  assert.ok(!/metadata\.payout\.\w/.test(service), 'Tremendous state is not touched');
});
