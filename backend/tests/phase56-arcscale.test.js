const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const Settings = require('../models/Settings');
const {
  buildArcscaleWallUrl, parseArcscalePostback, verifyArcscalePostback,
} = require('../services/offerwalls/arcscale');
const { resolveEnabledAdapter } = require('../services/offerwalls/adapters');

const env = { ARCSCALE_WALL_TOKEN: 'abc-123-token', ARCSCALE_POSTBACK_SECRET: 'post-secret', ARCSCALE_SIGNING_KEY: 'sign-key' };
const read = (p) => fs.readFileSync(path.join(__dirname, '..', '..', p), 'utf8');
const NOW = Date.parse('2026-12-14T12:00:00Z');

test('the wall link carries the user and a signature, never a key', () => {
  const sig = crypto.createHmac('sha256', 'sign-key').update('user_1').digest('hex');
  assert.equal(buildArcscaleWallUrl('user_1', { env }), `https://arcscalemedia.com/offerwall/abc-123-token?uid=user_1&sig=${sig}`);
  assert.ok(!buildArcscaleWallUrl('user_1', { env }).includes('sign-key'));
  // Without a signing key the link is still built (signing is optional on ArcScale).
  assert.equal(buildArcscaleWallUrl('u1', { env: { ARCSCALE_WALL_TOKEN: 't1' } }), 'https://arcscalemedia.com/offerwall/t1?uid=u1');
  assert.equal(buildArcscaleWallUrl('u1', { env: {} }), '');
  assert.equal(buildArcscaleWallUrl('', { env }), '');
  assert.equal(buildArcscaleWallUrl('u 1/../x', { env }), '');
});

const signed = (payload, { secret = 'post-secret', timestamp = String(Math.floor(NOW / 1000)) } = {}) => {
  const raw = Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload));
  return {
    rawBody: raw,
    body: typeof payload === 'string' ? JSON.parse(payload) : payload,
    headers: {
      'x-arcscale-timestamp': timestamp,
      'x-arcscale-signature': crypto.createHmac('sha256', secret).update(`${timestamp}.${raw.toString('utf8')}`).digest('hex'),
    },
  };
};
const approved = { type: 'completion', conversion_id: 'c1', sub_id: 'u1', status: 'approved', payout_cents: 420, offer_title: 'Monopoly Go' };

test('a postback needs a valid signature over the timestamp and the exact body', () => {
  assert.equal(verifyArcscalePostback(signed(approved), { env, now: NOW }).passed, true);
  assert.equal(verifyArcscalePostback(signed(approved, { secret: 'other' }), { env, now: NOW }).passed, false);
  const tampered = signed(approved);
  tampered.rawBody = Buffer.from(JSON.stringify({ ...approved, payout_cents: 99999 }));
  assert.equal(verifyArcscalePostback(tampered, { env, now: NOW }).passed, false);
  const noHeaders = { ...signed(approved), headers: {} };
  assert.equal(verifyArcscalePostback(noHeaders, { env, now: NOW }).passed, false);
  assert.equal(verifyArcscalePostback({ ...signed(approved), rawBody: undefined }, { env, now: NOW }).passed, false);
  assert.equal(verifyArcscalePostback(signed(approved), { env: {}, now: NOW }).passed, false);
});

test('an old or unreadable timestamp is refused, seconds, milliseconds and ISO are understood', () => {
  const at = (timestamp) => verifyArcscalePostback(signed(approved, { timestamp }), { env, now: NOW }).passed;
  assert.equal(at(String(Math.floor(NOW / 1000))), true);
  assert.equal(at(String(NOW)), true);
  assert.equal(at('2026-12-14T12:00:00.000Z'), true);
  assert.equal(at(String(Math.floor(NOW / 1000) - 2 * 3600)), false);
  assert.equal(at('not a time'), false);
});

test('approved credits 10 coins per cent, rejected reverses, everything else moves nothing', () => {
  const credit = parseArcscalePostback({ body: approved });
  assert.deepEqual([credit.kind, credit.platformCoins, credit.baseId, credit.userId], ['credit', 4200, 'c1', 'u1']);
  assert.equal(credit.offerTitle, 'Monopoly Go');
  assert.equal(parseArcscalePostback({ body: { ...approved, status: 'rejected' } }).kind, 'reversal');
  assert.equal(parseArcscalePostback({ body: { ...approved, status: 'pending' } }).kind, 'ignore');
  assert.equal(parseArcscalePostback({ body: { ...approved, test: true } }).kind, 'ignore');
  assert.equal(parseArcscalePostback({ body: { ...approved, type: 'step' } }).kind, 'ignore');
  assert.equal(parseArcscalePostback({ body: { ...approved, payout_cents: 0 } }).kind, 'ignore');
  assert.equal(parseArcscalePostback({ body: { ...approved, status: 'something' } }).ok, false);
  assert.equal(parseArcscalePostback({ body: { ...approved, payout_cents: '420' } }).ok, false);
  assert.equal(parseArcscalePostback({ body: { ...approved, payout_cents: 4.5 } }).ok, false);
  assert.equal(parseArcscalePostback({ body: { ...approved, payout_cents: -5 } }).ok, false);
  assert.equal(parseArcscalePostback({ body: { ...approved, sub_id: '' } }).ok, false);
  assert.equal(parseArcscalePostback({ body: { ...approved, conversion_id: undefined } }).ok, false);
  assert.equal(parseArcscalePostback({ body: [] }).ok, false);
});

test('the ArcScale adapter stays off without the env switch and the secret', () => {
  const on = { ...env, OFFERWALL_ADAPTER_ARCSCALE_ENABLED: 'true' };
  assert.equal(resolveEnabledAdapter('arcscale', { env: on }).id, 'arcscale');
  assert.equal(resolveEnabledAdapter('arcscale', { env }), null);
  assert.equal(resolveEnabledAdapter('arcscale', { env: { OFFERWALL_ADAPTER_ARCSCALE_ENABLED: 'true' } }), null);
});

test('ArcScale is registered switched off, has a route, a signed wall link and the raw body for its signature', () => {
  const provider = new Settings().offerwallProviders.find((p) => p.id === 'arcscale');
  assert.equal(provider.enabled, false);
  assert.equal(provider.label, 'ArcScale Media');
  assert.match(read('backend/routes/offerwalls.js'), /LEGACY_PROVIDER_IDS = \[[^\]]*'arcscale'/);
  assert.match(read('backend/routes/wallet.js'), /pObj\.iframeUrl = buildArcscaleWallUrl\(wallUser\?\._id\)/);
  assert.match(read('backend/server.js'), /\/api\/offerwalls\/postback\/arcscale'\)\) req\.rawBody = buf/);
  const { DUMMY_OFFERWALL_IDS } = require('../scripts/remove-dummy-offerwalls');
  assert.ok(!DUMMY_OFFERWALL_IDS.includes('arcscale'));
});
