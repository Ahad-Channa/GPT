// Read-only diagnosis of the slow pack open / Cash Spin. Writes NOTHING.
//   node scripts/diagnose-collection.js top [path/to/.env]
//       lists the users with the most transactions and the biggest pack / spin accounts
//   node scripts/diagnose-collection.js <user email or user id> [path/to/.env]
//       times each query on its own and inside a transaction for that user
const path = require('path');
require('dotenv').config({ path: process.argv[3] || path.join(__dirname, '../.env') });
const mongoose = require('mongoose');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const CollectionAccount = require('../models/CollectionAccount');
const SpinAccount = require('../models/SpinAccount');
const { REAL_OFFER_EARNING_TYPES } = require('../utils/earningTypes');

const ms = async (label, fn) => {
  const t = Date.now();
  const value = await fn();
  console.log(label.padEnd(46), String(Date.now() - t).padStart(6), 'ms');
  return value;
};

const nameOf = async (ids) => {
  const users = await User.find({ _id: { $in: ids } }).select('email displayName').lean();
  return new Map(users.map((u) => [String(u._id), `${u.displayName || '-'} <${u.email}>`]));
};

const showTop = async () => {
  const busiest = await Transaction.aggregate([
    { $group: { _id: '$userId', transactions: { $sum: 1 } } },
    { $sort: { transactions: -1 } }, { $limit: 8 },
  ]);
  const names = await nameOf(busiest.map((row) => row._id));
  console.log('--- users with the most transactions');
  busiest.forEach((row) => console.log(String(row.transactions).padStart(7), String(row._id), names.get(String(row._id)) || ''));

  for (const [label, Model] of [['pack accounts', CollectionAccount], ['spin accounts', SpinAccount]]) {
    const rows = await Model.aggregate([
      { $project: { userId: 1, counted: { $size: { $ifNull: ['$counted', []] } }, lots: { $size: { $ifNull: ['$lots', []] } } } },
      { $sort: { counted: -1 } }, { $limit: 5 },
    ]);
    const who = await nameOf(rows.map((row) => row.userId));
    console.log(`--- biggest ${label} (counted entries / lots)`);
    rows.forEach((row) => console.log(String(row.counted).padStart(7), String(row.lots).padStart(5), String(row.userId), who.get(String(row.userId)) || ''));
  }
};

const timeUser = async (who) => {
  const lookup = /^[a-f0-9]{24}$/i.test(who) ? { _id: who } : { email: who };
  const user = await User.findOne(lookup).select('_id createdAt').lean();
  if (!user) throw new Error('User not found');

  for (const [label, Model] of [['pack account', CollectionAccount], ['spin account', SpinAccount]]) {
    const account = await Model.findOne({ userId: user._id }).lean();
    if (account) {
      console.log(`${label} size (JSON bytes):`, Buffer.byteLength(JSON.stringify(account)),
        '| counted:', (account.counted || []).length, '| lots:', (account.lots || []).length);
    } else {
      console.log(`no ${label} yet`);
    }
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
};

(async () => {
  const arg = process.argv[2];
  if (!arg) throw new Error('Usage: node scripts/diagnose-collection.js top|<user email or id> [path/to/.env]');
  await mongoose.connect(process.env.MONGODB_URI);
  console.log('database:', mongoose.connection.name);
  if (arg === 'top') await showTop(); else await timeUser(arg);
  await mongoose.disconnect();
})().catch((error) => { console.error(error.message); process.exit(1); });
