const express = require('express');
const { getOfferImages } = require('../utils/offerImages');
const router = express.Router();
const https = require('https');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const Settings = require('../models/Settings');
const PromoCode = require('../models/PromoCode');
const { verifyToken } = require('../middlewares/authMiddleware');
const { buildTheoremReachWallUrl } = require('../services/offerwalls/theoremReach');
const { buildCpxWallUrl } = require('../services/offerwalls/cpx');
const { buildArcscaleWallUrl } = require('../services/offerwalls/arcscale');
const { fraudCheck } = require('../middlewares/fraudCheck');
const notify = require('../utils/notify');
const { emitWalletUpdate } = require('../utils/walletEvents');
const { broadcastNewEarning } = require('../utils/earningFeed');
const { notifyAdmins } = require('../utils/adminNotify');
const {
  ACTIVE_EARNING_STATUSES,
  REAL_OFFER_EARNING_TYPES,
  getActiveRealOfferEarningMatch,
  getCompletedRealOfferEarningMatch,
  getEarningHoldDecision,
} = require('../utils/earningTypes');
const { sortOfferwallProviders } = require('../utils/offerwallOrder');
const { createTremendousWithdrawal, payoutOptions, payoutConfig, WithdrawalError } = require('../services/payouts/withdrawal');
const { createCryptoWithdrawal, cryptoOptions } = require('../services/payouts/cryptoCoins');

/* ─────────────────────────────────────────────────────────────────
   UTILITY: Fetch live USD rates via CoinGecko (free, no key needed)
   Returns { ltc: <usd_per_ltc> }
   Falls back to a cached value if the API call fails.
───────────────────────────────────────────────────────────────── */
let rateCache = { ltc: null, fetchedAt: 0 };
const RATE_TTL_MS = 5 * 60 * 1000; // 5-minute cache

async function getLitecoinRate() {
  const now = Date.now();
  if (rateCache.ltc && now - rateCache.fetchedAt < RATE_TTL_MS) {
    return rateCache.ltc;
  }

  return new Promise((resolve) => {
    const options = {
      hostname: 'api.coingecko.com',
      path: '/api/v3/simple/price?ids=litecoin&vs_currencies=usd',
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'GPT-WalletTracker-Backend/1.0.0'
      },
    };

    const req = https.get(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          const rate = json?.litecoin?.usd;
          if (rate) {
            rateCache = { ltc: rate, fetchedAt: Date.now() };
            resolve(rate);
          } else {
            console.warn('[rate] CoinGecko returned unexpected structure:', data);
            resolve(rateCache.ltc || 80); // fallback
          }
        } catch (e) {
          console.warn('[rate] Parse error:', e.message);
          resolve(rateCache.ltc || 80); // fallback
        }
      });
    });

    req.on('error', (e) => {
      console.warn('[rate] Network error fetching LTC rate:', e.message);
      resolve(rateCache.ltc || 80); // fallback
    });

    req.setTimeout(5000, () => {
      req.destroy();
      resolve(rateCache.ltc || 80); // fallback on timeout
    });
  });
}

/* ─────────────────────────────────────────────────────────────────
   GET /api/wallet/settings
   Returns: withdrawal methods, fee %, coins-per-USD, live LTC rate
───────────────────────────────────────────────────────────────── */
router.get('/settings', verifyToken, async (req, res) => {
  try {
    const settings = await Settings.getSingleton();
    const ltcRateUSD = await getLitecoinRate();
    // TheoremReach, CPX and ArcScale wall links are signed per user, so they are built here.
    const wallUser = settings.offerwallProviders.some((p) => ['theoremreach', 'cpx', 'arcscale'].includes(p.id) && p.enabled)
      ? await User.findOne({ firebaseUid: req.user.uid }).select('_id')
      : null;
    const offerwalls = settings.offerwallProviders
      .filter((p) => p.enabled)
      .map((provider) => {
        const pObj = provider.toObject ? provider.toObject() : { ...provider };
        if (pObj.id === 'lootably') {
          pObj.placementId = pObj.placementId || process.env.LOOTABLY_PLACEMENT_ID || '';
          pObj.iframeUrl = pObj.iframeUrl || process.env.LOOTABLY_IFRAME_URL || '';
          pObj.offerwallUrl = pObj.offerwallUrl || process.env.LOOTABLY_OFFERWALL_URL || '';
        }
        if (pObj.id === 'theoremreach') {
          pObj.iframeUrl = buildTheoremReachWallUrl(wallUser?._id);
        }
        if (pObj.id === 'cpx') {
          pObj.iframeUrl = buildCpxWallUrl(wallUser?._id);
        }
        if (pObj.id === 'arcscale') {
          pObj.iframeUrl = buildArcscaleWallUrl(wallUser?._id);
        }
        // Internal hold policy is admin-only; never expose it publicly.
        delete pObj.holdEnabled;
        delete pObj.holdDays;
        delete pObj.holdThreshold;
        return pObj;
      });
    const orderedOfferwalls = sortOfferwallProviders(offerwalls);
    const settingsPayload = {
      withdrawalFeePercent: settings.withdrawalFeePercent,
      withdrawalMethods: settings.withdrawalMethods.filter((m) => m.enabled),
      offerwalls: orderedOfferwalls,
      coinsPerUSD: settings.coinsPerUSD,
      exchangeRates: { ltcUSD: ltcRateUSD },
    };

    res.status(200).json({
      success: true,
      ...settingsPayload,
      settings: settingsPayload,
    });
  } catch (error) {
    console.error('[/api/wallet/settings] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch wallet settings' });
  }
});

/* ─────────────────────────────────────────────────────────────────
   GET /api/wallet/affiliate-stats
   Returns: totalAffiliates, totalAffiliateEarnings, last30DaysEarnings
───────────────────────────────────────────────────────────────── */
router.get('/affiliate-stats', verifyToken, async (req, res) => {
  try {
    // Always load settings first so referralPercentage is always available
    const settings = await Settings.getSingleton();
    const globalPct = settings.referralConfig?.globalPercentage ?? 5;

    // Use firebaseUid (consistent with all other wallet routes)
    const user = await User.findOne({ firebaseUid: req.user.uid });
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const totalAffiliates = await User.countDocuments({ referredBy: user._id });

    // Calculate last 30 days earnings from referrals
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const [thirtyDaysStats, pendingStats] = await Promise.all([
      Transaction.aggregate([
        {
          $match: {
            userId: user._id,
            transactionType: 'referral_reward',
            status: 'completed',
            createdAt: { $gte: thirtyDaysAgo }
          }
        },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]),
      // Also sum all currently held (pending) referral commissions
      Transaction.aggregate([
        {
          $match: {
            userId: user._id,
            transactionType: 'referral_reward',
            status: 'hold',
          }
        },
        {
          $group: {
            _id: null,
            total: { $sum: '$amount' },
            count: { $sum: 1 }
          }
        }
      ])
    ]);

    const last30DaysEarnings = thirtyDaysStats.length > 0 ? thirtyDaysStats[0].total : 0;
    const pendingCommissions = pendingStats.length > 0 ? pendingStats[0].total : 0;
    const pendingCount = pendingStats.length > 0 ? pendingStats[0].count : 0;

    // Use user's personal override if set, otherwise the global platform setting
    const effectivePct = (user.referralPercentage != null)
      ? user.referralPercentage
      : globalPct;

    res.status(200).json({
      success: true,
      totalAffiliates,
      totalAffiliateEarnings: user.referralEarnings || 0,
      last30DaysEarnings,
      pendingCommissions,
      pendingCount,
      referralPercentage: effectivePct,
    });
  } catch (error) {
    console.error('[/api/wallet/affiliate-stats] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch affiliate stats' });
  }
});

/* ─────────────────────────────────────────────────────────────────
   GET /api/wallet/referred-users
   Returns: List of users referred by this user
───────────────────────────────────────────────────────────────── */
router.get('/referred-users', verifyToken, async (req, res) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user.uid });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 20));

    const query = { referredBy: user._id };

    const [referredUsers, total] = await Promise.all([
      User.find(query)
        .select('displayName totalEarned commissionGenerated createdAt updatedAt avatarUrl photoURL')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      User.countDocuments(query)
    ]);

    res.status(200).json({
      success: true,
      referredUsers: referredUsers.map(u => ({
        _id: u._id,
        displayName: u.displayName || 'Anonymous',
        avatarUrl: u.avatarUrl || null,
        totalEarned: u.totalEarned,
        referralEarnings: u.commissionGenerated || 0,
        createdAt: u.createdAt,
        updatedAt: u.updatedAt
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasMore: page * limit < total,
      }
    });
  } catch (error) {
    console.error('[/api/wallet/referred-users] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch referred users' });
  }
});

/* ─────────────────────────────────────────────────────────────────
   GET /api/wallet/history
   Query params:
     page    (default 1)
     limit   (default 20, max 50)
     type    (filter by transactionType, or 'all')
───────────────────────────────────────────────────────────────── */
router.get('/history', verifyToken, async (req, res) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user.uid });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 20));
    const type = req.query.type || 'all';

    const query = { userId: user._id };
    if (type !== 'all') {
      if (type === 'chargeback') {
        query.status = 'reversed';
        query.method = { $ne: 'book' }; // Exclude book orders from chargebacks – they show in Transaction History instead
      } else if (type.includes(',')) {
        query.transactionType = { $in: type.split(',') };
      } else {
        query.transactionType = type;
      }
    }

    const [transactions, total, earnedResult, withdrawnResult, pendingCount] = await Promise.all([
      Transaction.find(query)
        .populate({
          path: 'linkedTransactionId',
          select: 'userId',
          populate: { path: 'userId', select: 'avatarUrl photoURL displayName' }
        })
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Transaction.countDocuments(query),
      Transaction.aggregate([
        {
          $match: {
            userId: user._id,
            amount: { $gt: 0 },
            description: { $not: /^Withdrawal Refund/ }
          }
        },
        { $group: { _id: null, total: { $sum: "$amount" } } }
      ]),
      Transaction.aggregate([
        { $match: { userId: user._id, transactionType: 'withdrawal', status: { $nin: ['rejected', 'cancelled', 'failed'] } } },
        { $group: { _id: null, total: { $sum: "$amount" } } }
      ]),
      Transaction.countDocuments({ userId: user._id, transactionType: 'withdrawal', status: 'pending' })
    ]);

    const totalEarned = earnedResult.length > 0 ? earnedResult[0].total : 0;
    const totalWithdrawn = withdrawnResult.length > 0 ? Math.abs(withdrawnResult[0].total) : 0;

    res.status(200).json({
      success: true,
      balance: user.walletBalance,
      transactions,
      offerImages: await getOfferImages(transactions),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasMore: page * limit < total,
      },
      stats: {
        totalEarned,
        totalWithdrawn,
        pendingCount
      }
    });
  } catch (error) {
    console.error('[/api/wallet/history] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch wallet history' });
  }
});

/* ─────────────────────────────────────────────────────────────────
   GET /api/wallet/payout-options
   Tremendous options for the country of the caller's IP, with limits.
───────────────────────────────────────────────────────────────── */
router.get('/payout-options', verifyToken, async (req, res) => {
  try {
    const settings = await Settings.getSingleton();
    const { catalog, config, ...payload } = await payoutOptions(req, settings);
    res.status(200).json({ success: true, ...payload });
  } catch (error) {
    console.error('[/api/wallet/payout-options] Error:', error.message);
    res.status(502).json({ success: false, error: 'Payout options are not available right now' });
  }
});

/* ─────────────────────────────────────────────────────────────────
   GET /api/wallet/crypto-options
   Coins the admin switched on (max 4) with their minimum and fee. Off = { enabled: false }.
───────────────────────────────────────────────────────────────── */
router.get('/crypto-options', verifyToken, async (req, res) => {
  try {
    const settings = await Settings.getSingleton();
    res.status(200).json({ success: true, ...cryptoOptions(settings) });
  } catch (error) {
    console.error('[/api/wallet/crypto-options] Error:', error.message);
    res.status(500).json({ success: false, error: 'Crypto options are not available right now' });
  }
});

/* ─────────────────────────────────────────────────────────────────
   POST /api/wallet/withdraw
   Body: { method, amount (in coins), payoutDestination }
   
   Flow:
   1. Load Settings (fee %, coinsPerUSD, method minimums)
   2. Validate method is enabled and amount ≥ minimum (in coins)
   3. Fetch live LTC rate if method is litecoin
   4. Calculate fee
   5. Verify user has enough balance
   6. Atomically deduct balance
   7. Create Transaction record (status: pending)
───────────────────────────────────────────────────────────────── */
router.post('/withdraw', verifyToken, fraudCheck('withdrawal', 'full'), async (req, res) => {
  try {
    const { method, amount, payoutDestination, brand } = req.body;

    // --- 0. Check fraud status ---
    const withdrawUser = await User.findOne({ firebaseUid: req.user.uid });
    if (withdrawUser && withdrawUser.fraudStatus === 'blocked') {
      return res.status(403).json({ success: false, error: 'Your account has been flagged for suspicious activity. Please contact support.' });
    }

    // --- Crypto coin (switch in Admin > Settings): the browser names the coin, the server checks everything else ---
    if (req.body.coin) {
      if (!withdrawUser) return res.status(404).json({ success: false, error: 'User not found' });
      const settings = await Settings.getSingleton();
      const { transaction, user, completed, dailyCapReached } = await createCryptoWithdrawal({ req, settings, user: withdrawUser, body: req.body });
      broadcastNewEarning({ transaction, user });
      if (dailyCapReached) {
        await notify(user._id, 'withdrawal_update', 'Daily automatic limit reached', 'You reached the daily limit for automatic payouts. This payout is waiting for a manual review.', { txId: transaction._id });
      } else if (!completed) {
        await notify(user._id, 'withdrawal_submitted', 'Withdrawal Pending', `Your payout of ${Math.abs(transaction.amount)} coins is pending.`, { txId: transaction._id });
      } else {
        await notify(user._id, 'withdrawal_approved', 'Withdrawal Approved!', `Your payout of ${Math.abs(transaction.amount)} coins has been sent.`, { txId: transaction._id });
      }
      return res.status(200).json({
        success: true,
        message: completed ? 'Payout sent' : 'Withdrawal request submitted',
        transaction: {
          _id: transaction._id,
          amount: Math.abs(transaction.amount),
          fee: transaction.fee,
          method: transaction.method,
          payoutDestination: transaction.payoutDestination,
          status: completed ? 'completed' : 'pending',
        },
        newBalance: user.walletBalance,
      });
    }

    // --- Tremendous option: the browser names the product, the server checks everything else ---
    if (req.body.productId) {
      if (!withdrawUser) return res.status(404).json({ success: false, error: 'User not found' });
      const settings = await Settings.getSingleton();
      const result = await createTremendousWithdrawal({ req, settings, user: withdrawUser, body: req.body });
      const { transaction, user, completed, dailyCapReached } = result;
      broadcastNewEarning({ transaction, user });
      if (dailyCapReached) {
        await notify(user._id, 'withdrawal_update', 'Daily automatic limit reached', 'You reached the daily limit for automatic payouts. This payout is waiting for a manual review.', { txId: transaction._id });
      } else if (!completed) {
        await notify(user._id, 'withdrawal_submitted', 'Withdrawal Pending', `Your payout of ${Math.abs(transaction.amount)} coins is pending.`, { txId: transaction._id });
      }
      if (completed) {
        await notify(user._id, 'withdrawal_approved', 'Withdrawal Approved!', `Your payout of ${Math.abs(transaction.amount)} coins has been sent.`, { txId: transaction._id });
      }
      return res.status(200).json({
        success: true,
        message: completed ? 'Payout sent' : 'Withdrawal request submitted',
        transaction: {
          _id: transaction._id,
          amount: Math.abs(transaction.amount),
          fee: transaction.fee,
          method: transaction.method,
          payoutDestination: transaction.payoutDestination,
          status: completed ? 'completed' : 'pending',
        },
        newBalance: user.walletBalance,
      });
    }

    // --- 1. Basic input validation ---
    if (!method || !amount || !payoutDestination) {
      return res.status(400).json({ success: false, error: 'method, amount, and payoutDestination are required' });
    }

    const amountNum = Number(amount);
    if (isNaN(amountNum) || amountNum <= 0) {
      return res.status(400).json({ success: false, error: 'Amount must be a positive number' });
    }

    // --- 2. Load settings ---
    const settings = await Settings.getSingleton();
    const methodConfig = settings.withdrawalMethods.find((m) => m.id === method && m.enabled);
    // With Tremendous on, PayPal and gift cards only go through its options.
    if (!methodConfig || (method !== 'litecoin' && payoutConfig(settings).enabled)) {
      return res.status(400).json({ success: false, error: `Withdrawal method "${method}" is not available` });
    }

    // --- 3. Compute minimum in coins + fetch live rate if needed ---
    const { coinsPerUSD } = settings;
    const feePercent = methodConfig.feePercent !== undefined ? methodConfig.feePercent : (settings.withdrawalFeePercent || 0);
    let ltcRateUSD = null;
    let exchangeRateSnapshot = {};

    if (method === 'litecoin') {
      ltcRateUSD = await getLitecoinRate();
      exchangeRateSnapshot = { ltcUSD: ltcRateUSD, fetchedAt: new Date().toISOString() };
    }

    // Minimum coins = method.minUSD * coinsPerUSD (giftcard uses fixed voucher amounts selected by user)
    if (method !== 'giftcard') {
      const minimumCoins = methodConfig.minUSD * coinsPerUSD;
      if (amountNum < minimumCoins) {
        return res.status(400).json({
          success: false,
          error: `Minimum withdrawal for ${methodConfig.label} is ${minimumCoins.toLocaleString()} Coins ($${methodConfig.minUSD} USD)`,
        });
      }
    }

    // --- 4. Calculate fee ---
    const feeCoins = Math.ceil(amountNum * (feePercent / 100));
    const totalDeduction = amountNum; // fee is included
    const netAmount = amountNum - feeCoins;

    // --- 5. Load user ---
    const user = await User.findOne({ firebaseUid: req.user.uid });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    if (user.walletBalance < totalDeduction) {
      return res.status(400).json({
        success: false,
        error: `Insufficient balance. You need ${totalDeduction.toLocaleString()} Coins but have ${user.walletBalance.toLocaleString()} Coins`,
      });
    }

    // --- 6. Atomic balance deduction ---
    const updatedUser = await User.findOneAndUpdate(
      { _id: user._id, walletBalance: { $gte: totalDeduction } },
      { $inc: { walletBalance: -totalDeduction } },
      { returnDocument: 'after' }
    );

    if (!updatedUser) {
      return res.status(409).json({ success: false, error: 'Balance changed during request. Please try again.' });
    }

    // --- 7. Create Transaction record ---
    const transaction = await Transaction.create({
      userId: user._id,
      transactionType: 'withdrawal',
      amount: -netAmount, // negative = deduction
      fee: feeCoins,
      balanceAfter: updatedUser.walletBalance,
      description: `Withdrawal via ${methodConfig.label} — ${payoutDestination}`,
      status: 'pending',
      method,
      payoutDestination,
      metadata: {
        feePercent,
        coinsPerUSD,
        exchangeRateSnapshot,
        ...(brand && { brand }),
      },
    });
    // Live Feed for everyone (payout destination is stripped by the feed).
    broadcastNewEarning({ transaction, user: updatedUser });
    await notify(user._id, 'withdrawal_submitted', 'Withdrawal Pending', `Your payout of ${netAmount} coins is pending.`, { txId: transaction._id });

    res.status(200).json({
      success: true,
      message: 'Withdrawal request submitted',
      transaction: {
        _id: transaction._id,
        amount: netAmount,
        fee: feeCoins,
        method,
        payoutDestination,
        status: 'pending',
      },
      newBalance: updatedUser.walletBalance,
    });
  } catch (error) {
    if (error instanceof WithdrawalError) {
      return res.status(error.status).json({ success: false, error: error.message });
    }
    console.error('[/api/wallet/withdraw] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to process withdrawal' });
  }
});

/* ─────────────────────────────────────────────────────────────────
   DAILY BONUS HELPERS — Global UTC calendar-day cycle
   The "day" aligns with UTC midnight, same as the daily leaderboard reset.
   Everyone shares the same day boundary; no personal 24h timers.
────────────────────────────────────────────────────────────────── */

/** Returns the UTC midnight that started the current calendar day */
function utcDayStart(date) {
  const d = date || new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** Returns the UTC midnight that will start the NEXT calendar day */
function nextUtcMidnight(date) {
  const d = date || new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1));
}

/**
 * Returns true if two Date values fall on the same UTC calendar day.
 */
function sameUtcDay(a, b) {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth()    === b.getUTCMonth()    &&
    a.getUTCDate()     === b.getUTCDate()
  );
}

/**
 * Derives the live streak & claim-eligibility for a user.
 *
 * Rules:
 *  • Claimed today (same UTC day)  → alreadyClaimed = true, wait until tomorrow midnight
 *  • Claimed yesterday (UTC day-1) → eligible to claim today, streak continues
 *  • Claimed 2+ UTC days ago       → streak broken, reset to 0, eligible now
 *  • Never claimed                 → streak = 0, eligible now
 */
function getDailyBonusState(user, now) {
  const nowDate     = now || new Date();
  const todayStart  = utcDayStart(nowDate);
  const tomorrowMidnight = nextUtcMidnight(nowDate);

  let streak       = user.dailyBonusStreak || 0;
  let alreadyClaimed = false;
  let nextClaimAt  = null;
  let streakBroken = false;

  if (user.lastDailyBonusClaim) {
    const lastClaim = new Date(user.lastDailyBonusClaim);
    const lastClaimDayStart = utcDayStart(lastClaim);

    if (sameUtcDay(lastClaim, nowDate)) {
      // Claimed today — locked until next UTC midnight
      alreadyClaimed = true;
      nextClaimAt    = tomorrowMidnight.toISOString();
    } else {
      // How many full UTC days ago was the last claim?
      const daysDiff = Math.round(
        (todayStart.getTime() - lastClaimDayStart.getTime()) / (24 * 60 * 60 * 1000)
      );

      if (daysDiff === 1) {
        // Claimed exactly yesterday — streak is still alive, eligible now
        // streak stays as-is; will be incremented on actual claim
      } else {
        // Missed at least one day → streak broken
        streak       = 0;
        streakBroken = true;
      }
    }
  }

  // Earnings are always counted from the start of today's UTC day
  const windowStart = todayStart;

  return { streak, alreadyClaimed, nextClaimAt, streakBroken, windowStart, tomorrowMidnight };
}

/* ─────────────────────────────────────────────────────────────────
   GET /api/wallet/daily-bonus-status
   Polling endpoint for daily bonus state.
 ───────────────────────────────────────────────────────────────── */
router.get('/daily-bonus-status', verifyToken, async (req, res) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user.uid });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const settings = await Settings.getSingleton();
    const now = new Date();

    const { streak, alreadyClaimed, nextClaimAt, windowStart } = getDailyBonusState(user, now);

    // The next streak day the user will claim (or is about to claim if not yet claimed)
    // If already claimed today: next claim is tomorrow at streak+1
    // If not yet claimed:       next claim is today at streak+1
    let nextStreakToClaim = streak + 1;
    if (nextStreakToClaim > 30) nextStreakToClaim = 1;

    // Dynamic reward calculations for 30-day streak
    const getRewardForDay = (streakDay) => {
      const rd = settings?.rewardEngine?.dailyBonusReward;
      if (rd && rd.length >= streakDay) return rd[streakDay - 1];
      if (streakDay === 10) return 500;
      if (streakDay === 20) return 1000;
      if (streakDay === 30) return 2500;
      return 100 + ((streakDay - 1) * 10);
    };

    const getGateForDay = (streakDay) => {
      const rd = settings?.rewardEngine?.dailyBonusEarnGate;
      if (rd && rd.length >= streakDay) return rd[streakDay - 1];
      return 1000;
    };

    let earnedToday = 0;
    if (!alreadyClaimed) {
      const earnedResult = await Transaction.aggregate([
        {
          // Held rewards count too: bigger offers are usually on hold.
          $match: getActiveRealOfferEarningMatch({
            userId: user._id,
            createdAt: { $gte: windowStart }
          })
        },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]);
      earnedToday = earnedResult.length > 0 ? earnedResult[0].total : 0;
    }

    // Not yet claimed: reward/gate/progress of the upcoming claim (nextStreakToClaim).
    // Already claimed: today stays complete at 100% with the reward that was just
    // claimed (day `streak`), even if today's earnings were charged back later.
    // The streak is not affected by chargebacks; tomorrow is day streak+1.
    const todayStreakDay = alreadyClaimed ? (streak || 1) : nextStreakToClaim;
    const required     = getGateForDay(todayStreakDay);
    if (alreadyClaimed) earnedToday = required;
    const gateUnlocked = alreadyClaimed || earnedToday >= required;
    const rewardToday  = getRewardForDay(todayStreakDay);

    // The claim after today's: tomorrow when already claimed, otherwise the day after the next claim
    let nextDayStreak = todayStreakDay + 1;
    if (nextDayStreak > 30) nextDayStreak = 1;
    const rewardTomorrow = getRewardForDay(nextDayStreak);

    const rewardDay10 = getRewardForDay(10);
    const rewardDay20 = getRewardForDay(20);
    const rewardDay30 = getRewardForDay(30);

    res.status(200).json({
      success: true,
      alreadyClaimed,
      gateUnlocked,
      earned: earnedToday,
      required,
      // When already claimed: show the streak the user just earned (current DB value = streak)
      // When not yet claimed: show the streak they currently have (same DB value = streak)
      streak,
      longestStreak: Math.max(user.dailyBonusLongestStreak || 0, streak),
      rewardToday,
      rewardTomorrow,
      rewardDay10,
      rewardDay20,
      rewardDay30,
      nextClaimAt,
      // No personal expiry timer — the global UTC midnight is the only deadline
      expiresAt: null,
      cycleResetAt: nextUtcMidnight(now).toISOString(),
    });
  } catch (error) {
    console.error('[/api/wallet/daily-bonus-status] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch status' });
  }
});

/* ─────────────────────────────────────────────────────────────────
   POST /api/wallet/daily-bonus
   Securely credits daily progression bonus using Atomic Mongo locks.
   Day boundary = UTC midnight (same as leaderboard daily reset).
 ───────────────────────────────────────────────────────────────── */
router.post('/daily-bonus', verifyToken, async (req, res) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user.uid });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const now = new Date();

    // 1. Check eligibility using the global UTC day cycle
    const { streak: currentStreak, alreadyClaimed, windowStart } = getDailyBonusState(user, now);

    if (alreadyClaimed) {
      return res.status(400).json({ success: false, error: 'Daily bonus already claimed today. Come back after midnight UTC.' });
    }

    const settings = await Settings.getSingleton();

    // 2. Compute the new streak value this claim will set
    let streak = currentStreak + 1;
    if (streak > 30) streak = 1;

    // Dynamic reward calculations for 30-day streak
    const getRewardForDay = (streakDay) => {
      const rd = settings?.rewardEngine?.dailyBonusReward;
      if (rd && rd.length >= streakDay) return rd[streakDay - 1];
      if (streakDay === 10) return 500;
      if (streakDay === 20) return 1000;
      if (streakDay === 30) return 2500;
      return 100 + ((streakDay - 1) * 10);
    };

    const getGateForDay = (streakDay) => {
      const rd = settings?.rewardEngine?.dailyBonusEarnGate;
      if (rd && rd.length >= streakDay) return rd[streakDay - 1];
      return 1000;
    };

    // 3. EARN GATE — real offer earnings (credited or on hold) within today's UTC day
    const earnedResult = await Transaction.aggregate([
      {
        $match: getActiveRealOfferEarningMatch({
          userId: user._id,
          createdAt: { $gte: windowStart }
        })
      },
      { $group: { _id: null, total: { $sum: '$amount' } } }
    ]);
    const earnedToday  = earnedResult.length > 0 ? earnedResult[0].total : 0;
    const requiredEarn = getGateForDay(streak);

    if (earnedToday < requiredEarn) {
      return res.status(200).json({
        success: false,
        gateRequired: true,
        earned: earnedToday,
        required: requiredEarn
      });
    }

    const rewardAmount = getRewardForDay(streak);
    const newLongestStreak = Math.max(user.dailyBonusLongestStreak || 0, streak);
    const holdDecision = getEarningHoldDecision(settings, rewardAmount, now);

    // 4. ATOMIC update — optimistic lock on lastDailyBonusClaim prevents double-claims
    const updatedUser = await User.findOneAndUpdate(
      { _id: user._id, lastDailyBonusClaim: user.lastDailyBonusClaim },
      {
        // NOTE: totalEarned is intentionally NOT incremented here.
        // Daily bonuses are not real earnings and must not count toward VIP progress.
        $inc: { walletBalance: holdDecision.walletCredit },
        $set: {
          lastDailyBonusClaim: now,
          dailyBonusStreak: streak,
          dailyBonusLongestStreak: newLongestStreak,
          dailyBonusTimerStart: null, // legacy field — keep clearing it
        },
      },
      { returnDocument: 'after' }
    );

    if (!updatedUser) {
      return res.status(409).json({ success: false, error: 'Claim concurrent conflict. Try again.' });
    }

    if (holdDecision.walletCredit > 0) {
      emitWalletUpdate(updatedUser.firebaseUid, updatedUser.walletBalance);
    }

    // 5. Archive Transaction
    const dailyBonusTx = await Transaction.create({
      userId: user._id,
      transactionType: 'daily_bonus',
      amount: rewardAmount,
      balanceAfter: updatedUser.walletBalance,
      description: `Daily Bonus Claim (Streak: ${streak} Days)`,
      status: holdDecision.status,
      holdUntil: holdDecision.holdUntil,
      ...(holdDecision.status === 'hold' && { metadata: { walletApplied: false } }),
    });
    broadcastNewEarning({ transaction: dailyBonusTx, user: updatedUser });

    const nextClaimAt = nextUtcMidnight(now).toISOString();

    res.status(200).json({
      success: true,
      message: holdDecision.status === 'hold'
        ? `Claimed +${rewardAmount} Coins (on hold for ${holdDecision.holdDays} day(s))!`
        : `Claimed +${rewardAmount} Coins!`,
      rewardAmount,
      streak,
      balance: updatedUser.walletBalance,
      status: holdDecision.status,
      holdUntil: holdDecision.holdUntil,
      nextClaimAt
    });
  } catch (error) {
    console.error('[/api/wallet/daily-bonus] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to process daily claim' });
  }
});

/* ─────────────────────────────────────────────────────────────────
   POST /api/wallet/redeem-promo
   Body: { code: "PROMO25" }
───────────────────────────────────────────────────────────────── */
router.post('/redeem-promo', verifyToken, async (req, res) => {
  try {
    const { code } = req.body;
    if (!code) return res.status(400).json({ success: false, error: 'Code is required' });

    const user = await User.findOne({ firebaseUid: req.user.uid });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const normalizedCode = code.trim().toUpperCase();

    // Find and check code validity
    const promo = await PromoCode.findOne({ code: normalizedCode, isActive: true });
    if (!promo) {
      return res.status(400).json({ success: false, error: 'Invalid code' });
    }

    if (promo.expiresAt && new Date() > promo.expiresAt) {
      return res.status(400).json({ success: false, error: 'Code expired' });
    }

    if (promo.usedBy.includes(user._id)) {
      return res.status(400).json({ success: false, error: 'Already redeemed' });
    }

    if (promo.maxUses !== 0 && promo.usedCount >= promo.maxUses) {
      return res.status(400).json({ success: false, error: 'Code fully used' });
    }

    // ── Check minimum 7-day earnings requirement ──────────────────────
    if (promo.minEarningsLast7Days > 0) {
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

      const earningsResult = await Transaction.aggregate([
        {
          $match: {
            userId: user._id,
            amount: { $gt: 0 },
            status: { $in: [...ACTIVE_EARNING_STATUSES] },
            createdAt: { $gte: sevenDaysAgo },
            description: { $not: /^Withdrawal Refund/ }
          }
        },
        {
          $group: {
            _id: null,
            totalEarned: { $sum: '$amount' }
          }
        }
      ]);

      const earned7Days = earningsResult.length > 0 ? earningsResult[0].totalEarned : 0;

      if (earned7Days < promo.minEarningsLast7Days) {
        return res.status(400).json({
          success: false,
          error: `You need to earn ${promo.minEarningsLast7Days} coins in the last 7 days to use this code. You have earned ${Math.floor(earned7Days)} so far.`,
          errorType: 'min_earnings'
        });
      }
    }

    // Atomic update
    const updatedPromo = await PromoCode.findOneAndUpdate(
      {
        _id: promo._id,
        isActive: true,
        $or: [
          { maxUses: 0 },
          { usedCount: { $lt: promo.maxUses > 0 ? promo.maxUses : 999999999 } }
        ],
        usedBy: { $ne: user._id }
      },
      {
        $inc: { usedCount: 1 },
        $push: { usedBy: user._id }
      },
      { new: true }
    );

    if (!updatedPromo) {
      return res.status(400).json({ success: false, error: 'Code no longer available or already redeemed' });
    }

    const updatedUser = await User.findOneAndUpdate(
      { _id: user._id },
      // NOTE: totalEarned is intentionally NOT incremented here.
      // Promo codes are bonuses and must not count toward VIP progress.
      { $inc: { walletBalance: promo.rewardCoins } },
      { new: true }
    );
    // Push live balance to browser
    emitWalletUpdate(updatedUser.firebaseUid, updatedUser.walletBalance);

    const promoTx = await Transaction.create({
      userId: user._id,
      transactionType: 'promo_code',
      amount: promo.rewardCoins,
      balanceAfter: updatedUser.walletBalance,
      description: `Promo Code: ${normalizedCode}`,
      status: 'completed',
    });
    broadcastNewEarning({ transaction: promoTx, user: updatedUser });

    res.status(200).json({
      success: true,
      coinsEarned: promo.rewardCoins,
      newBalance: updatedUser.walletBalance
    });
  } catch (error) {
    console.error('[/api/wallet/redeem-promo] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to redeem promo code' });
  }
});

/* ─────────────────────────────────────────────────────────────────
   GET /api/wallet/dashboard-stats
   Fetch lifetime stats for the dashboard (e.g. Total Offers Completed)
───────────────────────────────────────────────────────────────── */
router.get('/dashboard-stats', verifyToken, async (req, res) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user.uid });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    // Aggregate to count and sum real offer earning transactions
    const result = await Transaction.aggregate([
      {
        $match: getCompletedRealOfferEarningMatch({
          userId: user._id,
        })
      },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          totalEarned: { $sum: '$amount' }
        }
      }
    ]);

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const result30 = await Transaction.aggregate([
      {
        $match: {
          userId: user._id,
          transactionType: { $in: REAL_OFFER_EARNING_TYPES },
          amount: { $gt: 0 },
          status: 'completed',
          createdAt: { $gte: thirtyDaysAgo },
          description: { $not: /^Withdrawal Refund/ }
        }
      },
      {
        $group: {
          _id: null,
          totalEarned: { $sum: '$amount' }
        }
      }
    ]);

    const resultLifetime = await Transaction.aggregate([
      {
        $match: {
          userId: user._id,
          transactionType: { $in: REAL_OFFER_EARNING_TYPES },
          amount: { $gt: 0 },
          status: 'completed',
          description: { $not: /^Withdrawal Refund/ }
        }
      },
      {
        $group: {
          _id: null,
          totalEarned: { $sum: '$amount' }
        }
      }
    ]);

    const stats = result.length > 0 ? result[0] : { count: 0, totalEarned: 0 };
    const stats30 = result30.length > 0 ? result30[0] : { totalEarned: 0 };
    const statsLifetime = resultLifetime.length > 0 ? resultLifetime[0] : { totalEarned: 0 };

    res.status(200).json({
      success: true,
      totalTasksCompleted: stats.count,
      totalCoinsFromOffers: stats.totalEarned,
      earnings30Days: stats30.totalEarned,
      totalEarnedLifetime: statsLifetime.totalEarned
    });
  } catch (error) {
    console.error('[/api/wallet/dashboard-stats] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch dashboard stats' });
  }
});

/* ─────────────────────────────────────────────────────────────────
   POST /api/wallet/history/:id/submit-proof
   Allows user to submit proof (text/image) for a specific transaction
   that is in 'hold' or 'pending' state.
───────────────────────────────────────────────────────────────── */
router.post('/history/:id/submit-proof', verifyToken, async (req, res) => {
  try {
    const { proofText, proofImage } = req.body;
    const user = await User.findOne({ firebaseUid: req.user.uid });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const transaction = await Transaction.findOne({ _id: req.params.id, userId: user._id });
    if (!transaction) return res.status(404).json({ success: false, error: 'Transaction not found' });

    if (!['hold', 'pending', 'rejected'].includes(transaction.status)) { // added rejected in case admin rejected proof and asked to resubmit
      return res.status(400).json({ success: false, error: 'Proof submission is not allowed for this transaction status.' });
    }

    // Attach proof to metadata
    const metadata = transaction.metadata || {};
    metadata.userProof = {
      text: proofText || '',
      imageUrl: proofImage || '',
      submittedAt: new Date().toISOString()
    };

    transaction.metadata = metadata;
    // If it was hold or rejected, change to pending so admin knows it's ready for review
    if (['hold', 'rejected'].includes(transaction.status)) {
      transaction.status = 'pending';
    }

    // Must mark modified for Mixed types
    transaction.markModified('metadata');
    await transaction.save();

    // Add admin notification
    await notifyAdmins({
      category: 'offerwalls', // or maybe 'users' or 'security'? offerwalls is fine if it's offers
      type: 'proof_submitted',
      message: `User ${user.username} submitted proof for transaction ${transaction.description}.`,
      permissionRequired: 'manage_offerwalls', 
      metadata: { userId: user._id, transactionId: transaction._id }
    });

    res.status(200).json({ success: true, message: 'Proof submitted successfully', transaction });
  } catch (error) {
    console.error('[/api/wallet/history/:id/submit-proof] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to submit proof' });
  }
});

// ── GET /api/wallet/pending-earnings ──────────────────────────────────────────
// Returns all of the current user's 'hold' transactions so they can see
// pending earnings before they're officially credited to their wallet.
const express_pending = require('express');
router.get('/pending-earnings', verifyToken, async (req, res) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user.uid });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const now = new Date();

    const holds = await Transaction.find({
      userId: user._id,
      status: 'hold',
    })
      .populate({
        path: 'linkedTransactionId',
        select: 'userId',
        populate: { path: 'userId', select: 'avatarUrl photoURL displayName' }
      })
      .sort({ createdAt: -1 }).lean();

    // Annotate each hold with computed fields for the frontend
    const annotated = holds.map(tx => {
      const releaseDate = tx.holdUntil ? new Date(tx.holdUntil) : null;
      const msRemaining = releaseDate ? Math.max(0, releaseDate - now) : 0;
      const daysRemaining = releaseDate ? Math.ceil(msRemaining / (1000 * 60 * 60 * 24)) : 0;
      return {
        ...tx,
        releaseDate,
        daysRemaining,
        isReadyToRelease: releaseDate ? releaseDate <= now : false,
      };
    });

    // Split affiliate holds from regular holds
    const affiliateHolds = annotated.filter(tx => tx.transactionType === 'referral_reward');
    const regularHolds   = annotated.filter(tx => tx.transactionType !== 'referral_reward');

    const totalPendingCoins = annotated.reduce((sum, tx) => sum + tx.amount, 0);

    res.json({
      success: true,
      affiliateHolds,
      regularHolds,
      offerImages: await getOfferImages(regularHolds),
      totalPendingCoins,
      totalCount: annotated.length,
    });
  } catch (error) {
    console.error('[/api/wallet/pending-earnings] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch pending earnings' });
  }
});

module.exports = router;
