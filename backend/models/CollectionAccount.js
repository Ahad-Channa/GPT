const mongoose = require('mongoose');

// One per user: pack bookkeeping (same ledger as the Cash Spin, see
// services/spin/spinLedger.js) plus the cards the user owns.
const collectionAccountSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    // Offer earnings already counted towards packs.
    counted: { type: [{ _id: false, txId: String, amount: Number }], default: [] },
    // Unopened packs (they never expire).
    lots: { type: [{ _id: false, txId: String, expiresAt: Date }], default: [] },
    // Packs charged back after they were already opened.
    debt: { type: Number, default: 0, min: 0 },
    // Owned cards and how many copies of each.
    cards: { type: [{ _id: false, cardId: String, count: { type: Number, min: 1 } }], default: [] },
    // The free packs for new users were given (only once per user).
    welcomeGranted: { type: Boolean, default: false },
    // The album prize is paid once per user.
    albumCompletedAt: { type: Date, default: null },
    albumTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', default: null },
    // Optimistic lock: every write must match the version it was read at.
    version: { type: Number, default: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CollectionAccount', collectionAccountSchema);
