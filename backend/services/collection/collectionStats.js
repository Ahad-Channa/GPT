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
  };
};

module.exports = { getCollectionStats, summarizeDraws, summarizeOpenPacks };
