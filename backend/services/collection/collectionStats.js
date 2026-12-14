// Pack opening + album statistics for the admin panel. Read-only: nothing is saved.
const CollectionAccount = require('../../models/CollectionAccount');
const PackOpen = require('../../models/PackOpen');
const Transaction = require('../../models/Transaction');
const { RARITIES, TOTAL_CARDS } = require('../../utils/collection');
const { REAL_OFFER_EARNING_TYPES } = require('../../utils/earningTypes');
const { emptyState, summarizeSpinState } = require('../spin/spinLedger');
const { syncPacks } = require('./collectionService');

// `groups` = [{ _id: rarity, count }] of the cards drawn.
const summarizeDraws = (groups) => {
  const counts = new Map(groups.map((group) => [group._id, group.count]));
  const cardsDrawn = groups.reduce((sum, group) => sum + group.count, 0);
  return {
    cardsDrawn,
    rarities: RARITIES.map((rarity) => {
      const count = counts.get(rarity) || 0;
      return { rarity, count, share: cardsDrawn ? (count / cardsDrawn) * 100 : 0 };
    }),
  };
};

// Packs that can be opened right now. The ledger is only saved when a user
// opens the page, so every user with earnings is brought up to date in memory.
const summarizeOpenPacks = (accounts, earnings, now = new Date()) => {
  const rowsByUser = new Map();
  for (const row of earnings) {
    const key = String(row.userId);
    if (!rowsByUser.has(key)) rowsByUser.set(key, []);
    rowsByUser.get(key).push(row);
  }
  const accountByUser = new Map(accounts.map((account) => [String(account.userId), account]));
  const totals = { openPacks: 0, usersWithPacks: 0, minusPacks: 0, usersInMinus: 0 };
  for (const key of new Set([...accountByUser.keys(), ...rowsByUser.keys()])) {
    const stored = accountByUser.get(key) || emptyState();
    // A full album gets no more packs.
    if (new Set((stored.cards || []).map((card) => card.cardId)).size === TOTAL_CARDS) continue;
    const { state } = syncPacks(stored, rowsByUser.get(key) || [], now);
    const { spins: packs } = summarizeSpinState(state, now);
    if (packs > 0) {
      totals.openPacks += packs;
      totals.usersWithPacks += 1;
    } else if (packs < 0) {
      totals.minusPacks += -packs;
      totals.usersInMinus += 1;
    }
  }
  return totals;
};

// How close the users are to a full album. Each group = users missing that many cards.
const MISSING_GROUPS = [[1, 5], [6, 10], [11, 20], [21, 50], [51, TOTAL_CARDS]];
const summarizeAlbums = (accounts) => {
  let claimed = 0;
  let fullNotClaimed = 0;
  const groups = MISSING_GROUPS.map(([min, max]) => ({ min, max, users: 0 }));
  for (const account of accounts) {
    const missing = TOTAL_CARDS - new Set((account.cards || []).map((card) => card.cardId)).size;
    if (missing === 0) {
      if (account.albumCompletedAt) claimed += 1;
      else fullNotClaimed += 1;
      continue;
    }
    const group = groups.find((entry) => missing >= entry.min && missing <= entry.max);
    if (group && missing < TOTAL_CARDS) group.users += 1;
  }
  return { claimed, fullNotClaimed, missing: groups };
};

// Users who claimed the album prize, newest first (for the admin to check them).
const getAlbumClaims = async ({ overrides = {} } = {}) => {
  const db = { CollectionAccount, Transaction, User: require('../../models/User'), ...overrides };
  const accounts = await db.CollectionAccount.find({ albumCompletedAt: { $ne: null } })
    .sort({ albumCompletedAt: -1 }).limit(500).lean();
  const ids = accounts.map((account) => account.userId);
  const [users, transactions] = await Promise.all([
    db.User.find({ _id: { $in: ids } }).select('displayName email totalEarned').lean(),
    db.Transaction.find({ _id: { $in: accounts.map((a) => a.albumTransactionId).filter(Boolean) } })
      .select('amount status holdUntil').lean(),
  ]);
  const userById = new Map(users.map((user) => [String(user._id), user]));
  const txById = new Map(transactions.map((tx) => [String(tx._id), tx]));
  return accounts.map((account) => {
    const user = userById.get(String(account.userId)) || {};
    const tx = txById.get(String(account.albumTransactionId)) || {};
    return {
      userId: String(account.userId),
      name: user.displayName || '',
      email: user.email || '',
      totalEarnedCoins: user.totalEarned || 0,
      claimedAt: account.albumCompletedAt,
      prizeCoins: tx.amount || 0,
      status: tx.status || '',
      holdUntil: tx.status === 'hold' ? tx.holdUntil || null : null,
    };
  });
};

const getCollectionStats = async ({ from, to, startAt, now = new Date(), overrides = {} } = {}) => {
  const db = { CollectionAccount, PackOpen, Transaction, ...overrides };
  const inRange = { createdAt: { $gte: from, $lte: to } };
  const byRarity = [{ $unwind: '$cards' }, { $group: { _id: '$cards.rarity', count: { $sum: 1 } } }];
  const [opened, drawn, allOpened, completed, prizes, accounts, earnings] = await Promise.all([
    db.PackOpen.countDocuments(inRange),
    db.PackOpen.aggregate([{ $match: inRange }, ...byRarity]),
    db.PackOpen.countDocuments({}),
    db.CollectionAccount.countDocuments({ albumCompletedAt: { $ne: null } }),
    db.Transaction.aggregate([
      { $match: { transactionType: 'collection_reward', ...inRange } },
      { $group: { _id: '$status', coins: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    db.CollectionAccount.find({}).lean(),
    startAt
      ? db.Transaction.find({ transactionType: { $in: [...REAL_OFFER_EARNING_TYPES] }, createdAt: { $gte: startAt } })
        .select('userId amount status createdAt').lean()
      : [],
  ]);
  const prize = (status) => prizes.find((group) => group._id === status) || { coins: 0, count: 0 };
  return {
    from,
    to,
    packsOpened: opened,
    ...summarizeDraws(drawn),
    allTime: { packsOpened: allOpened, albumsCompleted: completed },
    totalCards: TOTAL_CARDS,
    prizesPaidCoins: prize('completed').coins,
    prizesHoldCoins: prize('hold').coins,
    prizesInRange: prize('completed').count + prize('hold').count,
    current: summarizeOpenPacks(accounts, earnings, now),
    albums: summarizeAlbums(accounts),
  };
};

module.exports = { getAlbumClaims, getCollectionStats, summarizeAlbums, summarizeDraws, summarizeOpenPacks };
