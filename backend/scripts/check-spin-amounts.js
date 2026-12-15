// Read-only check of all Cash Spins. Writes NOTHING.
//   node scripts/check-spin-amounts.js [path/to/.env]
// Every spin has an audit record (SpinPlay, the amount drawn) and a history entry
// (Transaction, the amount booked). Both must be the same, one to one.
const path = require('path');

const compareSpins = (plays, transactions) => {
  const byId = new Map(transactions.map((tx) => [String(tx._id), tx]));
  const used = new Set();
  const problems = [];
  for (const play of plays) {
    const id = String(play.transactionId);
    const tx = byId.get(id);
    if (!tx) problems.push(`spin ${play._id}: drawn ${play.rewardCoins}, history entry missing`);
    else if (used.has(id)) problems.push(`spin ${play._id}: history entry ${id} used twice`);
    else if (tx.amount !== play.rewardCoins) problems.push(`spin ${play._id}: drawn ${play.rewardCoins}, booked ${tx.amount}`);
    else if (String(tx.userId) !== String(play.userId)) problems.push(`spin ${play._id}: booked for another user`);
    used.add(id);
  }
  for (const id of byId.keys()) if (!used.has(id)) problems.push(`history entry ${id}: booked ${byId.get(id).amount}, no spin for it`);
  return problems;
};

const main = async () => {
  require('dotenv').config({ path: process.argv[2] || path.join(__dirname, '../.env') });
  const mongoose = require('mongoose');
  const SpinPlay = require('../models/SpinPlay');
  const Transaction = require('../models/Transaction');
  await mongoose.connect(process.env.MONGODB_URI);
  console.log('database:', mongoose.connection.name);
  const plays = await SpinPlay.find({}).select('userId rewardCoins transactionId').lean();
  const transactions = await Transaction.find({ transactionType: 'spin_reward' }).select('userId amount').lean();
  const problems = compareSpins(plays, transactions);
  console.log(`spins: ${plays.length}, history entries: ${transactions.length}, problems: ${problems.length}`);
  problems.slice(0, 50).forEach((line) => console.log(' ', line));
  console.log(problems.length ? 'PROBLEMS FOUND' : 'OK: every spin was booked with exactly the drawn amount');
  await mongoose.disconnect();
};

if (require.main === module) main().catch((error) => { console.error(error.message); process.exit(1); });

module.exports = { compareSpins };
