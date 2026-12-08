const crypto = require('crypto');
const net = require('net');

const { getClientIp } = require('../../utils/geo');

// CPX Research survey wall.
// Wall link (publisher dashboard -> app -> "Info"):
//   secure_hash = md5(ext_user_id + '-' + app secure hash)
// Postback (dashboard -> app -> "Postback Settings"), GET:
//   status (1 completed, 2 canceled), trans_id (credit once; a reversal repeats
//   it with status=2), user_id, amount_local (TaskMint coins, set by the app's
//   Currency Factor), type (complete / out / bonus), hash.
//   hash = md5(trans_id + '-' + app secure hash)
// The hash covers ONLY trans_id (not the user or the amount), so a postback is
// accepted only from CPX's published server addresses as well.
// The app secure hash (CPX_HASH_KEY) stays on the server; the browser only gets
// the finished link. No email or user name is sent to CPX.
const WALL_URL = 'https://offers.cpx-research.com/index.php';
const CPX_POSTBACK_IPS = Object.freeze(['157.90.97.92', '2a01:4f8:d0a:30ff::2']);

const readEnv = (env, key) => String(env?.[key] || '').trim();

const cpxSecureHash = (value, secret) => crypto.createHash('md5').update(`${value}-${secret}`).digest('hex');

// Returns '' while the app id or the hash key is missing.
const buildCpxWallUrl = (userId, { env = process.env } = {}) => {
  const appId = readEnv(env, 'CPX_APP_ID');
  const secret = readEnv(env, 'CPX_HASH_KEY');
  if (!appId || !secret || !userId) return '';
  const id = String(userId);
  return `${WALL_URL}?app_id=${encodeURIComponent(appId)}&ext_user_id=${encodeURIComponent(id)}&secure_hash=${cpxSecureHash(id, secret)}`;
};

// CPX_POSTBACK_ALLOWED_IPS replaces the published list (if CPX changes servers).
// Anything written there that is not an IP address makes the list unusable, so a
// typo can never widen or silently drop the check.
const readCpxAllowedIps = (env = process.env) => {
  const custom = readEnv(env, 'CPX_POSTBACK_ALLOWED_IPS').split(',').map((ip) => ip.trim()).filter(Boolean);
  const entries = custom.length ? custom : CPX_POSTBACK_IPS;
  return entries.every((ip) => net.isIP(ip) !== 0) ? entries : [];
};

// BlockList compares addresses, not text, so any spelling of an IPv6 address matches.
const isAllowedIp = (ip, allowed) => {
  const address = String(ip || '').replace(/^::ffff:(?=\d+\.)/i, '');
  const family = net.isIP(address);
  if (!family) return false;
  const list = new net.BlockList();
  for (const entry of allowed) list.addAddress(entry, net.isIP(entry) === 6 ? 'ipv6' : 'ipv4');
  return list.check(address, family === 6 ? 'ipv6' : 'ipv4');
};

const isCpxConfigured = (env = process.env) => Boolean(
  readEnv(env, 'CPX_HASH_KEY') && readCpxAllowedIps(env).length
);

const verifyCpxPostback = (req, { env = process.env } = {}) => {
  const secret = readEnv(env, 'CPX_HASH_KEY');
  if (!secret) return { passed: false, reason: 'CPX_HASH_KEY is not configured.' };
  if (Object.values(req?.query || {}).some((value) => typeof value !== 'string')) {
    return { passed: false, reason: 'Repeated or non-scalar parameters are not allowed.' };
  }
  const supplied = req?.query?.hash;
  const txId = req?.query?.trans_id;
  if (!supplied || !txId) return { passed: false, reason: 'Signature or trans_id is missing.' };

  const expected = Buffer.from(cpxSecureHash(txId, secret));
  const received = Buffer.from(String(supplied).toLowerCase());
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
    return { passed: false, reason: 'Signature mismatch.' };
  }
  const clientIp = getClientIp(req);
  if (!isAllowedIp(clientIp, readCpxAllowedIps(env))) {
    return { passed: false, reason: `Source IP ${clientIp || 'unknown'} is not a CPX postback server.` };
  }
  return { passed: true, reason: '' };
};

const TITLES = { out: 'Screen-out Bonus', bonus: 'Survey Bonus' };

const parseCpxPostback = (req) => {
  const query = req?.query || {};
  const userId = String(query.user_id || '').trim();
  const txId = String(query.trans_id || '').trim();
  const status = String(query.status || '').trim();
  if (!userId || !txId || txId.length > 128) return { ok: false, reason: 'Missing user_id or trans_id.' };

  const offerTitle = TITLES[String(query.type || '').trim().toLowerCase()] || 'Survey';
  const common = { ok: true, userId, baseId: txId, transactionId: txId, offerTitle };

  if (status === '2') return { ...common, kind: 'reversal', providerUnits: null };
  // Anything else than "completed" or "canceled" must never move money.
  if (status !== '1') return { ok: false, reason: 'Unknown status.' };

  const amount = String(query.amount_local ?? '').trim();
  if (!/^\d+(\.\d+)?$/.test(amount)) return { ok: false, reason: 'Invalid reward amount.' };
  const coins = Math.floor(Number(amount));
  if (coins < 1) return { ...common, kind: 'ignore', providerUnits: amount };
  return { ...common, kind: 'credit', providerUnits: amount, platformCoins: coins };
};

module.exports = {
  CPX_POSTBACK_IPS,
  WALL_URL,
  buildCpxWallUrl,
  cpxSecureHash,
  isCpxConfigured,
  parseCpxPostback,
  readCpxAllowedIps,
  verifyCpxPostback,
};
