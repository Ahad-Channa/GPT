process.env.NODE_ENV = 'test'; // the job file must not start its cron timer here
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Transaction = require('../models/Transaction');
const { NowPaymentsError, describeStatus, createNowPaymentsClient, describeConversion } = require('../services/payouts/nowpaymentsClient');
const { sendCryptoPayout } = require('../services/payouts/cryptoPayout');
const { runCryptoPayoutJob } = require('../utils/cryptoPayoutJob');

const ADDRESS = 'LbTjMGN7gELw4KbeyQf6cTCq859hD18guE';
const HASH = 'b'.repeat(64);
const ENV = { NOWPAYMENTS_FUNDING_COIN: 'usdcsol' };
const noSleep = async () => {};

// ---- a tiny in-memory Transaction (same operators as phase68) ----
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
  Transaction.find = (filter) => ({ select: () => ({ lean: async () => docs.filter((x) => matches(x, filter)).map((d) => structuredClone(d)) }) });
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
        _id: 'tx1', transactionType: 'withdrawal', status: 'pending', method: 'crypto', amount: -4750, payoutDestination: ADDRESS, userId: 'u1',
        metadata: { coinsPerUSD: 1000, crypto: { coin: 'ltc', symbol: 'LTC', label: 'Litecoin', network: 'Litecoin', address: ADDRESS }, ...over.metadata },
        ...over.fields,
      };
      docs.push(doc);
      return doc;
    },
  };
}

// ---- a fake client with a conversion that can be steered ----
function fakeClient(o = {}) {
  const calls = { convert: 0, convertArgs: [], getConv: 0, create: 0, createArgs: [], verify: 0, get: 0, order: [] };
  const conv = (status, extra = {}) => ({ conversionId: 'c1', ...describeConversion(status), from: 'usdcsol', to: 'ltc', fromAmount: 4.9, toAmount: extra.toAmount ?? null, ...extra });
  const payout = (status, extra = {}) => ({ payoutId: 'p1', batchId: 'b1', ...describeStatus(status), txid: null, error: null, fee: 0.01, ...extra });
  return {
    calls,
    async createConversion(args) {
      calls.convert += 1; calls.convertArgs.push(args); calls.order.push('convert');
      if (o.createConversion) return o.createConversion(calls.convert, args);
      return conv('WAITING');
    },
    async getConversion() {
      calls.getConv += 1; calls.order.push('getConversion');
      if (o.getConversion) return o.getConversion(calls.getConv);
      return conv('FINISHED', { toAmount: 0.05 });
    },
    async createPayout(args) {
      calls.create += 1; calls.createArgs.push(args); calls.order.push('payout');
      if (o.createPayout) return o.createPayout(calls.create, args);
      return payout('WAITING');
    },
    async verifyPayout() { calls.verify += 1; calls.order.push('verify'); return true; },
    async getPayout() { calls.get += 1; return payout('FINISHED', { txid: HASH }); },
  };
}

test('with a funding coin the balance is converted first and the payout is created only after FINISHED', async () => {
  const store = makeStore();
  const doc = store.add();
  const client = fakeClient();
  const result = await sendCryptoPayout('tx1', { client, env: ENV, sleep: noSleep });
  assert.equal(result.completed, true);
  assert.equal(doc.status, 'completed');
  assert.equal(doc.metadata.txid, HASH);
  assert.deepEqual(client.calls.order.slice(0, 3), ['convert', 'getConversion', 'payout']);
  assert.equal(client.calls.convert, 1);
  assert.equal(client.calls.convertArgs[0].from, 'usdcsol');
  assert.equal(client.calls.convertArgs[0].to, 'ltc');
  assert.equal(client.calls.convertArgs[0].amount, 4.9); // 4.75 USD + 3 % buffer, rounded up to cents
  assert.equal(client.calls.create, 1);
  assert.equal(doc.metadata.cryptoPayout.conversion.status, 'FINISHED');
  assert.equal(doc.metadata.cryptoPayout.conversion.toAmount, 0.05);
});

test('without a funding coin nothing is converted (old behaviour)', async () => {
  const store = makeStore();
  store.add();
  const client = fakeClient();
  await sendCryptoPayout('tx1', { client, env: {}, sleep: noSleep });
  assert.equal(client.calls.convert, 0);
  assert.equal(client.calls.create, 1);
});

test('a payout in the funding coin itself needs no conversion', async () => {
  const store = makeStore();
  store.add({ metadata: { crypto: { coin: 'usdcsol', address: ADDRESS } } });
  const client = fakeClient();
  await sendCryptoPayout('tx1', { client, env: ENV, sleep: noSleep });
  assert.equal(client.calls.convert, 0);
  assert.equal(client.calls.create, 1);
});

test('a conversion that is still waiting leaves the row `converting`; the retry resumes it and never converts twice', async () => {
  const store = makeStore();
  const doc = store.add();
  let finished = false;
  const client = fakeClient({ getConversion: () => ({ conversionId: 'c1', ...describeConversion(finished ? 'FINISHED' : 'PROCESSING'), toAmount: finished ? 0.05 : null }) });
  const first = await sendCryptoPayout('tx1', { client, env: ENV, sleep: noSleep });
  assert.equal(first.state, 'converting');
  assert.equal(doc.metadata.cryptoPayout.state, 'converting');
  assert.equal(client.calls.create, 0);
  finished = true;
  const second = await sendCryptoPayout('tx1', { client, env: ENV, sleep: noSleep });
  assert.equal(second.completed, true);
  assert.equal(client.calls.convert, 1); // still one conversion
  assert.equal(client.calls.create, 1);
});

test('a rejected conversion creates no payout and the row may be tried again with a new conversion', async () => {
  const store = makeStore();
  const doc = store.add();
  let rejected = true;
  const client = fakeClient({
    createConversion: () => ({ conversionId: 'c1', ...describeConversion('WAITING') }),
    getConversion: () => ({ conversionId: 'c1', ...describeConversion(rejected ? 'REJECTED' : 'FINISHED'), toAmount: 0.05 }),
  });
  const first = await sendCryptoPayout('tx1', { client, env: ENV, sleep: noSleep });
  assert.equal(first.state, 'refused');
  assert.equal(client.calls.create, 0);
  assert.equal(doc.metadata.cryptoPayout.conversion, null);
  rejected = false;
  const second = await sendCryptoPayout('tx1', { client, env: ENV, sleep: noSleep });
  assert.equal(second.completed, true);
  assert.equal(client.calls.convert, 2);
});

test('a proven refusal of the conversion is `refused`, a timeout is `unknown` and nothing is paid', async () => {
  const store = makeStore();
  const doc = store.add();
  const refusedClient = fakeClient({ createConversion: () => { throw new NowPaymentsError('amount too small', 400); } });
  const refused = await sendCryptoPayout('tx1', { client: refusedClient, env: ENV, sleep: noSleep });
  assert.equal(refused.state, 'refused');
  assert.equal(refusedClient.calls.create, 0);

  const store2 = makeStore();
  const doc2 = store2.add();
  const timeoutClient = fakeClient({ createConversion: () => { throw new NowPaymentsError('No answer from NOWPayments (TimeoutError)', null); } });
  const unknown = await sendCryptoPayout('tx1', { client: timeoutClient, env: ENV, sleep: noSleep });
  assert.equal(unknown.state, 'unknown');
  assert.equal(doc2.metadata.cryptoPayout.state, 'unknown');
  assert.equal(timeoutClient.calls.create, 0);
  assert.ok(doc.metadata.cryptoPayout.error.includes('Conversion'));
});

test('the job resumes a `converting` row', async () => {
  const store = makeStore();
  store.add({ metadata: { cryptoPayout: { state: 'converting', conversion: { id: 'c1', from: 'usdcsol', to: 'ltc', fromAmount: 4.9 } } } });
  const sent = [];
  const result = await runCryptoPayoutJob({
    env: { NOWPAYMENTS_API_KEY: 'k', NOWPAYMENTS_EMAIL: 'e', NOWPAYMENTS_PASSWORD: 'p', NOWPAYMENTS_2FA_SECRET: 'JBSWY3DPEHPK3PXP' },
    deps: { sweepStale: async () => ({}), sendCryptoPayout: async (id) => { sent.push(id); }, refreshCryptoPayout: async () => {} },
    logger: { error() {} },
  });
  assert.deepEqual(sent, ['tx1']);
  assert.equal(result.checked, 1);
});

test('the client sends the conversion with the JWT and reads to_amount', async () => {
  const seen = [];
  const fetchImpl = async (url, opts) => {
    seen.push({ url, method: opts.method, headers: opts.headers, body: opts.body && JSON.parse(opts.body) });
    const json = (data) => ({ ok: true, status: 200, text: async () => JSON.stringify(data) });
    if (url.endsWith('/auth')) return json({ token: 'jwt-1' });
    if (opts.method === 'POST') return json({ result: { id: '77', status: 'WAITING', from_currency: 'USDCSOL', to_currency: 'LTC', from_amount: 4.9, to_amount: null } });
    return json({ result: { id: '77', status: 'FINISHED', from_currency: 'USDCSOL', to_currency: 'LTC', from_amount: 4.9, to_amount: 0.0498 } });
  };
  const client = createNowPaymentsClient({
    env: { NOWPAYMENTS_API_KEY: 'k', NOWPAYMENTS_EMAIL: 'e@x.y', NOWPAYMENTS_PASSWORD: 'pw', NOWPAYMENTS_2FA_SECRET: 'JBSWY3DPEHPK3PXP' },
    fetchImpl,
  });
  const created = await client.createConversion({ from: 'USDCSOL', to: 'LTC', amount: 4.9 });
  assert.equal(created.conversionId, '77');
  assert.equal(created.state, 'in_progress');
  const post = seen.find((s) => s.method === 'POST' && s.url.endsWith('/conversion'));
  assert.deepEqual(post.body, { amount: 4.9, from_currency: 'usdcsol', to_currency: 'ltc' });
  assert.equal(post.headers.Authorization, 'Bearer jwt-1');
  const done = await client.getConversion('77');
  assert.equal(done.state, 'finished');
  assert.equal(done.toAmount, 0.0498);
  await assert.rejects(() => client.createConversion({ from: 'usdcsol', to: 'ltc', amount: 0 }), /needs from, to and an amount/);
});

test('the conversion code writes no console output and no secret', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'services', 'payouts', 'cryptoPayout.js'), 'utf8');
  assert.ok(!/console\./.test(source));
  assert.ok(!/NOWPAYMENTS_(PASSWORD|2FA_SECRET|API_KEY)/.test(source));
});

test('any 4xx answer from NOWPayments is a refusal (nothing created), 408 and 5xx stay unknown', async () => {
  for (const [status, expected] of [[409, 'refused'], [423, 'refused'], [403, 'refused'], [408, 'unknown'], [500, 'unknown'], [null, 'unknown']]) {
    const store = makeStore();
    const doc = store.add();
    const client = fakeClient({ createPayout: () => { throw new NowPaymentsError('Payouts cannot be initiated because two-step authentication was disabled. Please try again in 2 hours.', status); } });
    const result = await sendCryptoPayout('tx1', { client, env: {}, sleep: noSleep });
    assert.equal(result.state, expected, `status ${status}`);
    assert.equal(doc.metadata.cryptoPayout.state, expected);
  }
});

test('a refused conversion (4xx other than the old list) is `refused` too', async () => {
  const store = makeStore();
  store.add();
  const client = fakeClient({ createConversion: () => { throw new NowPaymentsError('amount too small', 409); } });
  const result = await sendCryptoPayout('tx1', { client, env: ENV, sleep: noSleep });
  assert.equal(result.state, 'refused');
  assert.equal(client.calls.create, 0);
});
