const mongoose = require('mongoose');

// One per user: Cash Spin bookkeeping (see services/spin/spinLedger.js).
const spinAccountSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    // Offer earnings already counted towards spins.
    counted: { type: [{ _id: false, txId: String, amount: Number }], default: [] },
    // Unused spins.
    lots: { type: [{ _id: false, txId: String, expiresAt: Date }], default: [] },
    // Spins charged back after they were already used.
    debt: { type: Number, default: 0, min: 0 },
    // Optimistic lock: every write must match the version it was read at.
    version: { type: Number, default: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('SpinAccount', spinAccountSchema);
