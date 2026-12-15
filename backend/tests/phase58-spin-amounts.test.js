const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { playSpin } = require('../services/spin/spinService');
const { SPIN_REWARDS } = require('../utils/cashSpin');
const { compareSpins } = require('../scripts/check-spin-amounts');

// The real service with a database in memory.
const makeDb = () => {
  const db = { wallet: 0, plays: [], transactions: [] };
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  db.models = {
    SpinAccount: {
      findOne: async () => ({ counted: [], lots: [{ txId: 'welcome:1', expiresAt }], debt: 0, version: 0 }),
      updateOne: async () => ({ modifiedCount: 1 }),
    },
    Transaction: { create: async (doc) => { const row = { _id: `t${db.transactions.length}`, ...doc }; db.transactions.push(row); return row; } },
    SpinPlay: { create: async (doc) => { const row = { _id: `p${db.plays.length}`, ...doc }; db.plays.push(row); return row; } },
    User: { findByIdAndUpdate: async (id, update) => { db.wallet += update.$inc.walletBalance; return { _id: id, walletBalance: db.wallet }; } },
  };
  return db;
};
const spin = (db, weights, settings, randomInt) => playSpin({
  userId: 'u1', config: { startAt: null, weights }, settings, overrides: db.models, randomInt,
  atomicOptions: { runInTransaction: (operation) => operation({ session: null }) },
});

test('every reward: the answer, the history, the audit record and the wallet have the same amount', async () => {
  for (const [index, reward] of SPIN_REWARDS.entries()) {
    const only = SPIN_REWARDS.map((_, i) => (i === index ? 100 : 0));
    for (const settings of [{}, { earningHoldConfig: { enabled: true, threshold: 5000, holdDays: 7 } }]) {
      const db = makeDb();
      for (let i = 0; i < 200; i += 1) {
        const before = db.wallet;
        const result = await spin(db, only, settings, crypto.randomInt);
        assert.equal(result.rewardCoins, reward);
        assert.equal(result.transaction.amount, reward);
        assert.equal(db.plays.at(-1).rewardCoins, reward);
        assert.equal(db.wallet - before, result.hold.status === 'hold' ? 0 : reward);
        assert.equal(result.user.walletBalance, db.wallet);
      }
      assert.deepEqual(compareSpins(db.plays, db.transactions), []);
    }
  }
});

test('the check script finds a wrong, missing, double and extra history entry', () => {
  const play = (id, coins, transactionId) => ({ _id: id, userId: 'u', rewardCoins: coins, transactionId });
  const tx = (id, amount) => ({ _id: id, userId: 'u', amount });
  assert.deepEqual(compareSpins([play('a', 100, '1')], [tx('1', 100)]), []);
  const problems = compareSpins(
    [play('a', 100, '1'), play('b', 10, '2'), play('c', 100, '1')],
    [tx('1', 100), tx('3', 50), tx('4', 10000)]
  );
  assert.equal(problems.length, 4);
  assert.match(compareSpins([play('a', 100, '1')], [tx('1', 10000)])[0], /drawn 100, booked 10000/);
});
