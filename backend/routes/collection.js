const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Settings = require('../models/Settings');
const { verifyToken } = require('../middlewares/authMiddleware');
const { RARITIES, resolveCollectionConfig } = require('../utils/collection');
const { broadcastNewEarning } = require('../utils/earningFeed');
const { claimAlbumPrize, getCollectionStatus, openPack } = require('../services/collection/collectionService');

// Starts reading the settings while the login is being checked: every database
// round trip is time the user waits.
const withSettings = (req, res, next) => {
  if (req.headers?.authorization) {
    req.settingsPromise = Settings.getSingleton();
    req.settingsPromise.catch(() => {}); // awaited (and reported) by the route
  }
  next();
};
const readSettings = (req) => req.settingsPromise || Settings.getSingleton();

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
router.get('/status', withSettings, verifyToken, async (req, res) => {
  try {
    const config = resolveCollectionConfig(await readSettings(req));
    if (!config.enabled) return res.json({ success: true, enabled: false });
    const user = req.userRecord || await User.findOne({ firebaseUid: req.user.uid }).select('_id');
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    const status = await getCollectionStatus({
      userId: user._id, startAt: config.startAt, welcomePacks: config.welcomePacks,
    });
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
router.post('/open', (req, res, next) => { req.timingStart = Date.now(); next(); }, withSettings, verifyToken, async (req, res) => {
  try {
    const authMs = Date.now() - req.timingStart;
    // Both at once: every database round trip is time the user waits.
    const [settings, user] = await Promise.all([
      readSettings(req),
      req.userRecord || User.findOne({ firebaseUid: req.user.uid }).select('_id createdAt'),
    ]);
    const config = resolveCollectionConfig(settings);
    if (!config.enabled) return res.status(404).json({ success: false, error: 'Card collection is not available.' });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const playStart = Date.now();
    const result = await openPack({
      userId: user._id, userCreatedAt: user.createdAt, config, settings,
    });
    const playMs = Date.now() - playStart;
    if (Date.now() - req.timingStart > 1000) console.warn('[timing] collection/open total=%dms auth=%dms setup=%dms play=%dms', Date.now() - req.timingStart, authMs, playStart - req.timingStart - authMs, playMs);

    res.json({
      success: true,
      cards: result.drawn.map(({ cardId, rarity, isNew }) => ({ id: cardId, rarity, isNew })),
      packs: result.packs,
      progressCoins: result.progressCoins,
      coinsPerPack: result.coinsPerPack,
      uniqueOwned: result.uniqueOwned,
      totalCards: result.totalCards,
      albumFull: result.albumFull,
    });
  } catch (error) {
    fail(res, error, '/api/collection/open');
  }
});

// POST /api/collection/claim - claim the album prize. Body ignored: the server
// checks that all cards are owned and that the prize was not claimed before.
router.post('/claim', verifyToken, async (req, res) => {
  try {
    const settings = await Settings.getSingleton();
    const config = resolveCollectionConfig(settings);
    if (!config.enabled) return res.status(404).json({ success: false, error: 'Card collection is not available.' });
    const user = await User.findOne({ firebaseUid: req.user.uid }).select('_id');
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const { prize } = await claimAlbumPrize({ userId: user._id, config, settings });
    broadcastNewEarning({ transaction: prize.transaction, user: prize.user });

    res.json({
      success: true,
      prize: {
        amount: prize.transaction.amount,
        status: prize.hold.status,
        holdDays: prize.hold.holdDays,
        balance: prize.user.walletBalance,
      },
    });
  } catch (error) {
    fail(res, error, '/api/collection/claim');
  }
});

module.exports = router;
