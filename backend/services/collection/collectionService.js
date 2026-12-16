const crypto = require('crypto');
const CollectionAccount = require('../../models/CollectionAccount');
const PackOpen = require('../../models/PackOpen');
const Transaction = require('../../models/Transaction');
const User = require('../../models/User');
const { runAtomic, withSession, createOne } = require('../rewards/atomicRunner');
const { REAL_OFFER_EARNING_TYPES, getEarningHoldDecision } = require('../../utils/earningTypes');
const {
  CARDS_PER_PACK, COINS_PER_PACK, PACK_EXPIRY_DAYS, RARITIES, TOTAL_CARDS, drawCard,
} = require('../../utils/collection');
const {
  FREE_LOT_PREFIX, consumeSpin, emptyState, summarizeSpinState, syncSpinState,
} = require('../spin/spinLedger');

class CollectionError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const busy = () => new CollectionError(409, 'busy', 'Please try again.');
const RARITY_RANK = Object.fromEntries(RARITIES.map((rarity, index) => [rarity, index]));

const models = (overrides = {}) => ({
  CollectionAccount, PackOpen, Transaction, User, ...overrides,
});

// Packs use the same ledger as the Cash Spin, but they never expire.
const syncPacks = (stored, rows, now) => syncSpinState(stored, rows, now, { expiryDays: PACK_EXPIRY_DAYS });

const cardMap = (cards = []) => new Map(cards.map((entry) => [entry.cardId, entry.count]));
const cardList = (map) => [...map.entries()].map(([cardId, count]) => ({ cardId, count }));

// Reads the account and brings its packs up to date with the user's offer
// earnings. Nothing is saved here.
const loadSynced = async ({
  db, userId, userCreatedAt, startAt, welcomePacks = 0, now, session,
}) => {
  const readAccount = () => withSession(db.CollectionAccount.findOne({ userId }), session);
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
  const synced = syncPacks(stored, rows, now);

  // Free packs for new users: once per user, only for users who registered
  // after the feature was first switched on. They do not count as earnings.
  let grant = {};
  if (welcomePacks > 0 && startAt && !account?.welcomeGranted) {
    // The registration date never changes: use it when the caller already read the user.
    const createdAt = userCreatedAt
      || (await withSession(db.User.findById(userId).select('createdAt'), session))?.createdAt;
    if (createdAt && new Date(createdAt) >= new Date(startAt)) {
      const expiresAt = new Date(now.getTime() + PACK_EXPIRY_DAYS * 24 * 60 * 60 * 1000);
      for (let i = 1; i <= welcomePacks; i += 1) synced.state.lots.push({ txId: `${FREE_LOT_PREFIX}${i}`, expiresAt });
      synced.changed = true;
      grant = { welcomeGranted: true };
    }
  }
  return { account, ...synced, grant };
};

// Saves only if nobody else changed the account since it was read.
const saveState = async ({ db, userId, account, state, extra = {}, session }) => {
  const fields = { counted: state.counted, lots: state.lots, debt: state.debt, ...extra };
  if (!account) {
    try {
      await createOne(db.CollectionAccount, { userId, ...fields }, session);
    } catch (error) {
      if (error?.code === 11000) throw busy();
      throw error;
    }
    return;
  }
  const result = await db.CollectionAccount.updateOne(
    { userId, version: account.version },
    { $set: fields, $inc: { version: 1 } },
    session ? { session } : {}
  );
  if (!result.modifiedCount) throw busy();
};

const albumSummary = (account) => {
  const owned = cardMap(account?.cards);
  return {
    cards: cardList(owned),
    uniqueOwned: owned.size,
    totalCards: TOTAL_CARDS,
    // All cards owned (the claim button shows) / prize already claimed.
    albumFull: owned.size === TOTAL_CARDS,
    albumCompleted: Boolean(account?.albumCompletedAt),
  };
};

const getCollectionStatus = async ({
  userId, startAt, welcomePacks = 0, now = new Date(), overrides,
} = {}) => {
  const db = models(overrides);
  const {
    account, state, changed, grant,
  } = await loadSynced({
    db, userId, startAt, welcomePacks, now,
  });
  // With a full album no more packs come: nothing is counted, saved or shown.
  const album = albumSummary(account);
  if (album.albumFull) return { packs: 0, progressCoins: 0, coinsPerPack: COINS_PER_PACK, ...album };
  if (changed) {
    try {
      await saveState({ db, userId, account, state, extra: grant });
    } catch (error) {
      // A parallel request saved first; the numbers shown are still current.
      if (error.code !== 'busy') throw error;
    }
  }
  const { spins: packs, progressCoins, coinsPerSpin } = summarizeSpinState(state, now);
  return { packs, progressCoins, coinsPerPack: coinsPerSpin, ...album };
};

// Opens one pack: the server draws the cards and books them. The account is
// written first, so two parallel requests can never open the same pack.
const openPack = async ({
  userId, userCreatedAt, config, settings, now = new Date(), overrides,
  randomInt = crypto.randomInt, atomicOptions,
} = {}) => {
  const db = models(overrides);
  return runAtomic(async ({ session }) => {
    const t0 = Date.now();
    const { account, state, grant } = await loadSynced({
      db, userId, userCreatedAt, startAt: config.startAt, welcomePacks: config.welcomePacks, now, session,
    });
    const tLoad = Date.now() - t0;
    const owned = cardMap(account?.cards);
    // With a full album there is nothing left to collect: the user claims the prize instead.
    if (owned.size === TOTAL_CARDS) throw new CollectionError(400, 'album_full', 'The album is already complete.');
    const next = consumeSpin(state, now);
    if (!next) throw new CollectionError(400, 'no_packs', 'No packs available.');

    const drawn = [];
    for (let i = 0; i < CARDS_PER_PACK; i += 1) {
      const card = drawCard(config.odds, randomInt);
      drawn.push({ cardId: card.id, rarity: card.rarity, isNew: !owned.has(card.id) });
      owned.set(card.id, (owned.get(card.id) || 0) + 1);
    }
    // The best card is shown last, so the excitement builds.
    drawn.sort((a, b) => RARITY_RANK[a.rarity] - RARITY_RANK[b.rarity]);

    // The prize is NOT paid here: the user claims it with the claim button.
    const completesAlbum = owned.size === TOTAL_CARDS;

    const tSave0 = Date.now();
    await saveState({
      db, userId, account, state: next, session,
      extra: { cards: cardList(owned), ...grant },
    });
    const tSave = Date.now() - tSave0;

    const tCreate0 = Date.now();
    await createOne(db.PackOpen, {
      userId,
      cards: drawn,
      odds: { ...config.odds },
      completedAlbum: completesAlbum,
      prizeTransactionId: null,
    }, session);
    if (Date.now() - t0 > 1000) {
      console.warn('[timing] openPack steps load=%dms save=%dms createPackOpen=%dms', tLoad, tSave, Date.now() - tCreate0);
    }

    const { spins: packs, progressCoins, coinsPerSpin } = summarizeSpinState(next, now);
    return {
      drawn,
      albumFull: completesAlbum,
      packs,
      progressCoins,
      coinsPerPack: coinsPerSpin,
      uniqueOwned: owned.size,
      totalCards: TOTAL_CARDS,
    };
  }, atomicOptions);
};

// The user claims the album prize once, and only with all cards. The server
// checks the cards itself; nothing from the request is trusted.
const claimAlbumPrize = async ({
  userId, config, settings, now = new Date(), overrides, atomicOptions,
} = {}) => {
  const db = models(overrides);
  return runAtomic(async ({ session }) => {
    const { account, state, grant } = await loadSynced({
      db, userId, startAt: config.startAt, welcomePacks: config.welcomePacks, now, session,
    });
    if (cardMap(account?.cards).size !== TOTAL_CARDS) {
      throw new CollectionError(400, 'album_not_full', 'The album is not complete yet.');
    }
    if (account.albumCompletedAt) {
      throw new CollectionError(409, 'already_claimed', 'The album prize was already claimed.');
    }
    // A chargeback left the pack balance negative: opened cards stay, but the
    // prize waits until the balance is back to 0 or more.
    if (summarizeSpinState(state, now).spins < 0) {
      throw new CollectionError(400, 'pack_debt', 'The pack balance is negative because earnings were reversed.');
    }
    const hold = getEarningHoldDecision(settings, config.prizeCoins, now);
    // The account is written first: of two parallel claims only one passes the
    // version check, so the prize can never be paid twice.
    await saveState({ db, userId, account, state, session, extra: { albumCompletedAt: now, ...grant } });
    const user = await db.User.findByIdAndUpdate(
      userId,
      // totalEarned is intentionally not touched: the prize is a bonus.
      { $inc: { walletBalance: hold.walletCredit } },
      { returnDocument: 'after', ...(session && { session }) }
    );
    if (!user) throw new CollectionError(404, 'user_not_found', 'User not found');
    const transaction = await createOne(db.Transaction, {
      userId,
      transactionType: 'collection_reward',
      sourceType: 'collection',
      amount: config.prizeCoins,
      balanceAfter: user.walletBalance,
      description: 'Card Album',
      status: hold.status,
      holdUntil: hold.holdUntil,
      ...(hold.status === 'hold' && { metadata: { walletApplied: false } }),
    }, session);
    await db.CollectionAccount.updateOne(
      { userId },
      { $set: { albumTransactionId: transaction._id } },
      session ? { session } : {}
    );
    return { prize: { hold, user, transaction } };
  }, atomicOptions);
};

module.exports = {
  CollectionError, claimAlbumPrize, getCollectionStatus, openPack, syncPacks,
};
