// Pack opening against a REAL MongoDB (transactions, parallel requests, album
// prize). It works only in its own database "taskmint-packtest" on the cluster
// of MONGODB_URI, and drops that database at the end.
//   node scripts/check-collection-db.js [path/to/.env]
const assert = require('node:assert/strict');
const path = require('path');
require('dotenv').config({ path: process.argv[2] || path.join(__dirname, '../.env') });
const mongoose = require('mongoose');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const CollectionAccount = require('../models/CollectionAccount');
const PackOpen = require('../models/PackOpen');
const { CARDS, CARDS_BY_RARITY, DEFAULT_COLLECTION_ODDS, DEFAULT_PRIZE_COINS } = require('../utils/collection');
const { claimAlbumPrize, getCollectionStatus, openPack } = require('../services/collection/collectionService');

const DB = 'taskmint-packtest';
const startAt = new Date(Date.now() - 60000);
const config = { enabled: true, startAt, odds: { ...DEFAULT_COLLECTION_ODDS }, prizeCoins: DEFAULT_PRIZE_COINS };

const newUser = (name) => User.create({
  firebaseUid: `packtest-${name}`, email: `${name}@packtest.invalid`, displayName: `packtest_${name}`,
  referralCode: `PT${name}`,
});
const earn = (user, coins) => Transaction.create({
  userId: user._id, transactionType: 'offer_reward', amount: coins, balanceAfter: coins,
  status: 'completed', description: 'pack test',
});
const status = (user) => getCollectionStatus({ userId: user._id, startAt });
const open = (user, extra = {}) => openPack({ userId: user._id, config, settings: {}, ...extra });
const claim = (user) => claimAlbumPrize({ userId: user._id, config, settings: {} });
const settle = async (list) => {
  const results = await Promise.allSettled(list);
  return {
    ok: results.filter((r) => r.status === 'fulfilled').map((r) => r.value),
    failed: results.filter((r) => r.status === 'rejected').map((r) => r.reason.code || r.reason.message),
  };
};

let failures = 0;
const check = async (title, body) => {
  try { await body(); console.log('PASS', title); } catch (error) { failures += 1; console.log('FAIL', title, '\n ', error.message); }
};

(async () => {
  const uri = String(process.env.MONGODB_URI || '');
  if (!uri) throw new Error('MONGODB_URI is missing');
  await mongoose.connect(uri, { dbName: DB });
  assert.equal(mongoose.connection.name, DB);
  await mongoose.connection.dropDatabase();
  await Promise.all([User, Transaction, CollectionAccount, PackOpen].map((model) => model.init()));

  await check('offer earnings give one pack per 5000 coins', async () => {
    const user = await newUser('a');
    await earn(user, 12000);
    const result = await status(user);
    assert.equal(result.packs, 2);
    assert.equal(result.progressCoins, 2000);
  });

  await check('opening a pack books 3 cards and uses 1 pack', async () => {
    const user = await newUser('b');
    await earn(user, 5000);
    const result = await open(user);
    assert.equal(result.drawn.length, 3);
    assert.equal(result.packs, 0);
    const account = await CollectionAccount.findOne({ userId: user._id });
    assert.equal(account.cards.reduce((sum, c) => sum + c.count, 0), 3);
    const record = await PackOpen.findOne({ userId: user._id }).lean();
    assert.deepEqual(record.cards.map((c) => c.isNew), result.drawn.map((c) => c.isNew));
    await assert.rejects(open(user), { code: 'no_packs' });
  });

  await check('5 parallel requests open 1 pack only once (new account)', async () => {
    const user = await newUser('c');
    await earn(user, 5000);
    const { ok, failed } = await settle(Array.from({ length: 5 }, () => open(user)));
    assert.equal(ok.length, 1, `opened ${ok.length}, errors: ${failed}`);
    assert.equal(await PackOpen.countDocuments({ userId: user._id }), 1);
  });

  await check('5 parallel requests open 1 pack only once (existing account)', async () => {
    const user = await newUser('d');
    await earn(user, 5000);
    await status(user);
    const { ok, failed } = await settle(Array.from({ length: 5 }, () => open(user)));
    assert.equal(ok.length, 1, `opened ${ok.length}, errors: ${failed}`);
    assert.equal(await PackOpen.countDocuments({ userId: user._id }), 1);
  });

  await check('charged back earning takes the unused pack away', async () => {
    const user = await newUser('e');
    const tx = await earn(user, 5000);
    assert.equal((await status(user)).packs, 1);
    await Transaction.updateOne({ _id: tx._id }, { status: 'chargeback' });
    assert.equal((await status(user)).packs, 0);
  });

  await check('free packs: given once to a new user, 5 parallel requests give 3 and not 15', async () => {
    const welcomeConfig = { ...config, welcomePacks: 3 };
    const user = await newUser('g'); // registered after startAt
    const read = () => getCollectionStatus({ userId: user._id, startAt, welcomePacks: 3 });
    const { ok, failed } = await settle(Array.from({ length: 5 }, read));
    assert.ok(ok.length >= 1, `errors: ${failed}`);
    assert.equal((await read()).packs, 3);
    assert.equal((await CollectionAccount.findOne({ userId: user._id })).lots.length, 3);
    await openPack({ userId: user._id, config: welcomeConfig, settings: {} });
    assert.equal((await read()).packs, 2);
    // A user who registered before the switch-on gets none.
    const old = await newUser('h');
    await User.collection.updateOne({ _id: old._id }, { $set: { createdAt: new Date(startAt.getTime() - 86400000) } }); // createdAt is immutable in mongoose
    assert.equal((await getCollectionStatus({ userId: old._id, startAt, welcomePacks: 3 })).packs, 0);
  });

  await check('a full album pays nothing by itself; the claim pays exactly once', async () => {
    const user = await newUser('f');
    await earn(user, 15000);
    await status(user);
    const missing = CARDS_BY_RARITY.common[0].id;
    await CollectionAccount.updateOne(
      { userId: user._id },
      { cards: CARDS.filter((c) => c.id !== missing).map((c) => ({ cardId: c.id, count: 1 })) },
    );
    // Claiming with one card missing is refused.
    await assert.rejects(claim(user), { code: 'album_not_full' });
    // randomInt = 0 always draws the first common card, the missing one.
    const first = await open(user, { randomInt: () => 0 });
    assert.equal(first.albumFull, true);
    assert.equal(await Transaction.countDocuments({ userId: user._id, transactionType: 'collection_reward' }), 0);
    assert.equal((await User.findById(user._id)).walletBalance, 0);
    // The album is full: the 2 packs left cannot be opened any more.
    await assert.rejects(open(user), { code: 'album_full' });
    // 5 parallel claims: exactly one is paid.
    const { ok, failed } = await settle(Array.from({ length: 5 }, () => claim(user)));
    assert.equal(ok.length, 1, `paid ${ok.length}, errors: ${failed}`);
    const prizes = await Transaction.find({ userId: user._id, transactionType: 'collection_reward' });
    assert.equal(prizes.length, 1);
    assert.equal(prizes[0].amount, DEFAULT_PRIZE_COINS);
    const after = await User.findById(user._id);
    assert.equal(after.walletBalance, prizes[0].status === 'hold' ? 0 : DEFAULT_PRIZE_COINS);
    const account = await CollectionAccount.findOne({ userId: user._id });
    assert.ok(account.albumCompletedAt);
    assert.equal(String(account.albumTransactionId), String(prizes[0]._id));
    await assert.rejects(claim(user), { code: 'already_claimed' });
    assert.equal((await status(user)).albumCompleted, true);
    console.log(`     prize status: ${prizes[0].status}, wallet: ${after.walletBalance}`);
  });
})()
  .catch((error) => { failures += 1; console.error(error.message); })
  .finally(async () => {
    if (mongoose.connection.name === DB) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    console.log(failures ? `${failures} check(s) failed` : 'all checks passed');
    process.exit(failures ? 1 : 0);
  });
