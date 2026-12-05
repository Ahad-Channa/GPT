// Cash Spin statistics for the admin panel. Read-only: nothing is saved.
const SpinAccount = require('../../models/SpinAccount');
const SpinPlay = require('../../models/SpinPlay');
const Transaction = require('../../models/Transaction');
const { SPIN_REWARDS } = require('../../utils/cashSpin');
const { REAL_OFFER_EARNING_TYPES } = require('../../utils/earningTypes');
const { emptyState, summarizeSpinState, syncSpinState } = require('./spinLedger');

const DAY_MS = 24 * 60 * 60 * 1000;
const PRESET_DAYS = { '1d': 1, '7d': 7, '30d': 30 };

// '1d' | '7d' | '30d' (the last N x 24 hours) or 'custom' with ISO from / to.
const parseStatsRange = ({ range = '7d', from, to } = {}, now = new Date()) => {
  if (Object.hasOwn(PRESET_DAYS, range)) {
    return { from: new Date(now.getTime() - PRESET_DAYS[range] * DAY_MS), to: now };
  }
  if (range !== 'custom') return { error: 'range must be 1d, 7d, 30d or custom' };
  const start = new Date(typeof from === 'string' ? from : Number.NaN);
  const end = new Date(typeof to === 'string' ? to : Number.NaN);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return { error: 'Choose a start and an end date' };
  if (start > end) return { error: 'The start date must not be after the end date' };
  return { from: start, to: end };
};

// `groups` = [{ _id: rewardCoins, count }] of the spins played.
const summarizePlays = (groups) => {
  const counts = new Map(groups.map((group) => [group._id, group.count]));
  const spinsUsed = groups.reduce((sum, group) => sum + group.count, 0);
  const rewards = SPIN_REWARDS.map((coins) => {
    const count = counts.get(coins) || 0;
    return { coins, count, totalCoins: coins * count, share: spinsUsed ? (count / spinsUsed) * 100 : 0 };
  });
  return {
    spinsUsed,
    wonCoins: groups.reduce((sum, group) => sum + group._id * group.count, 0),
    rewards,
  };
};

// Spins that can be used right now. The ledger is only saved when a user opens
// the page, so every user with earnings is brought up to date in memory.
const summarizeOpenSpins = (accounts, earnings, now = new Date()) => {
  const rowsByUser = new Map();
  for (const row of earnings) {
    const key = String(row.userId);
    if (!rowsByUser.has(key)) rowsByUser.set(key, []);
    rowsByUser.get(key).push(row);
  }
  const accountByUser = new Map(accounts.map((account) => [String(account.userId), account]));
  const totals = { openSpins: 0, usersWithSpins: 0, minusSpins: 0, usersInMinus: 0 };
  for (const key of new Set([...accountByUser.keys(), ...rowsByUser.keys()])) {
    const stored = accountByUser.get(key) || emptyState();
    const { state } = syncSpinState(stored, rowsByUser.get(key) || [], now);
    const { spins } = summarizeSpinState(state, now);
    if (spins > 0) {
      totals.openSpins += spins;
      totals.usersWithSpins += 1;
    } else if (spins < 0) {
      totals.minusSpins += -spins;
      totals.usersInMinus += 1;
    }
  }
  return totals;
};

const getSpinStats = async ({ from, to, startAt, now = new Date(), overrides = {} } = {}) => {
  const db = { SpinAccount, SpinPlay, Transaction, ...overrides };
  const inRange = { createdAt: { $gte: from, $lte: to } };
  const byReward = { $group: { _id: '$rewardCoins', count: { $sum: 1 } } };
  const [plays, allPlays, payouts, accounts, earnings] = await Promise.all([
    db.SpinPlay.aggregate([{ $match: inRange }, byReward]),
    db.SpinPlay.aggregate([byReward]),
    db.Transaction.aggregate([
      { $match: { transactionType: 'spin_reward', ...inRange } },
      { $group: { _id: '$status', coins: { $sum: '$amount' } } },
    ]),
    db.SpinAccount.find({}).lean(),
    startAt
      ? db.Transaction.find({ transactionType: { $in: [...REAL_OFFER_EARNING_TYPES] }, createdAt: { $gte: startAt } })
        .select('userId amount status createdAt').lean()
      : [],
  ]);
  const allTime = summarizePlays(allPlays);
  const coinsWithStatus = (status) => payouts.find((group) => group._id === status)?.coins || 0;
  return {
    from,
    to,
    ...summarizePlays(plays),
    allTime: { spinsUsed: allTime.spinsUsed, wonCoins: allTime.wonCoins },
    paidCoins: coinsWithStatus('completed'),
    holdCoins: coinsWithStatus('hold'),
    current: summarizeOpenSpins(accounts, earnings, now),
  };
};

module.exports = { getSpinStats, parseStatsRange, summarizeOpenSpins, summarizePlays };
