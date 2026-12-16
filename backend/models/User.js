const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    firebaseUid: {
      type: String,
      required: [true, 'Firebase UID is required'],
      unique: true,
      index: true,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
    },
    displayName: {
      type: String,
      trim: true,
      unique: true,
      sparse: true,
    },
    avatarUrl: {
      type: String,
    },
    isPrivate: {
      type: Boolean,
      default: false,
    },
    role: {
      type: String,
      enum: ['user', 'chat_mod', 'support_agent', 'moderator', 'admin', 'owner'],
      default: 'user',
    },
    adminPermissions: [{
      type: String,
      enum: [
        'manage_users',
        'manage_withdrawals',
        'manage_support',
        'manage_chat',
        'manage_missions',
        'manage_offerwalls',
        'manage_admins',
        'manage_cash_spin',
        'manage_collection',
      ],
    }],
    // Core Wallet configuration
    walletBalance: {
      type: Number,
      default: 0,
    },
    // Progression tracking
    totalEarned: {
      type: Number,
      default: 0,
    },
    xp: {
      type: Number,
      default: 0,
    },
    lastDailyBonusClaim: {
      type: Date,
      default: null,
    },
    dailyBonusStreak: {
      type: Number,
      default: 0,
    },
    dailyBonusLongestStreak: {
      type: Number,
      default: 0,
    },
    dailyBonusTimerStart: {
      type: Date,
      default: null,
    },
    unlockedAvatars: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Avatar'
    }],
    avatarObtainedDates: {
      type: Map,
      of: Date,
      default: {}
    },
    isBanned: {
      type: Boolean,
      default: false,
    },
    banReason: {
      type: String,
      default: null,
    },
    bannedAt: {
      type: Date,
      default: null,
    },
    // Referrals and Fraud
    referredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    referralCode: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
    },
    referralEarnings: {
      type: Number,
      default: 0,
    },
    fraudFlag: {
      type: Number,
      default: 0,
    },
    fraudStatus: {
      type: String,
      enum: ['clean', 'suspicious', 'flagged', 'blocked'],
      default: 'clean',
    },
    fraudExempt: {
      type: Boolean,
      default: false,
    },
    lastIp: {
      type: String,
      default: '',
    },
    lastCountry: {
      type: String,
      default: '',
    },
    ipHistory: [{
      type: String,
    }],
    deviceFingerprints: [{
      type: String,
    }],
    deviceTokens: [{
      type: String,
      index: true,
    }],
    commissionGenerated: {
      type: Number,
      default: 0,
    },
    referralPercentage: {
      type: Number,
      default: null, // If null, fallback to global settings
    },
    twoFactorEnabled: {
      type: Boolean,
      default: false,
    },
    twoFactorSecret: {
      type: String,
      default: null,
    },
    tempTwoFactorSecret: {
      type: String,
      default: null,
    },
    // Permanent ledger idempotency guard. Each financial Transaction whose
    // wallet effect has been applied is recorded here so non-transactional
    // fallback retries cannot apply the same ledger entry twice.
    appliedFinancialTransactionIds: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Transaction',
    }],
    releasedEarningHoldTransactionIds: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Transaction',
    }],
  },
  { timestamps: true }
);

// Name, picture and privacy are shown in the public Live Feed: push it when they change.
const FEED_FIELDS = ['displayName', 'avatarUrl', 'isPrivate'];
userSchema.pre('save', function () {
  this.$locals.feedFieldsChanged = !this.isNew && FEED_FIELDS.some((field) => this.isModified(field));
});
userSchema.post('save', function (doc) {
  if (doc.$locals.feedFieldsChanged) require('../utils/feedPush').feedChanged();
});
userSchema.post(['updateOne', 'findOneAndUpdate'], { document: false, query: true }, function () {
  const update = this.getUpdate() || {};
  const set = { ...update, ...update.$set };
  if (FEED_FIELDS.some((field) => field in set)) require('../utils/feedPush').feedChanged();
});

module.exports = mongoose.model('User', userSchema);
