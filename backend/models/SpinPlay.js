const mongoose = require('mongoose');

// Audit record of every Cash Spin.
const spinPlaySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    rewardCoins: { type: Number, required: true },
    transactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', required: true },
    weights: { type: [Number], default: [] }, // probabilities in force for this spin
  },
  { timestamps: true }
);

// Admin statistics filter by time.
spinPlaySchema.index({ createdAt: -1 });

module.exports = mongoose.model('SpinPlay', spinPlaySchema);
