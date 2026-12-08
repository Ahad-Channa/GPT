const crypto = require('crypto');

// CPX Research survey wall.
// Docs: https://cpx-research.com/en/doc.php ("IFRAME TAG documentation")
//   secure_hash = md5(ext_user_id + '-' + app secure hash)
// The app secure hash (CPX_HASH_KEY) stays on the server; the browser only gets
// the finished link. No email or user name is sent to CPX.
const WALL_URL = 'https://offers.cpx-research.com/index.php';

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

module.exports = { WALL_URL, buildCpxWallUrl, cpxSecureHash };
