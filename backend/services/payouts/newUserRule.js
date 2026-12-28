// New users: their first payouts always wait for an admin (Harun, 28 Dec). Only after the user has had enough
// payouts completed (the number OR the dollar amount, whichever is reached first) the automatic rules apply.
// 0 switches one of the two off; both 0 = no such rule. Counts every completed withdrawal, any method.
const Transaction = require('../../models/Transaction');

const DEFAULT_MANUAL_PAYOUTS = 10;
const DEFAULT_MANUAL_USD = 0;
const MAX_ROWS = 1000;

const bounded = (value, fallback, max) => {
  const n = Number(value);
  return value !== '' && value !== null && value !== undefined && Number.isFinite(n) && n >= 0 && n <= max ? n : fallback;
};

function newUserRule(settings) {
  const raw = settings?.newUserManual || {};
  return {
    manualPayouts: Math.floor(bounded(raw.manualPayouts, DEFAULT_MANUAL_PAYOUTS, MAX_ROWS)),
    manualUSD: bounded(raw.manualUSD, DEFAULT_MANUAL_USD, 100000),
  };
}

const usdOf = (tx, coinsPerUSD) => {
  const own = tx.metadata?.tremendous?.usd ?? tx.metadata?.crypto?.usd;
  if (Number.isFinite(own)) return own;
  const rate = tx.metadata?.coinsPerUSD || coinsPerUSD;
  return rate > 0 ? Math.abs(Number(tx.amount) || 0) / rate : 0;
};

// true = the automatic rules may apply to this user.
async function isEstablishedUser(userId, settings, deps = {}) {
  const rule = newUserRule(settings);
  if (rule.manualPayouts === 0 && rule.manualUSD === 0) return true;
  const Tx = deps.Transaction || Transaction;
  const rows = await Tx.find({ userId, transactionType: 'withdrawal', status: 'completed' })
    .select('amount metadata').lean();
  if (rule.manualPayouts > 0 && rows.length >= rule.manualPayouts) return true;
  if (rule.manualUSD > 0) {
    const paid = rows.reduce((sum, tx) => sum + usdOf(tx, settings?.coinsPerUSD), 0);
    if (paid + 1e-9 >= rule.manualUSD) return true;
  }
  return false;
}

module.exports = { newUserRule, isEstablishedUser, DEFAULT_MANUAL_PAYOUTS, DEFAULT_MANUAL_USD };
