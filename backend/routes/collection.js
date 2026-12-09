const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Settings = require('../models/Settings');
const { verifyToken } = require('../middlewares/authMiddleware');
const { RARITIES, resolveCollectionConfig } = require('../utils/collection');
const { broadcastNewEarning } = require('../utils/earningFeed');
const { getCollectionStatus, openPack } = require('../services/collection/collectionService');

// The reveal animation needs a few seconds; the Live Feed must not show the prize earlier.
const FEED_DELAY_MS = 9000;

const fail = (res, error, label) => {
  if (error.status) {
    return res.status(error.status).json({ success: false, error: error.message, code: error.code });
  }
  console.error(`[${label}] Error:`, error);
  return res.status(500).json({ success: false, error: 'Card collection is not available right now.' });
};

// GET /api/collection/config - is the feature on? (menu link)
router.get('/config', verifyToken, async (req, res) => {
  try {
    const { enabled } = resolveCollectionConfig(await Settings.getSingleton());
    res.json({ success: true, enabled });
  } catch (error) {
    fail(res, error, '/api/collection/config');
  }
});

// GET /api/collection/status - the user's packs, cards and the visible rules
router.get('/status', verifyToken, async (req, res) => {
  try {
    const config = resolveCollectionConfig(await Settings.getSingleton());
    if (!config.enabled) return res.json({ success: true, enabled: false });
    const user = await User.findOne({ firebaseUid: req.user.uid }).select('_id');
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    const status = await getCollectionStatus({ userId: user._id, startAt: config.startAt });
    res.json({
      success: true,
      enabled: true,
      odds: config.odds,
      rarities: RARITIES,
      prizeCoins: config.prizeCoins,
      ...status,
    });
  } catch (error) {
    fail(res, error, '/api/collection/status');
  }
});

// POST /api/collection/open - open one pack. The request body is ignored on
// purpose: the server alone decides which cards the user gets.
router.post('/open', verifyToken, async (req, res) => {
  try {
    const settings = await Settings.getSingleton();
    const config = resolveCollectionConfig(settings);
    if (!config.enabled) return res.status(404).json({ success: false, error: 'Card collection is not available.' });
    const user = await User.findOne({ firebaseUid: req.user.uid }).select('_id');
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const result = await openPack({ userId: user._id, config, settings });

    if (result.prize) {
      setTimeout(
        () => broadcastNewEarning({ transaction: result.prize.transaction, user: result.prize.user }),
        FEED_DELAY_MS
      ).unref?.();
    }

    res.json({
      success: true,
      cards: result.drawn.map(({ cardId, rarity, isNew }) => ({ id: cardId, rarity, isNew })),
      packs: result.packs,
      progressCoins: result.progressCoins,
      coinsPerPack: result.coinsPerPack,
      uniqueOwned: result.uniqueOwned,
      totalCards: result.totalCards,
      prize: result.prize
        ? {
          amount: result.prize.transaction.amount,
          status: result.prize.hold.status,
          holdDays: result.prize.hold.holdDays,
          balance: result.prize.user.walletBalance,
        }
        : null,
    });
  } catch (error) {
    fail(res, error, '/api/collection/open');
  }
});

module.exports = router;
