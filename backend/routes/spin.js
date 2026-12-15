const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Settings = require('../models/Settings');
const { verifyToken } = require('../middlewares/authMiddleware');
const { SPIN_REWARDS, resolveSpinConfig } = require('../utils/cashSpin');
const { broadcastNewEarning } = require('../utils/earningFeed');
const { getSpinStatus, playSpin } = require('../services/spin/spinService');

// The reel needs about 8 seconds; the Live Feed must not reveal the win earlier.
const FEED_DELAY_MS = 9000;

const fail = (res, error, label) => {
  if (error.status) {
    return res.status(error.status).json({ success: false, error: error.message, code: error.code });
  }
  console.error(`[${label}] Error:`, error);
  return res.status(500).json({ success: false, error: 'Cash Spin is not available right now.' });
};

// GET /api/spin/config - is the feature on? (menu link)
router.get('/config', verifyToken, async (req, res) => {
  try {
    const { enabled } = resolveSpinConfig(await Settings.getSingleton());
    res.json({ success: true, enabled });
  } catch (error) {
    fail(res, error, '/api/spin/config');
  }
});

// GET /api/spin/status - the user's spins and the possible rewards
router.get('/status', verifyToken, async (req, res) => {
  try {
    const config = resolveSpinConfig(await Settings.getSingleton());
    if (!config.enabled) return res.json({ success: true, enabled: false });
    const user = await User.findOne({ firebaseUid: req.user.uid }).select('_id');
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    const summary = await getSpinStatus({ userId: user._id, startAt: config.startAt });
    res.json({ success: true, enabled: true, rewards: SPIN_REWARDS, ...summary });
  } catch (error) {
    fail(res, error, '/api/spin/status');
  }
});

// POST /api/spin - use one spin. The request body is ignored on purpose: the
// server alone decides the reward.
router.post('/', (req, res, next) => { req.timingStart = Date.now(); next(); }, verifyToken, async (req, res) => {
  try {
    const authMs = Date.now() - req.timingStart;
    // Both at once: every database round trip is time the user waits.
    const [settings, user] = await Promise.all([
      Settings.getSingleton(),
      User.findOne({ firebaseUid: req.user.uid }).select('_id'),
    ]);
    const config = resolveSpinConfig(settings);
    if (!config.enabled) return res.status(404).json({ success: false, error: 'Cash Spin is not available.' });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const playStart = Date.now();
    const result = await playSpin({ userId: user._id, config, settings });
    const playMs = Date.now() - playStart;
    if (Date.now() - req.timingStart > 1000) console.warn('[timing] spin total=%dms auth=%dms setup=%dms play=%dms', Date.now() - req.timingStart, authMs, playStart - req.timingStart - authMs, playMs);

    // No wallet socket push here: the page refreshes the balance after "Collect".
    setTimeout(() => broadcastNewEarning({ transaction: result.transaction, user: result.user }), FEED_DELAY_MS).unref?.();

    res.json({
      success: true,
      amount: result.rewardCoins,
      status: result.hold.status,
      holdDays: result.hold.holdDays,
      balance: result.user.walletBalance,
      ...result.summary,
    });
  } catch (error) {
    fail(res, error, '/api/spin');
  }
});

module.exports = router;
