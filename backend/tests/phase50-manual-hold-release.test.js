// Admin releases ONE held reward early (Admin -> Users -> Activity).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

process.env.NODE_ENV = 'test';
const { buildReleaseClaimQuery, releaseEarningHoldTransaction } = require('../utils/earningHoldJob');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

const getPath = (target, key) => key.split('.').reduce((value, part) => value?.[part], target);
const setPath = (target, key, value) => {
  const parts = key.split('.');
  let cursor = target;
  while (parts.length > 1) { const part = parts.shift(); cursor[part] = cursor[part] || {}; cursor = cursor[part]; }
  cursor[parts[0]] = value;
};
const matches = (doc, query = {}) => Object.entries(query).every(([key, expected]) => {
  if (key === '$or') return expected.some((branch) => matches(doc, branch));
  const actual = getPath(doc, key);
  if (expected && typeof expected === 'object' && !Array.isArray(expected) && !(expected instanceof Date)) {
    if (expected.$in) return expected.$in.includes(actual);
    if (Object.prototype.hasOwnProperty.call(expected, '$ne')) return actual !== expected.$ne;
    if (Object.prototype.hasOwnProperty.call(expected, '$exists')) return (actual !== undefined) === expected.$exists;
    if (Object.prototype.hasOwnProperty.call(expected, '$lte')) return new Date(actual).getTime() <= new Date(expected.$lte).getTime();
  }
  return String(actual ?? '') === String(expected ?? '');
});
const applyUpdate = (doc, update = {}) => {
  if (!doc) return doc;
  for (const [k, v] of Object.entries(update.$set || {})) setPath(doc, k, v);
  for (const [k, v] of Object.entries(update.$inc || {})) setPath(doc, k, (getPath(doc, k) || 0) + v);
  for (const [k, v] of Object.entries(update.$addToSet || {})) {
    const cur = getPath(doc, k) || [];
    if (!cur.some((i) => String(i) === String(v))) cur.push(v);
    setPath(doc, k, cur);
  }
  return doc;
};
const makeModels = (state) => ({
  Transaction: {
    async findOneAndUpdate(query, update) { return applyUpdate(state.txs.find((t) => matches(t, query)), update) || null; },
  },
  User: {
    async findOneAndUpdate(query, update) { return applyUpdate(state.users.find((u) => matches(u, query)), update) || null; },
    async findById(id) { return state.users.find((u) => String(u._id) === String(id)) || null; },
  },
});

const future = new Date(Date.now() + 20 * 24 * 3600 * 1000);
const makeState = (txOverrides = {}) => {
  const user = { _id: 'u1', firebaseUid: 'fb-1', walletBalance: 100, releasedEarningHoldTransactionIds: [] };
  const tx = {
    _id: 't1', userId: 'u1', transactionType: 'offer_reward', amount: 500, status: 'hold',
    holdUntil: future, description: 'Test Offer', metadata: { walletApplied: false }, ...txOverrides,
  };
  return { users: [user], txs: [tx], user, tx };
};
const hooks = { notify: async () => {} };

test('claim query: the holdUntil date is required normally and skipped only with force', () => {
  const now = new Date();
  assert.ok(buildReleaseClaimQuery('t1', now).holdUntil);
  assert.equal('holdUntil' in buildReleaseClaimQuery('t1', now, { force: true }), false);
  const forced = buildReleaseClaimQuery('t1', now, { force: true });
  assert.equal(forced.status, 'hold');
  assert.deepEqual(forced['metadata.walletApplied'], { $ne: true });
  assert.deepEqual(forced['metadata.reversalApplied'], { $ne: true });
});

test('without force a hold that is not due yet stays on hold', async () => {
  const state = makeState();
  const out = await releaseEarningHoldTransaction({ tx: state.tx, models: makeModels(state), hooks });
  assert.equal(out.released, false);
  assert.equal(state.tx.status, 'hold');
  assert.equal(state.user.walletBalance, 100);
});

test('force releases it once: wallet credited, completed, releasedBy recorded; a second click credits nothing', async () => {
  const state = makeState();
  const first = await releaseEarningHoldTransaction({ tx: state.tx, models: makeModels(state), hooks, force: true, releasedBy: 'admin:a1' });
  assert.equal(first.released, true);
  assert.equal(state.user.walletBalance, 600);
  assert.equal(state.tx.status, 'completed');
  assert.equal(state.tx.balanceAfter, 600);
  assert.equal(state.tx.metadata.walletApplied, true);
  assert.equal(state.tx.metadata.releasedBy, 'admin:a1');
  assert.ok(state.tx.metadata.releasedAt);

  const second = await releaseEarningHoldTransaction({ tx: state.tx, models: makeModels(state), hooks, force: true, releasedBy: 'admin:a1' });
  assert.equal(second.released, false);
  assert.equal(state.user.walletBalance, 600, 'no double credit');
});

test('force never releases a reversed or already released reward', async () => {
  const reversed = makeState({ status: 'reversed', metadata: { walletApplied: false, reversalApplied: true } });
  assert.equal((await releaseEarningHoldTransaction({ tx: reversed.tx, models: makeModels(reversed), hooks, force: true })).released, false);
  assert.equal(reversed.user.walletBalance, 100);

  const done = makeState({ status: 'completed', metadata: { walletApplied: true } });
  assert.equal((await releaseEarningHoldTransaction({ tx: done.tx, models: makeModels(done), hooks, force: true })).released, false);
  assert.equal(done.user.walletBalance, 100);
});

test('the admin route is permission protected, validates the transaction, pushes the wallet and writes an audit log', () => {
  const admin = read('routes/admin.js');
  const start = admin.indexOf("router.post('/transactions/:id/release-hold'");
  assert.ok(start > 0);
  const block = admin.slice(start, admin.indexOf('\nrouter.', start + 10));
  assert.match(block, /requirePermission\('manage_withdrawals'\)/);
  assert.match(block, /mongoose\.Types\.ObjectId\.isValid/);
  assert.match(block, /tx\.status !== 'hold'/);
  assert.match(block, /releaseEarningHoldTransaction\(\{[\s\S]*force: true[\s\S]*releasedBy: `admin:\$\{req\.dbUser\._id\}`/);
  assert.match(block, /emitWalletUpdate\(result\.user\.firebaseUid, result\.user\.walletBalance\)/);
  assert.match(block, /createLog\(req\.dbUser\._id, 'MANUAL_HOLD_RELEASE_TX'/);
});
