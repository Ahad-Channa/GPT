const net = require('net');
const { getClientIp } = require('../../utils/geo');
const { safeCompare } = require('../tracking/providerSecurity');

const LOOTABLY_WEBHOOK_PATH = '/webhook/lootably';
const LOOTABLY_EVENTS = new Set(['approved', 'pending', 'rejected']);
const MAX_WEBHOOK_ID_LENGTH = 200;
const MAX_PROVIDER_ID_LENGTH = 160;

let warnedInvalidIps = '';

// Exact source IPs Lootably sends webhooks from. Only real IPv4/IPv6 addresses
// count: placeholder text or typos in .env (e.g. "<Lootably IPs here>") are
// ignored with a warning, so the adapter then reports "not configured" instead
// of silently rejecting every real webhook.
const readAllowedIps = (env = process.env) => {
  const entries = String(env.LOOTABLY_WEBHOOK_ALLOWED_IPS || '')
    .split(',')
    .map((ip) => ip.trim())
    .filter(Boolean);
  const valid = entries.filter((ip) => net.isIP(ip) !== 0);
  const invalid = entries.filter((ip) => net.isIP(ip) === 0);
  if (invalid.length && warnedInvalidIps !== invalid.join('|')) {
    warnedInvalidIps = invalid.join('|');
    console.warn(`[Lootably] LOOTABLY_WEBHOOK_ALLOWED_IPS contains entries that are not IP addresses and are ignored: ${invalid.join(', ')}`);
  }
  return valid;
};

// The IP allowlist is optional (Lootably only publishes its egress IPs on
// request, via business@lootably.com; its documented authentication is the
// secret header):
//  - variable empty/unset -> 'off': no IP check, secret + placement id + headers still apply
//  - at least one valid IP -> 'on': the source IP must be in the list
//  - something is written but no entry is a valid IP (placeholder, typo) -> 'invalid':
//    fail closed, so a typo can never silently turn the check off
const getAllowlistMode = (env = process.env) => {
  const raw = String(env.LOOTABLY_WEBHOOK_ALLOWED_IPS || '').split(',').map((ip) => ip.trim()).filter(Boolean);
  if (raw.length === 0) return 'off';
  return readAllowedIps(env).length > 0 ? 'on' : 'invalid';
};

const verifyLootablyWebhook = (req, { env = process.env } = {}) => {
  const secret = String(env.LOOTABLY_WEBHOOK_SECRET || '').trim();
  const placementId = String(env.LOOTABLY_PLACEMENT_ID || '').trim();
  const allowedIps = readAllowedIps(env);
  const allowlistMode = getAllowlistMode(env);

  if (!secret || !placementId || allowlistMode === 'invalid') {
    return {
      passed: false,
      reason: allowlistMode === 'invalid'
        ? 'LOOTABLY_WEBHOOK_ALLOWED_IPS contains no valid IP address (leave it empty or list real IPs).'
        : 'Lootably webhook secret or placement ID is not configured.',
    };
  }
  if (req?.method !== 'POST' || req?.path !== LOOTABLY_WEBHOOK_PATH) {
    return { passed: false, reason: 'Unexpected method or route.' };
  }
  const contentType = String(req?.headers?.['content-type'] || '').toLowerCase();
  if (!contentType.startsWith('application/json')) {
    return { passed: false, reason: 'Content-Type must be application/json.' };
  }

  const providedSecret = req?.headers?.['x-lootably-webhook-secret'];
  if (typeof providedSecret !== 'string' || !safeCompare(providedSecret, secret)) {
    return { passed: false, reason: 'Lootably webhook secret is missing or invalid.' };
  }

  if (allowlistMode === 'on') {
    const clientIp = getClientIp(req);
    if (!clientIp || !allowedIps.includes(clientIp)) {
      return { passed: false, reason: 'Source IP is not in the configured Lootably allowlist.' };
    }
  }

  const webhookId = req?.headers?.['x-lootably-webhook-id'];
  if (typeof webhookId !== 'string' || !webhookId.trim() || webhookId.length > MAX_WEBHOOK_ID_LENGTH) {
    return { passed: false, reason: 'Lootably webhook ID is missing or invalid.' };
  }

  const timestamp = req?.headers?.['x-lootably-webhook-timestamp'];
  if (typeof timestamp !== 'string' || !timestamp.trim() || !Number.isFinite(Date.parse(timestamp))) {
    return { passed: false, reason: 'Lootably webhook timestamp is missing or invalid.' };
  }

  const headerEvent = req?.headers?.['x-lootably-webhook-type'];
  const bodyEvent = req?.body?.event;
  if (!LOOTABLY_EVENTS.has(bodyEvent) || headerEvent !== bodyEvent) {
    return { passed: false, reason: 'Lootably event type is missing, unsupported or inconsistent.' };
  }

  if (String(req?.body?.data?.placementID || '') !== placementId) {
    return { passed: false, reason: 'Lootably placement ID does not match.' };
  }

  return { passed: true, reason: '', webhookId: webhookId.trim(), event: bodyEvent };
};

const parseLootablyWebhook = (req) => {
  const event = req?.body?.event;
  const data = req?.body?.data;
  if (!LOOTABLY_EVENTS.has(event) || !data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, reason: 'Lootably webhook body is malformed.' };
  }

  const userId = data.userID;
  const providerTransactionId = data.transactionID;
  const offerType = data.offerType;
  const goalId = offerType === 'multistep' ? data.goalID : '';
  if (typeof userId !== 'string' || !userId.trim() || userId.length > MAX_PROVIDER_ID_LENGTH) {
    return { ok: false, reason: 'Lootably userID is missing or invalid.' };
  }
  if (typeof providerTransactionId !== 'string' || !providerTransactionId.trim() || providerTransactionId.length > MAX_PROVIDER_ID_LENGTH) {
    return { ok: false, reason: 'Lootably transactionID is missing or invalid.' };
  }
  if (!['singlestep', 'multistep'].includes(offerType)) {
    return { ok: false, reason: 'Lootably offerType is missing or invalid.' };
  }
  if (offerType === 'multistep' && (typeof goalId !== 'string' || !goalId.trim() || goalId.length > MAX_PROVIDER_ID_LENGTH)) {
    return { ok: false, reason: 'Lootably multistep goalID is missing or invalid.' };
  }

  const reward = data.currencyReward;
  // A whole-number reward of 0 (tiny offer after Floor rounding) is acknowledged
  // without crediting, so Lootably does not resend it five times. Fractions or
  // negative numbers are a configuration error and stay refused.
  if (event === 'approved' && (!Number.isSafeInteger(reward) || reward < 0)) {
    return { ok: false, reason: 'Lootably currencyReward must be a whole-number coin reward.' };
  }

  // Composite identity keeps goal steps independent if the provider reuses a
  // conversion ID across steps. A retry/status change for the same step keeps
  // this same identity and therefore cannot re-credit after reversal.
  const identityKey = `${providerTransactionId.trim()}:${offerType === 'multistep' ? goalId.trim() : 'single'}`;
  const transactionId = `webhook:${identityKey}`;
  const kind = event === 'approved' ? (reward === 0 ? 'ignore' : 'credit') : event === 'rejected' ? 'reversal' : 'ignore';

  return {
    ok: true,
    kind,
    userId: userId.trim(),
    transactionId,
    baseId: transactionId,
    providerTransactionId: providerTransactionId.trim(),
    providerUnits: event === 'approved' ? String(reward) : null,
    platformCoins: event === 'approved' ? reward : null,
    offerTitle: typeof data.offerName === 'string' ? data.offerName : '',
    stepLabel: typeof data.goalDescription === 'string' ? data.goalDescription : '',
    goalId: offerType === 'multistep' ? goalId.trim() : null,
    offerType,
    event,
  };
};

module.exports = {
  LOOTABLY_WEBHOOK_PATH,
  parseLootablyWebhook,
  getAllowlistMode,
  readAllowedIps,
  verifyLootablyWebhook,
};
