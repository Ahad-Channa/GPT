// STAGING ONLY: gives one test user all 100 cards and 1 pack, so that opening
// that pack in the browser completes the album and pays the album prize.
// It replaces the user's cards. Without --confirm it only shows what it would do.
//   node scripts/fill-album.js test@example.com [--confirm]
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const mongoose = require('mongoose');
const User = require('../models/User');
const CollectionAccount = require('../models/CollectionAccount');
const { CARDS } = require('../utils/collection');

(async () => {
  const [email, flag] = process.argv.slice(2);
  if (!email) throw new Error('Usage: node scripts/fill-album.js <email> [--confirm]');
  await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.FILL_ALBUM_DB || undefined });
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) throw new Error(`No user with email ${email}`);
  const account = await CollectionAccount.findOne({ userId: user._id });
  console.log(`Database "${mongoose.connection.name}", user ${user.displayName}, cards now: ${account?.cards.length || 0}`);
  if (account?.albumCompletedAt) throw new Error('This user already got the album prize; use another test user.');
  if (flag !== '--confirm') {
    console.log('Nothing changed. Add --confirm to fill the album and add 1 pack.');
    return;
  }
  await CollectionAccount.updateOne(
    { userId: user._id },
    {
      $set: { cards: CARDS.map((card) => ({ cardId: card.id, count: 1 })) },
      $push: { lots: { txId: `fill-album-${Date.now()}`, expiresAt: new Date('2100-01-01') } },
      $inc: { version: 1 },
    },
    { upsert: true },
  );
  console.log('Done. Open one pack in the browser to receive the album prize.');
})()
  .catch((error) => { console.error(error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
