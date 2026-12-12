// STAGING ONLY: gives one test user a (nearly) full album, so the claim button
// can be tested without opening hundreds of packs. It replaces the user's cards.
// Without --confirm it only shows what it would do.
//   node scripts/fill-album.js test@example.com [--confirm] [--almost]
//   (default)  all 100 cards: the pack page shows the claim button right away
//   --almost   99 cards and 1 pack: opening packs completes the album later
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const mongoose = require('mongoose');
const User = require('../models/User');
const CollectionAccount = require('../models/CollectionAccount');
const { CARDS } = require('../utils/collection');

(async () => {
  const args = process.argv.slice(2);
  const email = args.find((arg) => !arg.startsWith('--'));
  const confirmed = args.includes('--confirm');
  const almost = args.includes('--almost');
  if (!email) throw new Error('Usage: node scripts/fill-album.js <email> [--confirm] [--almost]');
  await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.FILL_ALBUM_DB || undefined });
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) throw new Error(`No user with email ${email}`);
  const account = await CollectionAccount.findOne({ userId: user._id });
  console.log(`Database "${mongoose.connection.name}", user ${user.displayName}, cards now: ${account?.cards.length || 0}`);
  if (account?.albumCompletedAt) throw new Error('This user already claimed the album prize; use another test user.');
  if (!confirmed) {
    console.log(`Nothing changed. Add --confirm to give ${almost ? '99 cards and 1 pack' : 'all 100 cards'}.`);
    return;
  }
  const cards = (almost ? CARDS.slice(1) : CARDS).map((card) => ({ cardId: card.id, count: 1 }));
  await CollectionAccount.updateOne(
    { userId: user._id },
    {
      $set: { cards },
      ...(almost && { $push: { lots: { txId: `fill-album-${Date.now()}`, expiresAt: new Date('2100-01-01') } } }),
      $inc: { version: 1 },
    },
    { upsert: true },
  );
  console.log(almost
    ? 'Done. Open packs until the last card arrives, then claim the prize.'
    : 'Done. The pack page now shows the claim button.');
})()
  .catch((error) => { console.error(error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
