const crypto = require('crypto');

// TheoremReach survey wall (docs: publisher dashboard -> app -> "Test Server
// Callback" / "HMAC SHA-1 Encoded Hash Creation", and theoremreach.com/docs/web).
//
// Signature (entry link and reward callback): HMAC-SHA1 of the full URL without
// the hash parameter, keyed with the app's secret key, Base64 with + -> -,
// / -> _ and the padding removed.
//
// Reward callback (GET): user_id, reward (app currency = TaskMint coins, set by
// the app's exchange rate), currency (USD), tx_id (credit once per tx_id), hash,
// reversal=true for a chargeback, debug=true for test calls that must not credit.
// A 200 answer acknowledges; anything else is sent again.

const ENTRY_URL = 'https://theoremreach.com/respondent_entry/direct';

const readEnv = (env, key) => String(env?.[key] || '').trim();

const signTheoremReachUrl = (url, secret) => crypto
  .createHmac('sha1', secret)
  .update(url)
  .digest('base64')
  .replace(/\+/g, '-')
  .replace(/\//g, '_')
  .replace(/=/g, '');

const isTheoremReachConfigured = (env = process.env) => Boolean(
  readEnv(env, 'THEOREMREACH_API_KEY') &&
  readEnv(env, 'THEOREMREACH_SECRET_KEY') &&
  readEnv(env, 'THEOREMREACH_CALLBACK_URL')
);

// The signed wall link for one user. Built on the server only: the secret never
// reaches the browser. Returns '' while the keys are missing.
const buildTheoremReachWallUrl = (userId, { env = process.env, now = Date.now() } = {}) => {
  const apiKey = readEnv(env, 'THEOREMREACH_API_KEY');
  const secret = readEnv(env, 'THEOREMREACH_SECRET_KEY');
  if (!apiKey || !secret || !userId) return '';
  const id = String(userId);
  const url = `${ENTRY_URL}?api_key=${encodeURIComponent(apiKey)}&user_id=${encodeURIComponent(id)}&transaction_id=${encodeURIComponent(`${id}-${now}`)}`;
  return `${url}&hash=${signTheoremReachUrl(url, secret)}`;
};

// What TheoremReach signed: the callback URL exactly as entered in the dashboard
// (THEOREMREACH_CALLBACK_URL) plus the raw query string without `hash`. The raw
// string is used so that re-encoding by Express can not change the signed bytes.
const theoremReachSignedString = (req, callbackUrl) => {
  const original = String(req?.originalUrl || req?.url || '');
  const questionIndex = original.indexOf('?');
  const rawQuery = questionIndex === -1 ? '' : original.slice(questionIndex + 1);
  const kept = rawQuery.split('&').filter((pair) => pair && pair.split('=')[0] !== 'hash');
  const base = String(callbackUrl).split('?')[0];
  return `${base}${kept.length ? `?${kept.join('&')}` : ''}`;
};

const verifyTheoremReachCallback = (req, { env = process.env } = {}) => {
  const secret = readEnv(env, 'THEOREMREACH_SECRET_KEY');
  const callbackUrl = readEnv(env, 'THEOREMREACH_CALLBACK_URL');
  if (!secret) return { passed: false, reason: 'THEOREMREACH_SECRET_KEY is not configured.' };
  if (!callbackUrl) return { passed: false, reason: 'THEOREMREACH_CALLBACK_URL is not configured.' };
  if (Object.values(req?.query || {}).some((value) => typeof value !== 'string')) {
    return { passed: false, reason: 'Repeated or non-scalar parameters are not allowed.' };
  }
  const supplied = req?.query?.hash;
  if (!supplied) return { passed: false, reason: 'Signature is missing.' };

  const expected = Buffer.from(signTheoremReachUrl(theoremReachSignedString(req, callbackUrl), secret));
  const received = Buffer.from(String(supplied));
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
    return { passed: false, reason: 'Signature mismatch.' };
  }
  return { passed: true, reason: '' };
};

const isTrue = (value) => ['true', '1'].includes(String(value || '').toLowerCase());

const parseTheoremReachCallback = (req) => {
  const query = req?.query || {};
  const userId = String(query.user_id || '').trim();
  const txId = String(query.tx_id || '').trim();
  const debug = isTrue(query.debug);

  // Test calls from the dashboard must never move money.
  if (debug) {
    return { ok: true, kind: 'ignore', userId, baseId: txId || 'debug', transactionId: txId || 'debug', providerUnits: null };
  }
  if (!userId || !txId || txId.length > 128) return { ok: false, reason: 'Missing user_id or tx_id.' };

  const offerTitle = isTrue(query.offer)
    ? String(query.offer_name || '').trim()
    : (isTrue(query.profiler) ? 'Profile Survey' : 'Survey');
  const common = { ok: true, userId, baseId: txId, transactionId: txId, offerTitle };

  // A reversal repeats the original tx_id with negative amounts.
  if (isTrue(query.reversal)) return { ...common, kind: 'reversal', providerUnits: null };

  const reward = String(query.reward ?? '').trim();
  if (!/^\d+(\.\d+)?$/.test(reward)) return { ok: false, reason: 'Invalid reward amount.' };
  const coins = Math.floor(Number(reward));
  if (coins < 1) return { ...common, kind: 'ignore', providerUnits: reward };
  return { ...common, kind: 'credit', providerUnits: reward, platformCoins: coins };
};

module.exports = {
  ENTRY_URL,
  buildTheoremReachWallUrl,
  isTheoremReachConfigured,
  parseTheoremReachCallback,
  signTheoremReachUrl,
  theoremReachSignedString,
  verifyTheoremReachCallback,
};
