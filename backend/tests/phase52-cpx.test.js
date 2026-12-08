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
