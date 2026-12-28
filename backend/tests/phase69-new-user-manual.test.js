const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { newUserRule, isEstablishedUser } = require('../services/payouts/newUserRule');
const { createCryptoWithdrawal } = require('../services/payouts/cryptoCoins');
const { createTremendousWithdrawal } = require('../services/payouts/withdrawal');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const done = (usd, extra = {}) => ({ amount: -usd * 1000, metadata: { coinsPerUSD: 1000 }, ...extra });
const txs = (rows) => ({ find: () => ({ select: () => ({ lean: async () => rows }) }) });
const withRule = (rule) => ({ coinsPerUSD: 1000, newUserManual: rule });

test('rule defaults: 10 payouts, no dollar rule; bad numbers fall back; 0 and 0 = off', () => {
  assert.deepEqual(newUserRule({}), { manualPayouts: 10, manualUSD: 0 });
  assert.deepEqual(newUserRule(withRule({ manualPayouts: 'x', manualUSD: -4 })), { manualPayouts: 10, manualUSD: 0 });
  assert.deepEqual(newUserRule(withRule({ manualPayouts: 3.9, manualUSD: 100 })), { manualPayouts: 3, manualUSD: 100 });
});

test('a new user is not established until the number of completed payouts is reached', async () => {
  const nine = Array.from({ length: 9 }, () => done(1));
  assert.equal(await isEstablishedUser('u1', withRule({ manualPayouts: 10, manualUSD: 0 }), { Transaction: txs(nine) }), false);
  assert.equal(await isEstablishedUser('u1', withRule({ manualPayouts: 10, manualUSD: 0 }), { Transaction: txs([...nine, done(1)]) }), true);
});

test('or the dollar amount, whichever comes first; the amount comes from the row, any method', async () => {
  const rule = withRule({ manualPayouts: 10, manualUSD: 100 });
  assert.equal(await isEstablishedUser('u1', rule, { Transaction: txs([done(60), done(39)]) }), false);
  assert.equal(await isEstablishedUser('u1', rule, { Transaction: txs([done(60), done(40)]) }), true);
  const own = [{ amount: -1, metadata: { tremendous: { usd: 70 } } }, { amount: -1, metadata: { crypto: { usd: 30 } } }];
  assert.equal(await isEstablishedUser('u1', rule, { Transaction: txs(own) }), true);
  // only the dollar rule on
  assert.equal(await isEstablishedUser('u1', withRule({ manualPayouts: 0, manualUSD: 100 }), { Transaction: txs(Array.from({ length: 50 }, () => done(1))) }), false);
});

test('both 0 = no rule, and no database look-up is made', async () => {
  const boom = { find() { throw new Error('must not be called'); } };
  assert.equal(await isEstablishedUser('u1', withRule({ manualPayouts: 0, manualUSD: 0 }), { Transaction: boom }), true);
});

test('only completed withdrawals of that user are asked for', async () => {
  let filter;
  await isEstablishedUser('u7', withRule({ manualPayouts: 10, manualUSD: 0 }), { Transaction: { find: (f) => { filter = f; return { select: () => ({ lean: async () => [] }) }; } } });
  assert.deepEqual(filter, { userId: 'u7', transactionType: 'withdrawal', status: 'completed' });
});

// ---- wired into both automatic paths ----
const session = { async withTransaction(fn) { await fn(); }, async endSession() {} };
const User = { async findOneAndUpdate(filter, update) { return { _id: filter._id, walletBalance: 100000 + update.$inc.walletBalance }; } };
const ADDRESS = 'LbTjMGN7gELw4KbeyQf6cTCq859hD18guE';
const fakeNow = { async validateAddress() { return true; } };

async function cryptoRequest(rows) {
  const sent = [];
  const Transaction = { async create(docs) { return docs.map((d, i) => ({ ...d, _id: `n${i}` })); }, ...txs(rows), async updateOne() {} };
  const settings = { coinsPerUSD: 1000, newUserManual: { manualPayouts: 10, manualUSD: 0 }, cryptoPayouts: { enabled: true, autoLimitUSD: 5, autoDailyUSD: 0, coins: [{ id: 'ltc', enabled: true, minUSD: 1, feePercent: 5 }] } };
  const result = await createCryptoWithdrawal({ req: {}, settings, user: { _id: 'u1', walletBalance: 100000, fraudStatus: 'clean' }, body: { coin: 'ltc', amount: 3000, payoutDestination: ADDRESS } },
    { User, Transaction, startSession: async () => session, env: {}, client: fakeNow, sendCryptoPayout: async (id) => { sent.push(id); return { state: 'sent', completed: true }; } });
  return { sent, result };
}

test('crypto: a new user under the limit waits for an admin; an established one is paid at once', async () => {
  const fresh = await cryptoRequest([done(1), done(1)]);
  assert.equal(fresh.sent.length, 0);
  assert.equal(fresh.result.transaction.status, 'pending');
  assert.equal(fresh.result.transaction.metadata.crypto.auto, false);
  const old = await cryptoRequest(Array.from({ length: 10 }, () => done(1)));
  assert.equal(old.sent.length, 1);
  assert.equal(old.result.transaction.metadata.crypto.auto, true);
});

test('tremendous: same rule, same place', () => {
  const src = read('services/payouts/withdrawal.js');
  assert.match(src, /isEstablishedUser\(user\._id, settings/);
  assert.ok(src.indexOf('isEstablishedUser(user._id') < src.indexOf('const session ='), 'checked before the request is saved');
  assert.equal(typeof createTremendousWithdrawal, 'function');
});

test('wiring: model, admin save and the admin screen', () => {
  assert.match(read('models/Settings.js'), /newUserManual: \{[\s\S]*manualPayouts[\s\S]*manualUSD/);
  const admin = read('routes/admin.js');
  assert.match(admin, /settings\.set\('newUserManual'/);
  assert.match(admin, /newUserRule\(settings\)/);
  const screen = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'src', 'pages', 'admin', 'AdminSettings.jsx'), 'utf8');
  assert.match(screen, /newUserManual: \{ manualPayouts: Number\(newUser\.manualPayouts\)/);
  assert.match(screen, /New users: first payouts manual/);
});
