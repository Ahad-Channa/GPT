const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const Settings = require('../models/Settings');
const { buildCpxWallUrl } = require('../services/offerwalls/cpx');

const env = { CPX_APP_ID: '111', CPX_HASH_KEY: 'hash-key' };
const read = (p) => fs.readFileSync(path.join(__dirname, '..', '..', p), 'utf8');

test('CPX wall link is signed as documented and never carries the key', () => {
  const url = buildCpxWallUrl('user1', { env });
  const hash = crypto.createHash('md5').update('user1-hash-key').digest('hex');
  assert.equal(url, `https://offers.cpx-research.com/index.php?app_id=111&ext_user_id=user1&secure_hash=${hash}`);
  assert.ok(!url.includes('hash-key'));
  assert.equal(buildCpxWallUrl('user1', { env: { CPX_APP_ID: '111' } }), '');
  assert.equal(buildCpxWallUrl(undefined, { env }), '');
});

test('the browser no longer builds an unsigned CPX link', () => {
  assert.doesNotMatch(read('frontend/src/utils/providerUrl.js'), /cpx-research\.com|CPX_APP_ID/);
  assert.match(read('backend/routes/wallet.js'), /pObj\.iframeUrl = buildCpxWallUrl\(wallUser\?\._id\)/);
});

test('CPX is registered switched off under Surveys and is not a removable dummy', () => {
  const provider = new Settings().offerwallProviders.find((p) => p.id === 'cpx');
  assert.equal(provider.enabled, false);
  assert.equal(provider.category, 'surveys');
  const { DUMMY_OFFERWALL_IDS } = require('../scripts/remove-dummy-offerwalls');
  assert.ok(!DUMMY_OFFERWALL_IDS.includes('cpx'));
});

const { cpxSecureHash, parseCpxPostback, verifyCpxPostback } = require('../services/offerwalls/cpx');
const { resolveEnabledAdapter } = require('../services/offerwalls/adapters');

const request = (query = {}, ip = '157.90.97.92') => ({
  query: { status: '1', trans_id: 't1', user_id: 'u1', amount_local: '700.00', hash: cpxSecureHash('t1', 'hash-key'), ...query },
  ip,
  app: { get: () => 1 },
  socket: { remoteAddress: ip },
});

test('a CPX postback needs the right hash AND a CPX server address', () => {
  assert.equal(verifyCpxPostback(request(), { env }).passed, true);
  assert.equal(verifyCpxPostback(request({}, '::ffff:157.90.97.92'), { env }).passed, true);
  assert.equal(verifyCpxPostback(request({}, '2a01:04f8:0d0a:30ff:0:0:0:2'), { env }).passed, true);
  assert.equal(verifyCpxPostback(request({}, '203.0.113.9'), { env }).passed, false);
  assert.equal(verifyCpxPostback(request({ hash: cpxSecureHash('t2', 'hash-key') }), { env }).passed, false);
  assert.equal(verifyCpxPostback(request({ hash: undefined }), { env }).passed, false);
  assert.equal(verifyCpxPostback(request({ user_id: ['a', 'b'] }), { env }).passed, false);
  assert.equal(verifyCpxPostback(request(), { env: { ...env, CPX_POSTBACK_ALLOWED_IPS: '<ips here>' } }).passed, false);
});

test('CPX status 1 credits coins, status 2 reverses, anything else moves nothing', () => {
  const credit = parseCpxPostback(request());
  assert.deepEqual([credit.kind, credit.platformCoins, credit.baseId], ['credit', 700, 't1']);
  assert.equal(parseCpxPostback(request({ status: '2' })).kind, 'reversal');
  assert.equal(parseCpxPostback(request({ amount_local: '0.40' })).kind, 'ignore');
  assert.equal(parseCpxPostback(request({ status: '3' })).ok, false);
  assert.equal(parseCpxPostback(request({ amount_local: '-5' })).ok, false);
  assert.equal(parseCpxPostback(request({ user_id: '' })).ok, false);
  assert.equal(parseCpxPostback(request({ type: 'out' })).offerTitle, 'Screen-out Bonus');
});

test('the CPX adapter stays off without the env switch and the hash key', () => {
  const on = { ...env, OFFERWALL_ADAPTER_CPX_ENABLED: 'true' };
  assert.equal(resolveEnabledAdapter('cpx', { env: on }).id, 'cpx');
  assert.equal(resolveEnabledAdapter('cpx', { env }), null);
  assert.equal(resolveEnabledAdapter('cpx', { env: { OFFERWALL_ADAPTER_CPX_ENABLED: 'true' } }), null);
});
