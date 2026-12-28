const test = require('node:test');
const assert = require('node:assert/strict');
const Transaction = require('../models/Transaction');
const { optionsFor, DEFAULT_BRANDS } = require('../services/payouts/catalog');
const { createTremendousWithdrawal, payoutCountry, payoutConfig, quote } = require('../services/payouts/withdrawal');
const { sendPayout } = require('../services/payouts/payoutService');

const usd = (min, max) => ({ min, max, currency_code: 'USD' });
const eur = (min, max) => ({ min, max, currency_code: 'EUR' });
const product = (id, category, name, countries, skus) => ({ id, category, name, skus, images: [], countries: countries.map((abbr) => ({ abbr })) });
const catalog = {
  sandbox: true,
  rates: { USD: 1, EUR: 0.8, TRY: 40 },
  products: [
    product('GIFT_DE', 'merchant_card', 'Amazon.de', ['DE'], [eur(10, 10), eur(20, 20)]),
    product('GIFT_TR', 'merchant_card', 'Steam TR', ['TR'], [usd(5, 100)]),
    product('OTHER', 'merchant_card', 'Some Shop', ['DE'], [eur(1, 100)]),
    product('PP', 'paypal', 'PayPal', ['DE', 'US', 'TR'], [usd(0.01, 2000), eur(0.01, 2000)]),
    product('CHAR', 'charity', 'Charity', ['DE'], [usd(1, 10)]),
  ],
};
const settings = (extra = {}) => ({ coinsPerUSD: 1000, newUserManual: { manualPayouts: 0, manualUSD: 0 }, tremendousPayouts: { enabled: true, ...extra } });
const req = (fraud) => ({ fraud, app: { get: () => 1 }, ip: '1.2.3.4' });

test('options follow the country: listed brands only, own currency, every country Tremendous lists', () => {
  const de = optionsFor(catalog, 'DE', { brands: DEFAULT_BRANDS });
  assert.deepEqual(de.map((o) => o.id), ['PP', 'GIFT_DE']);
  assert.equal(de[0].currency, 'EUR');
  assert.deepEqual(de[1].fixed, [10, 20]);
  assert.deepEqual(optionsFor(catalog, 'TR').map((o) => o.id), ['PP', 'GIFT_TR']);
  assert.equal(optionsFor(catalog, 'TR')[0].currency, 'USD');
  assert.deepEqual(optionsFor(catalog, 'PK'), []); // nothing in this list serves PK
  assert.deepEqual(optionsFor(catalog, ''), []);
});

test('limits stated in another currency are converted into the currency of the country', () => {
  const paypal = { ...product('PPI', 'paypal', 'PayPal International', ['DE'], [{ min: 1.5, max: 1500, currency_code: 'AUD' }]), currency_codes: ['AUD', 'EUR', 'USD'] };
  const [option] = optionsFor({ rates: { USD: 1, EUR: 0.8, AUD: 1.5 }, products: [paypal] }, 'DE');
  assert.equal(option.currency, 'EUR');
  assert.deepEqual(option.range, { min: 0.8, max: 800 });
});

test('the country comes from the IP; a header or a live account cannot change it', () => {
  const headers = { ...req(), headers: { 'cf-ipcountry': 'US' } };
  assert.equal(payoutCountry(headers, { lookup: () => ({ country: 'DE' }), env: {} }), 'DE');
  const env = { TREMENDOUS_TEST_COUNTRY: 'de' };
  assert.equal(payoutCountry(req(), { lookup: () => ({ country: 'PK' }), sandbox: true, env }), 'DE');
  assert.equal(payoutCountry(req(), { lookup: () => ({ country: 'PK' }), sandbox: false, env }), 'PK');
});

test('fee on top of fixed amounts, inside entered amounts; limits are enforced', () => {
  const fixed = { currency: 'EUR', rate: 0.8, fixed: [10] };
  assert.deepEqual(quote(fixed, { value: 10 }, { feePercent: 0, coinsPerUSD: 1000 }), { total: 12500, net: 12500, fee: 0, usd: 12.5, value: 10, currency: 'EUR' });
  assert.equal(quote(fixed, { value: 10 }, { feePercent: 5, coinsPerUSD: 1000 }).total, 13158);
  assert.throws(() => quote(fixed, { value: 11 }, { feePercent: 0, coinsPerUSD: 1000 }), /listed amounts/);
  const range = { currency: 'USD', rate: 1, range: { min: 0.01, max: 100 } };
  const q = quote(range, { coins: 2000 }, { feePercent: 5, coinsPerUSD: 1000 });
  assert.deepEqual([q.fee, q.net, q.value], [100, 1900, 1.9]);
  assert.throws(() => quote(range, { coins: 1000 }, { feePercent: 5, coinsPerUSD: 1000 }), /Minimum/);
  assert.throws(() => quote(range, { coins: 200000 }, { feePercent: 0, coinsPerUSD: 1000 }), /Maximum/);
  assert.throws(() => quote(range, { coins: -5 }, { feePercent: 0, coinsPerUSD: 1000 }), /positive/);
});

test('defaults: off, $5 per request, $10 a day, no gift card fee', () => {
  const config = payoutConfig({});
  assert.deepEqual([config.enabled, config.autoLimitUSD, config.autoDailyUSD, config.fees.giftcard, config.fees.paypal], [false, 5, 10, 0, 5]);
});

async function withdraw({ coins, fraudStatus, earlierUSD = 0, extra, body = {}, balance = 100000 }) {
  const log = { sent: [], updates: [], balance };
  let created;
  const deps = {
    loadCatalog: async () => catalog,
    lookup: () => ({ country: 'DE' }),
    env: {},
    User: {
      findOneAndUpdate: async (_q, u) => ({ _id: 'u1', walletBalance: (log.balance += u.$inc.walletBalance) }),
      updateOne: async (_q, u) => { log.balance += u.$inc.walletBalance; },
    },
    Transaction: {
      create: async (docs) => (created = { _id: 'tx1', ...(Array.isArray(docs) ? docs[0] : docs) }),
      find: () => ({ select: () => ({ lean: async () => [{ metadata: { tremendous: { usd: earlierUSD } } }, created] }) }),
      updateOne: async (_q, u) => log.updates.push(u),
    },
    sendPayout: async (id, options) => { log.sent.push([id, options.productId]); return { completed: true }; },
    startSession: async () => ({ withTransaction: async (fn) => fn(), endSession: async () => {} }),
  };
  const result = await createTremendousWithdrawal({
    req: req(), settings: settings(extra), user: { _id: 'u1', walletBalance: balance, fraudStatus },
    body: { productId: 'PP', amount: coins, payoutDestination: 'u@test.local', ...body },
  }, deps);
  return { ...result, log, created };
}

test('up to $5 is sent at once, above waits for the admin', async () => {
  // 5000 coins net at 5 % fee = 5264 coins
  let r = await withdraw({ coins: 5263 });
  assert.equal(r.quote.usd <= 5, true);
  assert.equal(r.log.sent.length, 1);
  assert.equal(r.created.method, 'paypal');
  assert.equal(r.created.amount, -r.quote.net);
  r = await withdraw({ coins: 5300 });
  assert.equal(r.log.sent.length, 0);
  assert.equal(r.created.status, 'pending');
});

test('a flagged user and a used up daily cap wait for the admin', async () => {
  assert.equal((await withdraw({ coins: 2000, fraudStatus: 'flagged' })).log.sent.length, 0);
  const r = await withdraw({ coins: 4000, earlierUSD: 8 });
  assert.equal(r.log.sent.length, 0);
  assert.equal(r.log.updates[0].$set['metadata.tremendous.auto'], false);
  assert.equal(r.dailyCapReached, true);
});

test('wrong option, address or balance is refused before any coins move', async () => {
  await assert.rejects(withdraw({ coins: 2000, body: { productId: 'GIFT_TR' } }), /not available in your country/);
  await assert.rejects(withdraw({ coins: 2000, body: { payoutDestination: 'nope' } }), /valid email/);
  await assert.rejects(withdraw({ coins: 2000, balance: 100 }), /Insufficient/);
  await assert.rejects(withdraw({ coins: 2000, extra: { enabled: false } }), /not available/);
});

test('a new try after a refusal gets a new order id, after no answer the same; sandbox uses links', async () => {
  const orders = [];
  const client = { sandbox: true, getOrder: async () => null, createOrder: async (o) => { orders.push(o); return { order: { id: 'o', status: 'EXECUTED' } }; } };
  for (const payout of [{ state: 'failed', attempts: 1, externalId: 'tx9' }, { state: 'unknown', attempts: 2, externalId: 'tx9-r2' }]) {
    const tx = {
      _id: 'tx9', method: 'paypal', amount: -2000, status: 'pending', payoutDestination: 'a@test.local',
      userId: {}, async save() {}, metadata: { coinsPerUSD: 1000, payout },
    };
    Transaction.findOneAndUpdate = () => ({ populate: async () => tx });
    await sendPayout('tx9', { productId: 'P', client });
  }
  assert.deepEqual(orders.map((o) => o.externalId), ['tx9-r2', 'tx9-r2']);
  assert.equal(orders[0].delivery, 'LINK');
});

test('the order is made with the chosen amount and currency', async () => {
  const tx = {
    _id: 'tx9', method: 'giftcard', amount: -12500, status: 'pending', payoutDestination: 'gift@test.local',
    userId: { email: 'account@test.local' }, async save() {},
    metadata: { coinsPerUSD: 1000, tremendous: { value: 10, currency: 'EUR' } },
  };
  Transaction.findOneAndUpdate = () => ({ populate: async () => tx });
  let order;
  await sendPayout('tx9', { productId: 'GIFT_DE', client: { createOrder: async (o) => { order = o; return { order: { id: 'o', status: 'EXECUTED' } }; } } });
  assert.deepEqual([order.value, order.currency, order.recipient.email], [10, 'EUR', 'gift@test.local']);
  assert.equal(tx.status, 'completed');
});
