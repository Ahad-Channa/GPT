const test = require('node:test');
const assert = require('node:assert/strict');

const {
  DEFAULT_SPIN_WEIGHTS, SPIN_REWARDS, averageSpinCoins, pickSpinReward, resolveSpinConfig, validateSpinWeights,
} = require('../utils/cashSpin');
const { consumeSpin, emptyState, summarizeSpinState, syncSpinState } = require('../services/spin/spinLedger');
const { isPublicFeedTransaction } = require('../utils/earningFeed');
const { EARNING_HOLD_RELEASE_TYPES, REAL_OFFER_EARNING_TYPES } = require('../utils/earningTypes');

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-10T12:00:00Z');
const tx = (id, amount, status = 'completed', daysAgo = 0) => ({
  _id: id, amount, status, createdAt: new Date(NOW.getTime() - daysAgo * DAY),
});
const sync = (state, rows, now = NOW) => syncSpinState(state, rows, now).state;
const spins = (state, now = NOW) => summarizeSpinState(state, now).spins;

test('default probabilities are valid and average about $0.15', () => {
  assert.equal(validateSpinWeights([...DEFAULT_SPIN_WEIGHTS]), null);
  assert.equal(Math.round(averageSpinCoins(DEFAULT_SPIN_WEIGHTS)), 151);
});

test('probabilities must be 13 numbers adding up to 100', () => {
  assert.match(validateSpinWeights([100]), /Exactly 13/);
  assert.match(validateSpinWeights(DEFAULT_SPIN_WEIGHTS.map((w, i) => (i ? w : w + 1))), /add up to exactly 100/);
  assert.match(validateSpinWeights(DEFAULT_SPIN_WEIGHTS.map((w, i) => (i ? w : -1))), /between 0 and 100/);
  assert.match(validateSpinWeights(DEFAULT_SPIN_WEIGHTS.map((w, i) => (i ? w : '32'))), /between 0 and 100/);
  assert.match(validateSpinWeights(DEFAULT_SPIN_WEIGHTS.map((w, i) => (i ? w : 31.999))), /two decimal/);
});

test('every roll maps to a reward with exactly its probability', () => {
  const hits = new Map();
  for (let roll = 0; roll < 10000; roll += 1) {
    const reward = pickSpinReward(DEFAULT_SPIN_WEIGHTS, roll);
    hits.set(reward, (hits.get(reward) || 0) + 1);
  }
  SPIN_REWARDS.forEach((reward, i) => assert.equal(hits.get(reward), Math.round(DEFAULT_SPIN_WEIGHTS[i] * 100)));
});

test('the spin is off unless an admin enabled it', () => {
  assert.equal(resolveSpinConfig({}).enabled, false);
  assert.equal(resolveSpinConfig({ cashSpin: { enabled: true, weights: [1] } }).weights.length, 13);
});

test('earnings add up across offers: $2 + $3 give one spin, held earnings count', () => {
  let state = sync(emptyState(), [tx('a', 2000)]);
  assert.equal(spins(state), 0);
  state = sync(state, [tx('a', 2000), tx('b', 3000, 'hold')]);
  assert.equal(spins(state), 1);
  assert.equal(summarizeSpinState(state, NOW).progressCoins, 0);
});

test('syncing again does not count an earning twice', () => {
  const rows = [tx('a', 12000)];
  const once = sync(emptyState(), rows);
  const twice = syncSpinState(once, rows, NOW);
  assert.equal(twice.changed, false);
  assert.equal(spins(twice.state), 2);
});

test('chargeback of an unused spin removes it', () => {
  const state = sync(sync(emptyState(), [tx('a', 5000)]), [tx('a', 5000, 'reversed')]);
  assert.equal(spins(state), 0);
});

test('chargeback after the spin was used goes negative until earned back', () => {
  let state = consumeSpin(sync(emptyState(), [tx('a', 10000)]), NOW);
  state = consumeSpin(state, NOW);
  state = sync(state, [tx('a', 10000, 'reversed')]);
  assert.equal(spins(state), -2);
  assert.equal(consumeSpin(state, NOW), null);

  const rows = [tx('a', 10000, 'reversed'), tx('b', 10000)];
  state = sync(state, rows);
  assert.equal(spins(state), 0);
  state = sync(state, [...rows, tx('c', 5000)]);
  assert.equal(spins(state), 1);
});

test('spins expire after 30 days and the next expiry is reported', () => {
  const state = sync(emptyState(), [tx('old', 5000, 'completed', 31), tx('new', 5000, 'completed', 10)]);
  const summary = summarizeSpinState(state, NOW);
  assert.equal(summary.spins, 1);
  assert.equal(summary.nextExpiry.toISOString(), new Date(NOW.getTime() + 20 * DAY).toISOString());
});

test('chargeback of an earning whose spin expired unused costs nothing', () => {
  let state = sync(emptyState(), [tx('old', 5000, 'completed', 31)]);
  state = sync(state, [tx('old', 5000, 'reversed', 31)]);
  assert.equal(spins(state), 0);
  assert.equal(state.debt, 0);
});

test('the spin that expires first is used first', () => {
  const state = sync(emptyState(), [tx('first', 5000, 'completed', 20), tx('second', 5000)]);
  const left = consumeSpin(state, NOW);
  assert.deepEqual(left.lots.map((lot) => lot.txId), ['second']);
});

test('Live Feed shows spin wins only from $1', () => {
  const win = (amount) => ({ transactionType: 'spin_reward', status: 'completed', amount });
  assert.equal(isPublicFeedTransaction(win(750)), false);
  assert.equal(isPublicFeedTransaction(win(1000)), true);
  assert.equal(isPublicFeedTransaction({ ...win(5000), status: 'hold' }), true);
});

test('spin wins can be held and released but are not offer earnings', () => {
  assert.ok(EARNING_HOLD_RELEASE_TYPES.includes('spin_reward'));
  assert.equal(REAL_OFFER_EARNING_TYPES.includes('spin_reward'), false);
});

const { parseStatsRange, summarizeOpenSpins, summarizePlays } = require('../services/spin/spinStats');

test('statistics ranges: last 1/7/30 days or custom dates', () => {
  assert.equal(parseStatsRange({ range: '1d' }, NOW).from.getTime(), NOW.getTime() - DAY);
  assert.equal(parseStatsRange({ range: '30d' }, NOW).from.getTime(), NOW.getTime() - 30 * DAY);
  const custom = parseStatsRange({ range: 'custom', from: '2026-12-01T00:00:00Z', to: '2026-12-02T23:59:59Z' }, NOW);
  assert.equal(custom.to.toISOString(), '2026-12-02T23:59:59.000Z');
  assert.ok(parseStatsRange({ range: 'custom' }, NOW).error);
  assert.ok(parseStatsRange({ range: 'custom', from: '2026-12-03', to: '2026-12-01' }, NOW).error);
  assert.ok(parseStatsRange({ range: '999d' }, NOW).error);
  assert.ok(parseStatsRange({ range: 'toString' }, NOW).error);
});

test('statistics count spins, winnings and how often each amount came up', () => {
  const result = summarizePlays([{ _id: 10, count: 3 }, { _id: 5000, count: 1 }]);
  assert.equal(result.spinsUsed, 4);
  assert.equal(result.wonCoins, 5030);
  assert.equal(result.rewards.length, 13);
  assert.deepEqual(result.rewards[0], { coins: 10, count: 3, totalCoins: 30, share: 75 });
  assert.equal(result.rewards[1].count, 0);
  assert.equal(summarizePlays([]).rewards[0].share, 0);
});

test('open spins include users who never opened the page, and minus balances', () => {
  const row = (userId, id, amount, status) => ({ userId, ...tx(id, amount, status) });
  // u1 never opened the page: 2 spins. u2 used the only spin, then a chargeback.
  const used = { userId: 'u2', counted: [{ txId: 'b', amount: 5000 }], lots: [], debt: 0 };
  assert.deepEqual(
    summarizeOpenSpins([used], [row('u1', 'a', 10000), row('u2', 'b', 5000, 'reversed')], NOW),
    { openSpins: 2, usersWithSpins: 1, minusSpins: 1, usersInMinus: 1 }
  );
});

const fs = require('node:fs');
const path = require('node:path');
const User = require('../models/User');
const { requirePermission } = require('../middlewares/adminMiddleware');

const source = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

// Runs the Cash Spin permission check for one staff member.
const access = async (t, dbUser, email = 'staff@example.com') => {
  t.mock.method(User, 'findOne', async () => dbUser);
  let status = 200;
  const res = { status(code) { status = code; return this; }, json() { return this; } };
  await requirePermission('manage_cash_spin')({ user: { uid: 'x', email } }, res, () => {});
  t.mock.restoreAll();
  return status;
};

test('only the primary admin or staff with the Cash Spin permission get in', async (t) => {
  const previous = process.env.PRIMARY_ADMIN_EMAIL;
  process.env.PRIMARY_ADMIN_EMAIL = 'owner@example.com';
  t.after(() => { process.env.PRIMARY_ADMIN_EMAIL = previous; });
  assert.equal(await access(t, { role: 'user', adminPermissions: [] }, 'owner@example.com'), 200);
  assert.equal(await access(t, { role: 'admin', adminPermissions: ['manage_cash_spin'] }), 200);
  const others = ['manage_users', 'manage_withdrawals', 'manage_offerwalls', 'manage_admins'];
  assert.equal(await access(t, { role: 'admin', adminPermissions: others }), 403);
  assert.equal(await access(t, { role: 'support_agent', adminPermissions: ['manage_cash_spin'] }), 403);
  assert.equal(await access(t, { role: 'user', adminPermissions: ['manage_cash_spin'] }), 403);
  // The permission can be stored on a user.
  const errors = new User({ adminPermissions: ['manage_cash_spin', 'nonsense'] }).validateSync().errors;
  assert.equal(errors['adminPermissions.0'], undefined);
  assert.ok(errors['adminPermissions.1']);
});

test('the odds leave the server only through the Cash Spin admin routes', () => {
  const admin = source('routes/admin.js');
  for (const route of ["get('/cash-spin'", "get('/cash-spin/stats'", "put('/cash-spin'"]) {
    assert.ok(admin.includes(`router.${route}, requirePermission('manage_cash_spin')`), route);
  }
  assert.equal((admin.match(/withoutCashSpin\(settings\)/g) || []).length, 2);
  assert.doesNotMatch(source('routes/books.js'), /'\/debug'/);
});
