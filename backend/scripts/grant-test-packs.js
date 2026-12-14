// STAGING ONLY: gives one test user extra packs and/or Cash Spins, so both
// games can be tried without earning anything. Without --confirm it only shows
// what it would do. The lots are named "welcome:test-..." like the free packs,
// so a chargeback never removes them.
//   node scripts/grant-test-packs.js <user email or id> --packs 20 --spins 5 [--confirm]
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const mongoose = require('mongoose');
const User = require('../models/User');
const CollectionAccount = require('../models/CollectionAccount');
const SpinAccount = require('../models/SpinAccount');
const { FREE_LOT_PREFIX } = require('../services/spin/spinLedger');

const MAX = 500;
const number = (args, flag) => {
  const index = args.indexOf(flag);
  if (index === -1) return 0;
  const value = Number(args[index + 1]);
  if (!Number.isInteger(value) || value < 0 || value > MAX) throw new Error(`${flag} must be a whole number from 0 to ${MAX}`);
  return value;
};

const lots = (kind, count) => Array.from({ length: count }, (_, i) => ({
  txId: `${FREE_LOT_PREFIX}test-${kind}-${Date.now()}-${i + 1}`,
  expiresAt: new Date('2100-01-01'),
}));

(async () => {
  const args = process.argv.slice(2);
  const who = args.find((arg) => !arg.startsWith('--') && !/^\d+$/.test(arg));
  const confirmed = args.includes('--confirm');
  const packs = number(args, '--packs');
  const spins = number(args, '--spins');
  if (!who || (!packs && !spins)) throw new Error('Usage: node scripts/grant-test-packs.js <email or id> --packs N --spins N [--confirm]');
  await mongoose.connect(process.env.MONGODB_URI);
  const user = await User.findOne(/^[a-f0-9]{24}$/i.test(who) ? { _id: who } : { email: who.toLowerCase() });
  if (!user) throw new Error(`No user found for ${who}`);
  const [packAccount, spinAccount] = await Promise.all([
    CollectionAccount.findOne({ userId: user._id }), SpinAccount.findOne({ userId: user._id }),
  ]);
  console.log(`Database "${mongoose.connection.name}", user ${user.displayName} <${user.email}>`);
  console.log(`Now: ${packAccount?.lots.length || 0} unused packs, ${spinAccount?.lots.length || 0} unused spins.`);
  if (!confirmed) {
    console.log(`Nothing changed. Add --confirm to give ${packs} packs and ${spins} spins.`);
    return;
  }
  if (packs) {
    await CollectionAccount.updateOne(
      { userId: user._id },
      { $push: { lots: { $each: lots('pack', packs) } }, $inc: { version: 1 } },
      { upsert: true },
    );
  }
  if (spins) {
    await SpinAccount.updateOne(
      { userId: user._id },
      { $push: { lots: { $each: lots('spin', spins) } }, $inc: { version: 1 } },
      { upsert: true },
    );
  }
  console.log(`Done. Given ${packs} packs and ${spins} spins. Reload the pack page / Cash Spin page.`);
})()
  .catch((error) => { console.error(error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
