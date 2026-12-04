// LOOTABLY_WEBHOOK_ALLOWED_IPS must contain real IP addresses. Staging once had
// placeholder text there, which silently rejected every real Lootably webhook.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { getAllowlistMode, readAllowedIps, verifyLootablyWebhook } = require('../services/offerwalls/lootablyWebhook');
const { buildAdapters, isAdapterEnabled } = require('../services/offerwalls/adapters');

const PLACEHOLDER = '<Lootably se mile exact IPs, comma-separated>';
const baseEnv = {
  LOOTABLY_WEBHOOK_SECRET: 'secret-value',
  LOOTABLY_PLACEMENT_ID: 'placement-1',
  LOOTABLY_CURRENCY_REWARD_IS_COINS: 'true',
  OFFERWALL_ADAPTER_LOOTABLY_ENABLED: 'true',
};

const quiet = async (fn) => {
  const original = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args.join(' '));
  try { return { value: await fn(), warnings }; } finally { console.warn = original; }
};

test('placeholder or typo entries are not IPs and are ignored with a warning', async () => {
  const { value, warnings } = await quiet(() => readAllowedIps({ LOOTABLY_WEBHOOK_ALLOWED_IPS: PLACEHOLDER }));
  assert.deepEqual(value, []);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /not IP addresses/);
});

test('valid IPv4 and IPv6 stay; junk mixed in is dropped', async () => {
  const { value } = await quiet(() => readAllowedIps({
    LOOTABLY_WEBHOOK_ALLOWED_IPS: ' 203.0.113.7 , nonsense, 2001:db8::1 ,, 999.1.1.1 ',
  }));
  assert.deepEqual(value, ['203.0.113.7', '2001:db8::1']);
  assert.deepEqual(readAllowedIps({}), []);
});

test('the adapter is NOT configured with placeholder text, and is enabled with a real IP', async () => {
  const adapter = buildAdapters().lootably;
  const bad = { ...baseEnv, LOOTABLY_WEBHOOK_ALLOWED_IPS: PLACEHOLDER };
  const { value: badEnabled } = await quiet(() => isAdapterEnabled(adapter, bad));
  assert.equal(adapter.isConfigured(bad), false);
  assert.equal(badEnabled, false);

  const good = { ...baseEnv, LOOTABLY_WEBHOOK_ALLOWED_IPS: '203.0.113.7' };
  assert.equal(adapter.isConfigured(good), true);
  assert.equal(isAdapterEnabled(adapter, good), true);
});

test('verification: placeholder allowlist fails closed; empty = no IP check; real IPs are enforced', async () => {
  const req = (ip) => ({
    method: 'POST',
    path: '/webhook/lootably',
    ip,
    headers: {
      'content-type': 'application/json',
      'x-lootably-webhook-secret': 'secret-value',
      'x-lootably-webhook-id': 'wh-1',
      'x-lootably-webhook-timestamp': '2026-12-02T10:00:00Z',
      'x-lootably-webhook-type': 'approved',
    },
    body: { event: 'approved', data: { placementID: 'placement-1' } },
    socket: { remoteAddress: ip },
  });
  // express "trust proxy" is read from req.app; give getClientIp a minimal app
  const withApp = (r) => ({ ...r, app: { get: (k) => (k === 'trust proxy' ? 1 : undefined) } });

  const { value: bad } = await quiet(() => verifyLootablyWebhook(withApp(req('203.0.113.7')), {
    env: { ...baseEnv, LOOTABLY_WEBHOOK_ALLOWED_IPS: PLACEHOLDER },
  }));
  assert.equal(bad.passed, false);
  assert.match(bad.reason, /no valid IP/);

  // Allowlist optional: empty -> any source IP passes (secret/placement/headers still checked).
  const open = { ...baseEnv, LOOTABLY_WEBHOOK_ALLOWED_IPS: '' };
  assert.equal(getAllowlistMode(open), 'off');
  assert.equal(verifyLootablyWebhook(withApp(req('198.51.100.9')), { env: open }).passed, true);
  assert.equal(getAllowlistMode({ ...baseEnv, LOOTABLY_WEBHOOK_ALLOWED_IPS: '203.0.113.7' }), 'on');
  assert.equal(getAllowlistMode({ ...baseEnv, LOOTABLY_WEBHOOK_ALLOWED_IPS: PLACEHOLDER }), 'invalid');

  const env = { ...baseEnv, LOOTABLY_WEBHOOK_ALLOWED_IPS: '203.0.113.7' };
  assert.equal(verifyLootablyWebhook(withApp(req('203.0.113.7')), { env }).passed, true);
  const other = verifyLootablyWebhook(withApp(req('198.51.100.9')), { env });
  assert.equal(other.passed, false);
  assert.match(other.reason, /allowlist/);
});

test('admin "configured" indicator and the simulator use the same IP parser', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
  const admin = read('routes/admin.js');
  assert.equal((admin.match(/getLootablyAllowlistMode\(process\.env\) !== 'invalid'/g) || []).length, 2);
  assert.doesNotMatch(admin, /LOOTABLY_WEBHOOK_ALLOWED_IPS \|\| ''\)\.split/);
  assert.match(read('scripts/simulate-lootably-webhook.js'), /readAllowedIps\(process\.env\)\[0\]/);
  assert.match(read('scripts/simulate-lootably-webhook.js'), /getAllowlistMode\(process\.env\)/);
});
