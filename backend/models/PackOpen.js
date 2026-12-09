const mongoose = require('mongoose');

// Audit record of every opened pack.
const packOpenSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    cards: { type: [{ _id: false, cardId: String, rarity: String, isNew: Boolean }], default: [] },
    odds: { common: Number, rare: Number, super: Number }, // probabilities in force for this pack
    completedAlbum: { type: Boolean, default: false },
    prizeTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction', default: null },
  },
  { timestamps: true }
);

packOpenSchema.index({ createdAt: -1 });

module.exports = mongoose.model('PackOpen', packOpenSchema);
