// STAGING ONLY: cuts the unused packs / spins of one test user down to a number
// (very large piles make every pack open and spin slow, because the whole account
// is read and written each time). Without --confirm it only shows what it would do.
//   node scripts/trim-test-lots.js <user email or id> --packs 3000 --spins 100 [--confirm]
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const mongoose = require('mongoose');
const User = require('../models/User');
const CollectionAccount = require('../models/CollectionAccount');
const SpinAccount = require('../models/SpinAccount');

const number = (args, flag) => {
  const index = args.indexOf(flag);
  if (index === -1) return null;
  const value = Number(args[index + 1]);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${flag} must be a whole number, 0 or more`);
  return value;
};

(async () => {
  const args = process.argv.slice(2);
  const who = args.find((arg) => !arg.startsWith('--') && !/^\d+$/.test(arg));
  const confirmed = args.includes('--confirm');
  const wanted = [['packs', CollectionAccount, number(args, '--packs')], ['spins', SpinAccount, number(args, '--spins')]];
  if (!who || wanted.every(([, , keep]) => keep === null)) {
    throw new Error('Usage: node scripts/trim-test-lots.js <email or id> --packs N --spins N [--confirm]');
  }
  await mongoose.connect(process.env.MONGODB_URI);
  const user = await User.findOne(/^[a-f0-9]{24}$/i.test(who) ? { _id: who } : { email: who.toLowerCase() });
  if (!user) throw new Error(`No user found for ${who}`);
  console.log(`Database "${mongoose.connection.name}", user ${user.displayName} <${user.email}>`);

  for (const [label, Model, keep] of wanted) {
    if (keep === null) continue;
    const account = await Model.findOne({ userId: user._id });
    const now = account?.lots.length || 0;
    if (!account || now <= keep) {
      console.log(`${label}: ${now} unused, nothing to cut (keep ${keep}).`);
      continue;
    }
    console.log(`${label}: ${now} unused -> ${keep}${confirmed ? '' : ' (dry run)'}`);
    if (!confirmed) continue;
    // Keeps the ones that expire last (the longest-lived), cuts the rest.
    const lots = [...account.lots].sort((a, b) => new Date(b.expiresAt) - new Date(a.expiresAt)).slice(0, keep);
    const result = await Model.updateOne({ _id: account._id, version: account.version }, { $set: { lots }, $inc: { version: 1 } });
    if (!result.modifiedCount) throw new Error(`${label}: the account changed while cutting, run the script again.`);
  }
  console.log(confirmed ? 'Done.' : 'Nothing changed. Add --confirm to do it.');
})()
  .catch((error) => { console.error(error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
