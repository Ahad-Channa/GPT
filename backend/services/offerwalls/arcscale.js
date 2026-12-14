const crypto = require('crypto');

// ArcScale Media offerwall (docs: https://arcscalemedia.com/docs).
//
// Wall link:  https://arcscalemedia.com/offerwall/<token>?uid=<user id>
//   The offerwall can require signed user IDs: &sig = hex HMAC-SHA256 of the uid,
//   keyed with the offerwall's signing key (ARCSCALE_SIGNING_KEY).
//
// Postback: the signed JSON delivery (used when the postback URL has no {macros}).
//   POST, headers X-ArcScale-Signature / X-ArcScale-Timestamp / X-ArcScale-Event,
//   signature = hex HMAC-SHA256 over `${timestamp}.${raw body}` with the postback
//   secret (ARCSCALE_POSTBACK_SECRET). The signature covers the user and the amount,
//   so no IP allowlist is needed (ArcScale publishes no IPs).
//   status: pending (ignored) -> approved (credit) or rejected (chargeback of an
//   approved conversion). `test: true` never moves money. Amounts are USD cents:
//   payout_cents is what the USER earns; 1,000 TaskMint coins = $1 -> cents * 10.
const WALL_URL = 'https://arcscalemedia.com/offerwall';
const COINS_PER_CENT = 10;
const MAX_TIMESTAMP_AGE_MS = 60 * 60 * 1000;

const readEnv = (env, key) => String(env?.[key] || '').trim();

const hmacHex = (key, value) => crypto.createHmac('sha256', key).update(value).digest('hex');

const safeEqualHex = (a, b) => {
  const left = Buffer.from(String(a ?? '').toLowerCase());
  const right = Buffer.from(String(b ?? '').toLowerCase());
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

// Returns '' while the wall token is missing or the user id has characters the wall refuses.
const buildArcscaleWallUrl = (userId, { env = process.env } = {}) => {
  const token = readEnv(env, 'ARCSCALE_WALL_TOKEN');
  const uid = String(userId || '');
  if (!/^[A-Za-z0-9_-]+$/.test(token) || !/^[A-Za-z0-9_.-]+$/.test(uid)) return '';
  const signingKey = readEnv(env, 'ARCSCALE_SIGNING_KEY');
  const sig = signingKey ? `&sig=${hmacHex(signingKey, uid)}` : '';
  return `${WALL_URL}/${token}?uid=${encodeURIComponent(uid)}${sig}`;
};

const isArcscaleConfigured = (env = process.env) => Boolean(readEnv(env, 'ARCSCALE_POSTBACK_SECRET'));

// The timestamp format is not documented: accept unix seconds, unix milliseconds or ISO.
const timestampMs = (value) => {
  const text = String(value || '').trim();
  if (/^\d+(\.\d+)?$/.test(text)) {
    const number = Number(text);
    return number > 1e12 ? number : number * 1000;
  }
  const parsed = Date.parse(text);
  return Number.isNaN(parsed) ? null : parsed;
};

const verifyArcscalePostback = (req, { env = process.env, now = Date.now() } = {}) => {
  const secret = readEnv(env, 'ARCSCALE_POSTBACK_SECRET');
  if (!secret) return { passed: false, reason: 'ARCSCALE_POSTBACK_SECRET is not configured.' };
  const raw = req?.rawBody;
  if (!Buffer.isBuffer(raw) || !raw.length) return { passed: false, reason: 'The raw request body is missing.' };

  const signature = req?.headers?.['x-arcscale-signature'];
  const timestamp = req?.headers?.['x-arcscale-timestamp'];
  if (typeof signature !== 'string' || typeof timestamp !== 'string' || !signature || !timestamp) {
    return { passed: false, reason: 'Signature or timestamp header is missing.' };
  }
  if (!safeEqualHex(signature, hmacHex(secret, `${timestamp}.${raw.toString('utf8')}`))) {
    return { passed: false, reason: 'Signature mismatch.' };
  }
  const sentAt = timestampMs(timestamp);
  if (sentAt === null) return { passed: false, reason: 'The timestamp header is not understood.' };
  if (Math.abs(now - sentAt) > MAX_TIMESTAMP_AGE_MS) return { passed: false, reason: 'The timestamp is too old.' };
  return { passed: true, reason: '' };
};

const text = (value, max = 160) => String(value ?? '').trim().slice(0, max);

const parseArcscalePostback = (req) => {
  const body = req?.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, reason: 'The body is not a JSON object.' };

  const userId = text(body.sub_id || body.s1, 64);
  const conversionId = text(body.conversion_id, 128);
  const status = text(body.status, 20).toLowerCase();
  if (!userId || !conversionId) return { ok: false, reason: 'Missing sub_id or conversion_id.' };

  const common = {
    ok: true,
    userId,
    baseId: conversionId,
    transactionId: conversionId,
    offerTitle: text(body.offer_title),
    stepLabel: text(body.step_title),
  };

  // Test postbacks, free steps and "being checked" conversions never move money.
  if (body.test === true || body.test === 1 || body.test === '1' || body.test === 'true') {
    return { ...common, kind: 'ignore', providerUnits: null };
  }
  if (text(body.type, 20).toLowerCase() === 'step' || status === 'step_completed' || status === 'pending') {
    return { ...common, kind: 'ignore', providerUnits: null };
  }
  if (status === 'rejected') return { ...common, kind: 'reversal', providerUnits: null };
  // Anything else than "approved" must never move money.
  if (status !== 'approved') return { ok: false, reason: 'Unknown status.' };

  const cents = body.payout_cents;
  if (!Number.isSafeInteger(cents) || cents < 0) return { ok: false, reason: 'Invalid payout_cents.' };
  if (cents === 0) return { ...common, kind: 'ignore', providerUnits: '0' };
  return { ...common, kind: 'credit', providerUnits: String(cents), platformCoins: cents * COINS_PER_CENT };
};

module.exports = {
  COINS_PER_CENT,
  MAX_TIMESTAMP_AGE_MS,
  WALL_URL,
  buildArcscaleWallUrl,
  isArcscaleConfigured,
  parseArcscalePostback,
  verifyArcscalePostback,
};
