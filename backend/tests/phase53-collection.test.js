const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  CARDS, CARDS_BY_RARITY, DEFAULT_COLLECTION_ODDS, ODDS_TOTAL, TOTAL_CARDS, WORLDS,
  averageCostToCompleteCoins, drawCard, pickRarity, resolveCollectionConfig,
  validateCollectionOdds, validatePrizeCoins, validateWelcomePacks,
} = require('../utils/collection');
const { emptyState, summarizeSpinState } = require('../services/spin/spinLedger');
const {
  claimAlbumPrize, openPack, syncPacks, getCollectionStatus,
} = require('../services/collection/collectionService');
const { summarizeAlbums, summarizeDraws, summarizeOpenPacks } = require('../services/collection/collectionStats');
const { isPublicFeedTransaction } = require('../utils/earningFeed');
const { EARNING_HOLD_RELEASE_TYPES, REAL_OFFER_EARNING_TYPES } = require('../utils/earningTypes');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const { requirePermission } = require('../middlewares/adminMiddleware');

const source = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-10T12:00:00Z');
const tx = (id, amount, status = 'completed', daysAgo = 0) => ({
  _id: id, amount, status, createdAt: new Date(NOW.getTime() - daysAgo * DAY),
});
const sync = (state, rows, now = NOW) => syncPacks(state, rows, now).state;
const packs = (state, now = NOW) => summarizeSpinState(state, now).spins;

test('the catalog has 100 cards: 50 common, 30 rare, 20 super, in 10 worlds of 10', () => {
  assert.equal(TOTAL_CARDS, 100);
  assert.equal(CARDS_BY_RARITY.common.length, 50);
  assert.equal(CARDS_BY_RARITY.rare.length, 30);
  assert.equal(CARDS_BY_RARITY.super.length, 20);
  assert.equal(WORLDS.length, 10);
  for (const world of WORLDS) assert.equal(CARDS.filter((card) => card.world === world.id).length, 10);
  assert.equal(new Set(CARDS.map((card) => card.id)).size, 100);
});

test('the backend catalog matches the one the frontend shows', () => {
  const frontend = JSON.parse(fs.readFileSync(path.join(__dirname, '../../frontend/src/data/collectionCards.json'), 'utf8'));
  assert.deepEqual(frontend.cards, CARDS);
  assert.deepEqual(frontend.worlds.map(({ id, name }) => ({ id, name })), WORLDS);
});

test('default odds are 78.5 / 20 / 1.5 and give an average of about $8,000', () => {
  assert.equal(validateCollectionOdds({ ...DEFAULT_COLLECTION_ODDS }), null);
  const average = averageCostToCompleteCoins(DEFAULT_COLLECTION_ODDS) / 1000;
  assert.ok(average > 7900 && average < 8100, `average was ${average}`);
  // Harun's earlier odds: about $10,000.
  const earlier = averageCostToCompleteCoins({ common: 69.16, rare: 29.64, super: 1.2 }) / 1000;
  assert.ok(earlier > 9900 && earlier < 10100, `earlier was ${earlier}`);
  // A smaller super share makes the album much more expensive.
  assert.ok(averageCostToCompleteCoins({ common: 70, rare: 29.6, super: 0.4 }) > 25000 * 1000);
});

test('odds must be three numbers adding up to exactly 100', () => {
  assert.match(validateCollectionOdds(null), /required/);
  assert.match(validateCollectionOdds({ common: 80, rare: 20 }), /"super"/);
  assert.match(validateCollectionOdds({ common: 80, rare: 20, super: 1 }), /exactly 100/);
  assert.match(validateCollectionOdds({ common: 78.5, rare: 20, super: 0 }), /above 0/);
  assert.match(validateCollectionOdds({ common: '78.5', rare: 20, super: 1.5 }), /"common"/);
  assert.match(validateCollectionOdds({ common: 78.501, rare: 19.999, super: 1.5 }), /two decimal/);
  assert.equal(validateCollectionOdds({ common: 60, rare: 38.5, super: 1.5 }), null);
});

test('the album prize is a whole number of coins in a sane range', () => {
  assert.equal(validatePrizeCoins(250000), null);
  assert.equal(validatePrizeCoins(400000), null);
  assert.ok(validatePrizeCoins(0));
  assert.ok(validatePrizeCoins(250.5));
  assert.ok(validatePrizeCoins('250000'));
  assert.ok(validatePrizeCoins(1e12));
});

test('every roll maps to a rarity with exactly its probability', () => {
  const hits = { common: 0, rare: 0, super: 0 };
  for (let roll = 0; roll < ODDS_TOTAL; roll += 1) hits[pickRarity(DEFAULT_COLLECTION_ODDS, roll)] += 1;
  assert.deepEqual(hits, { common: 7850, rare: 2000, super: 150 });
});

test('a drawn card always belongs to the rolled rarity', () => {
  const rolls = [0, 7849, 7850, 9849, 9850, 9999];
  const expected = ['common', 'common', 'rare', 'rare', 'super', 'super'];
  rolls.forEach((roll, i) => {
    const card = drawCard(DEFAULT_COLLECTION_ODDS, (max) => (max === ODDS_TOTAL ? roll : 0));
    assert.equal(card.rarity, expected[i]);
  });
});

test('the feature is off unless an admin enabled it, and bad stored odds fall back', () => {
  assert.equal(resolveCollectionConfig({}).enabled, false);
  const bad = resolveCollectionConfig({ collection: { enabled: true, odds: { common: 1, rare: 1, super: 1 }, prizeCoins: 5 } });
  assert.deepEqual(bad.odds, DEFAULT_COLLECTION_ODDS);
  assert.equal(bad.prizeCoins, 250000);
  const custom = resolveCollectionConfig({ collection: { enabled: true, odds: { common: 60, rare: 38.5, super: 1.5 }, prizeCoins: 400000 } });
  assert.deepEqual(custom.odds, { common: 60, rare: 38.5, super: 1.5 });
  assert.equal(custom.prizeCoins, 400000);
});

test('packs: $5 of offer earnings give one, they add up, held earnings count, they never expire', () => {
  let state = sync(emptyState(), [tx('a', 2000)]);
  assert.equal(packs(state), 0);
  state = sync(state, [tx('a', 2000), tx('b', 3000, 'hold')]);
  assert.equal(packs(state), 1);
  const old = sync(emptyState(), [tx('old', 5000, 'completed', 400)]);
  assert.equal(packs(old), 1);
  assert.equal(packs(old, new Date(NOW.getTime() + 3000 * DAY)), 1);
});

test('chargeback takes packs away and can leave a minus balance', () => {
  let state = sync(emptyState(), [tx('a', 10000)]);
  state = { ...state, lots: [] }; // both packs were already opened
  state = sync(state, [tx('a', 10000, 'reversed')]);
  assert.equal(packs(state), -2);
});

// ---- the service, with an in-memory database ----

const makeDb = ({ account = null, earnings = [], walletBalance = 0 } = {}) => {
  const db = {
    accounts: account ? [{ ...account }] : [],
    transactions: [],
    opens: [],
    user: { walletBalance },
  };
  db.models = {
    CollectionAccount: {
      findOne: async () => db.accounts[0] || null,
      create: async (payload) => {
        // The real collection has a unique index on userId.
        if (db.accounts.length) throw Object.assign(new Error('duplicate key'), { code: 11000 });
        db.accounts.push({ ...payload, version: 0 });
        return db.accounts[0];
      },
      updateOne: async (filter, update) => {
        const found = db.accounts[0];
        if (!found || (filter.version !== undefined && found.version !== filter.version)) return { modifiedCount: 0 };
        Object.assign(found, update.$set, update.$inc ? { version: found.version + 1 } : {});
        return { modifiedCount: 1 };
      },
    },
    Transaction: {
      find: () => ({ select: async () => earnings }),
      create: async (payload) => { const doc = { _id: `tx${db.transactions.length}`, ...payload }; db.transactions.push(doc); return doc; },
    },
    PackOpen: { create: async (payload) => { db.opens.push(payload); return payload; } },
    User: {
      findByIdAndUpdate: async (id, update) => {
        db.user.walletBalance += update.$inc.walletBalance;
        return { _id: id, ...db.user };
      },
    },
  };
  return db;
};

const run = (db, extra = {}) => openPack({
  userId: 'u1',
  config: { startAt: new Date(NOW.getTime() - DAY), odds: { ...DEFAULT_COLLECTION_ODDS }, prizeCoins: 250000 },
  settings: {},
  now: NOW,
  overrides: db.models,
  atomicOptions: { runInTransaction: (operation) => operation({ session: null }) },
  ...extra,
});

test('opening a pack uses one pack, gives 3 cards, saves them and logs the odds used', async () => {
  const db = makeDb({ earnings: [tx('e1', 10000)] });
  let n = 0;
  const result = await run(db, { randomInt: (max) => (max === ODDS_TOTAL ? 0 : n++ % 3) });
  assert.equal(result.drawn.length, 3);
  assert.equal(result.packs, 1);
  assert.equal(db.accounts[0].cards.reduce((sum, c) => sum + c.count, 0), 3);
  assert.equal(db.opens.length, 1);
  assert.deepEqual(db.opens[0].odds, DEFAULT_COLLECTION_ODDS);
  assert.equal(db.opens[0].cards.length, 3);
  assert.equal(result.prize, undefined);
});

test('no pack without earnings: "no_packs", and nothing is saved', async () => {
  const db = makeDb({ earnings: [tx('e1', 4999)] });
  await assert.rejects(run(db), (error) => error.code === 'no_packs' && error.status === 400);
  assert.equal(db.accounts.length, 0);
  assert.equal(db.opens.length, 0);
});

test('a duplicate inside the pack is not new, and the best card is shown last', async () => {
  const db = makeDb({ earnings: [tx('e1', 5000)] });
  const rolls = [9999, 0, 0]; // super, common, common (same first card)
  let draw = 0;
  const result = await run(db, {
    randomInt: (max) => {
      if (max === ODDS_TOTAL) return rolls[draw++];
      return 0;
    },
  });
  assert.deepEqual(result.drawn.map((card) => card.rarity), ['common', 'common', 'super']);
  assert.deepEqual(result.drawn.map((card) => card.isNew), [true, false, true]);
  const commonCard = db.accounts[0].cards.find((card) => card.cardId === CARDS_BY_RARITY.common[0].id);
  assert.equal(commonCard.count, 2);
});

test('two parallel opens cannot use the same pack', async () => {
  const db = makeDb({ earnings: [tx('e1', 5000)] });
  const results = await Promise.allSettled([run(db), run(db)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const failed = results.find((r) => r.status === 'rejected');
  assert.ok(['busy', 'no_packs'].includes(failed.reason.code));
  assert.equal(db.opens.length, 1);
});

test('completing the album pays the prize exactly once, and a hold is possible', async () => {
  const allButOne = CARDS.slice(1).map((card) => ({ cardId: card.id, count: 1 }));
  const first = CARDS[0];
  const rollFor = (rarity) => ({ common: 0, rare: 7850, super: 9850 }[rarity]);
  const account = {
    userId: 'u1', counted: [], lots: [], debt: 0, cards: allButOne, albumCompletedAt: null, version: 0,
  };
  const db = makeDb({ account, earnings: [tx('e1', 10000)], walletBalance: 100 });
  const index = CARDS_BY_RARITY[first.rarity].indexOf(first);
  const result = await run(db, {
    randomInt: (max) => (max === ODDS_TOTAL ? rollFor(first.rarity) : index),
  });
  assert.equal(result.uniqueOwned, 100);
  assert.equal(result.albumFull, true);
  // Completing the album pays nothing by itself: the user has to claim.
  assert.equal(result.prize, undefined);
  assert.equal(db.transactions.length, 0);
  assert.equal(db.user.walletBalance, 100);
  assert.equal(db.accounts[0].albumCompletedAt, null);

  // With a full album no more packs are opened.
  await assert.rejects(
    run(db, { randomInt: (max) => (max === ODDS_TOTAL ? 0 : 0) }),
    (error) => error.code === 'album_full' && error.status === 400
  );
  assert.equal(db.opens.length, 1);

  // The claim pays the prize exactly once.
  const { prize } = await claim(db);
  assert.equal(prize.transaction.amount, 250000);
  assert.equal(prize.transaction.transactionType, 'collection_reward');
  assert.equal(db.user.walletBalance, 250100);
  assert.ok(db.accounts[0].albumCompletedAt);
  assert.equal(String(db.accounts[0].albumTransactionId), prize.transaction._id);
  await assert.rejects(claim(db), (error) => error.code === 'already_claimed');
  assert.equal(db.transactions.filter((t) => t.transactionType === 'collection_reward').length, 1);
  assert.equal(db.user.walletBalance, 250100);
});

const fullAccount = (cards = CARDS.map((card) => ({ cardId: card.id, count: 1 }))) => ({
  userId: 'u1', counted: [], lots: [], debt: 0, cards, albumCompletedAt: null, version: 0,
});

const claim = (db, extra = {}) => claimAlbumPrize({
  userId: 'u1',
  config: { startAt: new Date(NOW.getTime() - DAY), odds: { ...DEFAULT_COLLECTION_ODDS }, prizeCoins: 250000 },
  settings: {},
  now: NOW,
  overrides: db.models,
  atomicOptions: { runInTransaction: (operation) => operation({ session: null }) },
  ...extra,
});

test('the claim needs all 100 cards and an account', async () => {
  const missing = makeDb({ account: fullAccount(CARDS.slice(1).map((card) => ({ cardId: card.id, count: 3 }))), walletBalance: 100 });
  await assert.rejects(claim(missing), (error) => error.code === 'album_not_full' && error.status === 400);
  await assert.rejects(claim(makeDb()), (error) => error.code === 'album_not_full');
  assert.equal(missing.transactions.length, 0);
  assert.equal(missing.user.walletBalance, 100);
});

test('no claim while a chargeback left the pack balance negative; claim works again at 0 or more', async () => {
  const owed = { ...fullAccount(), debt: 1 };
  const db = makeDb({ account: owed, walletBalance: 100 });
  await assert.rejects(claim(db), (error) => error.code === 'pack_debt' && error.status === 400);
  assert.equal(db.transactions.length, 0);
  assert.equal(db.user.walletBalance, 100);
  assert.equal(db.accounts[0].albumCompletedAt, null);
  // Debt paid off (new earnings): the claim goes through.
  const paid = makeDb({ account: fullAccount(), earnings: [tx('e9', 5000)], walletBalance: 100 });
  const { prize } = await claim(paid);
  assert.equal(prize.transaction.amount, 250000);
});

test('two parallel claims pay the prize only once', async () => {
  const db = makeDb({ account: fullAccount(), walletBalance: 0 });
  const results = await Promise.allSettled([claim(db), claim(db)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(['busy', 'already_claimed'].includes(results.find((r) => r.status === 'rejected').reason.code));
  assert.equal(db.transactions.length, 1);
  assert.equal(db.user.walletBalance, 250000);
});

test('a prize above the hold threshold waits on hold and does not touch the wallet', async () => {
  const db = makeDb({ account: fullAccount(), walletBalance: 100 });
  const { prize } = await claim(db, { settings: { earningHoldConfig: { enabled: true, threshold: 5000, holdDays: 7 } } });
  assert.equal(prize.transaction.status, 'hold');
  assert.equal(prize.transaction.metadata.walletApplied, false);
  assert.equal(db.user.walletBalance, 100);
  assert.equal(prize.hold.holdDays, 7);
});

const welcomeRun = (db, welcomePacks, extra = {}) => getCollectionStatus({
  userId: 'u1', startAt: new Date(NOW.getTime() - DAY), welcomePacks, now: NOW, overrides: db.models, ...extra,
});

test('free packs: a user who registered after switch-on gets them once, they are not earnings', async () => {
  const db = makeDb();
  db.models.User.findById = () => ({ select: async () => ({ createdAt: new Date(NOW.getTime() - 1000) }) });
  const first = await welcomeRun(db, 3);
  assert.equal(first.packs, 3);
  assert.equal(first.progressCoins, 0);
  assert.equal(db.accounts[0].welcomeGranted, true);
  // Reading again or raising the number does not give more.
  assert.equal((await welcomeRun(db, 3)).packs, 3);
  assert.equal((await welcomeRun(db, 10)).packs, 3);
});

test('free packs: users registered before switch-on and a setting of 0 get none', async () => {
  const old = makeDb();
  old.models.User.findById = () => ({ select: async () => ({ createdAt: new Date(NOW.getTime() - 5 * DAY) }) });
  assert.equal((await welcomeRun(old, 3)).packs, 0);
  const zero = makeDb();
  zero.models.User.findById = () => ({ select: async () => ({ createdAt: NOW }) });
  assert.equal((await welcomeRun(zero, 0)).packs, 0);
});

test('free packs: opening uses the registration date the route already read, with the same result', async () => {
  const config = { startAt: new Date(NOW.getTime() - DAY), odds: { ...DEFAULT_COLLECTION_ODDS }, prizeCoins: 250000, welcomePacks: 2 };
  const fresh = makeDb();
  fresh.models.User.findById = () => { throw new Error('not needed'); };
  const opened = await run(fresh, { config, userCreatedAt: new Date(NOW.getTime() - 1000) });
  assert.equal(opened.packs, 1);
  assert.equal(fresh.accounts[0].welcomeGranted, true);
  const old = makeDb();
  old.models.User.findById = () => { throw new Error('not needed'); };
  await assert.rejects(run(old, { config, userCreatedAt: new Date(NOW.getTime() - 5 * DAY) }), { code: 'no_packs' });
});

test('free packs: opening uses them, and a chargeback never takes them away', async () => {
  const db = makeDb({ earnings: [tx('e1', 5000)] });
  db.models.User.findById = () => ({ select: async () => ({ createdAt: new Date(NOW.getTime() - 1000) }) });
  assert.equal((await welcomeRun(db, 2)).packs, 3);
  // The $5 earning is charged back: the earned pack goes, the 2 free ones stay.
  db.models.Transaction.find = () => ({ select: async () => [tx('e1', 5000, 'reversed')] });
  assert.equal((await welcomeRun(db, 2)).packs, 2);
  const opened = await run(db, { config: { startAt: new Date(NOW.getTime() - DAY), odds: { ...DEFAULT_COLLECTION_ODDS }, prizeCoins: 250000, welcomePacks: 2 } });
  assert.equal(opened.packs, 1);
});

test('free packs: the setting must be a whole number from 0 to 20', () => {
  assert.equal(validateWelcomePacks(0), null);
  assert.equal(validateWelcomePacks(20), null);
  for (const bad of [-1, 21, 1.5, '3', NaN, undefined]) assert.ok(validateWelcomePacks(bad), String(bad));
  assert.equal(resolveCollectionConfig({ collection: { enabled: true, welcomePacks: 4 } }).welcomePacks, 4);
  assert.equal(resolveCollectionConfig({ collection: { enabled: true, welcomePacks: 99 } }).welcomePacks, 0);
});

test('statistics: how many users are close to a full album', () => {
  const some = (n) => CARDS.slice(0, n).map((card) => ({ cardId: card.id, count: 1 }));
  const albums = summarizeAlbums([
    { cards: some(100), albumCompletedAt: NOW },
    { cards: some(100), albumCompletedAt: null },
    { cards: some(97) }, { cards: some(90) }, { cards: some(85) }, { cards: some(60) },
    { cards: some(10) }, { cards: [] },
  ]);
  assert.equal(albums.claimed, 1);
  assert.equal(albums.fullNotClaimed, 1);
  const users = (min) => albums.missing.find((group) => group.min === min).users;
  assert.deepEqual([users(1), users(6), users(11), users(21), users(51)], [1, 1, 1, 1, 1]);
});

test('the status shows packs, progress and the cards, and saves a new ledger once', async () => {
  const db = makeDb({ earnings: [tx('e1', 12000)] });
  const status = await getCollectionStatus({
    userId: 'u1', startAt: new Date(NOW.getTime() - DAY), now: NOW, overrides: db.models,
  });
  assert.equal(status.packs, 2);
  assert.equal(status.progressCoins, 2000);
  assert.equal(status.coinsPerPack, 5000);
  assert.equal(status.uniqueOwned, 0);
  assert.equal(status.totalCards, 100);
  assert.equal(db.accounts.length, 1);
});

test('a full album gets no more packs: nothing counted, shown or saved, and opening stays blocked', async () => {
  const db = makeDb({ account: fullAccount(), earnings: [tx('e1', 50000)] });
  const before = JSON.stringify(db.accounts[0]);
  const status = await getCollectionStatus({
    userId: 'u1', startAt: new Date(NOW.getTime() - DAY), now: NOW, overrides: db.models,
  });
  assert.equal(status.packs, 0);
  assert.equal(status.progressCoins, 0);
  assert.equal(status.albumFull, true);
  assert.equal(JSON.stringify(db.accounts[0]), before);
  await assert.rejects(run(db), (error) => error.code === 'album_full');
  const stats = summarizeOpenPacks([db.accounts[0]], [{ userId: 'u1', _id: 'e1', amount: 50000, status: 'completed', createdAt: NOW }], NOW);
  assert.equal(stats.openPacks, 0);
});

test('statistics: rarity shares and open or minus packs, including users who never opened the page', () => {
  const stats = summarizeDraws([{ _id: 'common', count: 8 }, { _id: 'rare', count: 2 }]);
  assert.equal(stats.cardsDrawn, 10);
  assert.equal(stats.rarities.find((r) => r.rarity === 'common').share, 80);
  assert.equal(stats.rarities.find((r) => r.rarity === 'super').count, 0);
  const row = (userId, id, amount, status = 'completed') => ({ userId, _id: id, amount, status, createdAt: NOW });
  // u1 never opened the page: 2 packs. u2 opened the only pack, then a chargeback.
  const used = { userId: 'u2', counted: [{ txId: 'b', amount: 5000 }], lots: [], debt: 0 };
  assert.deepEqual(
    summarizeOpenPacks([used], [row('u1', 'a', 10000), row('u2', 'b', 5000, 'reversed')], NOW),
    { openPacks: 2, usersWithPacks: 1, minusPacks: 1, usersInMinus: 1 }
  );
});

test('the album prize shows in the Live Feed from $1 and can be held and released', () => {
  const win = (amount) => ({ transactionType: 'collection_reward', status: 'completed', amount });
  assert.equal(isPublicFeedTransaction(win(500)), false);
  assert.equal(isPublicFeedTransaction(win(250000)), true);
  assert.equal(isPublicFeedTransaction({ ...win(250000), status: 'hold' }), true);
  assert.ok(EARNING_HOLD_RELEASE_TYPES.includes('collection_reward'));
  assert.equal(REAL_OFFER_EARNING_TYPES.includes('collection_reward'), false);
});

// Runs the permission check for one staff member.
const access = async (t, dbUser, email = 'staff@example.com') => {
  t.mock.method(User, 'findOne', async () => dbUser);
  let status = 200;
  const res = { status(code) { status = code; return this; }, json() { return this; } };
  await requirePermission('manage_collection')({ user: { uid: 'x', email } }, res, () => {});
  t.mock.restoreAll();
  return status;
};

test('only the primary admin or staff with the collection permission get in', async (t) => {
  const previous = process.env.PRIMARY_ADMIN_EMAIL;
  process.env.PRIMARY_ADMIN_EMAIL = 'owner@example.com';
  t.after(() => { process.env.PRIMARY_ADMIN_EMAIL = previous; });
  assert.equal(await access(t, { role: 'user', adminPermissions: [] }, 'owner@example.com'), 200);
  assert.equal(await access(t, { role: 'admin', adminPermissions: ['manage_collection'] }), 200);
  assert.equal(await access(t, { role: 'admin', adminPermissions: ['manage_cash_spin', 'manage_users'] }), 403);
  assert.equal(await access(t, { role: 'user', adminPermissions: ['manage_collection'] }), 403);
  const errors = new User({ adminPermissions: ['manage_collection', 'nonsense'] }).validateSync().errors;
  assert.equal(errors['adminPermissions.0'], undefined);
  assert.ok(errors['adminPermissions.1']);
  assert.ok(Transaction.schema.path('transactionType').enumValues.includes('collection_reward'));
});

test('admin routes are guarded, the settings never include the collection, changes are logged', () => {
  const admin = source('routes/admin.js');
  for (const route of ["get('/collection'", "get('/collection/stats'", "get('/collection/claims'", "put('/collection'"]) {
    assert.ok(admin.includes(`router.${route}, requirePermission('manage_collection')`), route);
  }
  assert.match(admin, /const \{ cashSpin, collection, \.\.\.visible \}/);
  assert.match(admin, /createLog\(admin\?\._id, 'UPDATE_COLLECTION'/);
  const user = source('routes/collection.js');
  assert.doesNotMatch(user, /req\.body\./);
  assert.match(source('server.js'), /app\.use\('\/api\/collection', collectionRoutes\)/);
});

test('the album prize transaction is accepted by the Transaction model', () => {
  const Transaction = require('../models/Transaction');
  const error = new Transaction({
    userId: '0123456789abcdef01234567', transactionType: 'collection_reward', sourceType: 'collection',
    amount: 250000, balanceAfter: 0, description: 'Card Album', status: 'hold',
  }).validateSync();
  assert.equal(error, undefined);
});
