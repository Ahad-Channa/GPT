const mongoose = require('mongoose');
const { ensureOfferwallOrder } = require('../utils/offerwallOrder');
const { DEFAULT_SPIN_WEIGHTS } = require('../utils/cashSpin');
const { DEFAULT_COLLECTION_ODDS, DEFAULT_PRIZE_COINS } = require('../utils/collection');

const settingsSchema = new mongoose.Schema(
  {
    // Singleton identifier — only one Settings document exists
    _singleton: {
      type: String,
      default: 'platform_settings',
      unique: true,
    },
    // Withdrawal fee percentage (e.g. 5 = 5%)
    withdrawalFeePercent: {
      type: Number,
      default: 5,
      min: 0,
      max: 50,
    },
    // Per-method withdrawal minimums (in USD equivalent)
    withdrawalMethods: {
      type: [
        {
          id: { type: String, required: true },      // e.g. 'litecoin'
          label: { type: String, required: true },   // e.g. 'Litecoin'
          minUSD: { type: Number, required: true },  // minimum withdrawal in USD
          feePercent: { type: Number, default: 5, min: 0, max: 100 }, // method specific fee
          enabled: { type: Boolean, default: true },
          icon: { type: String, default: '💰' },
        },
      ],
      default: [
        { id: 'litecoin', label: 'Litecoin', minUSD: 1.0, feePercent: 5, enabled: true, icon: 'Ł' },
        { id: 'paypal', label: 'PayPal', minUSD: 5.0, feePercent: 5, enabled: true, icon: '💳' },
        { id: 'giftcard', label: 'Gift Card', minUSD: 10.0, feePercent: 5, enabled: true, icon: '🎁' },
      ],
    },
    // Automatic payouts through Tremendous. Off = the manual methods above work as before.
    tremendousPayouts: {
      enabled: { type: Boolean, default: false },
      autoLimitUSD: { type: Number, default: 5, min: 0 },   // up to this per request is sent without an admin
      autoDailyUSD: { type: Number, default: 10, min: 0 },  // per user in 24 hours; 0 = no daily cap
      fees: {
        paypal: { type: Number, default: 5, min: 0, max: 50 },
        bank: { type: Number, default: 5, min: 0, max: 50 },
        visa: { type: Number, default: 0, min: 0, max: 50 },
        giftcard: { type: Number, default: 0, min: 0, max: 50 },
      },
      campaignId: { type: String, default: '' },            // Tremendous campaign: logo and text of the payout e-mail (optional)
      brands: { type: [String], default: ['Amazon', 'Netflix', 'Google Play', 'Steam', 'PlayStation', 'Xbox', 'Spotify', 'Apple'] },
    },
    // New users: first payouts are always manual (any method). Number OR dollars, whichever is reached first; 0 = that part off.
    newUserManual: {
      manualPayouts: { type: Number, default: 10, min: 0 },
      manualUSD: { type: Number, default: 0, min: 0 },
    },
    // Crypto payouts (NOWPayments). Off = the old Litecoin method above works as before.
    // coins: only the ids of services/payouts/cryptoCoins.js count, at most 8 switched on (checked in cryptoConfig).
    cryptoPayouts: {
      enabled: { type: Boolean, default: false },
      coins: {
        type: [
          {
            _id: false,
            id: { type: String, required: true },
            enabled: { type: Boolean, default: false },
            minUSD: { type: Number, default: 1, min: 0.01 },
            feePercent: { type: Number, default: 5, min: 0, max: 50 },
          },
        ],
        default: [{ id: 'ltc', enabled: true, minUSD: 1, feePercent: 5 }],
      },
      autoLimitUSD: { type: Number, default: 5, min: 0 },   // used in Phase 3: up to this per request is sent without an admin
      autoDailyUSD: { type: Number, default: 10, min: 0 },  // used in Phase 3: per user in 24 hours; 0 = no daily cap
    },
    // Coins-per-USD rate — how many platform coins = $1 USD
    // e.g. 1000 = 1,000 coins per dollar. This only drives withdrawals and
    // display; it is NOT used by offerwall crediting. The default applies to
    // new installs only: an existing stored value is never overwritten.
    coinsPerUSD: {
      type: Number,
      default: 1000,
    },
    // Platform support email (shown in banned modal, etc.)
    supportEmail: {
      type: String,
      default: 'support@taskmint.me',
      trim: true,
    },
    // Platform support email (shown in banned modal, etc.)
    supportEmail: {
      type: String,
      default: 'support@taskmint.me',
      trim: true,
    },
    // Block A — Reward Engine (Daily Bonus config)
    rewardEngine: {
      dailyBonusEarnGate: {
        type: [Number],
        default: Array(30).fill(1000)
      },
      dailyBonusReward: {
        type: [Number],
        default: Array.from({length: 30}, (_, i) => {
          if (i + 1 === 10) return 500;
          if (i + 1 === 20) return 1000;
          if (i + 1 === 30) return 2500;
          return 100 + (i * 10);
        })
      },
      dailyBonusMaxStreak: {
        type: Number,
        default: 7
      },
      dailyBonusAfterMax: {
        type: String,
        enum: ['reset', 'hold'],
        default: 'reset'
      }
    },
    // Block B — Referral System Config
    referralConfig: {
      holdDays: {
        type: Number,
        default: 30, // Default 30 days hold
        min: 0,
      },
      globalPercentage: {
        type: Number,
        default: 5,  // 5% standard reward
        min: 0,
        max: 100,
      },
      // Optional flat coin bonus when referred user completes their FIRST offer
      // Set to 0 to disable. This is credited immediately (no hold) as a thank-you bonus.
      signupBonusCoins: {
        type: Number,
        default: 0,
        min: 0,
      },
    },
    // Block B2 - Earning Hold Config (for real earnings like offerwalls/featured offers)
    earningHoldConfig: {
      enabled: { type: Boolean, default: false },
      threshold: { type: Number, default: 5000, min: 0 },
      holdDays: { type: Number, default: 30, min: 0 }
    },
    // Cash Spin (rules in utils/cashSpin.js). Off until an admin enables it.
    cashSpin: {
      enabled: { type: Boolean, default: false },
      // Set when first enabled: only earnings from then on give spins.
      startAt: { type: Date, default: null },
      weights: { type: [Number], default: () => [...DEFAULT_SPIN_WEIGHTS] },
    },
    // Pack opening + card album (rules in utils/collection.js). Off until an admin enables it.
    collection: {
      enabled: { type: Boolean, default: false },
      // Set when first enabled: only earnings from then on give packs.
      startAt: { type: Date, default: null },
      odds: {
        common: { type: Number, default: DEFAULT_COLLECTION_ODDS.common },
        rare: { type: Number, default: DEFAULT_COLLECTION_ODDS.rare },
        super: { type: Number, default: DEFAULT_COLLECTION_ODDS.super },
      },
      prizeCoins: { type: Number, default: DEFAULT_PRIZE_COINS },
      // Free packs for users who register after the feature was first switched on.
      welcomePacks: { type: Number, default: 0 },
    },
    // Block C — Offerwall Provider Registry
    offerwallProviders: {
      type: [
        {
          id: { type: String, required: true },
          label: { type: String, required: true },
          enabled: { type: Boolean, default: false },
          conversionRatio: { type: Number, default: 100 },
          secretConfigured: { type: Boolean, default: false },
          iframeUrl: { type: String, default: '' },
          offerwallUrl: { type: String, default: '' },
          placementId: { type: String, default: '' },
          // Optional provider-specific earning hold policy. Only active when
          // holdEnabled is true; otherwise the global earningHoldConfig applies.
          holdEnabled: { type: Boolean, default: false },
          holdDays: { type: Number, default: 30, min: 0 },
          holdThreshold: { type: Number, default: 0, min: 0 },
          // Admin-controlled display order (lower shows first). null = unset and
          // resolved to the current array index on read for old documents.
          order: { type: Number, default: null },
          category: {
            type: String,
            enum: ['surveys', 'gaming', 'mixed'],
            default: 'mixed'
          }
        }
      ],
      // Only offerwalls that are really integrated. The 8 design-only walls
      // (torox, primeearn, ayet, adtowall, revu, adgem, adscend; CPX came back as a real one) were removed
      // on Harun's request (2026-11-28); add a real one back here and in
      // getSingleton's stdProviders when it is integrated.
      default: [
        { id: 'goodpicks', label: 'Goodpicks', enabled: true, conversionRatio: 100, secretConfigured: false, order: 0, category: 'gaming' },
        { id: 'lootably', label: 'Lootably', enabled: true, conversionRatio: 100, secretConfigured: false, order: 1, category: 'mixed', placementId: process.env.LOOTABLY_PLACEMENT_ID || '', iframeUrl: process.env.LOOTABLY_IFRAME_URL || '', offerwallUrl: process.env.LOOTABLY_OFFERWALL_URL || '' },
        { id: 'theoremreach', label: 'TheoremReach', enabled: false, conversionRatio: 100, secretConfigured: false, order: 2, category: 'surveys' },
        { id: 'cpx', label: 'CPX Research', enabled: false, conversionRatio: 100, secretConfigured: false, order: 3, category: 'surveys' },
        { id: 'arcscale', label: 'ArcScale Media', enabled: false, conversionRatio: 100, secretConfigured: false, order: 4, category: 'mixed' },
      ]
    },
    // Block D — Leaderboard Configuration
    // Now supports N-rank visible slots and N-rank reward tiers (independently configurable)
    leaderboardConfig: {
      daily: {
        enabled: { type: Boolean, default: false },
        visibleSlots: { type: Number, default: 25, min: 5, max: 100 },
        rewardedRanks: { type: Number, default: 3, min: 0, max: 100 },
        rewardTiers: { type: [Number], default: [5000, 2500, 1000] },
        lastResetAt: { type: Date, default: null },
        nextConfig: {
          isScheduled: { type: Boolean, default: false },
          visibleSlots: { type: Number, default: 25, min: 5, max: 100 },
          rewardedRanks: { type: Number, default: 3, min: 0, max: 100 },
          rewardTiers: { type: [Number], default: [5000, 2500, 1000] },
        }
      },
      weekly: {
        enabled: { type: Boolean, default: false },
        visibleSlots: { type: Number, default: 25, min: 5, max: 100 },
        rewardedRanks: { type: Number, default: 3, min: 0, max: 100 },
        rewardTiers: { type: [Number], default: [20000, 10000, 5000] },
        lastResetAt: { type: Date, default: null },
        nextConfig: {
          isScheduled: { type: Boolean, default: false },
          visibleSlots: { type: Number, default: 25, min: 5, max: 100 },
          rewardedRanks: { type: Number, default: 3, min: 0, max: 100 },
          rewardTiers: { type: [Number], default: [20000, 10000, 5000] },
        }
      },
      monthly: {
        enabled: { type: Boolean, default: false },
        visibleSlots: { type: Number, default: 25, min: 5, max: 100 },
        rewardedRanks: { type: Number, default: 3, min: 0, max: 100 },
        rewardTiers: { type: [Number], default: [100000, 50000, 25000] },
        lastResetAt: { type: Date, default: null },
        nextConfig: {
          isScheduled: { type: Boolean, default: false },
          visibleSlots: { type: Number, default: 25, min: 5, max: 100 },
          rewardedRanks: { type: Number, default: 3, min: 0, max: 100 },
          rewardTiers: { type: [Number], default: [100000, 50000, 25000] },
        }
      },
    },
    // Show/Hide Global Stats on the Homepage
    // When false, the "Total Members" and "Total Paid Out" cards are hidden from users.
    // Tracking and counting always continue in the background — this is visibility only.
    showGlobalStats: {
      type: Boolean,
      default: false,
    },
    // When true: only users with a German IP see books in the withdrawal section
    // When false: all users worldwide can see and order books
    booksGermanyOnly: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

// Static method: always fetch (or create) the singleton Settings document
settingsSchema.statics.getSingleton = async function () {
  let settings = await this.findOne({ _singleton: 'platform_settings' });
  if (!settings) {
    settings = await this.create({ _singleton: 'platform_settings' });
  } else if (settings.offerwallProviders) {
    // Re-added on every load if missing, so keep this list to real offerwalls only.
    const stdProviders = [
      { id: 'goodpicks', label: 'Goodpicks', enabled: true, conversionRatio: 100, secretConfigured: false, order: 0, category: 'gaming' },
      { id: 'lootably', label: 'Lootably', enabled: true, conversionRatio: 100, secretConfigured: false, order: 1, category: 'mixed', placementId: process.env.LOOTABLY_PLACEMENT_ID || '', iframeUrl: process.env.LOOTABLY_IFRAME_URL || '', offerwallUrl: process.env.LOOTABLY_OFFERWALL_URL || '' },
      { id: 'theoremreach', label: 'TheoremReach', enabled: false, conversionRatio: 100, secretConfigured: false, order: 2, category: 'surveys' },
      { id: 'cpx', label: 'CPX Research', enabled: false, conversionRatio: 100, secretConfigured: false, order: 3, category: 'surveys' },
        { id: 'arcscale', label: 'ArcScale Media', enabled: false, conversionRatio: 100, secretConfigured: false, order: 4, category: 'mixed' },
    ];
    let modified = false;
    for (const p of stdProviders) {
      if (!settings.offerwallProviders.some(existing => existing.id === p.id)) {
        settings.offerwallProviders.push(p);
        modified = true;
      }
    }
    // Backfill display order for pre-existing providers (non-destructive: uses
    // the current array index so the visible order is unchanged for old installs).
    if (ensureOfferwallOrder(settings.offerwallProviders)) {
      modified = true;
    }
    const lootably = settings.offerwallProviders.find(existing => existing.id === 'lootably');
    if (lootably) {
      if (!lootably.placementId && process.env.LOOTABLY_PLACEMENT_ID) {
        lootably.placementId = process.env.LOOTABLY_PLACEMENT_ID;
        modified = true;
      }
      if (!lootably.iframeUrl && process.env.LOOTABLY_IFRAME_URL) {
        lootably.iframeUrl = process.env.LOOTABLY_IFRAME_URL;
        modified = true;
      }
      if (!lootably.offerwallUrl && process.env.LOOTABLY_OFFERWALL_URL) {
        lootably.offerwallUrl = process.env.LOOTABLY_OFFERWALL_URL;
        modified = true;
      }
    }
    if (modified) {
      await settings.save();
    }
  }
  return settings;
};

module.exports = mongoose.model('Settings', settingsSchema);
