const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const Settings = require('../models/Settings');
const {
  ACTIVE_EARNING_STATUSES,
  REAL_OFFER_EARNING_TYPES,
} = require('../utils/earningTypes');
const Faq = require('../models/Faq');

const {
  FEED_EARNING_TYPES,
  FEED_STATUSES,
  FEED_WITHDRAWAL_STATUSES,
  scrubTransaction,
  sanitizePublicWithdrawal,
} = require('../utils/earningFeed');
const { SPIN_FEED_DELAY_MS, SPIN_FEED_MIN_COINS } = require('../utils/cashSpin');
const { COLLECTION_FEED_MIN_COINS } = require('../utils/collection');
const { getOfferImages } = require('../utils/offerImages');

// ── GET /api/public/user/:id ──────────────────────────────────────────────────
// Returns a user's public profile data and their recent completed offers.
router.get('/user/:id', async (req, res) => {
  try {
    const userId = req.params.id;

    // Check if ID is a valid ObjectId
    if (!userId.match(/^[0-9a-fA-F]{24}$/)) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const user = await User.findById(userId).lean();
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    // Only return safe public info
    const isPrivate = !!user.isPrivate;

    let earningsThisMonth = 0;
    let referredCount = 0;
    let tasksCompletedCount = 0;

    if (!isPrivate) {
      const now = new Date();
      const startOfCurrentMonth = new Date(now.getFullYear(), now.getMonth(), 1);

      const [monthResult, tasksCount, refCount] = await Promise.all([
        Transaction.aggregate([
          {
            $match: {
              userId: user._id,
              transactionType: { $in: REAL_OFFER_EARNING_TYPES },
              amount: { $gt: 0 },
              status: 'completed',
              createdAt: { $gte: startOfCurrentMonth },
              description: { $not: /^Withdrawal Refund/ }
            }
          },
          {
            $group: {
              _id: null,
              total: { $sum: '$amount' }
            }
          }
        ]),
        Transaction.countDocuments({
          userId: user._id,
          transactionType: { $in: REAL_OFFER_EARNING_TYPES },
          status: 'completed'
        }),
        User.countDocuments({ referredBy: user._id })
      ]);

      earningsThisMonth = monthResult.length > 0 ? monthResult[0].total : 0;
      tasksCompletedCount = tasksCount;
      referredCount = refCount;
    }

    const publicProfile = {
      _id: user._id,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      isPrivate,
      createdAt: user.createdAt,
      // stats only exposed for public profiles
      ...(isPrivate ? {} : {
        totalEarned: user.totalEarned || 0,
        earningsThisMonth,
        referredCount,
        tasksCompletedCount,
      }),
    };

    // If private — return profile card data but NO earnings/history
    if (isPrivate) {
      return res.status(200).json({
        success: true,
        profile: publicProfile,
        recentActiveOffers: [],
      });
    }

    const settings = await Settings.findOne({}) || {};

    const validTransactionTypes = REAL_OFFER_EARNING_TYPES;

    // Fetch the user's latest 100 credited activities (public profiles only)
    const recentActiveOffers = await Transaction.find({
      userId: user._id,
      transactionType: {
        $in: validTransactionTypes
      },
      status: { $in: ACTIVE_EARNING_STATUSES },
      amount: { $gt: 0 }
    })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    res.status(200).json({
      success: true,
      profile: publicProfile,
      recentActiveOffers,
      offerImages: await getOfferImages(recentActiveOffers)
    });

  } catch (err) {
    console.error('[/api/public/user/:id] Error:', err);
    res.status(500).json({ success: false, error: 'Failed to fetch public profile' });
  }
});

// ── GET /api/public/recent-earnings ───────────────────────────────────────────
// Returns the recent earnings globally with pagination (default 20 items).
router.get('/recent-earnings', async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 50);
    const skip = Math.max(parseInt(req.query.skip) || 0, 0);

    // Same rule as the live socket broadcast (utils/earningFeed.js).
    // FEED_EARNING_TYPES includes referral_reward (affiliate earnings).
    let recentEarnings = await Transaction.find({
      $or: [
        {
          transactionType: { $in: FEED_EARNING_TYPES },
          status: { $in: FEED_STATUSES },
          amount: { $gt: 0 },
          // Rewards from test-mode offers are not shown publicly.
          'metadata.testOffer': { $ne: true }
        },
        {
          transactionType: 'spin_reward',
          status: { $in: FEED_STATUSES },
          amount: { $gte: SPIN_FEED_MIN_COINS },
          // Not before the reel has stopped (same delay as the socket event).
          createdAt: { $lte: new Date(Date.now() - SPIN_FEED_DELAY_MS) }
        },
        {
          transactionType: 'collection_reward',
          status: { $in: FEED_STATUSES },
          amount: { $gte: COLLECTION_FEED_MIN_COINS }
        },
        {
          transactionType: 'withdrawal',
          status: { $in: FEED_WITHDRAWAL_STATUSES }
        }
      ]
    })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('userId', 'displayName avatarUrl isPrivate')
      .lean();

    // Scrub data for users who have their profile set to private
    recentEarnings = recentEarnings.map(tx => {
      // If the user was deleted, handle gracefully
      if (!tx.userId) {
        tx.userId = { displayName: 'Unknown', avatarUrl: '', isPrivate: true };
      }

      let processedTx = tx;
      if (tx.userId.isPrivate) {
        processedTx = scrubTransaction(tx);
      }
      // Withdrawals never expose the payout destination (email / wallet address).
      if (tx.transactionType === 'withdrawal') {
        processedTx = sanitizePublicWithdrawal(processedTx);
      }
      return processedTx;
    });

    res.status(200).json({ success: true, earnings: recentEarnings });

  } catch (err) {
    console.error('[/api/public/recent-earnings] Error:', err);
    res.status(500).json({ success: false, error: 'Failed to fetch recent earnings' });
  }
});

// ── GET /api/public/stats ───────────────────────────────────────────────────────
// Returns global stats: total users and total amount paid out (approved withdrawals)
router.get('/stats', async (req, res) => {
  try {
    const totalUsers = await User.countDocuments();

    // Sum up all approved (completed) withdrawals using the absolute value of amount
    // to correctly tally both legacy (positive) and newer (negative) withdrawal records.
    const withdrawalStats = await Transaction.aggregate([
      { $match: { transactionType: 'withdrawal', status: 'completed' } },
      { $group: { _id: null, total: { $sum: { $abs: '$amount' } } } }
    ]);

    const totalPaidOutCoins = withdrawalStats.length > 0 ? withdrawalStats[0].total : 0;

    // Convert to USD using the global coinsPerUSD setting
    const settings = await Settings.findOne({}) || { coinsPerUSD: 1000 };
    const totalPaidOutUSD = Number((totalPaidOutCoins / settings.coinsPerUSD).toFixed(2));

    res.status(200).json({ 
      success: true, 
      totalUsers, 
      totalPaidOut: totalPaidOutUSD, 
      showGlobalStats: settings.showGlobalStats
    });
  } catch (err) {
    console.error('[/api/public/stats] Error:', err);
    res.status(500).json({ success: false, error: 'Failed to fetch public stats' });
  }
});

// ── GET /api/public/r/:code ───────────────────────────────────────────────────
// Resolves a short referral code to the referrer's user ID.
// The frontend stores this in localStorage as 'ref' and redirects to the home page.
router.get('/r/:code', async (req, res) => {
  try {
    const { code } = req.params;
    if (!code || code.length < 6) {
      return res.status(400).json({ success: false, error: 'Invalid referral code' });
    }

    const user = await User.findOne({ referralCode: code.toUpperCase() }).lean();
    if (!user) {
      return res.status(404).json({ success: false, error: 'Referral code not found' });
    }

    res.status(200).json({ success: true, referrerId: user._id });
  } catch (err) {
    console.error('[/api/public/r/:code] Error:', err);
    res.status(500).json({ success: false, error: 'Failed to resolve referral code' });
  }
});

// ── GET /api/public/legal/:slug ───────────────────────────────────────────────
// Returns a legal page (impressum, terms-of-use, privacy-policy) by slug.
// No authentication required — these are publicly visible pages.
const LegalPage = require('../models/LegalPage');

router.get('/legal/:slug', async (req, res) => {
  try {
    const { slug } = req.params;
    const validSlugs = ['impressum', 'terms-of-use', 'privacy-policy', 'affiliate-policy', 'cookie-policy'];
    if (!validSlugs.includes(slug)) {
      return res.status(404).json({ success: false, error: 'Page not found' });
    }

    const page = await LegalPage.getBySlug(slug);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.status(200).json({
      success: true,
      page: {
        slug: page.slug,
        title_en: page.title_en,
        content_en: page.content_en,
        title_de: page.title_de,
        content_de: page.content_de,
        title_fr: page.title_fr,
        content_fr: page.content_fr,
        title_es: page.title_es,
        content_es: page.content_es,
        title_ur: page.title_ur,
        content_ur: page.content_ur,
        title_ru: page.title_ru,
        content_ru: page.content_ru,
        title_pt: page.title_pt,
        content_pt: page.content_pt,
        title_it: page.title_it,
        content_it: page.content_it,
        title_pl: page.title_pl,
        content_pl: page.content_pl,
        title_tr: page.title_tr,
        content_tr: page.content_tr,
        updatedAt: page.updatedAt,
      },
    });
  } catch (err) {
    console.error('[/api/public/legal/:slug] Error:', err);
    res.status(500).json({ success: false, error: 'Failed to fetch legal page' });
  }
});

// ── GET /api/public/cookies ───────────────────────────────────────────────────
// Returns all active cookies grouped by category for public banner, settings modal & policy.
const CookieItem = require('../models/CookieItem');

router.get('/cookies', async (req, res) => {
  try {
    const cookies = await CookieItem.getOrSeedAll();
    const activeCookies = cookies.filter(c => c.isActive !== false);

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.status(200).json({
      success: true,
      cookies: activeCookies,
    });
  } catch (err) {
    console.error('[/api/public/cookies] Error:', err);
    res.status(500).json({ success: false, error: 'Failed to fetch cookies' });
  }
});

// ── GET /api/public/support-email ─────────────────────────────────────────
// Returns configured platform support email for banned modal, etc.
router.get('/support-email', async (req, res) => {
  try {
    const settings = await Settings.findOne({}) || {};
    const supportEmail = settings.supportEmail || 'support@taskmint.me';
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.status(200).json({ success: true, supportEmail });
  } catch (err) {
    console.error('[/api/public/support-email] Error:', err);
    res.status(200).json({ success: true, supportEmail: 'support@taskmint.me' });
  }
});

// ── GET /api/public/faqs ─────────────────────────────────────────────────
router.get('/faqs', async (req, res) => {
  try {
    const faqs = await Faq.find({ isActive: true }).sort({ order: 1, createdAt: 1 }).lean();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.status(200).json({ success: true, faqs });
  } catch (err) {
    console.error('[/api/public/faqs] Error:', err);
    res.status(500).json({ success: false, error: 'Failed to fetch FAQs' });
  }
});

module.exports = router;

