// The public Live Feed is pushed: when a transaction (or a name / picture) changes, the
// server loads the newest rows once and sends them to all open pages, but only if the
// feed really looks different. No page has to ask on a timer.
const mongoose = require('mongoose');
const {
  FEED_EARNING_TYPES,
  FEED_STATUSES,
  FEED_WITHDRAWAL_STATUSES,
  scrubTransaction,
  sanitizePublicWithdrawal,
} = require('./earningFeed');
const { SPIN_FEED_DELAY_MS, SPIN_FEED_MIN_COINS } = require('./cashSpin');
const { COLLECTION_FEED_MIN_COINS } = require('./collection');

// Also used by GET /api/public/recent-earnings, so push and page load show the same rows.
async function loadRecentFeed({ limit = 20, skip = 0 } = {}) {
  const rows = await mongoose.model('Transaction').find({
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

  return rows.map((row) => {
    // If the user was deleted, handle gracefully
    const tx = row.userId ? row : { ...row, userId: { displayName: 'Unknown', avatarUrl: '', isPrivate: true } };
    let visible = tx.userId.isPrivate ? scrubTransaction(tx) : tx;
    // Withdrawals never expose the payout destination (email / wallet address).
    if (tx.transactionType === 'withdrawal') visible = sanitizePublicWithdrawal(visible);
    return visible;
  });
}

// Many changes in a short time become one query. The wait also lets a database
// transaction commit before we read.
const WAIT_MS = 1500;

function createFeedPush({ load = loadRecentFeed, getIo = () => global.__io, waitMs = WAIT_MS, spinMs = SPIN_FEED_DELAY_MS + 1000 } = {}) {
  let soon = null;
  let later = null;
  let lastSent = null;

  const run = async () => {
    try {
      const io = getIo();
      if (!io) return;
      const rows = await load();
      const now = JSON.stringify(rows);
      if (now === lastSent) return;
      lastSent = now;
      io.emit('feedRows', rows);
    } catch (error) {
      console.warn('[feedPush] failed:', error.message);
    }
  };

  return function feedChanged({ spin = false } = {}) {
    if (!getIo()) return;
    if (!soon) soon = setTimeout(() => { soon = null; run(); }, waitMs).unref();
    // A spin win may only appear after the reel has stopped: look again then.
    if (spin) {
      clearTimeout(later);
      later = setTimeout(run, spinMs).unref();
    }
  };
}

module.exports = { loadRecentFeed, createFeedPush, feedChanged: createFeedPush() };
