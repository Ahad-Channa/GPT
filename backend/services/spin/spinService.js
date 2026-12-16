const crypto = require('crypto');
const SpinAccount = require('../../models/SpinAccount');
const SpinPlay = require('../../models/SpinPlay');
const Transaction = require('../../models/Transaction');
const User = require('../../models/User');
const { runAtomic, withSession, createOne } = require('../rewards/atomicRunner');
const { REAL_OFFER_EARNING_TYPES, getEarningHoldDecision } = require('../../utils/earningTypes');
const { WEIGHT_TOTAL, pickSpinReward } = require('../../utils/cashSpin');
const { consumeSpin, emptyState, summarizeSpinState, syncSpinState } = require('./spinLedger');

class SpinError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const busy = () => new SpinError(409, 'busy', 'Please try again.');

const models = (overrides = {}) => ({
  SpinAccount, SpinPlay, Transaction, User, ...overrides,
});

// Reads the account and brings it up to date with the user's offer earnings.
// Nothing is saved here.
const loadSynced = async ({ db, userId, startAt, now, session }) => {
  const readAccount = () => withSession(db.SpinAccount.findOne({ userId }), session);
  const readRows = () => (startAt
    ? withSession(db.Transaction.find({
      userId,
      transactionType: { $in: REAL_OFFER_EARNING_TYPES },
      createdAt: { $gte: startAt },
    }).select('amount status createdAt'), session)
    : []);
  // Outside a transaction both reads run at once; a session takes one query at a time.
  const [account, rows] = session
    ? [await readAccount(), await readRows()]
    : await Promise.all([readAccount(), readRows()]);
  const stored = account
    ? { counted: account.counted, lots: account.lots, debt: account.debt }
    : emptyState();
  return { account, ...syncSpinState(stored, rows, now) };
};

// Saves only if nobody else changed the account since it was read.
const saveState = async ({ db, userId, account, state, session }) => {
  const fields = { counted: state.counted, lots: state.lots, debt: state.debt };
  if (!account) {
    try {
      await createOne(db.SpinAccount, { userId, ...fields }, session);
    } catch (error) {
      if (error?.code === 11000) throw busy();
      throw error;
    }
    return;
  }
  const result = await db.SpinAccount.updateOne(
    { userId, version: account.version },
    { $set: fields, $inc: { version: 1 } },
    session ? { session } : {}
  );
  if (!result.modifiedCount) throw busy();
};

const getSpinStatus = async ({ userId, startAt, now = new Date(), overrides } = {}) => {
  const db = models(overrides);
  const { account, state, changed } = await loadSynced({ db, userId, startAt, now });
  if (changed) {
    try {
      await saveState({ db, userId, account, state });
    } catch (error) {
      // A parallel request saved first; the numbers shown are still current.
      if (error.code !== 'busy') throw error;
    }
  }
  return summarizeSpinState(state, now);
};

// Uses one spin: the server picks the reward and books it. The account is
// written first, so two parallel requests can never use the same spin.
const playSpin = async ({
  userId, config, settings, now = new Date(), overrides,
  randomInt = crypto.randomInt, atomicOptions,
} = {}) => {
  const db = models(overrides);
  return runAtomic(async ({ session }) => {
    const { account, state } = await loadSynced({ db, userId, startAt: config.startAt, now, session });
    const next = consumeSpin(state, now);
    if (!next) throw new SpinError(400, 'no_spins', 'No spins available.');
    await saveState({ db, userId, account, state: next, session });

    const rewardCoins = pickSpinReward(config.weights, randomInt(WEIGHT_TOTAL));
    const hold = getEarningHoldDecision(settings, rewardCoins, now);
    const user = await db.User.findByIdAndUpdate(
      userId,
      // totalEarned is intentionally not touched: a spin win is a bonus.
      { $inc: { walletBalance: hold.walletCredit } },
      { returnDocument: 'after', ...(session && { session }) }
    );
    if (!user) throw new SpinError(404, 'user_not_found', 'User not found');

    const transaction = await createOne(db.Transaction, {
      userId,
      transactionType: 'spin_reward',
      sourceType: 'spin',
      amount: rewardCoins,
      balanceAfter: user.walletBalance,
      description: 'Cash Spin',
      status: hold.status,
      holdUntil: hold.holdUntil,
      ...(hold.status === 'hold' && { metadata: { walletApplied: false } }),
    }, session);

    await createOne(db.SpinPlay, {
      userId, rewardCoins, transactionId: transaction._id, weights: config.weights,
    }, session);

    return { rewardCoins, hold, user, transaction, summary: summarizeSpinState(next, now) };
  }, atomicOptions);
};

module.exports = { SpinError, getSpinStatus, playSpin };
