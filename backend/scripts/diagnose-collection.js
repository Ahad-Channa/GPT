// Read-only diagnosis of the slow pack open / Cash Spin. Writes NOTHING.
// It times each query on its own and inside a transaction, and shows how big
// the pack account of one user is.
//   node scripts/diagnose-collection.js <user email or user id> [path/to/.env]
const path = require('path');
require('dotenv').config({ path: process.argv[3] || path.join(__dirname, '../.env') });
const mongoose = require('mongoose');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const CollectionAccount = require('../models/CollectionAccount');
const { REAL_OFFER_EARNING_TYPES } = require('../utils/earningTypes');

const ms = async (label, fn) => {
  const t = Date.now();
  const value = await fn();
  console.log(label.padEnd(46), String(Date.now() - t).padStart(6), 'ms');
  return value;
};

(async () => {
  const email = process.argv[2];
  if (!email) throw new Error('Usage: node scripts/diagnose-collection.js <user email> [path/to/.env]');
  await mongoose.connect(process.env.MONGODB_URI);
  console.log('database:', mongoose.connection.name);
  const lookup = mongoose.isValidObjectId(email) && /^[a-f0-9]{24}$/i.test(email) ? { _id: email } : { email };
  const user = await User.findOne(lookup).select('_id createdAt').lean();
  if (!user) throw new Error('User not found');

  const account = await CollectionAccount.findOne({ userId: user._id }).lean();
  if (account) {
    console.log('account size (JSON bytes):', Buffer.byteLength(JSON.stringify(account)),
      '| counted:', account.counted.length, '| lots:', account.lots.length, '| cards:', account.cards.length);
  } else {
    console.log('no collection account yet');
  }
  const startAt = new Date(Date.now() - 365 * 24 * 3600 * 1000);
  const all = await Transaction.countDocuments({ userId: user._id });
  const offers = await Transaction.countDocuments({ userId: user._id, transactionType: { $in: REAL_OFFER_EARNING_TYPES } });
  console.log('transactions of this user:', all, '| offer earnings:', offers);

  console.log('--- plain queries (3 rounds)');
  for (let i = 0; i < 3; i += 1) {
    await ms('ping: User.findById', () => User.findById(user._id).select('_id').lean());
    await ms('CollectionAccount.findOne({userId})', () => CollectionAccount.findOne({ userId: user._id }));
    await ms('Transaction.find offer earnings', () => Transaction.find({
      userId: user._id, transactionType: { $in: REAL_OFFER_EARNING_TYPES }, createdAt: { $gte: startAt },
    }).select('amount status createdAt'));
  }

  console.log('--- the same inside one transaction (no write that matches anything)');
  for (let i = 0; i < 3; i += 1) {
    const session = await mongoose.startSession();
    const t0 = Date.now();
    await session.withTransaction(async () => {
      await ms('  in tx: CollectionAccount.findOne', () => CollectionAccount.findOne({ userId: user._id }).session(session));
      await ms('  in tx: Transaction.find offer earnings', () => Transaction.find({
        userId: user._id, transactionType: { $in: REAL_OFFER_EARNING_TYPES }, createdAt: { $gte: startAt },
      }).select('amount status createdAt').session(session));
      await ms('  in tx: updateOne (matches nothing)', () => CollectionAccount.updateOne(
        { userId: user._id, version: -999 }, { $set: { welcomeGranted: false } }, { session }
      ));
    });
    console.log('  whole transaction', Date.now() - t0, 'ms');
    await session.endSession();
  }
  await mongoose.disconnect();
})().catch((error) => { console.error(error.message); process.exit(1); });
