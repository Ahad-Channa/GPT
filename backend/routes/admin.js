const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const User = require('../models/User');
const Faq = require('../models/Faq');
const Transaction = require('../models/Transaction');
const Settings = require('../models/Settings');
const PromoCode = require('../models/PromoCode');
const AdminLog = require('../models/AdminLog');
const CustomOffer = require('../models/CustomOffer');
const CustomOfferSubmission = require('../models/CustomOfferSubmission');
const GoodpickOffer = require('../models/GoodpickOffer');
const DirectOffer = require('../models/DirectOffer');
const ClickLog = require('../models/ClickLog');
const FraudLog = require('../models/FraudLog');
const ProviderConfig = require('../models/ProviderConfig');
const Conversion = require('../models/Conversion');
const PostbackLog = require('../models/PostbackLog');
const UserActivityLog = require('../models/UserActivityLog');
const adminFirebase = require('../config/firebase');
const { verifyToken } = require('../middlewares/authMiddleware');
const { requireAdmin, requirePrimaryAdmin, requirePermission } = require('../middlewares/adminMiddleware');
const { SPIN_REWARDS, averageSpinCoins, resolveSpinConfig, validateSpinWeights } = require('../utils/cashSpin');
const {
  RARITIES, TOTAL_CARDS, averageCostToCompleteCoins, resolveCollectionConfig,
  validateCollectionOdds, validatePrizeCoins, validateWelcomePacks,
} = require('../utils/collection');
const { getAlbumClaims, getCollectionStats } = require('../services/collection/collectionStats');
const { getSpinStats, parseStatsRange } = require('../services/spin/spinStats');
const notify = require('../utils/notify');
const { claimAdminAction, sendPayout, refreshPayout, PayoutError, releaseAdminAction } = require('../services/payouts/payoutService');
const { createRateSource, EcbRateError } = require('../services/payouts/eurRate');
const { parseRange, toCsv, selectRows, ratesNeeded, MAX_DAYS } = require('../services/payouts/export');
const BookOrder = require('../models/BookOrder');
const EXPORT_MAX_ROWS = 20000;
const { payoutConfig } = require('../services/payouts/withdrawal');
const { newUserRule } = require('../services/payouts/newUserRule');
const { cryptoConfig, COIN_CATALOG, MAX_ENABLED_COINS } = require('../services/payouts/cryptoCoins');
const { sendCryptoPayout, refreshCryptoPayout, isNewStyleCrypto } = require('../services/payouts/cryptoPayout');
const { isConfigured: nowPaymentsConfigured } = require('../services/payouts/nowpaymentsClient');
const { normalizeCampaignId } = require('../services/payouts/tremendousClient');
const { buildChargebackNotification } = require('../services/notifications/offerRewardMessage');
const { notifyAdmins } = require('../utils/adminNotify');
const { emitWalletUpdate, emitToUser } = require('../utils/walletEvents');
const { broadcastNewEarning } = require('../utils/earningFeed');
const { processVipLevelUp } = require('../utils/vipUtils');
const {
  normalizeDisplayPlacements,
  parseAllowedCountriesInput,
  parseMaxTotalClicks,
  parseCoverImageInput,
} = require('../utils/directOfferInput');
const {
  assertCoinRewardAmount,
  assertEnabledGoalRewards,
  assertValidGoalKeys,
  assertUnambiguousGoalMappings,
  getEnabledGoals,
  normalizeGoals,
  sumEnabledGoalRewards,
} = require('../utils/offerGoals');
const { sortOfferwallProviders } = require('../utils/offerwallOrder');
const {
  REAL_OFFER_EARNING_TYPES,
  getEarningHoldDecision,
} = require('../utils/earningTypes');
const AdminNotification = require('../models/AdminNotification');
const path = require('path');
const fs = require('fs');
const { validateProviderAdapterKey } = require('../services/tracking/providerAdapterRegistry');
const { processReward, findExistingClickRewardTransaction } = require('../services/rewards/rewardService');
const { processReversal } = require('../services/rewards/reversalService');
const { getAllowlistMode: getLootablyAllowlistMode } = require('../services/offerwalls/lootablyWebhook');
const { releaseEarningHoldTransaction } = require('../utils/earningHoldJob');
const { EARNING_HOLD_RELEASE_TYPES } = require('../utils/earningTypes');
const { holdDaysLeft, referralHoldFromOffer } = require('../utils/referralHold');
const {
  createOrResolveConversion,
  findCreditedConversionForClickLog,
  findDirectOfferClickGoalConversion,
  getDirectOfferRewardIdentity,
} = require('../services/tracking/conversionService');
const { buildDirectOfferProviderConfig } = require('../services/tracking/directOfferProvider');
const { syncManualProofSubmissionStatus } = require('../services/tracking/manualProofService');
const { normalizeOfferTranslations } = require('../utils/offerTranslations');
const { humanizeDisplayLabel } = require('../utils/displayLabels');

const PROVIDER_TYPES = ['offerwall', 'direct', 'affiliate_network', 'advertiser', 'internal'];
const SECURITY_METHODS = ['none', 'shared_secret', 'md5', 'sha1', 'sha256', 'sha512', 'hmac', 'token', 'custom_adapter'];
const INTERNAL_STATUSES = ['pending', 'approved', 'rejected', 'reversed'];
const PROCESSING_STATES = ['pending', 'claimed', 'processing', 'processed', 'failed', 'reversal_processing', 'reversed', 'reversal_failed'];
const POSTBACK_RESULTS = ['received', 'accepted', 'rejected', 'duplicate', 'ignored', 'error'];
const CLICK_STATUSES = ['clicked', 'pending', 'approved', 'rejected'];
const CAMPAIGN_TYPES = ['direct_offer', 'offerwall', 'campaign', 'generic'];
// Providers whose user-side wall builder actually consumes each config field.
// Editing is gated by these sets so admin never saves an ineffective value.
const OFFERWALL_IFRAME_URL_PROVIDER_IDS = new Set(['lootably', 'primeearn', 'torox', 'revu', 'adtowall', 'adgem', 'ayet', 'adscend']);
const OFFERWALL_OFFERWALL_URL_PROVIDER_IDS = new Set(['lootably']);
const OFFERWALL_PLACEMENT_ID_PROVIDER_IDS = new Set(['lootably']);
const PARAM_NAME_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const CREDENTIAL_REQUIRED_METHODS = ['shared_secret', 'token', 'md5', 'sha1', 'sha256', 'sha512', 'hmac'];
const SENSITIVE_ADMIN_KEY_PATTERN = /(authorization|bearer|api[_-]?key|secret|password|private[_-]?key|access[_-]?token|refresh[_-]?token|credential|client[_-]?secret)/i;

const validationError = (message) => {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
};

const clampInt = (value, fallback, min, max) => {
  const parsed = parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
};

const getPagination = (query = {}) => {
  const page = clampInt(query.page, 1, 1, 100000);
  const limit = clampInt(query.limit, 25, 1, 100);
  return { page, limit, skip: (page - 1) * limit };
};

const cleanString = (value, max = 200) => {
  if (value === undefined || value === null) return '';
  if (typeof value === 'object') throw validationError('Expected a scalar string value.');
  return String(value).trim().slice(0, max);
};
const cleanProviderId = (value) => cleanString(value, 80).toLowerCase();

// Manual admin actions (approve/reject/chargeback, legacy click approve/reject)
// must carry an explicit, trimmed reason. Returns '' when missing/blank so the
// caller can reject with 400. There is no silent default reason.
const ADMIN_MANUAL_REASON_MAX_LENGTH = 500;
const parseAdminManualReason = (value) => cleanString(value, ADMIN_MANUAL_REASON_MAX_LENGTH);

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj || {}, key);

const validateParamName = (value, field, required = false) => {
  const clean = cleanString(value, 80);
  if (!clean) {
    if (required) throw new Error(`${field} is required.`);
    return '';
  }
  if (!PARAM_NAME_RE.test(clean)) throw new Error(`${field} contains invalid characters.`);
  return clean;
};

const normalizeAliases = (values, field) => {
  if (!Array.isArray(values)) throw new Error(`${field} must be an array.`);
  const aliases = [...new Set(values.map((value) => cleanString(value, 80).toLowerCase()).filter(Boolean))];
  if (aliases.length === 0) throw new Error(`${field} requires at least one alias.`);
  return aliases;
};

const validateStatusMappings = (statusMappings = {}) => {
  if (!statusMappings || typeof statusMappings !== 'object' || Array.isArray(statusMappings)) {
    throw validationError('statusMappings must be an object.');
  }
  const normalized = {
    pending: normalizeAliases(statusMappings.pending || ['pending'], 'pending aliases'),
    approved: normalizeAliases(statusMappings.approved || ['approved'], 'approved aliases'),
    rejected: normalizeAliases(statusMappings.rejected || ['rejected'], 'rejected aliases'),
    reversal: normalizeAliases(statusMappings.reversal || statusMappings.reversed || ['reversed'], 'reversal aliases'),
  };
  const seen = new Map();
  for (const [status, aliases] of Object.entries(normalized)) {
    for (const alias of aliases) {
      if (seen.has(alias) && seen.get(alias) !== status) {
        throw new Error(`Status alias "${alias}" maps to both ${seen.get(alias)} and ${status}.`);
      }
      seen.set(alias, status);
    }
  }
  return normalized;
};

const sanitizeProviderSettings = (settings = {}) => {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return {};
  return Object.fromEntries(Object.entries(settings).slice(0, 100).map(([key, value]) => {
    const cleanKey = cleanString(key, 120);
    if (SENSITIVE_ADMIN_KEY_PATTERN.test(cleanKey)) return [cleanKey, '[REDACTED]'];
    return [cleanKey, boundAdminPayload(value)];
  }));
};

const validateProviderSettings = (settings = {}) => {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return {};
  for (const key of Object.keys(settings)) {
    if (SENSITIVE_ADMIN_KEY_PATTERN.test(key)) {
      throw validationError('Sensitive provider settings must use the write-only secret field or secretEnvVar.');
    }
  }
  return boundAdminPayload(settings);
};

const normalizeExtraParameterMappings = (extra = {}) => {
  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) return {};
  return Object.fromEntries(Object.entries(extra).map(([key, value]) => [
    validateParamName(key, 'extra mapping key', true),
    validateParamName(value, `extra mapping ${key}`, true),
  ]));
};

const validateParameterMappings = (parameterMappings = {}) => {
  if (!parameterMappings || typeof parameterMappings !== 'object' || Array.isArray(parameterMappings)) {
    throw validationError('parameterMappings must be an object.');
  }
  const normalized = {
    clickId: validateParamName(parameterMappings.clickId || 'click_id', 'clickId mapping', true),
    transactionId: validateParamName(parameterMappings.transactionId || 'transaction_id', 'transactionId mapping', true),
    status: validateParamName(parameterMappings.status || 'status', 'status mapping', true),
    payout: validateParamName(parameterMappings.payout || 'payout', 'payout mapping'),
    eventType: validateParamName(parameterMappings.eventType || 'event_type', 'eventType mapping'),
    providerUserId: validateParamName(parameterMappings.providerUserId || 'user_id', 'providerUserId mapping'),
    extra: normalizeExtraParameterMappings(parameterMappings.extra),
  };
  const configured = Object.entries(normalized)
    .filter(([key, value]) => key !== 'extra' && value)
    .map(([, value]) => value);
  if (new Set(configured).size !== configured.length) {
    throw new Error('Parameter mappings cannot use duplicate names.');
  }
  return normalized;
};

const validateSecurityConfig = (security = {}, existing = {}) => {
  if (!security || typeof security !== 'object' || Array.isArray(security)) {
    throw validationError('security must be an object.');
  }
  if (hasOwn(security, 'credentials')) {
    throw validationError('Credentials must be updated through the write-only secret field.');
  }
  const methodChanged = hasOwn(security, 'method') && security.method !== existing.method;
  const method = cleanString(security.method || existing.method || 'none', 40);
  if (!SECURITY_METHODS.includes(method)) throw new Error('Unsupported security method.');

  const normalized = {
    method,
    signatureParam: validateParamName(security.signatureParam ?? (methodChanged ? '' : existing.signatureParam) ?? '', 'signatureParam'),
    tokenParam: validateParamName(security.tokenParam ?? (methodChanged ? '' : existing.tokenParam) ?? '', 'tokenParam'),
    headerName: cleanString(security.headerName ?? (methodChanged ? '' : existing.headerName) ?? '', 120),
    hashAlgorithm: cleanString(security.hashAlgorithm ?? (methodChanged ? '' : existing.hashAlgorithm) ?? '', 40),
    hashTemplate: cleanString(security.hashTemplate ?? (methodChanged ? '' : existing.hashTemplate) ?? '', 500),
    caseInsensitiveSignature: Boolean(security.caseInsensitiveSignature ?? existing.caseInsensitiveSignature),
    ipAllowlistRequired: Boolean(security.ipAllowlistRequired ?? existing.ipAllowlistRequired),
    secretEnvVar: cleanString(security.secretEnvVar ?? (methodChanged ? '' : existing.secretEnvVar) ?? '', 120),
    adapterKey: cleanString(security.adapterKey ?? (methodChanged ? '' : existing.adapterKey) ?? '', 120),
    config: typeof (security.config ?? (methodChanged ? {} : existing.config)) === 'object' && !Array.isArray(security.config ?? (methodChanged ? {} : existing.config))
      ? (security.config ?? existing.config)
      : {},
  };

  if (['shared_secret', 'token'].includes(method) && !normalized.tokenParam && !normalized.headerName) {
    throw new Error('Shared secret/token security requires tokenParam or headerName.');
  }
  if (['md5', 'sha1', 'sha256', 'sha512', 'hmac'].includes(method) && !normalized.signatureParam) {
    throw new Error('Signature security requires signatureParam.');
  }
  if (normalized.adapterKey) {
    normalized.adapterKey = validateProviderAdapterKey(normalized.adapterKey);
  }
  if (['md5', 'sha1', 'sha256', 'sha512', 'hmac'].includes(method) && !normalized.hashTemplate && !normalized.adapterKey) {
    throw new Error('Signature security requires hashTemplate or adapterKey.');
  }
  if (method === 'custom_adapter' && !normalized.adapterKey) {
    throw new Error('Custom adapter security requires adapterKey.');
  }
  return normalized;
};

const parseWriteOnlySecret = (value) => {
  if (value === undefined) return { supplied: false, value: '' };
  if (typeof value !== 'string') throw validationError('Secret must be a string.');
  const secret = value.trim();
  if (secret.length > 500) throw validationError('Secret is too long.');
  return { supplied: true, value: secret };
};

const assertProviderCredentialState = ({ security, existingCredentials, incomingSecret = '', removeSecret = false }) => {
  if (!CREDENTIAL_REQUIRED_METHODS.includes(security.method)) return;
  const hasCredential = Boolean(existingCredentials || incomingSecret || security.secretEnvVar);
  if (removeSecret && !security.secretEnvVar) {
    throw validationError('Cannot remove credential while selected security method requires one.');
  }
  if (!hasCredential) {
    throw validationError('Selected security method requires a credential or secretEnvVar.');
  }
};

const applyWriteOnlyProviderSecret = ({ nextSecurity, existingCredentials, secretInput, removeSecret }) => {
  const credentials = removeSecret
    ? undefined
    : secretInput.value
      ? { secret: secretInput.value }
      : existingCredentials;
  assertProviderCredentialState({
    security: nextSecurity,
    existingCredentials: credentials,
    removeSecret,
  });
  if (credentials) nextSecurity.credentials = credentials;
  else delete nextSecurity.credentials;
  return nextSecurity;
};

const normalizeIpAllowlist = (list) => {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map((item) => cleanString(item, 80)).filter(Boolean))].slice(0, 200);
};

const normalizeResponseConfig = (config = {}) => ({
  successStatus: clampInt(config.successStatus, 200, 100, 599),
  successBody: cleanString(config.successBody ?? '1', 500),
  duplicateStatus: clampInt(config.duplicateStatus, 200, 100, 599),
  duplicateBody: cleanString(config.duplicateBody ?? '1', 500),
  errorStatus: clampInt(config.errorStatus, 200, 100, 599),
  errorBody: cleanString(config.errorBody ?? '0', 500),
});

const serializeProviderConfig = (provider) => {
  const doc = typeof provider.toObject === 'function' ? provider.toObject() : { ...provider };
  const credentialsConfigured = Boolean(provider?.security?.credentials || doc?.security?.secretEnvVar);
  if (doc.security) {
    delete doc.security.credentials;
    doc.security.credentialsConfigured = credentialsConfigured;
  }
  doc.providerSettings = sanitizeProviderSettings(doc.providerSettings);
  return doc;
};

const sanitizeDirectOfferAdmin = (offer) => {
  const doc = typeof offer.toObject === 'function' ? offer.toObject() : { ...offer };
  doc.trackingMode = doc.trackingMode === 'manual' ? 'manual' : 'postback';
  doc.postbackSecretConfigured = Boolean(doc.postbackSecretKey);
  delete doc.postbackSecretKey;
  doc.visibility = doc.visibility === 'selected' ? 'selected' : 'everyone';
  // allowedUserIds may be populated ({ _id, email, displayName }) or plain ids.
  const allowed = Array.isArray(doc.allowedUserIds) ? doc.allowedUserIds : [];
  doc.allowedUsers = allowed.map((entry) => (
    entry && typeof entry === 'object' && entry.email !== undefined
      ? { _id: entry._id, email: entry.email || '', displayName: entry.displayName || '' }
      : { _id: entry, email: '', displayName: '' }
  ));
  doc.allowedUserIds = doc.allowedUsers.map((entry) => entry._id);
  return doc;
};

const ALLOWED_OFFER_USER_POPULATE = { path: 'allowedUserIds', select: 'email displayName' };

// Adds tester emails to an offer document for the admin UI. Plain objects (or a
// populate failure) are returned unchanged; the UI then shows user IDs.
const withAllowedOfferUsers = async (offer) => {
  if (!offer || typeof offer.populate !== 'function') return offer;
  try {
    return await offer.populate(ALLOWED_OFFER_USER_POPULATE);
  } catch (error) {
    console.warn('[Admin] Could not load direct-offer test users:', error.message);
    return offer;
  }
};
const MAX_ALLOWED_OFFER_USERS = 200;

const visibilityError = (message) => {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
};

// Test-mode visibility for a direct offer. Users are given by email or user ID
// (array, or text separated by commas/spaces/new lines). Unknown entries are
// rejected so a typo never silently leaves a tester out.
const resolveDirectOfferVisibility = async ({ visibility, allowedUsers }) => {
  const mode = visibility === 'selected' ? 'selected' : 'everyone';
  const rawList = Array.isArray(allowedUsers) ? allowedUsers : String(allowedUsers || '').split(/[\s,;]+/);
  const entries = [...new Set(rawList.map((value) => String(value || '').trim()).filter(Boolean))];
  if (entries.length > MAX_ALLOWED_OFFER_USERS) {
    throw visibilityError(`At most ${MAX_ALLOWED_OFFER_USERS} test users are allowed.`);
  }

  const idEntries = entries.filter((value) => /^[a-f0-9]{24}$/i.test(value));
  const emailEntries = entries.filter((value) => !idEntries.includes(value)).map((value) => value.toLowerCase());
  const users = entries.length
    ? await User.find({ $or: [{ _id: { $in: idEntries } }, { email: { $in: emailEntries } }] }).select('_id email').lean()
    : [];
  const foundIds = new Set(users.map((user) => String(user._id)));
  const foundEmails = new Set(users.map((user) => String(user.email || '').toLowerCase()));
  const unknown = [
    ...idEntries.filter((value) => !foundIds.has(value.toLowerCase())),
    ...emailEntries.filter((value) => !foundEmails.has(value)),
  ];
  if (unknown.length) throw visibilityError(`Unknown test user(s): ${unknown.join(', ')}`);
  if (mode === 'selected' && !users.length) {
    throw visibilityError('Add at least one test user, or make the offer visible to everyone.');
  }
  return { visibility: mode, allowedUserIds: users.map((user) => user._id) };
};

const normalizeTrackingMode = (value, fallback = 'postback') => {
  if (value === undefined) return fallback;
  return value === 'manual' ? 'manual' : 'postback';
};

const parseDirectOfferProofInstructions = (value) => cleanString(value, 1000);

const parseOptionalHoldInteger = (value, label) => {
  if (value === undefined || value === null || value === '') return null;
  const num = Number(value);
  if (!Number.isInteger(num) || num < 0) {
    const error = new Error(`${label} must be a non-negative integer.`);
    error.statusCode = 400;
    throw error;
  }
  return num;
};

const hydrateOfferwallProviderSettings = (provider) => {
  const pObj = provider?.toObject ? provider.toObject() : { ...(provider || {}) };
  if (pObj.id === 'lootably') {
    pObj.placementId = pObj.placementId || process.env.LOOTABLY_PLACEMENT_ID || '';
    pObj.iframeUrl = pObj.iframeUrl || process.env.LOOTABLY_IFRAME_URL || '';
    pObj.offerwallUrl = pObj.offerwallUrl || process.env.LOOTABLY_OFFERWALL_URL || '';
  }
  return pObj;
};

const directOfferPostbackBaseUrl = (req) => {
  const publicBase = cleanString(
    process.env.POSTBACK_PUBLIC_URL || process.env.PUBLIC_APP_URL || '',
    300
  ).replace(/\/$/, '');
  if (publicBase) return publicBase;

  const proto = cleanString(req.get?.('x-forwarded-proto') || req.protocol || 'http', 40).split(',')[0].trim() || 'http';
  const host = cleanString(req.get?.('x-forwarded-host') || req.get?.('host') || '', 200).split(',')[0].trim();
  if (host) return `${proto}://${host}`;

  const backendBase = cleanString(process.env.BACKEND_URL || '', 300).replace(/\/$/, '');
  return backendBase || 'http://localhost:5000';
};

const buildDirectOfferPostbackUrl = (offer, baseUrl) => {
  const m = offer.postbackMapping || {};
  const clickIdParam = m.clickIdParam || 'click_id';
  const transactionIdParam = m.transactionIdParam || 'txn_id';
  const statusParam = m.statusParam || 'status';
  const payoutParam = m.payoutParam || 'payout';
  const eventTypeParam = m.eventTypeParam || 'event_type';
  const approvedVal = m.approvedValue || 'approved';
  const hasGoals = Array.isArray(offer.goals) && offer.goals.some((goal) => goal && goal.enabled !== false);
  const pairs = [
    [clickIdParam, '{CLICK_ID}'],
    [transactionIdParam, '{TRANSACTION_ID}'],
    [statusParam, approvedVal],
    [payoutParam, '{PAYOUT}'],
  ];
  if (hasGoals) pairs.push([eventTypeParam, '{EVENT_TYPE}']);
  pairs.push(['secret', offer.postbackSecretKey]);
  const query = pairs
    .filter(([key]) => key)
    .map(([key, value]) => {
      const rawValue = String(value || '');
      const safeValue = rawValue.startsWith('{') && rawValue.endsWith('}')
        ? rawValue
        : encodeURIComponent(rawValue);
      return `${encodeURIComponent(key)}=${safeValue}`;
    })
    .join('&');
  return `${String(baseUrl || '').replace(/\/$/, '')}/api/direct-offers/postback?${query}`;
};

const boundAdminPayload = (value, depth = 0) => {
  if (depth > 4) return '[Truncated]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return value.length > 1000 ? `${value.slice(0, 1000)}...[Truncated]` : value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => boundAdminPayload(item, depth + 1));
  return Object.fromEntries(Object.entries(value).slice(0, 100).map(([key, item]) => [
    cleanString(key, 120),
    SENSITIVE_ADMIN_KEY_PATTERN.test(key) ? '[REDACTED]' : boundAdminPayload(item, depth + 1),
  ]));
};

const serializeClickLogAdmin = (click) => ({
  _id: click._id,
  clickId: click.clickId,
  providerId: click.providerId,
  providerType: click.providerType,
  campaignType: click.campaignType,
  campaignId: click.campaignId,
  offer: click.offerId ? {
    _id: click.offerId._id || click.offerId,
    title: click.offerId.title,
    rewardAmount: click.offerId.rewardAmount,
  } : null,
  user: click.userId ? {
    _id: click.userId._id || click.userId,
    displayName: click.userId.displayName,
    email: click.userId.email,
  } : null,
  country: click.country,
  device: click.device,
  status: click.status,
  rewardAmount: click.rewardAmount,
  advertiserPayout: click.advertiserPayout,
  convertedAt: click.convertedAt,
  transactionId: click.transactionId,
  chargedBack: Boolean(click.chargedBack),
  goalSteps: Array.isArray(click.goalSteps) ? click.goalSteps : null,
  createdAt: click.createdAt,
});

const refIdOf = (ref) => (ref && ref._id ? ref._id : ref) || null;

// State of one multi-step goal for the admin: credited, reversed (charged back),
// pending (a conversion exists but is not credited) or open (nothing recorded).
const getGoalConversionState = (conversion) => {
  if (!conversion) return 'open';
  if (conversion.internalStatus === 'reversed') return 'reversed';
  if (
    conversion.internalStatus === 'approved' &&
    conversion.processingState === 'processed' &&
    conversion.rewardTransactionId
  ) return 'credited';
  return 'pending';
};

// Multi-step direct offers pay each step once per user + offer + step (the same
// identity the postback flow uses). Attach that per-step state to each click so
// the admin can approve single steps from the Click Logs.
const attachClickGoalSteps = async (clicks, conversionModel = Conversion) => {
  const multiStep = clicks.filter((click) => (
    click.goalsSnapshot && typeof click.goalsSnapshot === 'object' && Object.keys(click.goalsSnapshot).length > 0
  ));
  if (multiStep.length === 0) return clicks;

  const clickOfferId = (click) => String(refIdOf(click.offerId) || refIdOf(click.campaignId) || '');
  const userIds = [...new Set(multiStep.map((click) => String(refIdOf(click.userId) || '')).filter(Boolean))];
  const offerIds = [...new Set(multiStep.map(clickOfferId).filter(Boolean))];
  const conversions = await conversionModel.find({
    providerId: 'direct',
    userId: { $in: userIds },
    goalKey: { $ne: null },
    $or: [{ offerId: { $in: offerIds } }, { campaignId: { $in: offerIds } }],
  }).select('userId offerId campaignId goalKey internalStatus processingState rewardTransactionId').lean();

  const rank = { open: 0, pending: 1, reversed: 2, credited: 3 };
  const states = new Map();
  for (const conversion of conversions) {
    const state = getGoalConversionState(conversion);
    for (const offerRef of [conversion.offerId, conversion.campaignId]) {
      if (!offerRef) continue;
      const key = `${conversion.userId}:${offerRef}:${conversion.goalKey}`;
      if (rank[state] > rank[states.get(key) || 'open']) states.set(key, state);
    }
  }

  for (const click of multiStep) {
    const userKey = String(refIdOf(click.userId) || '');
    const offerKey = clickOfferId(click);
    click.goalSteps = Object.entries(click.goalsSnapshot).map(([goalKey, goal]) => ({
      goalKey,
      label: humanizeDisplayLabel(goal?.label || goalKey),
      amount: Number(goal?.amount) || 0,
      state: states.get(`${userKey}:${offerKey}:${goalKey}`) || 'open',
    }));
  }
  return clicks;
};

const serializeConversionAdmin = (conversion) => {
  const doc = typeof conversion.toObject === 'function' ? conversion.toObject() : conversion;
  const processingState = doc.internalStatus === 'reversed' ? 'reversed' : doc.processingState;
  return {
    _id: doc._id,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    providerId: doc.providerId,
    campaignType: doc.campaignType,
    campaignId: doc.campaignId,
    offer: doc.offerId ? { _id: doc.offerId._id || doc.offerId, title: doc.offerId.title } : null,
    user: doc.userId ? {
      _id: doc.userId._id || doc.userId,
      displayName: doc.userId.displayName,
      email: doc.userId.email,
      avatarUrl: doc.userId.avatarUrl,
    } : null,
    clickId: doc.clickId,
    clickLogId: doc.clickLogId?._id || doc.clickLogId || null,
    providerTransactionId: doc.providerTransactionId,
    eventType: doc.eventType,
    goalKey: doc.goalKey || null,
    incomingStatus: doc.incomingStatus,
    internalStatus: doc.internalStatus,
    payout: doc.payout,
    rewardAmount: doc.rewardAmount,
    processingState,
    rewardTransaction: doc.rewardTransactionId || null,
    reversalTransaction: doc.reversalTransactionId || null,
    rejectionReason: doc.rejectionReason,
    errorReason: doc.errorReason,
    security: doc.security ? {
      checked: doc.security.checked,
      passed: doc.security.passed,
      method: doc.security.method,
      reason: doc.security.reason,
    } : null,
  };
};

// === ADMIN ROUTES ENTRY POINT ===
router.use(verifyToken, requireAdmin);

// Utility to create logs
const createLog = async (adminId, action, targetUserId, details) => {
  try {
    await AdminLog.create({ adminId, action, targetUserId, details });
  } catch (error) {
    console.error('Failed to create AdminLog:', error);
  }
};

// ----------------------------------------------------
// PACK OPENING + CARD ALBUM SETTINGS
// ----------------------------------------------------
const collectionView = (settings) => {
  const config = resolveCollectionConfig(settings);
  return {
    enabled: config.enabled,
    startAt: config.startAt,
    odds: config.odds,
    prizeCoins: config.prizeCoins,
    welcomePacks: config.welcomePacks,
    rarities: RARITIES,
    totalCards: TOTAL_CARDS,
    averageCostToCompleteCoins: averageCostToCompleteCoins(config.odds),
  };
};

router.get('/collection', requirePermission('manage_collection'), async (req, res) => {
  try {
    res.json({ success: true, collection: collectionView(await Settings.getSingleton()) });
  } catch (error) {
    console.error('[GET /api/admin/collection] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to load card collection settings' });
  }
});

// GET /api/admin/collection/stats?range=1d|7d|30d|custom&from=&to=
router.get('/collection/stats', requirePermission('manage_collection'), async (req, res) => {
  try {
    const range = parseStatsRange(req.query);
    if (range.error) return res.status(400).json({ success: false, error: range.error });
    const { startAt } = resolveCollectionConfig(await Settings.getSingleton());
    res.json({ success: true, stats: await getCollectionStats({ ...range, startAt }) });
  } catch (error) {
    console.error('[GET /api/admin/collection/stats] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to load card collection statistics' });
  }
});

// GET /api/admin/collection/claims - users who claimed the album prize
router.get('/collection/claims', requirePermission('manage_collection'), async (req, res) => {
  try {
    res.json({ success: true, claims: await getAlbumClaims() });
  } catch (error) {
    console.error('[GET /api/admin/collection/claims] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to load the album claims' });
  }
});

// Odds and prize can be changed at any time (Harun, 2026-12-09); every change is
// in the audit log and every opened pack stores the odds it was opened with.
router.put('/collection', requirePermission('manage_collection'), async (req, res) => {
  try {
    const { enabled, odds, prizeCoins } = req.body || {};
    if (typeof enabled !== 'boolean') {
      return res.status(400).json({ success: false, error: 'enabled must be true or false' });
    }
    const oddsError = validateCollectionOdds(odds);
    if (oddsError) return res.status(400).json({ success: false, error: oddsError });
    const prizeError = validatePrizeCoins(prizeCoins);
    if (prizeError) return res.status(400).json({ success: false, error: prizeError });

    const settings = await Settings.getSingleton();
    const before = resolveCollectionConfig(settings);
    // Not sent = unchanged.
    const welcomePacks = req.body.welcomePacks === undefined ? before.welcomePacks : req.body.welcomePacks;
    const welcomeError = validateWelcomePacks(welcomePacks);
    if (welcomeError) return res.status(400).json({ success: false, error: welcomeError });
    const startAt = before.startAt || (enabled ? new Date() : null);
    const nextOdds = { common: odds.common, rare: odds.rare, super: odds.super };
    settings.collection = { enabled, odds: nextOdds, prizeCoins, welcomePacks, startAt };
    await settings.save();

    const admin = await User.findOne({ firebaseUid: req.user.uid }).select('_id');
    await createLog(admin?._id, 'UPDATE_COLLECTION', null, {
      before: {
        enabled: before.enabled, odds: before.odds, prizeCoins: before.prizeCoins, welcomePacks: before.welcomePacks,
      },
      after: {
        enabled, odds: nextOdds, prizeCoins, welcomePacks,
      },
    });

    res.json({ success: true, collection: collectionView(settings) });
  } catch (error) {
    console.error('[PUT /api/admin/collection] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to save card collection settings' });
  }
});

// ----------------------------------------------------
// CASH SPIN SETTINGS
// ----------------------------------------------------
const cashSpinView = (settings) => {
  const config = resolveSpinConfig(settings);
  return {
    enabled: config.enabled,
    startAt: config.startAt,
    weights: config.weights,
    rewards: SPIN_REWARDS,
    averageCoins: averageSpinCoins(config.weights),
  };
};

router.get('/cash-spin', requirePermission('manage_cash_spin'), async (req, res) => {
  try {
    res.json({ success: true, cashSpin: cashSpinView(await Settings.getSingleton()) });
  } catch (error) {
    console.error('[GET /api/admin/cash-spin] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to load Cash Spin settings' });
  }
});

// GET /api/admin/cash-spin/stats?range=1d|7d|30d|custom&from=&to=
router.get('/cash-spin/stats', requirePermission('manage_cash_spin'), async (req, res) => {
  try {
    const range = parseStatsRange(req.query);
    if (range.error) return res.status(400).json({ success: false, error: range.error });
    const { startAt } = resolveSpinConfig(await Settings.getSingleton());
    res.json({ success: true, stats: await getSpinStats({ ...range, startAt }) });
  } catch (error) {
    console.error('[GET /api/admin/cash-spin/stats] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to load Cash Spin statistics' });
  }
});

router.put('/cash-spin', requirePermission('manage_cash_spin'), async (req, res) => {
  try {
    const { enabled, weights } = req.body || {};
    if (typeof enabled !== 'boolean') {
      return res.status(400).json({ success: false, error: 'enabled must be true or false' });
    }
    const weightError = validateSpinWeights(weights);
    if (weightError) return res.status(400).json({ success: false, error: weightError });

    const settings = await Settings.getSingleton();
    const startAt = settings.cashSpin?.startAt || (enabled ? new Date() : null);
    settings.cashSpin = { enabled, weights, startAt };
    await settings.save();

    const admin = await User.findOne({ firebaseUid: req.user.uid }).select('_id');
    await createLog(admin?._id, 'UPDATE_CASH_SPIN', null, { enabled, weights });

    res.json({ success: true, cashSpin: cashSpinView(settings) });
  } catch (error) {
    console.error('[PUT /api/admin/cash-spin] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to save Cash Spin settings' });
  }
});

// ----------------------------------------------------
// USERS SECTION
// ----------------------------------------------------

router.get('/users', requirePermission('manage_users'), async (req, res) => {
  try {
    const { search = '', page = 1, limit = 50 } = req.query;
    const query = {};

    const trimmedSearch = (typeof search === 'string' ? search : '').trim();
    if (trimmedSearch) {
      const searchConditions = [
        { email: { $regex: trimmedSearch, $options: 'i' } },
        { displayName: { $regex: trimmedSearch, $options: 'i' } },
        { firebaseUid: { $regex: trimmedSearch, $options: 'i' } },
        { lastIp: { $regex: trimmedSearch, $options: 'i' } },
        { lastCountry: { $regex: trimmedSearch, $options: 'i' } },
        { fraudStatus: { $regex: trimmedSearch, $options: 'i' } }
      ];
      if (/^[0-9a-fA-F]{24}$/.test(trimmedSearch)) {
        searchConditions.push({ _id: trimmedSearch });
      }
      query.$or = searchConditions;
    }

    const users = await User.find(query)
      .select('-__v')
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .skip((parseInt(page) - 1) * parseInt(limit));

    // Ensure actual IP, Country, and Google Account ID are resolved if missing
    const { resolveClientGeo } = require('../utils/geoIp');
    let resolvedGeo = null;

    for (const u of users) {
      let changed = false;

      // 1. Link Firebase UID if missing
      if (!u.firebaseUid && u.email) {
        try {
          const fbUser = await adminFirebase.auth().getUserByEmail(u.email);
          if (fbUser && fbUser.uid) {
            u.firebaseUid = fbUser.uid;
            changed = true;
          }
        } catch (e) {
          // User not found in Firebase Auth
        }
      }

      // 2. Resolve actual IP if missing
      if (!u.lastIp) {
        if (!resolvedGeo) resolvedGeo = await resolveClientGeo(req);
        u.lastIp = resolvedGeo.ip;
        changed = true;
      }

      // 3. Resolve actual Country if missing
      if (!u.lastCountry) {
        if (!resolvedGeo) resolvedGeo = await resolveClientGeo(req);
        u.lastCountry = resolvedGeo.country || 'Germany';
        changed = true;
      }

      if (changed) {
        await User.updateOne(
          { _id: u._id },
          {
            $set: {
              ...(u.firebaseUid ? { firebaseUid: u.firebaseUid } : {}),
              lastIp: u.lastIp,
              lastCountry: u.lastCountry,
            }
          }
        );
      }
    }

    const total = await User.countDocuments(query);
    res.json({ success: true, users, total });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to fetch users' });
  }
});

// GET a single user's transaction history (for admin detail view)
router.get('/users/:id/transactions', requirePermission('manage_users'), async (req, res) => {
  try {
    const { limit = 50 } = req.query;
    const [user, txs] = await Promise.all([
      User.findById(req.params.id).select('-__v'),
      Transaction.find({ userId: req.params.id })
        .sort({ createdAt: -1 })
        .limit(parseInt(limit))
        .lean(),
    ]);
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    res.json({ success: true, user, transactions: txs });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to fetch user transactions' });
  }
});

router.put('/users/:id/ban', requirePermission('manage_users'), async (req, res) => {
  try {
    const { isBanned, reason } = req.body;
    const userToUpdate = await User.findById(req.params.id);
    if (!userToUpdate) return res.status(404).json({ success: false, error: 'User not found' });

    if (userToUpdate.email === process.env.PRIMARY_ADMIN_EMAIL) {
      await createLog(req.dbUser._id, 'ATTEMPT_BAN_PRIMARY_ADMIN', userToUpdate._id, { reason: req.body.reason || 'Unauthorized access attempt' });
      return res.status(403).json({ success: false, error: 'Cannot modify primary admin' });
    }

    const updateData = {
      isBanned: Boolean(isBanned),
      banReason: isBanned ? (reason || 'manual_admin') : null,
      bannedAt: isBanned ? new Date() : null,
      fraudStatus: isBanned ? 'blocked' : 'clean',
    };

    const user = await User.findByIdAndUpdate(req.params.id, updateData, { returnDocument: 'after' });
    await createLog(req.dbUser._id, isBanned ? 'BAN_USER' : 'UNBAN_USER', user._id, { reason: reason || 'No reason provided' });

    if (isBanned) {
      await notify(user._id, 'account_banned', 'Account Suspended', 'Your account has been suspended by an administrator.');
    }

    res.json({ success: true, user });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to update user ban status' });
  }
});

// ── Toggle fraud exemption for a user (e.g. household accounts, trusted testers) ──
router.put('/users/:id/fraud-exempt', requirePermission('manage_users'), async (req, res) => {
  try {
    const { fraudExempt } = req.body;
    const userToUpdate = await User.findById(req.params.id);
    if (!userToUpdate) return res.status(404).json({ success: false, error: 'User not found' });

    userToUpdate.fraudExempt = !!fraudExempt;
    // If exempting, also clear any existing fraud flags
    if (fraudExempt) {
      userToUpdate.fraudStatus = 'clean';
      userToUpdate.fraudFlag = 0;
    }
    await userToUpdate.save();

    await createLog(req.dbUser._id, fraudExempt ? 'FRAUD_EXEMPT_USER' : 'FRAUD_UNEXEMPT_USER', userToUpdate._id, {
      reason: req.body.reason || 'No reason provided',
    });

    res.json({ success: true, user: userToUpdate });
  } catch (error) {
    console.error('Fraud exempt toggle error:', error);
    res.status(500).json({ success: false, error: 'Failed to update fraud exemption' });
  }
});

// ── Reset fraud status for a user (clear flags, set status to clean) ──
router.put('/users/:id/fraud-reset', requirePermission('manage_users'), async (req, res) => {
  try {
    const userToUpdate = await User.findById(req.params.id);
    if (!userToUpdate) return res.status(404).json({ success: false, error: 'User not found' });

    userToUpdate.fraudStatus = 'clean';
    userToUpdate.fraudFlag = 0;
    await userToUpdate.save();

    await createLog(req.dbUser._id, 'FRAUD_RESET_USER', userToUpdate._id, {
      reason: req.body.reason || 'Manual fraud status reset',
    });

    res.json({ success: true, user: userToUpdate });
  } catch (error) {
    console.error('Fraud reset error:', error);
    res.status(500).json({ success: false, error: 'Failed to reset fraud status' });
  }
});

router.put('/users/:id/balance', requirePermission('manage_users'), async (req, res) => {
  try {
    const { amount, reason } = req.body;
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    if (user.email === process.env.PRIMARY_ADMIN_EMAIL) {
      await createLog(req.dbUser._id, 'ATTEMPT_BALANCE_PRIMARY_ADMIN', user._id, { amount, reason });
      return res.status(403).json({ success: false, error: 'Cannot modify primary admin' });
    }

    const amountNum = Number(amount);
    const prevBalance = user.walletBalance;
    // No floor at 0: a debt (e.g. a chargeback after the coins were spent) must stay visible.
    user.walletBalance = (user.walletBalance || 0) + amountNum;
    if (amountNum > 0) {
      user.totalEarned = (user.totalEarned || 0) + amountNum;
    }
    await user.save();

    // Create a transaction record for admin balance adjustments
    const adjustmentTx = await Transaction.create({
      userId: user._id,
      transactionType: 'admin_adjustment',
      amount: amountNum,
      balanceAfter: user.walletBalance,
      description: `Admin Adjustment: ${reason || 'No reason provided'} (by ${req.dbUser.displayName || req.dbUser.email})`,
      status: 'completed',
    });
    // Positive adjustments appear in the Live Feed as "Bonus" (negative ones are skipped).
    broadcastNewEarning({ transaction: adjustmentTx, user });

    await createLog(req.dbUser._id, 'ADJUST_BALANCE', user._id, { amount, reason, prevBalance, newBalance: user.walletBalance });

    await notify(user._id, 'admin_adjustment', 'Balance Adjustment', `An admin has adjusted your balance by ${amountNum > 0 ? '+' : ''}${amountNum} coins. Reason: ${reason || 'N/A'}`, { amount: amountNum });

    // Trigger VIP level-up check if coins were added (admin credits count toward VIP)
    if (amountNum > 0) {
      processVipLevelUp(user, amountNum, emitToUser);
    }

    res.json({ success: true, user });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to adjust balance' });
  }
});

router.put('/users/:id/referral', requirePermission('manage_users'), async (req, res) => {
  try {
    const { referralPercentage, referredByCode, clearReferredBy } = req.body;
    const userToUpdate = await User.findById(req.params.id);
    if (!userToUpdate) return res.status(404).json({ success: false, error: 'User not found' });

    if (userToUpdate.email === process.env.PRIMARY_ADMIN_EMAIL) {
      return res.status(403).json({ success: false, error: 'Cannot modify primary admin' });
    }

    const updateFields = {};

    // Handle referral percentage
    if (referralPercentage !== undefined) {
      let val = null;
      if (referralPercentage !== '' && referralPercentage !== null) {
        val = Number(referralPercentage);
        if (isNaN(val) || val < 0 || val > 100) {
          return res.status(400).json({ success: false, error: 'Invalid referral percentage' });
        }
      }
      updateFields.referralPercentage = val;
    }

    // Handle setting referredBy via referral code (for testing / fixing existing accounts)
    if (clearReferredBy) {
      updateFields.referredBy = null;
    } else if (referredByCode) {
      const referrer = await User.findOne({ referralCode: referredByCode.toUpperCase() });
      if (!referrer) return res.status(404).json({ success: false, error: 'Referral code not found — no user has that code.' });
      if (referrer._id.toString() === req.params.id) return res.status(400).json({ success: false, error: 'User cannot refer themselves.' });
      updateFields.referredBy = referrer._id;
    }

    const user = await User.findByIdAndUpdate(req.params.id, updateFields, { returnDocument: 'after' });
    await createLog(req.dbUser._id, 'ADJUST_REFERRAL_PCT', user._id, { referralPercentage: updateFields.referralPercentage, referredByCode });

    res.json({ success: true, user });
  } catch (error) {
    console.error('[PUT /users/:id/referral] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to update user referral setting' });
  }
});


// ----------------------------------------------------
// WITHDRAWALS SECTION
// ----------------------------------------------------

// GET all withdrawals (paginated, with filters)
let ecbRateSource = null;
const exportRateSource = () => { ecbRateSource = ecbRateSource || createRateSource(); return ecbRateSource; };

// GET payout export as CSV for a date range picked by the admin (Berlin days, both included).
// Only successful payouts, dated by the day they were really paid out.
router.get('/withdrawals/export', requirePermission('manage_withdrawals'), async (req, res) => {
  const range = parseRange(req.query.from, req.query.to);
  if (!range) {
    return res.status(400).json({ success: false, error: `Use from and to as YYYY-MM-DD, to not before from, at most ${MAX_DAYS} days.` });
  }
  try {
    // paidAt / approvedAt are ISO strings (same shape as toISOString, so string compare is correct); older rows fall back step by step to updatedAt.
    const candidates = await Transaction.find({
      transactionType: 'withdrawal',
      status: 'completed',
      $or: [
        { 'metadata.paidAt': { $gte: range.start.toISOString(), $lte: range.end.toISOString() } },
        { 'metadata.paidAt': { $in: [null, ''] }, 'metadata.approvedAt': { $gte: range.start.toISOString(), $lte: range.end.toISOString() } },
        { 'metadata.paidAt': { $in: [null, ''] }, 'metadata.approvedAt': { $in: [null, ''] }, updatedAt: { $gte: range.start, $lte: range.end } },
      ],
    })
      .populate('userId', 'email')
      .limit(EXPORT_MAX_ROWS + 1)
      .lean();
    // Never hand out a silently cut file: a tax export must be complete.
    if (candidates.length > EXPORT_MAX_ROWS) {
      return res.status(422).json({ success: false, error: `More than ${EXPORT_MAX_ROWS} payouts in this range. Export a shorter date range.` });
    }
    const rows = selectRows(candidates, range);
    const bookIds = rows.filter((tx) => tx.method === 'book').map((tx) => tx._id);
    const bookOrders = new Map();
    if (bookIds.length) {
      const orders = await BookOrder.find({ transactionId: { $in: bookIds } }).select('transactionId fullName bookTitle trackingNumber').lean();
      orders.forEach((o) => bookOrders.set(String(o.transactionId), o));
    }
    const settings = await Settings.getSingleton();
    // EUR per row (ECB rate of the payout day). Without the rates there is no export: never a file with guessed EUR.
    const rates = new Map();
    const needed = ratesNeeded(rows, settings?.coinsPerUSD);
    if (needed.length) {
      const source = exportRateSource();
      for (const [currency, day] of needed) {
        const hit = await source.rateFor(currency, day);
        if (hit) rates.set(`${currency}|${day}`, hit);
      }
    }
    const stamp = `${req.query.from}_${req.query.to}`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="payouts_${stamp}.csv"`);
    return res.send(toCsv(rows, { bookOrders, coinsPerUSD: settings?.coinsPerUSD, rates, range: { from: req.query.from, to: req.query.to } }));
  } catch (error) {
    if (error instanceof EcbRateError) return res.status(502).json({ success: false, error: `ECB exchange rates are not available right now (${error.message}). Try again in a few minutes.` });
    res.status(500).json({ success: false, error: 'Failed to export withdrawals' });
  }
});

router.get('/withdrawals', requirePermission('manage_withdrawals'), async (req, res) => {
  try {
    const { status = 'all', page = 1, limit = 20 } = req.query;
    const query = { transactionType: 'withdrawal' };
    if (status !== 'all') query.status = status;

    const [withdrawals, total] = await Promise.all([
      Transaction.find(query)
        .populate('userId', 'email displayName walletBalance')
        .sort({ createdAt: -1 })
        .skip((parseInt(page) - 1) * parseInt(limit))
        .limit(parseInt(limit)),
      Transaction.countDocuments(query),
    ]);

    res.json({
      success: true,
      withdrawals,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        totalPages: Math.ceil(total / parseInt(limit)),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to fetch withdrawals' });
  }
});

// PUT approve a withdrawal
router.put('/withdrawals/:id/approve', requirePermission('manage_withdrawals'), async (req, res) => {
  try {
    const { note } = req.body;
    const tx = await Transaction.findById(req.params.id).populate('userId', 'email displayName');
    if (!tx) return res.status(404).json({ success: false, error: 'Withdrawal not found' });
    if (tx.transactionType !== 'withdrawal') return res.status(400).json({ success: false, error: 'Not a withdrawal transaction' });
    if (tx.status !== 'pending') return res.status(400).json({ success: false, error: `Cannot approve a ${tx.status} withdrawal` });
    // A crypto payout (Litecoin or another coin) is proven by its blockchain transaction id: required before anything is claimed.
    const isCryptoPayout = tx.method === 'litecoin' || tx.method === 'crypto';
    const txid = typeof req.body.txid === 'string' ? req.body.txid.trim() : '';
    const txidValid = /^[A-Za-z0-9]{20,128}$/.test(txid);
    // A new-style crypto request is paid by NOWPayments through this click. A typed TXID means "I checked the dashboard, it was paid".
    const cryptoState = tx.metadata?.cryptoPayout?.state;
    const viaProvider = isNewStyleCrypto(tx) && nowPaymentsConfigured(process.env) && !txidValid;
    if (viaProvider && ['failed', 'unknown'].includes(cryptoState)) {
      return res.status(409).json({ success: false, error: 'NOWPayments gave no clear answer for this payout. It may still have been paid: check the NOWPayments dashboard, then enter the TXID (paid) or reject it and confirm it was not sent.' });
    }
    if (isCryptoPayout && !viaProvider && !txidValid) {
      return res.status(400).json({ success: false, error: 'Transaction ID (TXID) required for a crypto payout' });
    }
    if (viaProvider) {
      const result = cryptoState === 'sent'
        ? await refreshCryptoPayout(tx._id)
        : await sendCryptoPayout(tx._id, { approvedBy: req.dbUser.email });
      if (!result || !['sent', 'created', 'converting'].includes(result.state)) {
        return res.status(502).json({ success: false, error: `NOWPayments did not send it: ${result?.tx?.metadata?.cryptoPayout?.error || result?.state || 'unknown result'}` });
      }
      await createLog(req.dbUser._id, 'APPROVE_WITHDRAWAL', tx.userId._id, {
        txId: tx._id, amount: tx.amount, method: tx.method, destination: tx.payoutDestination, ...(note && { note })
      });
      if (!result.completed) {
        return res.status(409).json({ success: false, error: 'NOWPayments has the payout but it is not finished yet. It completes by itself; check again in a few minutes.' });
      }
      if (note) await Transaction.updateOne({ _id: tx._id }, { $set: { 'metadata.note': note } });
      await notify(tx.userId._id, 'withdrawal_approved', 'Withdrawal Approved!', `Your payout of ${Math.abs(tx.amount)} coins has been sent.`, { txId: tx._id });
      return res.json({ success: true, transaction: result.tx });
    }
    // A withdrawal with a Tremendous option is paid by this click; older ones stay manual.
    const productId = tx.metadata?.tremendous?.productId;
    if (productId) {
      const result = tx.metadata?.payout?.state === 'sent'
        ? await refreshPayout(tx._id)
        : await sendPayout(tx._id, { productId, campaignId: payoutConfig(await Settings.getSingleton()).campaignId });
      if (!result || result.state !== 'sent') {
        return res.status(502).json({ success: false, error: `Tremendous did not send it: ${result?.tx?.metadata?.payout?.error || 'unknown result'}` });
      }
      await createLog(req.dbUser._id, 'APPROVE_WITHDRAWAL', tx.userId._id, {
        txId: tx._id, amount: tx.amount, method: tx.method, destination: tx.payoutDestination, ...(note && { note })
      });
      if (!result.completed) {
        return res.status(409).json({ success: false, error: 'Tremendous has the order but has not sent it yet. Approve it in Tremendous, then click again.' });
      }
      await Transaction.updateOne({ _id: tx._id }, { $set: { 'metadata.approvedBy': req.dbUser.email, 'metadata.approvedAt': new Date().toISOString(), ...(note && { 'metadata.note': note }) } });
      await notify(tx.userId._id, 'withdrawal_approved', 'Withdrawal Approved!', `Your payout of ${Math.abs(tx.amount)} coins has been sent.`, { txId: tx._id });
      return res.json({ success: true, transaction: result.tx });
    }

    // Atomic claim: a second click (or a reject at the same moment) gets nothing.
    // A typed TXID may release a crypto row that NOWPayments left unclear (failed / unknown): the admin checked the dashboard.
    const claimed = await claimAdminAction(tx._id, 'approve', { release: isCryptoPayout && txidValid ? ['failed', 'unknown'] : [] });
    if (!claimed) return res.status(409).json({ success: false, error: 'This withdrawal is already being handled' });

    const paidAtNow = new Date().toISOString();
    tx.status = 'completed';
    tx.metadata = {
      ...claimed.metadata,
      approvedBy: req.dbUser.email,
      approvedAt: paidAtNow,
      paidAt: paidAtNow,
      ...(isCryptoPayout && { txid }),
      ...(note && { note })
    };
    try {
      await tx.save();
    } catch (err) {
      await releaseAdminAction(tx._id);
      throw err;
    }

    await createLog(req.dbUser._id, 'APPROVE_WITHDRAWAL', tx.userId._id, {
      txId: tx._id,
      amount: tx.amount,
      method: tx.method,
      destination: tx.payoutDestination,
      ...(note && { note })
    });

    await notify(tx.userId._id, 'withdrawal_approved', 'Withdrawal Approved!', `Your payout of ${Math.abs(tx.amount)} coins has been approved.`, { txId: tx._id });

    res.json({ success: true, transaction: tx });
  } catch (error) {
    if (error instanceof PayoutError) return res.status(409).json({ success: false, error: error.message });
    res.status(500).json({ success: false, error: 'Failed to approve withdrawal' });
  }
});

// PUT reject a withdrawal (refunds coins to user)
router.put('/withdrawals/:id/reject', requirePermission('manage_withdrawals'), async (req, res) => {
  try {
    const { reason } = req.body;
    const tx = await Transaction.findById(req.params.id).populate('userId');
    if (!tx) return res.status(404).json({ success: false, error: 'Withdrawal not found' });
    if (tx.transactionType !== 'withdrawal') return res.status(400).json({ success: false, error: 'Not a withdrawal transaction' });
    if (tx.status !== 'pending') return res.status(400).json({ success: false, error: `Cannot reject a ${tx.status} withdrawal` });

    // Refund: amount is negative (e.g. -500), fee is positive (e.g. 25)
    // Total refund = Math.abs(amount) + fee
    const refundAmount = Math.abs(tx.amount) + (tx.fee || 0);

    // Atomic claim before any money moves: two quick clicks must not refund twice.
    // A crypto payout NOWPayments left unclear may still be paid: refund only when the admin confirmed "not sent" after checking the dashboard.
    const claimed = await claimAdminAction(tx._id, 'reject', { release: req.body.confirmedNotSent === true ? ['failed', 'unknown'] : [] });
    if (!claimed) return res.status(409).json({ success: false, error: 'This withdrawal is already being handled' });

    let updatedUser;
    try {
      updatedUser = await User.findByIdAndUpdate(
        tx.userId._id,
        { $inc: { walletBalance: refundAmount } },
        { returnDocument: 'after' }
      );
    } catch (err) {
      await releaseAdminAction(tx._id);
      throw err;
    }

    // Create refund transaction record
    await Transaction.create({
      userId: tx.userId._id,
      transactionType: 'admin_adjustment',
      amount: refundAmount,
      balanceAfter: updatedUser.walletBalance,
      description: `Withdrawal Refund — Request rejected. ${reason ? 'Reason: ' + reason : ''}`,
      status: 'rejected',
    });

    tx.status = 'rejected';
    tx.metadata = { ...claimed.metadata, rejectedBy: req.dbUser.email, rejectedAt: new Date().toISOString(), reason: reason || 'No reason provided' };
    await tx.save();

    await createLog(req.dbUser._id, 'REJECT_WITHDRAWAL', tx.userId._id, {
      txId: tx._id,
      amount: tx.amount,
      refundAmount,
      reason: reason || 'No reason provided',
    });

    await notify(tx.userId._id, 'withdrawal_rejected', 'Withdrawal Rejected', `Your withdrawal of ${Math.abs(tx.amount)} coins was rejected. ${refundAmount} coins refunded.`, { txId: tx._id, refundAmount });

    res.json({ success: true, transaction: tx, refundAmount });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to reject withdrawal' });
  }
});

// ----------------------------------------------------
// PLATFORM SETTINGS SECTION
// ----------------------------------------------------

// Cash Spin odds are only for the manage_cash_spin permission (/cash-spin routes),
// so the general settings never include them.
const withoutCashSpin = (settings) => {
  const { cashSpin, collection, ...visible } = settings.toObject ? settings.toObject() : settings;
  return visible;
};

// GET platform settings
router.get('/settings', requirePermission('manage_withdrawals'), async (req, res) => {
  try {
    const settings = await Settings.getSingleton();
    const providerConfigs = await ProviderConfig.find({}).select('providerId enabled type security.method updatedAt').lean();
    const providerConfigMap = new Map(providerConfigs.map((config) => [config.providerId, config]));

    // Dynamically set secretConfigured
    const providers = settings.offerwallProviders.map(p => {
      const pObj = hydrateOfferwallProviderSettings(p);
      const envSecretMap = {
        cpx: 'CPX_HASH_KEY',
        arcscale: 'ARCSCALE_POSTBACK_SECRET',
        adgem: 'ADGEM_API_KEY',
        lootably: 'LOOTABLY_WEBHOOK_SECRET',
        torox: 'TOROX_SECRET',
        primeearn: 'PRIMEEARN_SECRET',
        ayet: 'AYET_SECRET',
        adtowall: 'ADTOWALL_SECRET',
        revu: 'REVU_SECRET',
        theoremreach: 'THEOREMREACH_SECRET_KEY',
      };
      pObj.secretConfigured = !!process.env[envSecretMap[p.id]];
      if (p.id === 'lootably') {
        pObj.webhookConfigured = Boolean(
          process.env.LOOTABLY_WEBHOOK_SECRET &&
          process.env.LOOTABLY_PLACEMENT_ID &&
          process.env.LOOTABLY_CURRENCY_REWARD_IS_COINS === 'true' &&
          getLootablyAllowlistMode(process.env) !== 'invalid'
        );
        pObj.webhookEnabled = process.env.OFFERWALL_ADAPTER_LOOTABLY_ENABLED === 'true';
      }
      const providerConfig = providerConfigMap.get(pObj.id);
      pObj.providerConfig = providerConfig ? {
        configured: true,
        enabled: Boolean(providerConfig.enabled),
        type: providerConfig.type,
        securityMethod: providerConfig.security?.method || 'none',
        updatedAt: providerConfig.updatedAt,
        readiness: providerConfig.enabled ? 'generic_tracking_ready' : 'configured_paused',
      } : {
        configured: false,
        readiness: 'legacy_provider',
      };
      return pObj;
    });

    const settingsObj = withoutCashSpin(settings);
    settingsObj.offerwallProviders = providers;

    res.json({ success: true, settings: settingsObj });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to fetch settings' });
  }
});

// PUT update platform settings
router.put('/settings', requirePermission('manage_withdrawals'), async (req, res) => {
  try {
    const { withdrawalFeePercent, withdrawalMethods, coinsPerUSD, rewardEngine, referralConfig, earningHoldConfig, showGlobalStats, tremendousPayouts, cryptoPayouts, newUserManual } = req.body;
    const settings = await Settings.getSingleton();

    // Crypto payouts: only coins of the catalog, values bounded, never more than MAX_ENABLED_COINS switched on. Checked before anything is changed.
    let cryptoNext = null;
    if (cryptoPayouts !== undefined && cryptoPayouts !== null && typeof cryptoPayouts === 'object') {
      const current = cryptoConfig(settings);
      const incoming = Array.isArray(cryptoPayouts.coins) ? cryptoPayouts.coins : [];
      const within = (value, fallback, min, max) => {
        const n = Number(value);
        return value !== '' && value !== null && value !== undefined && Number.isFinite(n) && n >= min && n <= max ? n : fallback;
      };
      const coins = COIN_CATALOG.map((coin) => {
        const now = current.coins.find((c) => c.id === coin.id);
        const own = incoming.find((c) => String(c?.id).toLowerCase() === coin.id);
        return {
          id: coin.id,
          enabled: own && own.enabled !== undefined ? own.enabled === true : now.enabled,
          minUSD: within(own?.minUSD, now.minUSD, 0.01, 100000),
          feePercent: within(own?.feePercent, now.feePercent, 0, 50),
        };
      });
      if (coins.filter((c) => c.enabled).length > MAX_ENABLED_COINS) {
        return res.status(400).json({ success: false, error: `At most ${MAX_ENABLED_COINS} coins can be switched on` });
      }
      cryptoNext = {
        enabled: cryptoPayouts.enabled !== undefined ? cryptoPayouts.enabled === true : current.enabled,
        coins,
        autoLimitUSD: within(cryptoPayouts.autoLimitUSD, current.autoLimitUSD, 0, 1000),
        autoDailyUSD: within(cryptoPayouts.autoDailyUSD, current.autoDailyUSD, 0, 10000),
      };
    }

    if (showGlobalStats !== undefined) {
      settings.showGlobalStats = Boolean(showGlobalStats);
    }

    if (referralConfig !== undefined) {
      if (referralConfig.globalPercentage !== undefined) {
        settings.referralConfig.globalPercentage = Number(referralConfig.globalPercentage);
      }
      if (referralConfig.holdDays !== undefined) {
        settings.referralConfig.holdDays = Number(referralConfig.holdDays);
      }
      if (referralConfig.signupBonusCoins !== undefined) {
        settings.referralConfig.signupBonusCoins = Math.max(0, Number(referralConfig.signupBonusCoins) || 0);
      }
      settings.markModified('referralConfig');
    }

    if (earningHoldConfig !== undefined) {
      settings.set('earningHoldConfig', {
        enabled: earningHoldConfig.enabled !== undefined ? Boolean(earningHoldConfig.enabled) : (settings.earningHoldConfig?.enabled || false),
        threshold: earningHoldConfig.threshold !== undefined ? Math.max(0, Number(earningHoldConfig.threshold) || 0) : (settings.earningHoldConfig?.threshold || 5000),
        holdDays: earningHoldConfig.holdDays !== undefined ? Math.max(0, Number(earningHoldConfig.holdDays) || 0) : (settings.earningHoldConfig?.holdDays || 30)
      });
      settings.markModified('earningHoldConfig');
    }

    if (withdrawalFeePercent !== undefined) {
      const fee = Number(withdrawalFeePercent);
      if (!isNaN(fee) && fee >= 0 && fee <= 50) {
        settings.withdrawalFeePercent = fee;
      }
    }

    if (coinsPerUSD !== undefined) {
      const rate = Number(coinsPerUSD);
      if (!isNaN(rate) && rate > 0) {
        settings.coinsPerUSD = rate;
      }
    }

    if (withdrawalMethods !== undefined && Array.isArray(withdrawalMethods)) {
      settings.withdrawalMethods = withdrawalMethods;
    }

    if (tremendousPayouts !== undefined) {
      const current = payoutConfig(settings);
      const bounded = (value, fallback, max) => {
        const n = Number(value);
        return value !== '' && value !== null && Number.isFinite(n) && n >= 0 && n <= max ? n : fallback;
      };
      settings.set('tremendousPayouts', {
        enabled: tremendousPayouts.enabled !== undefined ? tremendousPayouts.enabled === true : current.enabled,
        autoLimitUSD: bounded(tremendousPayouts.autoLimitUSD, current.autoLimitUSD, 1000),
        autoDailyUSD: bounded(tremendousPayouts.autoDailyUSD, current.autoDailyUSD, 10000),
        fees: Object.fromEntries(Object.entries(current.fees).map(([kind, fee]) => [kind, bounded(tremendousPayouts.fees?.[kind], fee, 50)])),
        brands: Array.isArray(tremendousPayouts.brands)
          ? tremendousPayouts.brands.map((b) => String(b).trim().slice(0, 80)).filter(Boolean).slice(0, 500)
          : current.brands,
        // Empty clears it; a text that is not a campaign id keeps the old one.
        campaignId: tremendousPayouts.campaignId === undefined ? current.campaignId
          : (String(tremendousPayouts.campaignId).trim() === '' ? '' : (normalizeCampaignId(tremendousPayouts.campaignId) || current.campaignId)),
      });
    }

    if (cryptoNext) settings.set('cryptoPayouts', cryptoNext);

    if (newUserManual !== undefined && newUserManual !== null && typeof newUserManual === 'object') {
      const current = newUserRule(settings);
      const within = (value, fallback, max) => {
        const n = Number(value);
        return value !== '' && value !== null && value !== undefined && Number.isFinite(n) && n >= 0 && n <= max ? n : fallback;
      };
      settings.set('newUserManual', {
        manualPayouts: Math.floor(within(newUserManual.manualPayouts, current.manualPayouts, 1000)),
        manualUSD: within(newUserManual.manualUSD, current.manualUSD, 100000),
      });
    }

    if (rewardEngine !== undefined) {
      settings.rewardEngine = { ...settings.rewardEngine, ...rewardEngine };
    }

    await settings.save();

    await createLog(req.dbUser._id, 'ADJUST_BALANCE', null, {
      action: 'UPDATE_SETTINGS',
      changes: { withdrawalFeePercent, coinsPerUSD, withdrawalMethods, rewardEngine, tremendousPayouts, cryptoPayouts, newUserManual },
    });

    res.json({ success: true, settings: withoutCashSpin(settings) });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to update settings' });
  }
});

// ----------------------------------------------------
// OFFERWALLS SECTION
// ----------------------------------------------------

router.put('/offerwalls/:providerId', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const { enabled, conversionRatio, order, label, iframeUrl, offerwallUrl, placementId, holdEnabled, holdDays, holdThreshold } = req.body;
    const settings = await Settings.getSingleton();

    const provider = settings.offerwallProviders.find(p => p.id === req.params.providerId);
    if (!provider) return res.status(404).json({ success: false, error: 'Provider not found' });

    if (enabled !== undefined) provider.enabled = Boolean(enabled);
    if (conversionRatio !== undefined) {
      const ratio = Number(conversionRatio);
      if (!isNaN(ratio) && ratio > 0) provider.conversionRatio = ratio;
    }
    if (order !== undefined) {
      const parsedOrder = Number(order);
      if (!Number.isInteger(parsedOrder) || parsedOrder < 0) {
        return res.status(400).json({ success: false, error: 'Display order must be a non-negative integer' });
      }
      provider.order = parsedOrder;
    }
    if (holdEnabled !== undefined) {
      provider.holdEnabled = holdEnabled === true;
    }
    if (holdDays !== undefined) {
      const parsedHoldDays = Number(holdDays);
      if (!Number.isInteger(parsedHoldDays) || parsedHoldDays < 0) {
        return res.status(400).json({ success: false, error: 'Hold days must be a non-negative integer' });
      }
      provider.holdDays = parsedHoldDays;
    }
    if (holdThreshold !== undefined) {
      const parsedHoldThreshold = Number(holdThreshold);
      if (!Number.isInteger(parsedHoldThreshold) || parsedHoldThreshold < 0) {
        return res.status(400).json({ success: false, error: 'Hold threshold must be a non-negative integer' });
      }
      provider.holdThreshold = parsedHoldThreshold;
    }
    // Label (display name) is editable for every provider.
    if (label !== undefined) provider.label = cleanString(label, 120);

    // URL/placement fields are applied only where the user-side builder uses them.
    if (OFFERWALL_IFRAME_URL_PROVIDER_IDS.has(provider.id) && iframeUrl !== undefined) {
      provider.iframeUrl = cleanString(iframeUrl, 500);
    }
    if (OFFERWALL_OFFERWALL_URL_PROVIDER_IDS.has(provider.id) && offerwallUrl !== undefined) {
      provider.offerwallUrl = cleanString(offerwallUrl, 500);
    }
    if (OFFERWALL_PLACEMENT_ID_PROVIDER_IDS.has(provider.id) && placementId !== undefined) {
      provider.placementId = cleanString(placementId, 120);
    }

    await settings.save();

    await createLog(req.dbUser._id, 'UPDATE_OFFERWALL', null, {
      providerId: provider.id, enabled, conversionRatio, order: provider.order,
      label: provider.label,
      holdEnabled: provider.holdEnabled, holdDays: provider.holdDays, holdThreshold: provider.holdThreshold,
      ...(OFFERWALL_IFRAME_URL_PROVIDER_IDS.has(provider.id) ? { iframeUrl: provider.iframeUrl || '' } : {}),
      ...(OFFERWALL_OFFERWALL_URL_PROVIDER_IDS.has(provider.id) ? { offerwallUrl: provider.offerwallUrl || '' } : {}),
      ...(OFFERWALL_PLACEMENT_ID_PROVIDER_IDS.has(provider.id) ? { placementId: provider.placementId || '' } : {})
    });

    res.json({ success: true, provider });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to update offerwall provider' });
  }
});

router.get('/offerwall-providers', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const settings = await Settings.getSingleton();
    const providerConfigs = await ProviderConfig.find({}).select('providerId enabled type security.method updatedAt').lean();
    const providerConfigMap = new Map(providerConfigs.map((config) => [config.providerId, config]));
    const envSecretMap = {
      cpx: 'CPX_HASH_KEY',
      arcscale: 'ARCSCALE_POSTBACK_SECRET',
      adgem: 'ADGEM_API_KEY',
      lootably: 'LOOTABLY_WEBHOOK_SECRET',
      torox: 'TOROX_SECRET',
      primeearn: 'PRIMEEARN_SECRET',
      ayet: 'AYET_SECRET',
      adtowall: 'ADTOWALL_SECRET',
      revu: 'REVU_SECRET',
      theoremreach: 'THEOREMREACH_SECRET_KEY',
    };

    const providers = settings.offerwallProviders.map((provider) => {
      const pObj = hydrateOfferwallProviderSettings(provider);
      const providerConfig = providerConfigMap.get(pObj.id);
      const lootablyWebhookConfigured = pObj.id === 'lootably' && Boolean(
        process.env.LOOTABLY_WEBHOOK_SECRET &&
        process.env.LOOTABLY_PLACEMENT_ID &&
        process.env.LOOTABLY_CURRENCY_REWARD_IS_COINS === 'true' &&
        getLootablyAllowlistMode(process.env) !== 'invalid'
      );
      return {
        ...pObj,
        secretConfigured: !!process.env[envSecretMap[pObj.id]],
        ...(pObj.id === 'lootably' ? {
          webhookConfigured: lootablyWebhookConfigured,
          webhookEnabled: process.env.OFFERWALL_ADAPTER_LOOTABLY_ENABLED === 'true',
        } : {}),
        providerConfig: providerConfig ? {
          configured: true,
          enabled: Boolean(providerConfig.enabled),
          type: providerConfig.type,
          securityMethod: providerConfig.security?.method || 'none',
          updatedAt: providerConfig.updatedAt,
          readiness: providerConfig.enabled ? 'generic_tracking_ready' : 'configured_paused',
        } : {
          configured: false,
          readiness: 'legacy_provider',
        },
      };
    });

    res.json({ success: true, providers: sortOfferwallProviders(providers) });
  } catch (error) {
    console.error('[/api/admin/offerwall-providers GET] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch offerwall providers' });
  }
});

// GET /api/admin/provider-configs — generic tracking provider configuration
router.get('/provider-configs', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req.query);
    const filter = {};
    const providerId = cleanProviderId(req.query.providerId);
    const type = cleanString(req.query.type, 40);
    const enabled = cleanString(req.query.enabled, 10);
    if (providerId) filter.providerId = providerId;
    if (type) {
      if (!PROVIDER_TYPES.includes(type)) return res.status(400).json({ success: false, error: 'Invalid provider type' });
      filter.type = type;
    }
    if (enabled) {
      if (!['true', 'false'].includes(enabled)) return res.status(400).json({ success: false, error: 'Invalid enabled filter' });
      filter.enabled = enabled === 'true';
    }

    const [providers, total] = await Promise.all([
      ProviderConfig.find(filter).sort({ providerId: 1 }).skip(skip).limit(limit),
      ProviderConfig.countDocuments(filter),
    ]);

    res.json({
      success: true,
      providers: providers.map(serializeProviderConfig),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('[/api/admin/provider-configs GET] Error:', error);
    res.status(error.statusCode || 500).json({ success: false, error: error.statusCode ? error.message : 'Failed to fetch provider configs' });
  }
});

// GET /api/admin/provider-configs/:providerId — sanitized provider detail
router.get('/provider-configs/:providerId', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const providerId = cleanProviderId(req.params.providerId);
    const provider = await ProviderConfig.findOne({ providerId });
    if (!provider) return res.status(404).json({ success: false, error: 'Provider config not found' });
    res.json({ success: true, provider: serializeProviderConfig(provider) });
  } catch (error) {
    console.error('[/api/admin/provider-configs/:providerId GET] Error:', error);
    res.status(error.statusCode || 500).json({ success: false, error: error.statusCode ? error.message : 'Failed to fetch provider config' });
  }
});

// POST /api/admin/provider-configs — create generic provider config
router.post('/provider-configs', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const providerId = cleanProviderId(req.body.providerId);
    if (!providerId) return res.status(400).json({ success: false, error: 'providerId is required' });
    const type = cleanString(req.body.type || 'offerwall', 40);
    if (!PROVIDER_TYPES.includes(type)) return res.status(400).json({ success: false, error: 'Invalid provider type' });

    const security = validateSecurityConfig(req.body.security || {});
    const secretInput = parseWriteOnlySecret(req.body.secret);
    applyWriteOnlyProviderSecret({
      nextSecurity: security,
      existingCredentials: undefined,
      secretInput,
      removeSecret: false,
    });

    const provider = await ProviderConfig.create({
      providerId,
      name: cleanString(req.body.name, 120) || providerId,
      label: cleanString(req.body.label, 120),
      type,
      enabled: Boolean(req.body.enabled),
      parameterMappings: validateParameterMappings(req.body.parameterMappings || {}),
      statusMappings: validateStatusMappings(req.body.statusMappings || {}),
      security,
      responseConfig: normalizeResponseConfig(req.body.responseConfig || {}),
      ipAllowlist: normalizeIpAllowlist(req.body.ipAllowlist || []),
      providerSettings: validateProviderSettings(req.body.providerSettings || {}),
    });

    await createLog(req.dbUser._id, 'CREATE_PROVIDER_CONFIG', null, { providerId });
    res.status(201).json({ success: true, provider: serializeProviderConfig(provider) });
  } catch (error) {
    const message = error.code === 11000 ? 'Provider ID already exists' : (error.message || 'Failed to create provider config');
    res.status(400).json({ success: false, error: message });
  }
});

// PUT /api/admin/provider-configs/:providerId — update generic provider config
router.put('/provider-configs/:providerId', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const providerId = cleanProviderId(req.params.providerId);
    const provider = await ProviderConfig.findOne({ providerId }).select('+security.credentials');
    if (!provider) return res.status(404).json({ success: false, error: 'Provider config not found' });
    const existingCredentials = provider.security?.credentials;
    const secretInput = parseWriteOnlySecret(req.body.secret);
    const removeSecret = req.body.removeSecret === true;

    if (hasOwn(req.body, 'name')) provider.name = cleanString(req.body.name, 120) || provider.providerId;
    if (hasOwn(req.body, 'label')) provider.label = cleanString(req.body.label, 120);
    if (hasOwn(req.body, 'type')) {
      const type = cleanString(req.body.type, 40);
      if (!PROVIDER_TYPES.includes(type)) return res.status(400).json({ success: false, error: 'Invalid provider type' });
      provider.type = type;
    }
    if (hasOwn(req.body, 'enabled')) provider.enabled = Boolean(req.body.enabled);
    if (hasOwn(req.body, 'parameterMappings')) provider.parameterMappings = validateParameterMappings(req.body.parameterMappings);
    if (hasOwn(req.body, 'statusMappings')) provider.statusMappings = validateStatusMappings(req.body.statusMappings);
    const nextSecurity = validateSecurityConfig(hasOwn(req.body, 'security') ? req.body.security : {}, provider.security || {});
    provider.security = applyWriteOnlyProviderSecret({
      nextSecurity,
      existingCredentials,
      secretInput,
      removeSecret,
    });
    if (hasOwn(req.body, 'responseConfig')) provider.responseConfig = normalizeResponseConfig(req.body.responseConfig);
    if (hasOwn(req.body, 'ipAllowlist')) provider.ipAllowlist = normalizeIpAllowlist(req.body.ipAllowlist);
    if (hasOwn(req.body, 'providerSettings')) {
      provider.providerSettings = validateProviderSettings(req.body.providerSettings);
    }

    await provider.save();
    await createLog(req.dbUser._id, 'UPDATE_PROVIDER_CONFIG', null, { providerId });
    res.json({ success: true, provider: serializeProviderConfig(provider) });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message || 'Failed to update provider config' });
  }
});

// ----------------------------------------------------
// PROMO CODES SECTION
// ----------------------------------------------------

router.get('/promo-codes', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const [codes, total] = await Promise.all([
      PromoCode.find()
        .sort({ createdAt: -1 })
        .skip((parseInt(page) - 1) * parseInt(limit))
        .limit(parseInt(limit)),
      PromoCode.countDocuments()
    ]);

    res.json({ success: true, codes, total, totalPages: Math.ceil(total / limit) });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to fetch promo codes' });
  }
});

router.post('/promo-codes', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const { code, rewardCoins, maxUses, expiresAt, minEarningsLast7Days } = req.body;

    const newCode = new PromoCode({
      code: code.trim().toUpperCase(),
      rewardCoins: Number(rewardCoins),
      maxUses: Number(maxUses) || 0,
      expiresAt: expiresAt ? new Date(expiresAt) : null,
      minEarningsLast7Days: Number(minEarningsLast7Days) || 0,
      createdBy: req.dbUser._id,
    });

    await newCode.save();
    await createLog(req.dbUser._id, 'CREATE_PROMO', null, { code: newCode.code, rewardCoins });

    res.status(201).json({ success: true, code: newCode });
  } catch (error) {
    res.status(500).json({ success: false, error: error.code === 11000 ? 'Promo code already exists' : 'Failed to create promo code' });
  }
});

router.put('/promo-codes/:id', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const { isActive, rewardCoins, expiresAt } = req.body;
    const upd = {};
    if (isActive !== undefined) upd.isActive = Boolean(isActive);
    if (rewardCoins !== undefined) upd.rewardCoins = Number(rewardCoins);
    if (expiresAt !== undefined) upd.expiresAt = expiresAt === null ? null : new Date(expiresAt);

    const promo = await PromoCode.findByIdAndUpdate(req.params.id, upd, { new: true });
    if (!promo) return res.status(404).json({ success: false, error: 'Promo not found' });

    await createLog(req.dbUser._id, 'EDIT_PROMO', null, { codeId: promo._id, ...upd });

    res.json({ success: true, code: promo });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to update promo code' });
  }
});

router.delete('/promo-codes/:id', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const promo = await PromoCode.findByIdAndDelete(req.params.id);
    if (!promo) return res.status(404).json({ success: false, error: 'Promo not found' });

    await createLog(req.dbUser._id, 'DELETE_PROMO', null, { code: promo.code });

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to delete promo code' });
  }
});

// ----------------------------------------------------
// CUSTOM OFFERS SECTION
// ----------------------------------------------------

router.get('/custom-offers', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const offers = await CustomOffer.find().sort({ createdAt: -1 }).lean();

    const clickCounts = await require('../models/UserActivityLog').aggregate([
      { $match: { actionType: 'click_offer', sourceType: 'featured_offer' } },
      { $group: { _id: '$sourceId', count: { $sum: 1 } } }
    ]);

    const clicksMap = {};
    clickCounts.forEach(c => clicksMap[c._id.toString()] = c.count);

    const offersWithClicks = offers.map(o => ({
      ...o,
      clicks: clicksMap[o._id.toString()] || 0
    }));

    res.json({ success: true, offers: offersWithClicks });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to fetch custom offers' });
  }
});

router.post('/custom-offers', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const { title, titleDe, titleUr, titleFr, titleEs, titleRu, titlePt, titleIt, titlePl, titleTr, description, descriptionDe, descriptionUr, descriptionFr, descriptionEs, descriptionRu, descriptionPt, descriptionIt, descriptionPl, descriptionTr, rewardAmount, externalLink, trackingType, expirationDate, icon, coverImage, requirements, requirementsDe, requirementsUr, requirementsFr, requirementsEs, requirementsRu, requirementsPt, requirementsIt, requirementsPl, requirementsTr, requirementType, platforms } = req.body;
    const newOffer = new CustomOffer({
      title,
      titleDe: titleDe || '',
      titleUr: titleUr || '',
      titleFr: titleFr || '',
      titleEs: titleEs || '',
      titleRu: titleRu || '',
      titlePt: titlePt || '',
      titleIt: titleIt || '',
      titlePl: titlePl || '',
      titleTr: titleTr || '',
      description,
      descriptionDe: descriptionDe || '',
      descriptionUr: descriptionUr || '',
      descriptionFr: descriptionFr || '',
      descriptionEs: descriptionEs || '',
      descriptionRu: descriptionRu || '',
      descriptionPt: descriptionPt || '',
      descriptionIt: descriptionIt || '',
      descriptionPl: descriptionPl || '',
      descriptionTr: descriptionTr || '',
      rewardAmount,
      externalLink,
      trackingType,
      expirationDate: expirationDate || null,
      icon: icon || null,
      coverImage: coverImage || null,
      requirements: Array.isArray(requirements) ? requirements : [],
      requirementsDe: Array.isArray(requirementsDe) ? requirementsDe : [],
      requirementsUr: Array.isArray(requirementsUr) ? requirementsUr : [],
      requirementsFr: Array.isArray(requirementsFr) ? requirementsFr : [],
      requirementsEs: Array.isArray(requirementsEs) ? requirementsEs : [],
      requirementsRu: Array.isArray(requirementsRu) ? requirementsRu : [],
      requirementsPt: Array.isArray(requirementsPt) ? requirementsPt : [],
      requirementsIt: Array.isArray(requirementsIt) ? requirementsIt : [],
      requirementsPl: Array.isArray(requirementsPl) ? requirementsPl : [],
      requirementsTr: Array.isArray(requirementsTr) ? requirementsTr : [],
      requirementType: requirementType === 'paragraph' ? 'paragraph' : 'bullets',
      platforms: platforms || { desktop: true, android: true, ios: true },
    });
    await newOffer.save();
    await createLog(req.dbUser._id, 'CREATE_CUSTOM_OFFER', null, `Created custom offer: ${title}`);
    res.status(201).json({ success: true, offer: newOffer });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to create custom offer' });
  }
});

router.put('/custom-offers/:id', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const upd = { ...req.body };
    const offer = await CustomOffer.findByIdAndUpdate(req.params.id, upd, { new: true });
    if (!offer) return res.status(404).json({ success: false, error: 'Offer not found' });
    await createLog(req.dbUser._id, 'UPDATE_CUSTOM_OFFER', null, `Updated custom offer: ${offer.title} (Active: ${offer.isActive})`);
    res.json({ success: true, offer });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to update custom offer' });
  }
});

router.delete('/custom-offers/:id', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const offer = await CustomOffer.findByIdAndDelete(req.params.id);
    if (!offer) return res.status(404).json({ success: false, error: 'Offer not found' });
    await createLog(req.dbUser._id, 'DELETE_CUSTOM_OFFER', null, `Deleted custom offer: ${offer.title}`);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to delete custom offer' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GOODPICKS OFFERS (Custom In-House Goodpicks Offerwall Offers)
// ─────────────────────────────────────────────────────────────────────────────

router.get('/goodpicks-offers', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const offers = await GoodpickOffer.find().sort({ createdAt: -1 }).lean();
    res.json({ success: true, offers });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to fetch Goodpicks offers' });
  }
});

router.post('/goodpicks-offers', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const { title, titleDe, titleUr, titleFr, titleEs, titleRu, titlePt, titleIt, titlePl, titleTr, description, descriptionDe, descriptionUr, descriptionFr, descriptionEs, descriptionRu, descriptionPt, descriptionIt, descriptionPl, descriptionTr, rewardAmount, externalLink, expirationDate, icon, coverImage, requirements, requirementsDe, requirementsUr, requirementsFr, requirementsEs, requirementsRu, requirementsPt, requirementsIt, requirementsPl, requirementsTr, requirementType, platforms } = req.body;
    const newOffer = new GoodpickOffer({
      title,
      titleDe: titleDe || '',
      titleUr: titleUr || '',
      titleFr: titleFr || '',
      titleEs: titleEs || '',
      titleRu: titleRu || '',
      titlePt: titlePt || '',
      titleIt: titleIt || '',
      titlePl: titlePl || '',
      titleTr: titleTr || '',
      description,
      descriptionDe: descriptionDe || '',
      descriptionUr: descriptionUr || '',
      descriptionFr: descriptionFr || '',
      descriptionEs: descriptionEs || '',
      descriptionRu: descriptionRu || '',
      descriptionPt: descriptionPt || '',
      descriptionIt: descriptionIt || '',
      descriptionPl: descriptionPl || '',
      descriptionTr: descriptionTr || '',
      rewardAmount,
      externalLink,
      expirationDate: expirationDate || null,
      icon: icon || null,
      coverImage: coverImage || null,
      requirements: Array.isArray(requirements) ? requirements : [],
      requirementsDe: Array.isArray(requirementsDe) ? requirementsDe : [],
      requirementsUr: Array.isArray(requirementsUr) ? requirementsUr : [],
      requirementsFr: Array.isArray(requirementsFr) ? requirementsFr : [],
      requirementsEs: Array.isArray(requirementsEs) ? requirementsEs : [],
      requirementsRu: Array.isArray(requirementsRu) ? requirementsRu : [],
      requirementsPt: Array.isArray(requirementsPt) ? requirementsPt : [],
      requirementsIt: Array.isArray(requirementsIt) ? requirementsIt : [],
      requirementsPl: Array.isArray(requirementsPl) ? requirementsPl : [],
      requirementsTr: Array.isArray(requirementsTr) ? requirementsTr : [],
      requirementType: requirementType === 'paragraph' ? 'paragraph' : 'bullets',
      platforms: platforms || { desktop: true, android: true, ios: true },
    });
    await newOffer.save();
    await createLog(req.dbUser._id, 'CREATE_GOODPICK_OFFER', null, `Created Goodpicks offer: ${title}`);
    res.status(201).json({ success: true, offer: newOffer });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to create Goodpicks offer' });
  }
});

router.put('/goodpicks-offers/:id', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const upd = { ...req.body };
    const offer = await GoodpickOffer.findByIdAndUpdate(req.params.id, upd, { new: true });
    if (!offer) return res.status(404).json({ success: false, error: 'Offer not found' });
    await createLog(req.dbUser._id, 'UPDATE_GOODPICK_OFFER', null, `Updated Goodpicks offer: ${offer.title} (Active: ${offer.isActive})`);
    res.json({ success: true, offer });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to update Goodpicks offer' });
  }
});

router.delete('/goodpicks-offers/:id', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const offer = await GoodpickOffer.findByIdAndDelete(req.params.id);
    if (!offer) return res.status(404).json({ success: false, error: 'Offer not found' });
    await createLog(req.dbUser._id, 'DELETE_GOODPICK_OFFER', null, `Deleted Goodpicks offer: ${offer.title}`);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to delete Goodpicks offer' });
  }
});

router.get('/custom-offers/submissions/all', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const submissions = await CustomOfferSubmission.find({ offerType: { $ne: 'direct_offer' } })
      .populate('userId', 'email displayName')
      .populate('offerId', 'title rewardAmount')
      .sort({ createdAt: -1 });
    res.json({ success: true, submissions });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to fetch submissions' });
  }
});

// Update submission status (approve/reject)
router.put('/custom-offers/submissions/:id', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const { status, adminNote } = req.body;
    console.log(`[Approval] Route hit: submissionId=${req.params.id}, status=${status}`);

    const submission = await CustomOfferSubmission.findById(req.params.id)
      .populate('userId')
      .populate('offerId');

    if (!submission) {
      console.log(`[Approval] Submission not found: ${req.params.id}`);
      return res.status(404).json({ success: false, error: 'Submission not found' });
    }
    if (submission.offerType === 'direct_offer') {
      return res.status(400).json({ success: false, error: 'Manual Direct Offers must be reviewed from the Direct Offers proof queue.' });
    }

    console.log(`[Approval] Found submission. Current status: ${submission.status}`);

    if (submission.status !== 'pending') {
      console.log(`[Approval] BLOCKED — submission already ${submission.status}`);
      return res.status(400).json({ success: false, error: `Cannot change status of a ${submission.status} submission` });
    }

    submission.status = status;
    if (adminNote) submission.adminNote = adminNote;
    await submission.save();
    console.log(`[Approval] Status saved → ${status}`);

    // Use the already-populated user document (avoids double-fetch)
    const user = submission.userId;
    console.log(`[Approval] User from submission: ${user?._id}`);
    const freshUser = await User.findById(user._id);
    console.log(`[Approval] freshUser: ${freshUser?._id}, referredBy: ${freshUser?.referredBy}`);

    if (status === 'approved') {
      const settings = await Settings.getSingleton();
      const amountNum = Number(submission.offerId.rewardAmount);
      
      let creditBalance = amountNum;
      let txStatus = 'completed';
      let holdDate = null;
      
      if (settings.earningHoldConfig?.enabled && amountNum >= settings.earningHoldConfig.threshold) {
          txStatus = 'hold';
          creditBalance = 0; // do not add to wallet yet
          holdDate = new Date();
          holdDate.setDate(holdDate.getDate() + (settings.earningHoldConfig.holdDays || 30));
      }

      freshUser.walletBalance += creditBalance;
      freshUser.totalEarned = (freshUser.totalEarned || 0) + amountNum;
      await freshUser.save();
      emitWalletUpdate(freshUser.firebaseUid, freshUser.walletBalance);

      const offerTx = await Transaction.create({
        userId: freshUser._id,
        transactionType: 'custom_offer_reward',
        amount: amountNum,
        balanceAfter: freshUser.walletBalance,
        description: `Custom Offer Reward: ${submission.offerId.title}`,
        status: txStatus,
        holdUntil: holdDate,
        sourceType: 'offer',
        sourceId: submission.offerId._id,
        metadata: {
          offerTitle: submission.offerId.title,
          sourceLabel: 'Custom Offer',
          holdApplied: txStatus === 'hold',
        },
      });

      broadcastNewEarning({ transaction: offerTx, user: freshUser });
      await createLog(req.dbUser._id, 'APPROVE_CUSTOM_OFFER', freshUser._id, { offerTitle: submission.offerId.title, submissionId: submission._id });
      
      const notifTitle = txStatus === 'hold' ? 'Offer Approved & Held' : 'Custom Offer Approved!';
      const customHoldDays = holdDate
        ? Math.max(1, Math.ceil((new Date(holdDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
        : 0;
      const notifMsg = txStatus === 'hold'
        ? `Your submission for '${submission.offerId.title}' was approved! +${amountNum} coins placed on hold for ${customHoldDays} days.`
        : `Your submission for '${submission.offerId.title}' was approved! +${amountNum} coins.`;
      
      await notify(freshUser._id, 'offer_approved', notifTitle, notifMsg, { offerId: submission.offerId._id });

      // Trigger VIP level-up check (custom offer rewards are real earnings)
      processVipLevelUp(freshUser, amountNum, emitToUser);

      // ── Referral Commission ──────────────────────────────────────────────
      let commissionResult = { fired: false, reason: 'not_checked' };
      console.log(`[Referral] Checking referredBy for user ${freshUser._id}: ${freshUser.referredBy}`);
      if (freshUser.referredBy) {
        try {
          const referrer = await User.findById(freshUser.referredBy);
          console.log(`[Referral] Found referrer: ${referrer?._id}`);
          if (referrer) {
            const settings = await Settings.getSingleton();
            const globalPct = settings.referralConfig?.globalPercentage ?? 5;
            // FIX: treat 0 as "not set" — it falls back to the global platform percentage
            const pct = (freshUser.referralPercentage != null && freshUser.referralPercentage > 0)
              ? freshUser.referralPercentage
              : globalPct;
            const refAmount = Math.floor(amountNum * (pct / 100));
            // The affiliate earning has exactly the hold of the offer earning (none = credited at once).
            const referralHold = referralHoldFromOffer(offerTx);
            console.log(`[Referral] pct=${pct} (global=${globalPct}, override=${freshUser.referralPercentage}) offerAmt=${amountNum} refAmount=${refAmount} status=${referralHold.status}`);

            if (refAmount > 0) {
              const txStatus = referralHold.status;
              const holdDate = referralHold.holdUntil;
              const holdDays = holdDaysLeft(holdDate);

              // Always increment lifetime referral earnings tracker
              await User.updateOne(
                { _id: referrer._id },
                { $inc: { referralEarnings: refAmount } }
              );
              await User.updateOne(
                { _id: freshUser._id },
                { $inc: { commissionGenerated: refAmount } }
              );

              // No hold on the offer: credit the wallet immediately
              let balanceAfterRef = referrer.walletBalance;
              if (txStatus === 'completed') {
                // NOTE: walletBalance is credited but totalEarned is intentionally NOT incremented.
                // Affiliate/referral earnings must NOT count toward VIP progress or leaderboard rankings.
                const updRef = await User.findOneAndUpdate(
                  { _id: referrer._id },
                  { $inc: { walletBalance: refAmount } },
                  { new: true }
                );
                balanceAfterRef = updRef.walletBalance;
                emitWalletUpdate(referrer.firebaseUid, balanceAfterRef);
              }

              const refTx = await Transaction.create({
                userId: referrer._id,
                transactionType: 'referral_reward',
                sourceType: 'referral',
                sourceId: offerTx._id,
                linkedTransactionId: offerTx._id,
                amount: refAmount,
                balanceAfter: balanceAfterRef,
                description: `Referral Commission from Custom Offer: ${submission.offerId.title}`,
                status: txStatus,
                holdUntil: holdDate,
              });
              broadcastNewEarning({ transaction: refTx, user: referrer });

              await notify(
                referrer._id,
                'referral_earning',
                txStatus === 'completed' ? 'Referral Bonus Credited!' : 'Referral Earning Pending!',
                txStatus === 'completed'
                  ? `+${refAmount} coins referral commission from ${freshUser.displayName || 'a referral'}'s custom offer has been credited to your wallet!`
                  : `+${refAmount} coins referral commission from ${freshUser.displayName || 'a referral'}'s custom offer is on hold for ${holdDays} day(s).`,
                { amount: refAmount, sourceUserId: freshUser._id }
              );
              console.log(`[Referral] Commission created: ${refAmount} coins, status=${txStatus}, txId=${refTx._id}`);
              commissionResult = { fired: true, amount: refAmount, pct, holdDays, status: txStatus, txId: refTx._id };
            } else {
              console.log(`[Referral] refAmount is 0 — pct=${pct}, amountNum=${amountNum} — skipping`);
              commissionResult = { fired: false, reason: 'amount_zero', pct, amountNum };
            }
          } else {
            commissionResult = { fired: false, reason: 'referrer_not_found' };
          }
        } catch (refErr) {
          console.error('[Referral] Failed to process referral commission for custom offer:', refErr);
          commissionResult = { fired: false, reason: 'error', error: refErr.message };
        }
      } else {
        console.log(`[Referral] User ${freshUser._id} has no referredBy — skipping commission`);
        commissionResult = { fired: false, reason: 'no_referrer' };
      }
      // ─────────────────────────────────────────────────────────────────────

    } else if (status === 'rejected') {
      await createLog(req.dbUser._id, 'REJECT_CUSTOM_OFFER', user._id, {
        offerTitle: submission.offerId.title,
        submissionId: submission._id,
        reason: adminNote || 'No reason provided',
      });
      await notify(user._id, 'offer_rejected', 'Custom Offer Rejected', `Your submission for '${submission.offerId.title}' was rejected.${adminNote ? ' Reason: ' + adminNote : ''}`, { offerId: submission.offerId._id });
    }

    res.json({ success: true, submission, commissionResult: commissionResult || null });

  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to update submission' });
  }
});

// GET all staff (admins, chat_mods, support_agents)
router.get('/admins', requirePrimaryAdmin, async (req, res) => {
  try {
    const staffRoles = ['admin', 'chat_mod', 'support_agent', 'moderator', 'owner'];
    const admins = await User.find({ role: { $in: staffRoles } })
      .select('displayName email role adminPermissions createdAt')
      .sort({ createdAt: -1 });
    res.json({ success: true, admins });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to fetch staff list' });
  }
});

// POST promote a user to admin role
router.post('/admins', requirePrimaryAdmin, async (req, res) => {
  try {
    const { userId, permissions } = req.body;
    const user = await User.findByIdAndUpdate(userId, { role: 'admin', adminPermissions: permissions || [] }, { returnDocument: 'after' });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    await createLog(req.dbUser._id, 'CREATE_ADMIN', user._id, { permissions });
    res.json({ success: true, user });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to promote admin' });
  }
});

// POST promote a user to chat_mod
router.post('/chat-mods', requirePrimaryAdmin, async (req, res) => {
  try {
    const { userId } = req.body;
    const user = await User.findByIdAndUpdate(
      userId,
      { role: 'chat_mod', adminPermissions: [] },
      { returnDocument: 'after' }
    );
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    await createLog(req.dbUser._id, 'CREATE_CHAT_MOD', user._id, {});
    res.json({ success: true, user });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to promote chat mod' });
  }
});

// DELETE revoke chat_mod
router.delete('/chat-mods/:id', requirePrimaryAdmin, async (req, res) => {
  try {
    const user = await User.findOneAndUpdate(
      { _id: req.params.id, role: 'chat_mod' },
      { role: 'user', adminPermissions: [] },
      { returnDocument: 'after' }
    );
    if (!user) return res.status(404).json({ success: false, error: 'Chat mod not found' });
    await createLog(req.dbUser._id, 'REVOKE_CHAT_MOD', user._id, {});
    res.json({ success: true, user });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to revoke chat mod' });
  }
});

// POST promote a user to support_agent
router.post('/support-agents', requirePrimaryAdmin, async (req, res) => {
  try {
    const { userId } = req.body;
    const user = await User.findByIdAndUpdate(
      userId,
      { role: 'support_agent', adminPermissions: [] },
      { returnDocument: 'after' }
    );
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    await createLog(req.dbUser._id, 'CREATE_SUPPORT_AGENT', user._id, {});
    res.json({ success: true, user });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to promote support agent' });
  }
});

// DELETE revoke support_agent
router.delete('/support-agents/:id', requirePrimaryAdmin, async (req, res) => {
  try {
    const user = await User.findOneAndUpdate(
      { _id: req.params.id, role: 'support_agent' },
      { role: 'user', adminPermissions: [] },
      { returnDocument: 'after' }
    );
    if (!user) return res.status(404).json({ success: false, error: 'Support agent not found' });
    await createLog(req.dbUser._id, 'REVOKE_SUPPORT_AGENT', user._id, {});
    res.json({ success: true, user });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to revoke support agent' });
  }
});

router.put('/admins/:id/permissions', requirePrimaryAdmin, async (req, res) => {
  try {
    const { permissions } = req.body;
    const adminToUpdate = await User.findById(req.params.id);
    if (!adminToUpdate) return res.status(404).json({ success: false, error: 'Admin not found' });

    if (adminToUpdate.email === process.env.PRIMARY_ADMIN_EMAIL) {
      await createLog(req.dbUser._id, 'ATTEMPT_EDIT_PERMISSIONS_PRIMARY_ADMIN', adminToUpdate._id, { permissions });
      return res.status(403).json({ success: false, error: 'Cannot modify primary admin' });
    }

    const admin = await User.findOneAndUpdate(
      { _id: req.params.id, role: 'admin' },
      { adminPermissions: permissions },
      { returnDocument: 'after' }
    );
    if (!admin) return res.status(404).json({ success: false, error: 'Admin not found' });
    await createLog(req.dbUser._id, 'EDIT_PERMISSIONS', admin._id, { permissions });
    res.json({ success: true, admin });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to update admin permissions' });
  }
});

router.post('/create-admin-credentials', requirePrimaryAdmin, async (req, res) => {
  try {
    const { email, password, displayName, permissions } = req.body;

    const pwdRegex = /^(?=.*[A-Za-z])(?=.*\d)(?=.*[@$!%*#?&])[A-Za-z\d@$!%*#?&]{8,}$/;
    if (!password || !pwdRegex.test(password)) {
      return res.status(400).json({ success: false, error: 'Password must be at least 8 characters and include 1 special character and 1 number.' });
    }
    const nameRegex = /^[a-zA-Z0-9_-]{3,20}$/;
    if (!displayName || !nameRegex.test(displayName)) {
      return res.status(400).json({ success: false, error: 'Invalid User Name.' });
    }

    const userRecord = await adminFirebase.auth().createUser({ email, password, displayName });
    const newUser = new User({ firebaseUid: userRecord.uid, email: userRecord.email, displayName, role: 'admin', adminPermissions: permissions || [] });
    await newUser.save();
    await createLog(req.dbUser._id, 'CREATE_ADMIN', newUser._id, { method: 'DIRECT_MINT', permissions });

    res.json({ success: true, user: newUser });
  } catch (error) {
    console.error('Create Admin Credentials Error:', error);
    res.status(500).json({ success: false, error: error.message || 'Failed to mint admin credentials' });
  }
});

router.delete('/admins/:id', requirePrimaryAdmin, async (req, res) => {
  try {
    const { reason } = req.body;
    const adminToUpdate = await User.findById(req.params.id);
    if (!adminToUpdate) return res.status(404).json({ success: false, error: 'Admin not found' });

    if (adminToUpdate.email === process.env.PRIMARY_ADMIN_EMAIL) {
      await createLog(req.dbUser._id, 'ATTEMPT_REVOKE_PRIMARY_ADMIN', adminToUpdate._id, { reason: reason || 'N/A' });
      return res.status(403).json({ success: false, error: 'Cannot modify primary admin' });
    }

    // Revoke regardless of which staff role they currently have (admin, moderator, etc.)
    // Just make sure we don't accidentally match a normal user.
    const protectedRoles = ['user', 'owner'];
    if (protectedRoles.includes(adminToUpdate.role)) {
      return res.status(400).json({ success: false, error: 'User is not a staff member.' });
    }

    const adminUser = await User.findByIdAndUpdate(
      req.params.id,
      { role: 'user', adminPermissions: [] },
      { new: true }
    );
    if (!adminUser) return res.status(404).json({ success: false, error: 'User not found' });
    await createLog(req.dbUser._id, 'REVOKE_ADMIN', adminUser._id, { reason: reason || 'No reason provided', previousRole: adminToUpdate.role });
    res.json({ success: true, user: adminUser });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to revoke admin status' });
  }
});

// ----------------------------------------------------
// LOGS & ANNOUNCEMENTS SECTION
// ----------------------------------------------------
router.get('/logs', requirePrimaryAdmin, async (req, res) => {
  try {
    const logs = await AdminLog.find()
      .populate('adminId', 'email displayName')
      .populate('targetUserId', 'email displayName')
      .sort({ createdAt: -1 })
      .limit(100);
    res.json({ success: true, logs });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to fetch logs' });
  }
});

// POST /api/admin/announcements
router.post('/announcements', requirePrimaryAdmin, async (req, res) => {
  try {
    const { title, message, targetAll, targetUserIds } = req.body;

    if (targetAll) {
      // Find all valid users to receive the announcement
      const users = await User.find({}).select('_id');
      for (const u of users) {
        await notify(u._id, 'announcement', title, message);
      }
    } else if (targetUserIds && Array.isArray(targetUserIds)) {
      for (const id of targetUserIds) {
        await notify(id, 'announcement', title, message);
      }
    }

    await createLog(req.dbUser._id, 'SEND_ANNOUNCEMENT', null, { title, targetCount: targetAll ? 'all' : targetUserIds.length });
    res.json({ success: true, message: 'Announcements sent' });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to send announcements' });
  }
});

// ----------------------------------------------------
// CHARGEBACK SECTION
// ----------------------------------------------------
router.post('/chargebacks/:transactionId/process', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const parentTx = await Transaction.findById(req.params.transactionId);
    if (!parentTx) return res.status(404).json({ success: false, error: 'Transaction not found' });
    if (parentTx.status === 'reversed') return res.status(400).json({ success: false, error: 'Transaction already reversed' });

    // Reverse the parent transaction amount
    await User.findByIdAndUpdate(parentTx.userId, {
      $inc: { walletBalance: -Math.abs(parentTx.amount) }
    });

    parentTx.status = 'reversed';
    await parentTx.save();

    await createLog(req.dbUser._id, 'PROCESS_CHARGEBACK', parentTx.userId, {
      txId: parentTx._id,
      amount: -Math.abs(parentTx.amount),
    });

    const notice = buildChargebackNotification(parentTx);
    await notify(parentTx.userId, 'chargeback', notice.title, notice.message, notice.metadata);

    await notifyAdmins({
      category: 'security',
      type: 'chargeback_processed',
      message: `Chargeback processed by ${req.dbUser.displayName || req.dbUser.email} for transaction ${parentTx._id}.`,
      permissionRequired: 'manage_offerwalls',
      metadata: { transactionId: parentTx._id, userId: parentTx.userId }
    });

    // 2. Cascade reverse linked transactions (e.g. referrals, bonuses derived from this)
    const linkedTxs = await Transaction.find({ linkedTransactionId: parentTx._id, status: { $ne: 'reversed' } });
    for (const linkedTx of linkedTxs) {
      if (linkedTx.transactionType === 'referral_reward') {
        // If it was still on hold, just reverse and deduct from referralEarnings (not wallet balance)
        if (linkedTx.status === 'hold') {
          await User.findByIdAndUpdate(linkedTx.userId, {
            $inc: { referralEarnings: -linkedTx.amount }
          });
        } else {
          // If it was already completed (paid out), deduct from walletBalance AND referralEarnings
          await User.findByIdAndUpdate(linkedTx.userId, {
            $inc: { walletBalance: -linkedTx.amount, referralEarnings: -linkedTx.amount }
          });
        }
        // Decrement commissionGenerated from the referred user (who did the offer)
        await User.findByIdAndUpdate(parentTx.userId, {
          $inc: { commissionGenerated: -linkedTx.amount }
        });
      } else {
        // Generic daily bonus or leaderboard refund derived from this offer
        await User.findByIdAndUpdate(linkedTx.userId, {
          $inc: { walletBalance: -linkedTx.amount }
        });
      }

      linkedTx.status = 'reversed';
      await linkedTx.save();

      await createLog(req.dbUser._id, 'PROCESS_CHARGEBACK_CASCADED', linkedTx.userId, {
        txId: linkedTx._id,
        parentTxId: parentTx._id,
        amount: -linkedTx.amount,
      });
    }

    res.json({ success: true, message: 'Chargeback processed and cascaded', transaction: parentTx, linkedCount: linkedTxs.length });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: 'Failed to process chargeback' });
  }
});

// ----------------------------------------------------
// LEADERBOARD SECTION
// ----------------------------------------------------
const LeaderboardCycle = require('../models/Leaderboard');
const { resetLeaderboard } = require('./leaderboard');

// GET leaderboard config
router.get('/leaderboard-config', requirePrimaryAdmin, async (req, res) => {
  try {
    const settings = await Settings.getSingleton();
    res.json({ success: true, leaderboardConfig: settings.leaderboardConfig });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to fetch leaderboard config' });
  }
});

// PUT update leaderboard config (enable/disable + rewards + visible/rewarded ranks)
router.put('/leaderboard-config', requirePrimaryAdmin, async (req, res) => {
  try {
    const { daily, weekly, monthly } = req.body;
    const settings = await Settings.getSingleton();

    ['daily', 'weekly', 'monthly'].forEach(period => {
      const incoming = req.body[period];
      if (!incoming) return;
      if (incoming.enabled !== undefined) settings.leaderboardConfig[period].enabled = Boolean(incoming.enabled);
      if (incoming.visibleSlots !== undefined) settings.leaderboardConfig[period].visibleSlots = Math.max(5, Math.min(100, Number(incoming.visibleSlots) || 25));
      if (incoming.rewardedRanks !== undefined) settings.leaderboardConfig[period].rewardedRanks = Math.max(0, Math.min(100, Number(incoming.rewardedRanks) || 3));
      if (incoming.rewardTiers !== undefined && Array.isArray(incoming.rewardTiers)) {
        settings.leaderboardConfig[period].rewardTiers = incoming.rewardTiers.map(v => Math.max(0, Number(v) || 0));
      }
      if (incoming.nextConfig) {
        if (!settings.leaderboardConfig[period].nextConfig) {
          settings.leaderboardConfig[period].nextConfig = {};
        }
        if (incoming.nextConfig.isScheduled !== undefined) settings.leaderboardConfig[period].nextConfig.isScheduled = Boolean(incoming.nextConfig.isScheduled);
        if (incoming.nextConfig.visibleSlots !== undefined) settings.leaderboardConfig[period].nextConfig.visibleSlots = Math.max(5, Math.min(100, Number(incoming.nextConfig.visibleSlots) || 25));
        if (incoming.nextConfig.rewardedRanks !== undefined) settings.leaderboardConfig[period].nextConfig.rewardedRanks = Math.max(0, Math.min(100, Number(incoming.nextConfig.rewardedRanks) || 3));
        if (incoming.nextConfig.rewardTiers !== undefined && Array.isArray(incoming.nextConfig.rewardTiers)) {
          settings.leaderboardConfig[period].nextConfig.rewardTiers = incoming.nextConfig.rewardTiers.map(v => Math.max(0, Number(v) || 0));
        }
      }
    });

    settings.markModified('leaderboardConfig');
    await settings.save();

    await createLog(req.dbUser._id, 'UPDATE_LEADERBOARD_CONFIG', null, { daily, weekly, monthly });

    res.json({ success: true, leaderboardConfig: settings.leaderboardConfig });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: 'Failed to update leaderboard config' });
  }
});

// POST manually trigger a leaderboard reset
router.post('/leaderboard-reset/:period', requirePrimaryAdmin, async (req, res) => {
  try {
    const { period } = req.params;
    if (!['daily', 'weekly', 'monthly'].includes(period)) {
      return res.status(400).json({ success: false, error: 'Invalid period' });
    }
    const result = await resetLeaderboard(period);
    await createLog(req.dbUser._id, 'MANUAL_LEADERBOARD_RESET', null, { period, result });
    res.json({ success: true, result });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: 'Failed to reset leaderboard' });
  }
});

// GET leaderboard history (past cycles)
router.get('/leaderboard-history', requirePrimaryAdmin, async (req, res) => {
  try {
    const { period, page = 1, limit = 20 } = req.query;
    const query = { status: 'completed' };
    if (period && ['daily', 'weekly', 'monthly'].includes(period)) query.period = period;

    const [cycles, total] = await Promise.all([
      LeaderboardCycle.find(query)
        .sort({ cycleEnd: -1 })
        .skip((parseInt(page) - 1) * parseInt(limit))
        .limit(parseInt(limit))
        .lean(),
      LeaderboardCycle.countDocuments(query),
    ]);

    res.json({ success: true, cycles, total, totalPages: Math.ceil(total / parseInt(limit)) });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to fetch leaderboard history' });
  }
});

// ----------------------------------------------------
// OVERVIEW & NOTIFICATIONS
// POST /api/admin/referral-holds/release-now
// Manually trigger the referral hold release (same logic as the midnight cron).
// Useful for testing or forcing an instant payout of matured holds.
router.post('/referral-holds/release-now', requirePermission('manage_withdrawals'), async (req, res) => {
  try {
    const now = new Date();

    const eligibleHolds = await Transaction.find({
      transactionType: 'referral_reward',
      status: 'hold',
    });

    if (eligibleHolds.length === 0) {
      return res.json({ success: true, releasedCount: 0, message: 'No matured holds to release right now.' });
    }

    let releasedCount = 0;
    for (const tx of eligibleHolds) {
      const user = await User.findById(tx.userId);
      if (!user) continue;

      // Credit wallet
      // NOTE: walletBalance is credited but totalEarned is intentionally NOT incremented.
      // Affiliate/referral earnings must NOT count toward VIP progress or leaderboard rankings.
      user.walletBalance = (user.walletBalance || 0) + tx.amount; // keeps an existing debt
      await user.save();

      emitWalletUpdate(user.firebaseUid, user.walletBalance);

      // Mark released
      tx.status = 'completed';
      tx.balanceAfter = user.walletBalance;
      tx.metadata = { ...tx.metadata, releasedAt: new Date().toISOString(), releasedBy: 'manual_admin' };
      await tx.save();

      // Notify user
      await notify(
        user._id,
        'referral_earning',
        'Referral Funds Released!',
        `Your held referral reward of +${tx.amount} coins is now available in your wallet!`,
        { amount: tx.amount, txId: tx._id }
      );

      releasedCount++;
    }

    await createLog(req.dbUser._id, 'MANUAL_REFERRAL_HOLD_RELEASE', null, { releasedCount });
    res.json({ success: true, releasedCount, message: `Released ${releasedCount} referral hold(s) successfully.` });
  } catch (error) {
    console.error('[Admin] Manual referral hold release failed:', error);
    res.status(500).json({ success: false, error: 'Failed to release referral holds' });
  }
});

// POST /api/admin/earnings-holds/release-now
// Force release all earnings holds (custom offers, offerwalls, etc.)
router.post('/earnings-holds/release-now', requirePermission('manage_withdrawals'), async (req, res) => {
  try {
    const eligibleHolds = await Transaction.find({
      transactionType: { $ne: 'referral_reward' },
      status: 'hold',
    });

    if (eligibleHolds.length === 0) {
      return res.json({ success: true, releasedCount: 0, message: 'No earnings holds to release right now.' });
    }

    let releasedCount = 0;
    for (const tx of eligibleHolds) {
      const user = await User.findById(tx.userId);
      if (!user) continue;

      user.walletBalance = (user.walletBalance || 0) + tx.amount; // keeps an existing debt
      await user.save();

      emitWalletUpdate(user.firebaseUid, user.walletBalance);

      tx.status = 'completed';
      tx.balanceAfter = user.walletBalance;
      // walletApplied must become true: a later chargeback uses it to decide
      // whether the coins have to be taken back out of the wallet.
      tx.metadata = {
        ...tx.metadata,
        walletApplied: true,
        releaseState: 'completed',
        releasedAt: new Date().toISOString(),
        releasedBy: 'manual_admin',
      };
      await tx.save();

      // Extract offer title from tx.description
      let offerTitle = tx.description || 'an offer';
      if (tx.description) {
        if (tx.description.includes('Custom Offer Reward: ')) {
          offerTitle = tx.description.replace('Custom Offer Reward: ', '');
        } else if (tx.description.includes('Reward for custom offer: ')) {
          offerTitle = tx.description.replace('Reward for custom offer: ', '');
        } else if (tx.description.includes('Manual reward: ')) {
          offerTitle = tx.description.replace('Manual reward: ', '');
        }
      }

      await notify(
        user._id,
        'earning_released',
        'Held Earnings Released!',
        `Your held reward for "${humanizeDisplayLabel(offerTitle)}" has been released! +${tx.amount} coins have been credited to your wallet.`,
        { amount: tx.amount, txId: tx._id }
      );

      releasedCount++;
    }

    await createLog(req.dbUser._id, 'MANUAL_EARNINGS_HOLD_RELEASE', null, { releasedCount });
    res.json({ success: true, releasedCount, message: `Released ${releasedCount} earnings hold(s) successfully.` });
  } catch (error) {
    console.error('[Admin] Manual earnings hold release failed:', error);
    res.status(500).json({ success: false, error: 'Failed to release earnings holds.' });
  }
});

// POST /api/admin/transactions/:id/release-hold
// Release ONE held reward early (Admin -> Users -> Activity), e.g. for a trusted,
// active user. Same idempotent claim + wallet credit as the nightly release job
// (releaseEarningHoldTransaction); only the holdUntil date is skipped. A reward
// that was already released, reversed or is being released is refused.
router.post('/transactions/:id/release-hold', requirePermission('manage_withdrawals'), async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Transaction not found' });
    }
    const tx = await Transaction.findById(req.params.id);
    if (!tx) return res.status(404).json({ success: false, error: 'Transaction not found' });
    if (tx.status !== 'hold') {
      return res.status(400).json({ success: false, error: 'This reward is not on hold (already released, reversed or paid).' });
    }
    if (!EARNING_HOLD_RELEASE_TYPES.includes(tx.transactionType)) {
      return res.status(400).json({ success: false, error: 'This kind of hold cannot be released here (use the referral hold release).' });
    }

    const reason = parseAdminManualReason(req.body?.reason);
    const result = await releaseEarningHoldTransaction({
      tx,
      force: true,
      releasedBy: `admin:${req.dbUser._id}`,
    });

    if (result.duplicate) {
      return res.json({ success: true, duplicate: true, transaction: result.transaction, walletBalance: result.user?.walletBalance ?? null });
    }
    if (!result.released) {
      return res.status(409).json({ success: false, error: 'This reward is being released or was just changed. Refresh and check its status.' });
    }

    emitWalletUpdate(result.user.firebaseUid, result.user.walletBalance);
    await createLog(req.dbUser._id, 'MANUAL_HOLD_RELEASE_TX', tx.userId, {
      transactionId: tx._id,
      transactionType: tx.transactionType,
      amount: tx.amount,
      reason: reason || '',
    });
    res.json({ success: true, transaction: result.transaction, walletBalance: result.user.walletBalance });
  } catch (error) {
    console.error('[Admin] Single hold release failed:', error);
    res.status(500).json({ success: false, error: 'Failed to release this hold.' });
  }
});

// ----------------------------------------------------
// REFERRAL DIAGNOSTICS
// GET /api/admin/referral-debug/:userId
// Shows the full referral chain and commission history for a user.
router.get('/referral-debug/:userId', requirePermission('manage_users'), async (req, res) => {
  try {
    const user = await User.findById(req.params.userId).select('displayName email referredBy referralCode referralEarnings referralPercentage walletBalance');
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    // Get referrer info
    let referrer = null;
    if (user.referredBy) {
      referrer = await User.findById(user.referredBy).select('displayName email referralCode walletBalance referralEarnings');
    }

    // Get all referral_reward transactions for THIS user (as the referrer)
    const commissionsAsReferrer = await Transaction.find({
      userId: user._id,
      transactionType: 'referral_reward',
    }).sort({ createdAt: -1 }).limit(20).lean();

    // Get all referral_reward transactions where THIS user's offers triggered commissions (linked)
    const offersThisUserCompleted = await Transaction.find({
      userId: user._id,
      transactionType: { $in: REAL_OFFER_EARNING_TYPES },
      status: 'completed',
    }).countDocuments();

    const settings = await Settings.getSingleton();
    const globalPct = settings.referralConfig?.globalPercentage ?? 5;
    const effectivePct = (user.referralPercentage != null) ? user.referralPercentage : globalPct;

    res.json({
      success: true,
      user: {
        _id: user._id,
        displayName: user.displayName,
        email: user.email,
        referralCode: user.referralCode,
        referredBy: user.referredBy || null,
        referralEarnings: user.referralEarnings || 0,
        walletBalance: user.walletBalance || 0,
        effectiveCommissionPct: effectivePct,
        offersCompleted: offersThisUserCompleted,
      },
      referrer: referrer ? {
        _id: referrer._id,
        displayName: referrer.displayName,
        email: referrer.email,
        referralCode: referrer.referralCode,
        walletBalance: referrer.walletBalance || 0,
        referralEarnings: referrer.referralEarnings || 0,
      } : null,
      // No separate referral hold: a commission has the hold of the offer it comes from.
      platformSettings: { globalPct },
      commissions: commissionsAsReferrer,
      diagnosis: {
        hasReferrer: !!user.referredBy,
        hasAnyCommissions: commissionsAsReferrer.length > 0,
        pendingCount: commissionsAsReferrer.filter(t => t.status === 'hold').length,
        completedCount: commissionsAsReferrer.filter(t => t.status === 'completed').length,
        message: !user.referredBy
          ? '⚠️ User has no referrer linked (referredBy is null). No commissions will ever fire for this user.'
          : commissionsAsReferrer.length === 0
          ? '⚠️ Referrer exists but ZERO commission transactions found. The referred user likely has not completed any offers yet.'
          : `✅ ${commissionsAsReferrer.length} commission transaction(s) found.`,
      }
    });
  } catch (error) {
    console.error('[Admin] Referral debug error:', error);
    res.status(500).json({ success: false, error: 'Failed to run referral diagnostic' });
  }
});

// POST /api/admin/referral-test-commission/:userId
// Manually fire a test referral commission: credits the user's referrer with `amount` coins (on hold by default).
// Body: { amount: number, instant: boolean }  — instant=true bypasses hold and credits wallet immediately.
router.post('/referral-test-commission/:userId', requirePermission('manage_users'), async (req, res) => {
  try {
    const { amount = 100, instant = false } = req.body;
    const amountNum = Math.max(1, Number(amount));

    const user = await User.findById(req.params.userId);
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    if (!user.referredBy) return res.status(400).json({ success: false, error: 'This user has no referrer (referredBy is null). Link a referrer first using the Ref% button.' });

    const referrer = await User.findById(user.referredBy);
    if (!referrer) return res.status(404).json({ success: false, error: 'Referrer user not found in database.' });

    // Test tool only: "instant" credits at once, otherwise a 30-day test hold so the
    // release button can be tried. Real commissions copy the hold of their offer.
    const holdDays = 30;

    // Increment referralEarnings tracker
    await User.updateOne({ _id: referrer._id }, { $inc: { referralEarnings: amountNum } });
    await User.updateOne({ _id: user._id }, { $inc: { commissionGenerated: amountNum } });

    let txStatus = 'hold';
    let holdUntil = null;
    let balanceAfterReferrer = referrer.walletBalance;

    if (instant || holdDays === 0) {
      // Credit wallet immediately
      const updatedReferrer = await User.findOneAndUpdate(
        { _id: referrer._id },
        { $inc: { walletBalance: amountNum, totalEarned: amountNum } },
        { new: true }
      );
      balanceAfterReferrer = updatedReferrer.walletBalance;
      processVipLevelUp(updatedReferrer, amountNum, emitToUser);
      emitWalletUpdate(updatedReferrer.firebaseUid, updatedReferrer.walletBalance);
      txStatus = 'completed';
    } else {
      const holdDate = new Date();
      holdDate.setDate(holdDate.getDate() + holdDays);
      holdUntil = holdDate;
    }

    const tx = await Transaction.create({
      userId: referrer._id,
      transactionType: 'referral_reward',
      sourceType: 'referral',
      amount: amountNum,
      balanceAfter: balanceAfterReferrer,
      description: `[TEST] Referral Commission from ${user.displayName || user.email} — Manual Admin Test`,
      status: txStatus,
      holdUntil,
      metadata: { isTestCommission: true, triggeredBy: req.dbUser.email, forUserId: user._id.toString() },
    });

    await notify(
      referrer._id,
      'referral_earning',
      instant ? 'Referral Bonus Credited!' : 'Referral Earning Pending!',
      instant
        ? `+${amountNum} coins referral commission from ${user.displayName || 'a test'} has been credited to your wallet.`
        : `+${amountNum} coins referral commission from ${user.displayName || 'a test'} is on hold for ${holdDays} day(s).`,
      { amount: amountNum }
    );

    await createLog(req.dbUser._id, 'MANUAL_REFERRAL_COMMISSION', referrer._id, {
      forUserId: user._id, amount: amountNum, instant, txId: tx._id,
    });

    res.json({
      success: true,
      message: instant
        ? `✅ ${amountNum} coins credited instantly to ${referrer.displayName || referrer.email}'s wallet.`
        : `✅ ${amountNum} coins commission created on hold for ${holdDays} day(s) for ${referrer.displayName || referrer.email}.`,
      transaction: tx,
      referrer: { _id: referrer._id, displayName: referrer.displayName, email: referrer.email },
    });
  } catch (error) {
    console.error('[Admin] Manual test commission failed:', error);
    res.status(500).json({ success: false, error: 'Failed to create test commission' });
  }
});

// ----------------------------------------------------
// OVERVIEW & NOTIFICATIONS
// ----------------------------------------------------

const ACTIVITY_PERIOD_DAYS = {
  '7d': 7,
  '30d': 30,
};

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function resolveActivityRange(period = '7d', startDate, endDate) {
  const now = new Date();
  const bucketKeys = [];

  if (period === '1d') {
    const windowEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours(), 59, 59, 999));
    const windowStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours() - 23, 0, 0, 0));
    for (let i = 0; i < 24; i += 1) {
      const d = new Date(windowStart.getTime() + i * 3600000);
      bucketKeys.push(d.toISOString().slice(0, 13));
    }
    return { windowStart, windowEnd, bucketKeys, format: '%Y-%m-%dT%H', granularity: 'hour' };
  }

  if (period === '1y') {
    const windowStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1, 0, 0, 0, 0));
    const windowEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999));
    for (let i = 0; i < 12; i += 1) {
      const d = new Date(Date.UTC(windowStart.getUTCFullYear(), windowStart.getUTCMonth() + i, 1));
      bucketKeys.push(d.toISOString().slice(0, 7));
    }
    return { windowStart, windowEnd, bucketKeys, format: '%Y-%m', granularity: 'month' };
  }

  if (period === 'custom') {
    if (!DATE_ONLY_REGEX.test(startDate || '') || !DATE_ONLY_REGEX.test(endDate || '')) {
      return { error: 'Please provide valid startDate and endDate (YYYY-MM-DD).' };
    }
    const parsedStart = new Date(`${startDate}T00:00:00.000Z`);
    const parsedEnd = new Date(`${endDate}T23:59:59.999Z`);
    if (Number.isNaN(parsedStart.getTime()) || Number.isNaN(parsedEnd.getTime())) {
      return { error: 'Invalid custom date range.' };
    }

    const windowStart = parsedStart <= parsedEnd ? parsedStart : new Date(`${endDate}T00:00:00.000Z`);
    const windowEnd = parsedStart <= parsedEnd ? parsedEnd : new Date(`${startDate}T23:59:59.999Z`);
    const diffDays = Math.floor((windowEnd.getTime() - windowStart.getTime()) / 86400000) + 1;

    if (diffDays <= 1) {
      for (let h = 0; h < 24; h += 1) {
        const d = new Date(windowStart.getTime() + h * 3600000);
        bucketKeys.push(d.toISOString().slice(0, 13));
      }
      return { windowStart, windowEnd, bucketKeys, format: '%Y-%m-%dT%H', granularity: 'hour' };
    }

    if (diffDays <= 62) {
      for (let i = 0; i < diffDays; i += 1) {
        const d = new Date(windowStart.getTime() + i * 86400000);
        bucketKeys.push(d.toISOString().slice(0, 10));
      }
      return { windowStart, windowEnd, bucketKeys, format: '%Y-%m-%d', granularity: 'day' };
    }

    const startMonth = new Date(Date.UTC(windowStart.getUTCFullYear(), windowStart.getUTCMonth(), 1));
    const endMonth = new Date(Date.UTC(windowEnd.getUTCFullYear(), windowEnd.getUTCMonth(), 1));
    const monthCount =
      (endMonth.getUTCFullYear() - startMonth.getUTCFullYear()) * 12 +
      (endMonth.getUTCMonth() - startMonth.getUTCMonth()) + 1;

    if (monthCount > 60) {
      return { error: 'Custom range cannot exceed 5 years.' };
    }

    for (let i = 0; i < monthCount; i += 1) {
      const d = new Date(Date.UTC(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + i, 1));
      bucketKeys.push(d.toISOString().slice(0, 7));
    }
    return { windowStart, windowEnd, bucketKeys, format: '%Y-%m', granularity: 'month' };
  }

  const days = ACTIVITY_PERIOD_DAYS[period] || 7;
  const windowEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999));
  const windowStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (days - 1), 0, 0, 0, 0));
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - offset));
    bucketKeys.push(d.toISOString().slice(0, 10));
  }
  return { windowStart, windowEnd, bucketKeys, format: '%Y-%m-%d', granularity: 'day' };
}

async function buildUserActivitySeries({ totalUsers, period = '7d', startDate, endDate }) {
  const range = resolveActivityRange(period, startDate, endDate);
  if (range.error) return { error: range.error };

  const { windowStart, windowEnd, bucketKeys, format, granularity } = range;
  let series = bucketKeys.map((date) => ({ date, totalUsers, activeUsers: 0 }));
  const windowActiveSet = new Set();

  try {
    const [
      usersAfterEndCount,
      newUsersAgg,
      updatedUsersAgg,
      activityLogAgg,
      clickLogAgg,
      transactionAgg
    ] = await Promise.all([
      User.countDocuments({ createdAt: { $gt: windowEnd } }),
      User.aggregate([
        { $match: { createdAt: { $gte: windowStart, $lte: windowEnd } } },
        {
          $group: {
            _id: { $dateToString: { format, date: '$createdAt' } },
            count: { $sum: 1 },
            userIds: { $addToSet: '$_id' }
          }
        }
      ]),
      User.aggregate([
        { $match: { isBanned: { $ne: true }, updatedAt: { $gte: windowStart, $lte: windowEnd } } },
        {
          $group: {
            _id: { $dateToString: { format, date: '$updatedAt' } },
            userIds: { $addToSet: '$_id' }
          }
        }
      ]),
      UserActivityLog.aggregate([
        { $match: { createdAt: { $gte: windowStart, $lte: windowEnd } } },
        {
          $group: {
            _id: { $dateToString: { format, date: '$createdAt' } },
            userIds: { $addToSet: '$userId' }
          }
        }
      ]),
      ClickLog.aggregate([
        { $match: { createdAt: { $gte: windowStart, $lte: windowEnd } } },
        {
          $group: {
            _id: { $dateToString: { format, date: '$createdAt' } },
            userIds: { $addToSet: '$userId' }
          }
        }
      ]),
      Transaction.aggregate([
        { $match: { createdAt: { $gte: windowStart, $lte: windowEnd } } },
        {
          $group: {
            _id: { $dateToString: { format, date: '$createdAt' } },
            userIds: { $addToSet: '$userId' }
          }
        }
      ])
    ]);

    const newCountByBucket = {};
    const activeSetsByBucket = {};
    bucketKeys.forEach((key) => {
      newCountByBucket[key] = 0;
      activeSetsByBucket[key] = new Set();
    });

    const addActiveUsers = (rows) => {
      rows.forEach((row) => {
        const bucketSet = activeSetsByBucket[row._id];
        if (!bucketSet || !Array.isArray(row.userIds)) return;
        row.userIds.forEach((id) => {
          if (id) bucketSet.add(String(id));
        });
      });
    };

    newUsersAgg.forEach((row) => {
      if (Object.prototype.hasOwnProperty.call(newCountByBucket, row._id)) {
        newCountByBucket[row._id] = row.count || 0;
      }
    });

    addActiveUsers(newUsersAgg);
    addActiveUsers(updatedUsersAgg);
    addActiveUsers(activityLogAgg);
    addActiveUsers(clickLogAgg);
    addActiveUsers(transactionAgg);

    const windowEndTotal = Math.max(0, totalUsers - usersAfterEndCount);
    const windowNewTotal = bucketKeys.reduce((sum, key) => sum + newCountByBucket[key], 0);
    let runningTotal = Math.max(0, windowEndTotal - windowNewTotal);

    series = bucketKeys.map((key) => {
      runningTotal += newCountByBucket[key];
      activeSetsByBucket[key].forEach((id) => windowActiveSet.add(id));
      return {
        date: key,
        totalUsers: runningTotal,
        activeUsers: Math.min(runningTotal, activeSetsByBucket[key].size)
      };
    });
  } catch (activityErr) {
    console.error('UserActivity aggregation warning:', activityErr);
  }

  return { series, granularity, windowStart, bucketKeys, windowActiveSet };
}

router.get('/user-activity', requirePrimaryAdmin, async (req, res) => {
  try {
    const period = ['1d', '7d', '30d', '1y', 'custom'].includes(req.query.period)
      ? req.query.period
      : '7d';
    const { startDate, endDate } = req.query;

    const totalUsers = await User.countDocuments();
    const result = await buildUserActivitySeries({ totalUsers, period, startDate, endDate });

    if (result.error) {
      return res.status(400).json({ success: false, error: result.error });
    }

    res.json({
      success: true,
      period,
      granularity: result.granularity,
      userActivity: result.series,
    });
  } catch (e) {
    res.status(500).json({ success: false, error: 'Failed to fetch user activity' });
  }
});

router.get('/overview-stats', requirePrimaryAdmin, async (req, res) => {
  try {
    const totalUsers = await User.countDocuments();
    const bannedUsers = await User.countDocuments({ isBanned: true });

    // Total pending withdrawals
    const pendingWithdrawalObj = await Transaction.aggregate([
      { $match: { transactionType: 'withdrawal', status: 'pending' } },
      { $group: { _id: null, total: { $sum: '$amount' } } }
    ]);
    const totalPendingWithdrawal = pendingWithdrawalObj.length > 0 ? Math.abs(pendingWithdrawalObj[0].total) : 0;

    // Total pending custom offers
    const pendingOffers = await CustomOfferSubmission.countDocuments({ status: 'pending' });

    // Economy - total user balance
    const economyObj = await User.aggregate([
      { $group: { _id: null, total: { $sum: '$walletBalance' } } }
    ]);
    const economyTotal = economyObj.length > 0 ? economyObj[0].total : 0;

    const activityResult = await buildUserActivitySeries({ totalUsers, period: '7d' });
    const userActivity = activityResult.series || [];
    const windowStart = activityResult.windowStart;
    const dayKeys = activityResult.bucketKeys || [];
    const currentWindowActiveSet = activityResult.windowActiveSet || new Set();

    let usersByCountry = [];
    try {
      const countryAgg = await User.aggregate([
        {
          $project: {
            country: {
              $let: {
                vars: { trimmed: { $trim: { input: { $ifNull: ['$lastCountry', ''] } } } },
                in: {
                  $cond: [
                    { $or: [{ $eq: ['$$trimmed', ''] }, { $eq: [{ $toLower: '$$trimmed' }, 'unknown'] }] },
                    '__OTHER__',
                    '$$trimmed'
                  ]
                }
              }
            }
          }
        },
        { $group: { _id: '$country', count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } }
      ]);

      const knownCountries = countryAgg.filter((r) => r._id !== '__OTHER__');
      const unknownEntry = countryAgg.find((r) => r._id === '__OTHER__');
      const topCountries = knownCountries.slice(0, 5);
      const overflowCount =
        knownCountries.slice(5).reduce((sum, r) => sum + r.count, 0) +
        (unknownEntry ? unknownEntry.count : 0);

      const denominator = totalUsers > 0 ? totalUsers : 1;
      usersByCountry = topCountries.map((r) => ({
        country: r._id,
        count: r.count,
        percentage: Number(((r.count / denominator) * 100).toFixed(1)),
      }));

      if (overflowCount > 0) {
        usersByCountry.push({
          country: 'Others',
          count: overflowCount,
          percentage: Number(((overflowCount / denominator) * 100).toFixed(1)),
          isOther: true,
        });
      }
    } catch (countryErr) {
      console.error('Overview usersByCountry aggregation warning:', countryErr);
    }

    const totalUsersSeries = userActivity.map((d) => d.totalUsers);
    const activeUsersSeries = userActivity.map((d) => d.activeUsers);
    const calcGrowthPct = (firstVal, lastVal) => {
      if (firstVal > 0) return Number((((lastVal - firstVal) / firstVal) * 100).toFixed(1));
      return lastVal > 0 ? 100 : 0;
    };

    const currentActiveCount = Math.min(totalUsers, currentWindowActiveSet.size);
    const summaryMetrics = {
      totalUsers: {
        value: totalUsers,
        changePct: calcGrowthPct(totalUsersSeries[0] || 0, totalUsersSeries[totalUsersSeries.length - 1] || 0),
        series: totalUsersSeries,
      },
      activeUsers: {
        value: currentActiveCount,
        changePct: 0,
        series: activeUsersSeries,
      },
      totalEarnings: {
        value: 0,
        changePct: 0,
        series: dayKeys.map(() => 0),
      },
    };

    try {
      const prevWindowStart = new Date(windowStart.getTime() - 7 * 24 * 60 * 60 * 1000);
      const [
        prevUserIds,
        prevActivityIds,
        prevClickIds,
        prevTxIds,
        totalEarnedAgg,
        dailyEarningsAgg
      ] = await Promise.all([
        User.distinct('_id', {
          $or: [
            { createdAt: { $gte: prevWindowStart, $lt: windowStart } },
            { isBanned: { $ne: true }, updatedAt: { $gte: prevWindowStart, $lt: windowStart } }
          ]
        }),
        UserActivityLog.distinct('userId', { createdAt: { $gte: prevWindowStart, $lt: windowStart } }),
        ClickLog.distinct('userId', { createdAt: { $gte: prevWindowStart, $lt: windowStart } }),
        Transaction.distinct('userId', { createdAt: { $gte: prevWindowStart, $lt: windowStart } }),
        User.aggregate([{ $group: { _id: null, total: { $sum: '$totalEarned' } } }]),
        Transaction.aggregate([
          { $match: { status: 'completed', amount: { $gt: 0 }, createdAt: { $gte: windowStart } } },
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
              total: { $sum: '$amount' }
            }
          }
        ])
      ]);

      const prevActiveSet = new Set();
      [prevUserIds, prevActivityIds, prevClickIds, prevTxIds].forEach((ids) => {
        ids.forEach((id) => {
          if (id) prevActiveSet.add(String(id));
        });
      });
      summaryMetrics.activeUsers.changePct = calcGrowthPct(prevActiveSet.size, currentActiveCount);

      const totalEarnings = totalEarnedAgg.length > 0 ? totalEarnedAgg[0].total : 0;
      const earningsByDay = {};
      dayKeys.forEach((k) => { earningsByDay[k] = 0; });
      dailyEarningsAgg.forEach((row) => {
        if (Object.prototype.hasOwnProperty.call(earningsByDay, row._id)) {
          earningsByDay[row._id] = row.total || 0;
        }
      });

      const windowEarningsTotal = dayKeys.reduce((sum, k) => sum + earningsByDay[k], 0);
      let runningEarn = Math.max(0, totalEarnings - windowEarningsTotal);
      const earningsSeries = dayKeys.map((k) => {
        runningEarn += earningsByDay[k];
        return runningEarn;
      });

      summaryMetrics.totalEarnings = {
        value: totalEarnings,
        changePct: calcGrowthPct(earningsSeries[0] || 0, earningsSeries[earningsSeries.length - 1] || 0),
        series: earningsSeries,
      };
    } catch (summaryErr) {
      console.error('Overview summaryMetrics aggregation warning:', summaryErr);
    }

    summaryMetrics.totalAffiliates = {
      value: 0,
      invitedUsers: 0,
      changePct: 0,
      series: dayKeys.map(() => 0),
    };
    summaryMetrics.totalAffiliatesEarned = {
      value: 0,
      commissionEarned: 0,
      changePct: 0,
      series: dayKeys.map(() => 0),
    };

    try {
      const [affiliateFirstInviteAgg, invitedUsersAgg, referralCommissionAgg] = await Promise.all([
        User.aggregate([
          { $match: { referredBy: { $ne: null } } },
          { $group: { _id: '$referredBy', firstInviteAt: { $min: '$createdAt' } } }
        ]),
        User.aggregate([
          { $match: { referredBy: { $ne: null } } },
          {
            $group: {
              _id: null,
              invitedCount: { $sum: 1 },
              invitedEarned: { $sum: '$totalEarned' },
              userIds: { $push: '$_id' }
            }
          }
        ]),
        User.aggregate([
          { $group: { _id: null, totalCommission: { $sum: '$referralEarnings' } } }
        ])
      ]);

      const totalAffiliatesCount = affiliateFirstInviteAgg.length;
      const newAffiliatesByDay = {};
      dayKeys.forEach((k) => { newAffiliatesByDay[k] = 0; });
      let baseAffiliates = 0;

      affiliateFirstInviteAgg.forEach((row) => {
        const key = row.firstInviteAt ? new Date(row.firstInviteAt).toISOString().slice(0, 10) : '';
        if (Object.prototype.hasOwnProperty.call(newAffiliatesByDay, key)) {
          newAffiliatesByDay[key] += 1;
        } else if (!row.firstInviteAt || new Date(row.firstInviteAt) < windowStart) {
          baseAffiliates += 1;
        }
      });

      let runningAffiliates = baseAffiliates;
      const affiliatesSeries = dayKeys.map((k) => {
        runningAffiliates += newAffiliatesByDay[k];
        return runningAffiliates;
      });

      const invitedRow = invitedUsersAgg[0] || { invitedCount: 0, invitedEarned: 0, userIds: [] };
      const invitedCount = invitedRow.invitedCount || 0;
      const invitedEarned = invitedRow.invitedEarned || 0;
      const invitedUserIds = Array.isArray(invitedRow.userIds) ? invitedRow.userIds : [];
      const totalCommission = referralCommissionAgg.length > 0 ? (referralCommissionAgg[0].totalCommission || 0) : 0;

      const invitedEarnByDay = {};
      dayKeys.forEach((k) => { invitedEarnByDay[k] = 0; });

      if (invitedUserIds.length > 0) {
        const dailyInvitedEarnAgg = await Transaction.aggregate([
          {
            $match: {
              userId: { $in: invitedUserIds },
              status: 'completed',
              amount: { $gt: 0 },
              createdAt: { $gte: windowStart }
            }
          },
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
              total: { $sum: '$amount' }
            }
          }
        ]);
        dailyInvitedEarnAgg.forEach((row) => {
          if (Object.prototype.hasOwnProperty.call(invitedEarnByDay, row._id)) {
            invitedEarnByDay[row._id] = row.total || 0;
          }
        });
      }

      const windowInvitedEarn = dayKeys.reduce((sum, k) => sum + invitedEarnByDay[k], 0);
      let runningInvitedEarn = Math.max(0, invitedEarned - windowInvitedEarn);
      const affiliatesEarnedSeries = dayKeys.map((k) => {
        runningInvitedEarn += invitedEarnByDay[k];
        return runningInvitedEarn;
      });

      summaryMetrics.totalAffiliates = {
        value: totalAffiliatesCount,
        invitedUsers: invitedCount,
        changePct: calcGrowthPct(affiliatesSeries[0] || 0, affiliatesSeries[affiliatesSeries.length - 1] || 0),
        series: affiliatesSeries,
      };
      summaryMetrics.totalAffiliatesEarned = {
        value: invitedEarned,
        commissionEarned: totalCommission,
        changePct: calcGrowthPct(affiliatesEarnedSeries[0] || 0, affiliatesEarnedSeries[affiliatesEarnedSeries.length - 1] || 0),
        series: affiliatesEarnedSeries,
      };
    } catch (affiliateErr) {
      console.error('Overview affiliateMetrics aggregation warning:', affiliateErr);
    }

    res.json({
      success: true,
      stats: {
        totalUsers,
        bannedUsers,
        totalPendingWithdrawal,
        pendingOffers,
        economyTotal
      },
      userActivity,
      usersByCountry,
      summaryMetrics
    });
  } catch (e) {
    res.status(500).json({ success: false, error: 'Failed to fetch overview stats' });
  }
});

// GET /api/admin/conversions — paginated conversion visibility
router.get('/conversions', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req.query);
    const filter = {};
    const providerId = cleanProviderId(req.query.providerId);
    const internalStatus = cleanString(req.query.internalStatus, 40);
    const processingState = cleanString(req.query.processingState, 60);
    const clickId = cleanString(req.query.clickId, 120);
    const transactionId = cleanString(req.query.transactionId, 160);
    const user = cleanString(req.query.user, 120);

    if (providerId) filter.providerId = providerId;
    if (internalStatus) {
      if (!INTERNAL_STATUSES.includes(internalStatus)) return res.status(400).json({ success: false, error: 'Invalid internal status filter' });
      filter.internalStatus = internalStatus;
    }
    if (processingState) {
      if (!PROCESSING_STATES.includes(processingState)) return res.status(400).json({ success: false, error: 'Invalid processing state filter' });
      filter.processingState = processingState;
    }
    if (clickId) filter.clickId = clickId;
    if (transactionId) filter.providerTransactionId = transactionId;
    if (user) {
      if (mongoose.Types.ObjectId.isValid(user)) {
        filter.userId = user;
      } else {
        // Username or email, case-insensitive, partial match.
        const pattern = new RegExp(user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        const matches = await User.find({ $or: [{ displayName: pattern }, { email: pattern }] }).select('_id').limit(50).lean();
        filter.userId = { $in: matches.map((u) => u._id) };
      }
    }
    const fromRaw = cleanString(req.query.from, 80);
    const toRaw = cleanString(req.query.to, 80);
    if (fromRaw || toRaw) {
      filter.createdAt = {};
      const from = fromRaw ? new Date(fromRaw) : null;
      const to = toRaw ? new Date(toRaw) : null;
      if (fromRaw && Number.isNaN(from.getTime())) return res.status(400).json({ success: false, error: 'Invalid from date' });
      if (toRaw && Number.isNaN(to.getTime())) return res.status(400).json({ success: false, error: 'Invalid to date' });
      if (from && to && from > to) return res.status(400).json({ success: false, error: 'from date must be before to date' });
      if (from) filter.createdAt.$gte = from;
      if (to) filter.createdAt.$lte = to;
    }

    const [conversions, total] = await Promise.all([
      Conversion.find(filter)
        .populate('userId', 'displayName email avatarUrl')
        .populate('offerId', 'title')
        .populate('rewardTransactionId', 'amount transactionType status balanceAfter createdAt')
        .populate('reversalTransactionId', 'amount transactionType status balanceAfter createdAt')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Conversion.countDocuments(filter),
    ]);

    res.json({
      success: true,
      conversions: conversions.map(serializeConversionAdmin),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('[/api/admin/conversions GET] Error:', error);
    res.status(error.statusCode || 500).json({ success: false, error: error.statusCode ? error.message : 'Failed to fetch conversions' });
  }
});

const loadAdminConversion = (id) => Conversion.findById(id)
  .populate('userId', 'displayName email avatarUrl firebaseUid')
  .populate('offerId', 'title')
  .populate('rewardTransactionId', 'amount transactionType status balanceAfter createdAt')
  .populate('reversalTransactionId', 'amount transactionType status balanceAfter createdAt');

const writeManualConversionPostbackLog = async ({
  req,
  conversion,
  action,
  result = 'accepted',
  isDuplicate = false,
  rejectionReason = '',
  transactionId = null,
}) => {
  try {
    const doc = typeof conversion?.toObject === 'function' ? conversion.toObject() : conversion;
    await PostbackLog.create({
      providerId: doc?.providerId || 'manual',
      route: `/api/admin/conversions/${doc?._id || ':id'}/${action}`,
      method: 'POST',
      sanitizedQuery: {},
      sanitizedBody: boundAdminPayload({ action, reason: req.body?.reason || '' }),
      sanitizedHeaders: {},
      mappedFields: {
        clickId: doc?.clickId || '',
        transactionId: doc?.providerTransactionId || '',
        status: action,
        payout: doc?.payout?.amount ?? null,
        eventType: doc?.eventType || '',
        extra: { goalKey: doc?.goalKey || null, manualAdminAction: true },
      },
      security: {
        checked: true,
        passed: true,
        method: 'admin_manual',
        reason: 'Manual admin conversion action',
      },
      processingResult: result,
      isDuplicate,
      rejectionReason,
      clickLogId: doc?.clickLogId?._id || doc?.clickLogId || null,
      conversionId: doc?._id || null,
      userId: doc?.userId?._id || doc?.userId || null,
      transactionId,
    });
  } catch (error) {
    console.error('[Admin] Failed to write manual conversion PostbackLog:', error);
  }
};

const refreshAdminConversion = (id) => loadAdminConversion(id).lean();

// POST /api/admin/conversions/:id/approve — manual approval through reward service
router.post('/conversions/:id/approve', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const reason = parseAdminManualReason(req.body?.reason);
    if (!reason) return res.status(400).json({ success: false, error: 'A reason is required.' });

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(404).json({ success: false, error: 'Conversion not found' });
    const conversion = await Conversion.findById(req.params.id);
    if (!conversion) return res.status(404).json({ success: false, error: 'Conversion not found' });
    if (conversion.internalStatus === 'reversed' || ['reversed', 'reversal_processing'].includes(conversion.processingState)) {
      return res.status(400).json({ success: false, error: 'Reversed conversions cannot be approved again' });
    }

    if (!(conversion.processingState === 'processed' && conversion.rewardTransactionId)) {
      conversion.internalStatus = 'approved';
      conversion.incomingStatus = 'manual_approved';
      conversion.processingState = 'claimed';
      conversion.security = { checked: true, passed: true, method: 'admin_manual', reason: 'Manual admin approval' };
      conversion.rejectionReason = '';
      conversion.errorReason = '';
      conversion.metadata = {
        ...(conversion.metadata || {}),
        manualApproval: true,
        manualApprovalAdminId: req.dbUser._id,
        manualReason: reason,
      };
      await conversion.save();
    }

    const rewardResult = await processReward({
      // Pass the saved document so the reward service evaluates the
      // admin-applied approved state immediately, even if a fresh lookup is
      // briefly served from a stale read view.
      conversion,
      hooks: {
        emitWalletUpdate,
        processVipLevelUp: (user, amount) => processVipLevelUp(user, amount, emitToUser),
      },
    });
    const fresh = await refreshAdminConversion(conversion._id);
    const responseConversion = fresh || rewardResult.conversion || conversion;
    if (rewardResult.ok) {
      responseConversion.internalStatus = 'approved';
      responseConversion.processingState = 'processed';
      responseConversion.rewardTransactionId = rewardResult.rewardTransaction?._id || responseConversion.rewardTransactionId;
    }
    const transactionId = rewardResult.rewardTransaction?._id || fresh?.rewardTransactionId?._id || fresh?.rewardTransactionId || null;
    await writeManualConversionPostbackLog({
      req,
      conversion: fresh,
      action: 'approve',
      result: rewardResult.duplicate ? 'duplicate' : (rewardResult.ok ? 'accepted' : 'error'),
      isDuplicate: Boolean(rewardResult.duplicate),
      rejectionReason: rewardResult.ok ? '' : (rewardResult.reason || 'Manual approval failed'),
      transactionId,
    });
    await createLog(req.dbUser._id, 'MANUAL_APPROVE_CONVERSION', fresh?.userId?._id || fresh?.userId || null, {
      conversionId: conversion._id,
      providerId: conversion.providerId,
      offerId: conversion.offerId,
      actionType: 'manual_approve_conversion',
      reason,
      result: rewardResult.duplicate ? 'duplicate' : (rewardResult.ok ? 'accepted' : 'error'),
    });

    if (rewardResult.ok) {
      try {
        await syncManualProofSubmissionStatus({ conversion: fresh || conversion, status: 'approved', adminNote: '' });
      } catch (syncError) {
        console.error('[Admin] Failed to sync manual proof approval:', syncError);
      }
    }

    if (!rewardResult.ok) return res.status(400).json({ success: false, error: rewardResult.reason || 'Conversion could not be approved', conversion: serializeConversionAdmin(responseConversion) });
    res.json({ success: true, conversion: serializeConversionAdmin(responseConversion), duplicate: Boolean(rewardResult.duplicate) });
  } catch (error) {
    console.error('[/api/admin/conversions/:id/approve] Error:', error);
    res.status(500).json({ success: false, error: error.message || 'Failed to approve conversion' });
  }
});

// POST /api/admin/conversions/:id/reject — manual no-credit rejection
router.post('/conversions/:id/reject', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const reason = parseAdminManualReason(req.body?.reason);
    if (!reason) return res.status(400).json({ success: false, error: 'A reason is required.' });

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(404).json({ success: false, error: 'Conversion not found' });
    const conversion = await Conversion.findById(req.params.id);
    if (!conversion) return res.status(404).json({ success: false, error: 'Conversion not found' });
    if (conversion.processingState === 'processed' || conversion.rewardTransactionId) {
      return res.status(400).json({ success: false, error: 'Credited conversions must be reversed with chargeback, not rejected' });
    }
    if (conversion.internalStatus === 'reversed') {
      return res.status(400).json({ success: false, error: 'Reversed conversions cannot be rejected' });
    }

    const wasRejected = conversion.internalStatus === 'rejected';
    conversion.internalStatus = 'rejected';
    conversion.incomingStatus = 'manual_rejected';
    conversion.processingState = 'pending';
    conversion.rejectionReason = reason;
    conversion.errorReason = '';
    conversion.security = { checked: true, passed: true, method: 'admin_manual', reason: 'Manual admin rejection' };
    conversion.metadata = {
      ...(conversion.metadata || {}),
      manualRejection: true,
      manualRejectionAdminId: req.dbUser._id,
      manualReason: reason,
    };
    await conversion.save();

    if (conversion.clickLogId) {
      await ClickLog.findByIdAndUpdate(conversion.clickLogId, { $set: { status: 'rejected', convertedAt: new Date() } });
    }
    if (!wasRejected && conversion.offerId) {
      await DirectOffer.findByIdAndUpdate(conversion.offerId, { $inc: { totalRejected: 1 } });
    }

    const fresh = await refreshAdminConversion(conversion._id);
    const responseConversion = fresh || conversion;
    responseConversion.internalStatus = 'rejected';
    responseConversion.processingState = 'pending';
    await writeManualConversionPostbackLog({
      req,
      conversion: fresh,
      action: 'reject',
      result: wasRejected ? 'duplicate' : 'rejected',
      isDuplicate: wasRejected,
      rejectionReason: conversion.rejectionReason,
    });
    await createLog(req.dbUser._id, 'MANUAL_REJECT_CONVERSION', fresh?.userId?._id || fresh?.userId || null, {
      conversionId: conversion._id,
      providerId: conversion.providerId,
      offerId: conversion.offerId,
      actionType: 'manual_reject_conversion',
      reason,
      result: wasRejected ? 'duplicate' : 'rejected',
    });

    try {
      await syncManualProofSubmissionStatus({ conversion: fresh || conversion, status: 'rejected', adminNote: reason });
    } catch (syncError) {
      console.error('[Admin] Failed to sync manual proof rejection:', syncError);
    }

    res.json({ success: true, conversion: serializeConversionAdmin(responseConversion), duplicate: wasRejected });
  } catch (error) {
    console.error('[/api/admin/conversions/:id/reject] Error:', error);
    res.status(500).json({ success: false, error: error.message || 'Failed to reject conversion' });
  }
});

// POST /api/admin/conversions/:id/chargeback — manual reversal through reversal service
// Shared manual chargeback: reverses ONE credited conversion through processReversal
// (the same financial path as provider chargebacks; idempotent) and responds.
const respondWithConversionChargeback = async ({ req, res, conversion, reason }) => {
    if (!conversion.rewardTransactionId) {
      return res.status(400).json({ success: false, error: 'Only credited conversions can be reversed' });
    }

    if (!(conversion.processingState === 'reversed' && conversion.reversalTransactionId)) {
      conversion.internalStatus = 'reversed';
      conversion.incomingStatus = conversion.incomingStatus || 'manual_chargeback';
      conversion.processingState = conversion.processingState === 'reversal_failed' ? 'reversal_failed' : 'processed';
      conversion.security = { checked: true, passed: true, method: 'admin_manual', reason: 'Manual admin chargeback' };
      conversion.metadata = {
        ...(conversion.metadata || {}),
        manualChargeback: true,
        manualChargebackAdminId: req.dbUser._id,
        manualReason: reason,
      };
      await conversion.save();
    }

    const reversalResult = await processReversal({
      // Pass the saved document so the reversal service evaluates the
      // admin-applied reversed state immediately, even if a fresh lookup is
      // briefly served from a stale read view.
      conversion,
      hooks: { emitWalletUpdate },
    });
    const fresh = await refreshAdminConversion(conversion._id);
    const responseConversion = fresh || reversalResult.conversion || conversion;
    if (reversalResult.ok) {
      responseConversion.internalStatus = 'reversed';
      responseConversion.processingState = 'reversed';
      responseConversion.reversalTransactionId = reversalResult.reversalTransaction?._id || responseConversion.reversalTransactionId;
    }
    const transactionId = reversalResult.reversalTransaction?._id || fresh?.reversalTransactionId?._id || fresh?.reversalTransactionId || null;
    await writeManualConversionPostbackLog({
      req,
      conversion: fresh,
      action: 'chargeback',
      result: reversalResult.duplicate ? 'duplicate' : (reversalResult.ok ? 'accepted' : 'error'),
      isDuplicate: Boolean(reversalResult.duplicate),
      rejectionReason: reversalResult.ok ? '' : (reversalResult.reason || 'Manual chargeback failed'),
      transactionId,
    });
    await createLog(req.dbUser._id, 'MANUAL_CHARGEBACK_CONVERSION', fresh?.userId?._id || fresh?.userId || null, {
      conversionId: conversion._id,
      providerId: conversion.providerId,
      offerId: conversion.offerId,
      actionType: 'manual_chargeback_conversion',
      reason,
      result: reversalResult.duplicate ? 'duplicate' : (reversalResult.ok ? 'accepted' : 'error'),
    });

    if (reversalResult.ok) {
      try {
        await syncManualProofSubmissionStatus({ conversion: fresh || conversion, status: 'chargebacked', adminNote: reason });
      } catch (syncError) {
        console.error('[Admin] Failed to sync manual proof chargeback:', syncError);
      }
    }

    if (!reversalResult.ok) return res.status(400).json({ success: false, error: reversalResult.reason || 'Conversion could not be reversed', conversion: serializeConversionAdmin(responseConversion) });
    res.json({ success: true, conversion: serializeConversionAdmin(responseConversion), duplicate: Boolean(reversalResult.duplicate) });
};

router.post('/conversions/:id/chargeback', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const reason = parseAdminManualReason(req.body?.reason);
    if (!reason) return res.status(400).json({ success: false, error: 'A reason is required.' });

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(404).json({ success: false, error: 'Conversion not found' });
    const conversion = await Conversion.findById(req.params.id);
    if (!conversion) return res.status(404).json({ success: false, error: 'Conversion not found' });
    return respondWithConversionChargeback({ req, res, conversion, reason });
  } catch (error) {
    console.error('[/api/admin/conversions/:id/chargeback] Error:', error);
    res.status(500).json({ success: false, error: error.message || 'Failed to chargeback conversion' });
  }
});

const serializePostbackLog = (log, includePayload = false) => {
  const doc = typeof log.toObject === 'function' ? log.toObject() : log;
  const payload = {
    _id: doc._id,
    createdAt: doc.createdAt,
    providerId: doc.providerId,
    route: doc.route,
    method: doc.method,
    mappedFields: boundAdminPayload(doc.mappedFields || {}),
    sourceIp: doc.sourceIp,
    userAgent: doc.userAgent,
    security: boundAdminPayload(doc.security || {}),
    processingResult: doc.processingResult,
    isDuplicate: doc.isDuplicate,
    rejectionReason: doc.rejectionReason,
    clickLogId: doc.clickLogId,
    conversion: doc.conversionId || null,
    user: doc.userId || null,
    transactionId: doc.transactionId,
  };
  if (includePayload) {
    payload.sanitizedQuery = boundAdminPayload(doc.sanitizedQuery || {});
    payload.sanitizedBody = boundAdminPayload(doc.sanitizedBody || {});
    payload.sanitizedHeaders = boundAdminPayload(doc.sanitizedHeaders || {});
  }
  return payload;
};

// GET /api/admin/postback-logs — paginated sanitized postback logs
router.get('/postback-logs', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req.query);
    const filter = {};
    const providerId = cleanProviderId(req.query.providerId);
    const result = cleanString(req.query.processingResult, 40);
    const duplicate = cleanString(req.query.duplicate, 10);
    const clickId = cleanString(req.query.clickId, 120);
    const transactionId = cleanString(req.query.transactionId, 160);

    if (providerId) filter.providerId = providerId;
    if (result) {
      if (!POSTBACK_RESULTS.includes(result)) return res.status(400).json({ success: false, error: 'Invalid processing result filter' });
      filter.processingResult = result;
    }
    if (duplicate) {
      if (!['true', 'false'].includes(duplicate)) return res.status(400).json({ success: false, error: 'Invalid duplicate filter' });
      filter.isDuplicate = duplicate === 'true';
    }
    if (clickId) filter['mappedFields.clickId'] = clickId;
    if (transactionId) filter['mappedFields.transactionId'] = transactionId;

    const [logs, total] = await Promise.all([
      PostbackLog.find(filter)
        .populate('userId', 'displayName email')
        .populate('conversionId', 'internalStatus processingState rewardAmount')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      PostbackLog.countDocuments(filter),
    ]);

    res.json({
      success: true,
      logs: logs.map((log) => serializePostbackLog(log)),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('[/api/admin/postback-logs GET] Error:', error);
    res.status(error.statusCode || 500).json({ success: false, error: error.statusCode ? error.message : 'Failed to fetch postback logs' });
  }
});

// GET /api/admin/postback-logs/:id — sanitized detail view
router.get('/postback-logs/:id', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Postback log not found' });
    }
    const log = await PostbackLog.findById(req.params.id)
      .populate('userId', 'displayName email')
      .populate('conversionId', 'internalStatus processingState rewardAmount rewardTransactionId reversalTransactionId')
      .lean();
    if (!log) return res.status(404).json({ success: false, error: 'Postback log not found' });
    res.json({ success: true, log: serializePostbackLog(log, true) });
  } catch (error) {
    console.error('[/api/admin/postback-logs/:id GET] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch postback log' });
  }
});

router.get('/notifications', async (req, res) => {
  try {
    const notifs = await AdminNotification.find({ adminId: req.dbUser._id })
      .sort({ createdAt: -1 })
      .limit(50);
    res.json({ success: true, notifications: notifs });
  } catch (e) {
    res.status(500).json({ success: false, error: 'Failed to fetch notifications' });
  }
});

router.get('/notifications/counts', async (req, res) => {
  try {
    const counts = await AdminNotification.aggregate([
      { $match: { adminId: req.dbUser._id, read: false } },
      { $group: { _id: '$category', count: { $sum: 1 } } }
    ]);
    const countsMap = {};
    counts.forEach(c => countsMap[c._id] = c.count);

    res.json({ success: true, counts: countsMap });
  } catch (e) {
    res.status(500).json({ success: false, error: 'Failed to fetch counts' });
  }
});

router.post('/notifications/mark-read', async (req, res) => {
  try {
    const { category, notificationIds } = req.body;
    const query = { adminId: req.dbUser._id, read: false };

    if (category && category !== 'all') {
      query.category = category;
    } else if (notificationIds && notificationIds.length > 0) {
      query._id = { $in: notificationIds };
    }

    await AdminNotification.updateMany(query, { $set: { read: true } });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, error: 'Failed to mark read' });
  }
});

// ----------------------------------------------------
// UNIFIED PROOFS HUB (Custom Offers & Wallet Transactions)
// ----------------------------------------------------

router.get('/proofs', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    // 1. Get Custom Offer Submissions that are 'pending'
    const pendingCustomOfferSubs = await CustomOfferSubmission.find({ status: 'pending', offerType: { $ne: 'direct_offer' } })
      .populate('userId', 'displayName email avatarUrl')
      .populate('offerId', 'title rewardAmount')
      .sort({ updatedAt: 1 })
      .lean();

    const customOfferProofs = pendingCustomOfferSubs.map(sub => ({
      _id: sub._id,
      type: 'custom_offer',
      status: sub.status,
      user: sub.userId,
      offerTitle: sub.offerId ? sub.offerId.title : 'Unknown Offer',
      rewardAmount: sub.offerId ? sub.offerId.rewardAmount : 0,
      proofText: sub.proofText,
      proofImage: sub.proofImage,
      proofImages: sub.proofImages,
      submittedAt: sub.updatedAt,
    }));

    // 2. Get Transaction Proofs (metadata.userProof exists, status is pending)
    const pendingTxs = await Transaction.find({
      status: 'pending',
      'metadata.userProof': { $exists: true }
    })
      .populate('userId', 'displayName email avatarUrl')
      .sort({ updatedAt: 1 })
      .lean();

    const transactionProofs = pendingTxs.map(tx => ({
      _id: tx._id,
      type: 'transaction',
      status: tx.status,
      user: tx.userId,
      offerTitle: tx.description || 'General Offer',
      rewardAmount: tx.amount,
      proofText: tx.metadata.userProof.text || '',
      proofImage: tx.metadata.userProof.imageUrl || '',
      submittedAt: tx.metadata.userProof.submittedAt || tx.updatedAt,
    }));

    // 3. Combine and Sort by submission date (oldest first for fairness)
    const allProofs = [...customOfferProofs, ...transactionProofs].sort(
      (a, b) => new Date(a.submittedAt) - new Date(b.submittedAt)
    );

    res.status(200).json({ success: true, proofs: allProofs });
  } catch (error) {
    console.error('[/api/admin/proofs] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch proofs' });
  }
});

router.get('/proofs/history', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const { page = 1, limit = 5 } = req.query;
    const pageNum = parseInt(page) || 1;
    const limitNum = parseInt(limit) || 5;
    const skipNum = (pageNum - 1) * limitNum;
    const fetchAmount = skipNum + limitNum + 1; // +1 to check if there is a next page
    
    // 1. Get Processed Custom Offer Submissions
    const processedSubs = await CustomOfferSubmission.find({ status: { $in: ['approved', 'rejected', 'chargebacked'] }, offerType: { $ne: 'direct_offer' } })
      .populate('userId', 'displayName email avatarUrl')
      .populate('offerId', 'title rewardAmount')
      .sort({ updatedAt: -1 })
      .limit(fetchAmount)
      .lean();

    const customOfferProofs = processedSubs.map(sub => ({
      _id: sub._id,
      type: 'custom_offer',
      status: sub.status,
      user: sub.userId,
      offerTitle: sub.offerId ? sub.offerId.title : 'Unknown Offer',
      rewardAmount: sub.offerId ? sub.offerId.rewardAmount : 0,
      proofText: sub.proofText,
      proofImage: sub.proofImage,
      proofImages: sub.proofImages,
      submittedAt: sub.updatedAt,
      adminNote: sub.adminNote
    }));

    // 2. Get Processed Transaction Proofs
    const processedTxs = await Transaction.find({
      status: { $in: ['completed', 'rejected', 'hold', 'reversed'] },
      'metadata.userProof': { $exists: true }
    })
      .populate('userId', 'displayName email avatarUrl')
      .sort({ updatedAt: -1 })
      .limit(fetchAmount)
      .lean();

    const transactionProofs = processedTxs.map(tx => ({
      _id: tx._id,
      type: 'transaction',
      status: tx.status,
      user: tx.userId,
      offerTitle: tx.description || 'General Offer',
      rewardAmount: tx.amount,
      proofText: tx.metadata?.userProof?.text || '',
      proofImage: tx.metadata?.userProof?.imageUrl || '',
      submittedAt: tx.updatedAt,
      adminNote: tx.metadata?.adminNote
    }));

    // Combine and Sort by updated date (newest first)
    const combinedProofs = [...customOfferProofs, ...transactionProofs].sort(
      (a, b) => new Date(b.submittedAt) - new Date(a.submittedAt)
    );

    const hasMore = combinedProofs.length > (skipNum + limitNum);
    const paginatedProofs = combinedProofs.slice(skipNum, skipNum + limitNum);

    res.status(200).json({ 
      success: true, 
      proofs: paginatedProofs,
      pagination: {
        page: pageNum,
        limit: limitNum,
        hasMore
      }
    });
  } catch (error) {
    console.error('[/api/admin/proofs/history] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch proof history' });
  }
});

router.post('/proofs/:type/:id/chargeback', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const { type, id } = req.params;

    let targetUserId = null;
    let targetAmount = 0;
    let targetTxId = null;

    if (type === 'custom_offer') {
      const submission = await CustomOfferSubmission.findById(id).populate('offerId');
      if (!submission) return res.status(404).json({ success: false, error: 'Submission not found' });
      if (submission.offerType === 'direct_offer') {
        return res.status(400).json({ success: false, error: 'Manual Direct Offer chargebacks must use the Conversions page.' });
      }
      if (submission.status !== 'approved') return res.status(400).json({ success: false, error: 'Only approved proofs can be charged back' });

      targetUserId = submission.userId;
      targetAmount = submission.offerId ? submission.offerId.rewardAmount : 0;

      // Find the associated transaction
      let query = {
        userId: targetUserId,
        transactionType: 'custom_offer_reward',
        status: { $in: ['completed', 'hold'] }
      };
      if (submission.offerId && submission.offerId._id) {
        query.sourceId = submission.offerId._id;
      }
      
      const offerTx = await Transaction.findOne(query).sort({ createdAt: -1 });

      if (offerTx) {
        targetTxId = offerTx._id;
      } else {
        return res.status(400).json({ success: false, error: 'Original transaction not found, cannot charge back.' });
      }

      submission.status = 'chargebacked';
      await submission.save();

    } else if (type === 'transaction') {
      const tx = await Transaction.findById(id);
      if (!tx || !['completed', 'hold'].includes(tx.status)) {
        return res.status(400).json({ success: false, error: 'Proof cannot be charged back. Must be completed or hold.' });
      }

      targetUserId = tx.userId;
      targetAmount = tx.amount;
      targetTxId = tx._id;
    } else {
      return res.status(400).json({ success: false, error: 'Invalid type' });
    }

    // Process the chargeback logic
    if (targetTxId) {
      const parentTx = await Transaction.findById(targetTxId);
      if (parentTx && parentTx.status !== 'reversed') {
        const user = await User.findById(targetUserId);
        if (user) {
          if (parentTx.status === 'completed') {
             user.walletBalance = user.walletBalance - Math.abs(parentTx.amount);
          }
          user.totalEarned = Math.max(0, (user.totalEarned || 0) - Math.abs(parentTx.amount));
          await user.save();
          emitWalletUpdate(user.firebaseUid, user.walletBalance);
        }

        parentTx.status = 'reversed';
        await parentTx.save();

        const cbTx = new Transaction({
          userId: targetUserId,
          transactionType: 'chargeback',
          amount: -Math.abs(parentTx.amount),
          balanceAfter: user ? user.walletBalance : 0,
          sourceType: 'chargeback',
          linkedTransactionId: parentTx._id,
          description: `Chargeback for: ${parentTx.description || 'Offer Completion'}`,
          status: 'completed',
          metadata: { adminNote: 'Proof chargebacked' }
        });
        await cbTx.save();

        await createLog(req.dbUser._id, 'PROCESS_PROOF_CHARGEBACK', targetUserId, {
          txId: parentTx._id,
          amount: -Math.abs(parentTx.amount),
        });

        const notice = buildChargebackNotification(parentTx);
        await notify(targetUserId, 'chargeback', notice.title, notice.message, notice.metadata);

        // Cascade to linked transactions (e.g. referrals)
        const linkedTxs = await Transaction.find({ 
          linkedTransactionId: parentTx._id, 
          status: { $ne: 'reversed' },
          transactionType: { $ne: 'chargeback' }
        });
        for (const linkedTx of linkedTxs) {
          let updatedRefUser = null;
          if (linkedTx.transactionType === 'referral_reward') {
            if (linkedTx.status === 'hold') {
              updatedRefUser = await User.findByIdAndUpdate(linkedTx.userId, { $inc: { referralEarnings: -linkedTx.amount } }, { new: true });
            } else {
              updatedRefUser = await User.findByIdAndUpdate(linkedTx.userId, { $inc: { walletBalance: -linkedTx.amount, referralEarnings: -linkedTx.amount } }, { new: true });
            }
            await User.findByIdAndUpdate(targetUserId, { $inc: { commissionGenerated: -linkedTx.amount } });
          } else {
            updatedRefUser = await User.findByIdAndUpdate(linkedTx.userId, { $inc: { walletBalance: -linkedTx.amount } }, { new: true });
          }
          linkedTx.status = 'reversed';
          await linkedTx.save();
          
          if (updatedRefUser) {
            const refCbTx = new Transaction({
              userId: linkedTx.userId,
              transactionType: 'chargeback',
              amount: -Math.abs(linkedTx.amount),
              balanceAfter: updatedRefUser.walletBalance,
              sourceType: 'chargeback',
              linkedTransactionId: linkedTx._id,
              description: `Reversal of: ${linkedTx.description || 'Commission'}`,
              status: 'completed',
              metadata: { adminNote: 'Original offer chargebacked' }
            });
            await refCbTx.save();
            emitWalletUpdate(updatedRefUser.firebaseUid, updatedRefUser.walletBalance);
          }
        }
      }
    }

    res.json({ success: true, message: 'Chargeback processed successfully' });

  } catch (error) {
    console.error('[/api/admin/proofs/chargeback] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to process chargeback' });
  }
});

router.post('/proofs/:type/:id/:action', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const { type, id, action } = req.params;
    const { reason } = req.body; // usually for rejection

    if (!['approve', 'reject'].includes(action)) {
      return res.status(400).json({ success: false, error: 'Invalid action' });
    }

    if (type === 'custom_offer') {
      // The logic for this is mostly existing in /custom-offers/submissions/:id/:action 
      // but we can re-implement the short version here for completeness or just update it
      const submission = await CustomOfferSubmission.findById(id).populate('offerId');
      if (!submission) return res.status(404).json({ success: false, error: 'Submission not found' });
      if (submission.offerType === 'direct_offer') {
        return res.status(400).json({ success: false, error: 'Manual Direct Offers must be reviewed from the Direct Offers proof queue.' });
      }
      if (submission.status !== 'pending') return res.status(400).json({ success: false, error: 'Not in pending state' });

      if (action === 'approve') {
        submission.status = 'approved';
        // Credit user
        const user = await User.findById(submission.userId);
        if (user) {
          const offerAmount = submission.offerId.rewardAmount;
          
          const settings = await Settings.getSingleton();
          let txStatus = 'completed';
          let creditBalance = offerAmount;
          let holdDate = null;

          if (settings.earningHoldConfig?.enabled && offerAmount >= settings.earningHoldConfig.threshold) {
            txStatus = 'hold';
            creditBalance = 0; // do not add to wallet yet
            holdDate = new Date();
            holdDate.setDate(holdDate.getDate() + (settings.earningHoldConfig.holdDays || 30));
          }

          user.walletBalance = (user.walletBalance || 0) + creditBalance;
          user.totalEarned = (user.totalEarned || 0) + offerAmount;
          await user.save();
          emitWalletUpdate(user.firebaseUid, user.walletBalance);

          const offerTx = await Transaction.create({
            userId: user._id,
            amount: offerAmount,
            balanceAfter: user.walletBalance,
            transactionType: 'custom_offer_reward',
            description: `Reward for custom offer: ${submission.offerId.title}`,
            status: txStatus,
            holdUntil: holdDate,
            sourceType: 'offer',
            sourceId: submission.offerId._id,
          });

          broadcastNewEarning({ transaction: offerTx, user });
          await notify(user._id, 'offer_approved', 'Offer Approved', `Your proof for "${submission.offerId.title}" was approved! +${offerAmount} coins.`);
          // Check VIP level-up
          processVipLevelUp(user, offerAmount, emitToUser);

          // ── Referral Commission ──────────────────────────────────────────────
          console.log(`[Referral/ProofsHub] Checking referredBy for user ${user._id}: ${user.referredBy}`);
          if (user.referredBy) {
            try {
              const referrer = await User.findById(user.referredBy);
              if (referrer) {
                const settings = await Settings.getSingleton();
                const globalPct = settings.referralConfig?.globalPercentage ?? 5;
                // FIX: treat 0 as "not set" so it falls back to globalPct
                const pct = (user.referralPercentage != null && user.referralPercentage > 0)
                  ? user.referralPercentage
                  : globalPct;
                const refAmount = Math.floor(offerAmount * (pct / 100));
                // The affiliate earning has exactly the hold of the offer earning (none = credited at once).
                const referralHold = referralHoldFromOffer(offerTx);
                console.log(`[Referral/ProofsHub] pct=${pct} offerAmt=${offerAmount} refAmount=${refAmount} status=${referralHold.status}`);

                if (refAmount > 0) {
                  const txStatus = referralHold.status;
                  const holdDate = referralHold.holdUntil;
                  const holdDays = holdDaysLeft(holdDate);

                  // Always increment lifetime referral earnings tracker
                  await User.updateOne({ _id: referrer._id }, { $inc: { referralEarnings: refAmount } });
                  await User.updateOne({ _id: user._id }, { $inc: { commissionGenerated: refAmount } });

                  // No hold on the offer: credit the wallet immediately
                  // NOTE: walletBalance is credited but totalEarned is intentionally NOT incremented.
                  // Affiliate/referral earnings must NOT count toward VIP progress or leaderboard rankings.
                  let balanceAfterRef = referrer.walletBalance;
                  if (txStatus === 'completed') {
                    const updRef = await User.findOneAndUpdate(
                      { _id: referrer._id },
                      { $inc: { walletBalance: refAmount } },
                      { new: true }
                    );
                    balanceAfterRef = updRef.walletBalance;
                    emitWalletUpdate(referrer.firebaseUid, balanceAfterRef);
                  }

                  const proofRefTx = await Transaction.create({
                    userId: referrer._id,
                    transactionType: 'referral_reward',
                    sourceType: 'referral',
                    sourceId: offerTx._id,
                    linkedTransactionId: offerTx._id,
                    amount: refAmount,
                    balanceAfter: balanceAfterRef,
                    description: `Referral Commission from Custom Offer: ${submission.offerId.title}`,
                    status: txStatus,
                    holdUntil: holdDate,
                  });
                  broadcastNewEarning({ transaction: proofRefTx, user: referrer });

                  await notify(
                    referrer._id,
                    'referral_earning',
                    txStatus === 'completed' ? 'Referral Bonus Credited!' : 'Referral Earning Pending!',
                    txStatus === 'completed'
                      ? `+${refAmount} coins referral commission from ${user.displayName || 'a referral'}'s custom offer has been credited to your wallet!`
                      : `+${refAmount} coins referral commission from ${user.displayName || 'a referral'}'s custom offer is on hold for ${holdDays} day(s).`,
                    { amount: refAmount, sourceUserId: user._id }
                  );
                  console.log(`[Referral/ProofsHub] Commission created: ${refAmount} coins, status=${txStatus}`);
                } else {
                  console.log(`[Referral/ProofsHub] refAmount is 0 (pct=${pct}, offerAmt=${offerAmount}) — skipped`);
                }
              }
            } catch (refErr) {
              console.error('[Referral/ProofsHub] Commission error:', refErr);
            }
          }
          // ─────────────────────────────────────────────────────────────────────
        }
      } else {
        submission.status = 'rejected';
        submission.adminNote = reason || 'Your submission did not meet the requirements.';
        await notify(submission.userId, 'offer_rejected', 'Offer Rejected', `Your proof for "${submission.offerId.title}" was rejected. Reason: ${submission.adminNote}`);
      }

      await submission.save();
      await createLog(req.dbUser._id, `CUSTOM_OFFER_${action.toUpperCase()}`, submission.userId, {
        offerId: submission.offerId._id,
        offerTitle: submission.offerId.title,
        ...(action === 'reject' && { reason: reason?.trim() || 'No reason provided' }),
      });

      return res.json({ success: true, message: `Proof ${action}d successfully` });

    } else if (type === 'transaction') {
      const tx = await Transaction.findById(id);
      if (!tx || tx.status !== 'pending') return res.status(404).json({ success: false, error: 'Transaction not found or not pending' });

      const user = await User.findById(tx.userId);
      if (!user) return res.status(404).json({ success: false, error: 'User not found' });

      if (action === 'approve') {
        const settings = await Settings.getSingleton();
        let txStatus = 'completed';
        let creditBalance = tx.amount;
        let holdDate = null;

        if (settings.earningHoldConfig?.enabled && tx.amount >= settings.earningHoldConfig.threshold) {
          txStatus = 'hold';
          creditBalance = 0;
          holdDate = new Date();
          holdDate.setDate(holdDate.getDate() + (settings.earningHoldConfig.holdDays || 30));
        }

        tx.status = txStatus;
        if (holdDate) tx.holdUntil = holdDate;

        user.walletBalance = (user.walletBalance || 0) + creditBalance;
        user.totalEarned = (user.totalEarned || 0) + tx.amount;
        await user.save();
        emitWalletUpdate(user.firebaseUid, user.walletBalance);
        tx.balanceAfter = user.walletBalance;
        await tx.save();

        await notify(user._id, 'offer_approved', 'Proof Approved', `Your manual proof for "${tx.description}" was approved! +${tx.amount} coins.`);
        // Check VIP level-up
        processVipLevelUp(user, tx.amount, emitToUser);
      } else {
        tx.status = 'rejected';
        tx.metadata = tx.metadata || {};
        tx.metadata.adminNote = reason || 'Proof did not meet requirements.';
        tx.markModified('metadata');
        await tx.save();

        await notify(user._id, 'offer_rejected', 'Proof Rejected', `Your manual proof for "${tx.description}" was rejected. Reason: ${tx.metadata.adminNote}`);
      }

      await createLog(req.dbUser._id, `TRANSACTION_PROOF_${action.toUpperCase()}`, tx.userId, {
        txId: tx._id,
        description: tx.description,
        ...(action === 'reject' && { reason: reason?.trim() || 'No reason provided' }),
      });
      return res.json({ success: true, message: `Proof ${action}d successfully` });

    } else {
      return res.status(400).json({ success: false, error: 'Invalid proof type' });
    }

  } catch (error) {
    console.error('[/api/admin/proofs/:type/:id/:action] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to process proof' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DIRECT OFFERS (S2S Postback System)
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/admin/direct-offers — List all direct offers
router.get('/direct-offers', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const offers = await Promise.all((await DirectOffer.find().sort({ createdAt: -1 })).map(withAllowedOfferUsers));
    res.json({ success: true, offers: offers.map(sanitizeDirectOfferAdmin) });
  } catch (error) {
    console.error('[/api/admin/direct-offers GET] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch direct offers' });
  }
});

// GET /api/admin/direct-offers/:id/postback-url — Copy-ready URL with secret
router.get('/direct-offers/:id/postback-url', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const offer = await DirectOffer.findById(req.params.id);
    if (!offer) return res.status(404).json({ success: false, error: 'Direct offer not found' });
    if (offer.trackingMode === 'manual') {
      return res.status(400).json({ success: false, error: 'Manual offers do not use postback URLs.' });
    }
    res.json({
      success: true,
      postbackUrl: buildDirectOfferPostbackUrl(offer, directOfferPostbackBaseUrl(req)),
    });
  } catch (error) {
    console.error('[/api/admin/direct-offers/:id/postback-url GET] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to build direct offer postback URL' });
  }
});

// GET /api/admin/direct-offers/proofs — Manual Direct Offer proof queue/history
router.get('/direct-offers/proofs', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const status = cleanString(req.query.status, 30) || 'pending';
    const filter = { offerType: 'direct_offer' };
    if (status === 'pending') filter.status = 'pending';
    else if (status === 'history') filter.status = { $in: ['approved', 'rejected', 'chargebacked'] };
    else if (status !== 'all') return res.status(400).json({ success: false, error: 'Invalid proof status filter' });

    const submissions = await CustomOfferSubmission.find(filter)
      .populate('directOfferId', 'title titleDe rewardAmount trackingMode')
      .populate('userId', 'displayName email avatarUrl')
      .populate('conversionId', 'internalStatus processingState rewardTransactionId reversalTransactionId')
      .sort({ updatedAt: status === 'history' ? -1 : 1 })
      .limit(200)
      .lean();

    res.json({
      success: true,
      proofs: submissions.map((submission) => ({
        _id: submission._id,
        status: submission.status,
        adminNote: submission.adminNote,
        proofText: submission.proofText,
        proofImage: submission.proofImage,
        proofImages: submission.proofImages || [],
        clickId: submission.clickId,
        submittedAt: submission.updatedAt,
        createdAt: submission.createdAt,
        offer: submission.directOfferId ? {
          _id: submission.directOfferId._id,
          title: submission.directOfferId.title,
          titleDe: submission.directOfferId.titleDe,
          rewardAmount: submission.directOfferId.rewardAmount,
        } : null,
        user: submission.userId ? {
          _id: submission.userId._id,
          displayName: submission.userId.displayName,
          email: submission.userId.email,
          avatarUrl: submission.userId.avatarUrl,
        } : null,
        conversion: submission.conversionId || null,
        conversionId: submission.conversionId?._id || null,
      })),
    });
  } catch (error) {
    console.error('[/api/admin/direct-offers/proofs GET] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch manual proofs' });
  }
});

// POST /api/admin/direct-offers — Create a new direct offer
router.post('/direct-offers', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const {
      title, titleDe, description, descriptionDe, rewardAmount, advertiserPayoutAmount,
      advertiserUrl, isActive, expirationDate, icon, coverImage,
      platforms, requirements, requirementsDe, requirementType, postbackMapping, allowedCountries, displayPlacements, goals,
      maxTotalClicks, holdEnabled, holdDays, holdThreshold,
      trackingMode, proofInstructions, proofInstructionsDe,
      translations, visibility, allowedUsers,
    } = req.body;

    if (!title || !description || !advertiserUrl) {
      return res.status(400).json({ success: false, error: 'title, description, and advertiserUrl are required' });
    }

    const normalizedTrackingMode = normalizeTrackingMode(trackingMode);
    // Reject enabled steps with a zero/invalid coin reward before they are normalized
    // (manual offers ignore goals entirely, so they are not validated here).
    if (normalizedTrackingMode !== 'manual') { assertValidGoalKeys(goals); assertEnabledGoalRewards(goals); }
    const normalizedGoals = assertUnambiguousGoalMappings(normalizeGoals(goals));
    const enabledGoals = normalizedTrackingMode === 'manual' ? [] : getEnabledGoals(normalizedGoals);
    // Single-step, manual and all-steps-disabled offers use the submitted coin reward,
    // which must be a whole number of at least 1 (never silently converted). With
    // enabled steps the submitted total is ignored and recalculated from the steps.
    const authoritativeRewardAmount = enabledGoals.length
      ? sumEnabledGoalRewards(normalizedGoals)
      : assertCoinRewardAmount(rewardAmount);

    if (!Number.isFinite(authoritativeRewardAmount) || authoritativeRewardAmount <= 0) {
      return res.status(400).json({
        success: false,
        error: enabledGoals.length
          ? 'Enabled multi-step goals must have a combined reward greater than zero.'
          : 'rewardAmount must be greater than zero.',
      });
    }

    const visibilitySettings = await resolveDirectOfferVisibility({ visibility, allowedUsers });

    const created = await DirectOffer.create({
      ...visibilitySettings,
      title,
      titleDe: titleDe || '',
      description,
      descriptionDe: descriptionDe || '',
      trackingMode: normalizedTrackingMode,
      proofInstructions: parseDirectOfferProofInstructions(proofInstructions),
      proofInstructionsDe: parseDirectOfferProofInstructions(proofInstructionsDe),
      rewardAmount: authoritativeRewardAmount,
      holdEnabled: holdEnabled === true,
      holdDays: parseOptionalHoldInteger(holdDays, 'Hold days') ?? 30,
      holdThreshold: parseOptionalHoldInteger(holdThreshold, 'Hold threshold') ?? 0,
      advertiserPayoutAmount: Number(advertiserPayoutAmount) || 0,
      advertiserUrl,
      isActive: isActive !== undefined ? Boolean(isActive) : true,
      expirationDate: expirationDate || null,
      icon: icon || null,
      coverImage: parseCoverImageInput(coverImage),
      displayPlacements: normalizeDisplayPlacements(displayPlacements),
      allowedCountries: parseAllowedCountriesInput(allowedCountries),
      platforms: platforms || { desktop: true, android: true, ios: true },
      requirements: requirements || [],
      requirementsDe: Array.isArray(requirementsDe) ? requirementsDe : [],
      translations: normalizeOfferTranslations(translations),
      requirementType: requirementType === 'paragraph' ? 'paragraph' : 'bullets',
      goals: normalizedGoals,
      postbackMapping: postbackMapping || {},
      maxTotalClicks: parseMaxTotalClicks(maxTotalClicks),
      // postbackSecretKey is auto-generated by the model default
    });
    const offer = await withAllowedOfferUsers(created);

    await createLog(req.dbUser._id, 'CREATE_DIRECT_OFFER', null, { offerId: offer._id, title: offer.title, actionType: 'create' });
    res.status(201).json({ success: true, offer: sanitizeDirectOfferAdmin(offer) });
  } catch (error) {
    console.error('[/api/admin/direct-offers POST] Error:', error);
    res.status(error.statusCode || 500).json({ success: false, error: error.statusCode ? error.message : 'Failed to create direct offer' });
  }
});

// PUT /api/admin/direct-offers/:id — Edit a direct offer
router.put('/direct-offers/:id', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const {
      title, titleDe, description, descriptionDe, rewardAmount, advertiserPayoutAmount,
      advertiserUrl, isActive, expirationDate, icon, coverImage,
      platforms, requirements, requirementsDe, requirementType, postbackMapping, allowedCountries, displayPlacements, goals,
      maxTotalClicks, holdEnabled, holdDays, holdThreshold,
      trackingMode, proofInstructions, proofInstructionsDe,
      translations, visibility, allowedUsers,
    } = req.body;

    // Visibility and the tester list are always saved together; when only one
    // is sent, the stored other half is used.
    let visibilitySettings;
    if (visibility !== undefined || allowedUsers !== undefined) {
      const stored = await DirectOffer.findById(req.params.id).select('visibility allowedUserIds').lean();
      if (!stored) return res.status(404).json({ success: false, error: 'Direct offer not found' });
      visibilitySettings = await resolveDirectOfferVisibility({
        visibility: visibility !== undefined ? visibility : stored.visibility,
        allowedUsers: allowedUsers !== undefined ? allowedUsers : (stored.allowedUserIds || []).map(String),
      });
    }

    if (goals !== undefined && trackingMode !== 'manual') { assertValidGoalKeys(goals); assertEnabledGoalRewards(goals); }
    const normalizedGoals = goals !== undefined
      ? assertUnambiguousGoalMappings(normalizeGoals(goals))
      : undefined;
    const enabledGoals = normalizedGoals === undefined ? [] : getEnabledGoals(normalizedGoals);

    // "goals omitted" does not mean "no enabled goals". When only a reward is sent,
    // look at the STORED offer: a stored multi-step offer keeps its calculated total
    // (the submitted value is ignored); only a genuinely single-step / manual offer,
    // or one without enabled steps, takes the submitted reward as a standalone value.
    let storedMultiStepTotal;
    if (goals === undefined && rewardAmount !== undefined) {
      const stored = await DirectOffer.findById(req.params.id).select('trackingMode goals rewardAmount').lean();
      if (!stored) return res.status(404).json({ success: false, error: 'Direct offer not found' });
      const effectiveMode = trackingMode !== undefined ? normalizeTrackingMode(trackingMode) : normalizeTrackingMode(stored.trackingMode);
      if (effectiveMode !== 'manual' && getEnabledGoals(stored.goals).length) {
        storedMultiStepTotal = sumEnabledGoalRewards(stored.goals);
      }
    }

    let authoritativeRewardAmount;
    if (enabledGoals.length) {
      authoritativeRewardAmount = sumEnabledGoalRewards(normalizedGoals);
    } else if (storedMultiStepTotal !== undefined) {
      authoritativeRewardAmount = storedMultiStepTotal;
    } else if (rewardAmount !== undefined) {
      authoritativeRewardAmount = assertCoinRewardAmount(rewardAmount);
    }

    if (enabledGoals.length && (!Number.isFinite(authoritativeRewardAmount) || authoritativeRewardAmount <= 0)) {
      return res.status(400).json({
        success: false,
        error: 'Enabled multi-step goals must have a combined reward greater than zero.',
      });
    }

    const updated = await DirectOffer.findByIdAndUpdate(
      req.params.id,
      {
        ...(title !== undefined && { title }),
        ...(titleDe !== undefined && { titleDe }),
        ...(description !== undefined && { description }),
        ...(descriptionDe !== undefined && { descriptionDe }),
        ...(trackingMode !== undefined && { trackingMode: normalizeTrackingMode(trackingMode) }),
        ...(proofInstructions !== undefined && { proofInstructions: parseDirectOfferProofInstructions(proofInstructions) }),
        ...(proofInstructionsDe !== undefined && { proofInstructionsDe: parseDirectOfferProofInstructions(proofInstructionsDe) }),
        ...(authoritativeRewardAmount !== undefined && { rewardAmount: authoritativeRewardAmount }),
        ...(holdEnabled !== undefined && { holdEnabled: holdEnabled === true }),
        ...(holdDays !== undefined && { holdDays: parseOptionalHoldInteger(holdDays, 'Hold days') ?? 30 }),
        ...(holdThreshold !== undefined && { holdThreshold: parseOptionalHoldInteger(holdThreshold, 'Hold threshold') ?? 0 }),
        ...(advertiserPayoutAmount !== undefined && { advertiserPayoutAmount: Number(advertiserPayoutAmount) }),
        ...(advertiserUrl !== undefined && { advertiserUrl }),
        ...(isActive !== undefined && { isActive: Boolean(isActive) }),
        ...(expirationDate !== undefined && { expirationDate: expirationDate || null }),
        ...(icon !== undefined && { icon }),
        ...(coverImage !== undefined && { coverImage: parseCoverImageInput(coverImage) }),
        ...(displayPlacements !== undefined && { displayPlacements: normalizeDisplayPlacements(displayPlacements) }),
        ...(allowedCountries !== undefined && { allowedCountries: parseAllowedCountriesInput(allowedCountries) }),
        ...(platforms !== undefined && { platforms }),
        ...(requirements !== undefined && { requirements }),
        ...(requirementsDe !== undefined && { requirementsDe }),
        ...(translations !== undefined && { translations: normalizeOfferTranslations(translations) }),
        ...(requirementType !== undefined && { requirementType: requirementType === 'paragraph' ? 'paragraph' : 'bullets' }),
        ...(normalizedGoals !== undefined && { goals: normalizedGoals }),
        ...(postbackMapping !== undefined && { postbackMapping }),
        ...(maxTotalClicks !== undefined && { maxTotalClicks: parseMaxTotalClicks(maxTotalClicks) }),
        ...(visibilitySettings !== undefined && visibilitySettings),
      },
      { new: true }
    );
    const offer = await withAllowedOfferUsers(updated);

    if (!offer) return res.status(404).json({ success: false, error: 'Direct offer not found' });

    await createLog(req.dbUser._id, 'UPDATE_DIRECT_OFFER', null, { offerId: offer._id, title: offer.title, actionType: 'update' });
    res.json({ success: true, offer: sanitizeDirectOfferAdmin(offer) });
  } catch (error) {
    console.error('[/api/admin/direct-offers PUT] Error:', error);
    res.status(error.statusCode || 500).json({ success: false, error: error.statusCode ? error.message : 'Failed to update direct offer' });
  }
});

// DELETE /api/admin/direct-offers/:id — Deactivate (soft delete) a direct offer
router.delete('/direct-offers/:id', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const offer = await DirectOffer.findByIdAndUpdate(
      req.params.id,
      { isActive: false },
      { new: true }
    );
    if (!offer) return res.status(404).json({ success: false, error: 'Direct offer not found' });

    await createLog(req.dbUser._id, 'DEACTIVATE_DIRECT_OFFER', null, { offerId: offer._id, title: offer.title, actionType: 'deactivate' });
    res.json({ success: true, message: 'Direct offer deactivated', offer: sanitizeDirectOfferAdmin(offer) });
  } catch (error) {
    console.error('[/api/admin/direct-offers DELETE] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to deactivate direct offer' });
  }
});

// GET /api/admin/direct-offers/:id/clicks — View click logs for a specific offer
router.get('/direct-offers/:id/clicks', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req.query);
    const status = cleanString(req.query.status, 40);
    const query = {
      $or: [
        { offerId: req.params.id },
        // Historical direct-offer clicks stored the offer identity in
        // campaignId before offerId became mandatory.
        { campaignType: 'direct_offer', campaignId: req.params.id },
      ],
    };
    if (status) {
      if (!CLICK_STATUSES.includes(status)) return res.status(400).json({ success: false, error: 'Invalid click status filter' });
      query.status = status;
    }

    const clicks = await ClickLog.find(query)
      .populate('userId', 'displayName email')
      .sort({ createdAt: -1 })
      .limit(limit)
      .skip(skip)
      .lean();

    await attachClickGoalSteps(clicks);

    const total = await ClickLog.countDocuments(query);
    res.json({ success: true, clicks: clicks.map(serializeClickLogAdmin), total, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (error) {
    console.error('[/api/admin/direct-offers/:id/clicks GET] Error:', error);
    res.status(error.statusCode || 500).json({ success: false, error: error.statusCode ? error.message : 'Failed to fetch click logs' });
  }
});

// GET /api/admin/click-logs — View all click logs (global, with filters)
router.get('/click-logs', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const { page, limit, skip } = getPagination(req.query);
    const status = cleanString(req.query.status, 40);
    const userId = cleanString(req.query.userId, 120);
    const offerId = cleanString(req.query.offerId, 120);
    const providerId = cleanString(req.query.providerId, 80);
    const providerType = cleanString(req.query.providerType, 60);
    const campaignType = cleanString(req.query.campaignType, 60);
    const clickId = cleanString(req.query.clickId, 120);
    const query = {};
    if (status) {
      if (!CLICK_STATUSES.includes(status)) return res.status(400).json({ success: false, error: 'Invalid click status filter' });
      query.status = status;
    }
    if (userId) {
      if (!mongoose.Types.ObjectId.isValid(userId)) return res.status(400).json({ success: false, error: 'Invalid user filter' });
      query.userId = userId;
    }
    if (offerId) {
      if (!mongoose.Types.ObjectId.isValid(offerId)) return res.status(400).json({ success: false, error: 'Invalid offer filter' });
      query.offerId = offerId;
    }
    if (providerId) query.providerId = cleanProviderId(providerId);
    if (providerType) {
      if (!PROVIDER_TYPES.includes(providerType)) return res.status(400).json({ success: false, error: 'Invalid provider type filter' });
      query.providerType = providerType;
    }
    if (campaignType) {
      if (!CAMPAIGN_TYPES.includes(campaignType)) return res.status(400).json({ success: false, error: 'Invalid campaign type filter' });
      query.campaignType = campaignType;
    }
    if (clickId) query.clickId = clickId;

    const clicks = await ClickLog.find(query)
      .populate('userId', 'displayName email')
      .populate('offerId', 'title rewardAmount')
      .sort({ createdAt: -1 })
      .limit(limit)
      .skip(skip)
      .lean();

    // Clicks whose credited reward was later reversed (chargeback) keep status
    // 'approved' on the click; flag them so the admin sees "Charged back".
    const reversedClickIds = new Set((await Conversion.find({
      clickLogId: { $in: clicks.map((click) => click._id) },
      internalStatus: 'reversed',
      reversalTransactionId: { $ne: null },
    }).select('clickLogId').lean()).map((conversion) => String(conversion.clickLogId)));
    for (const click of clicks) click.chargedBack = reversedClickIds.has(String(click._id));
    await attachClickGoalSteps(clicks);

    const total = await ClickLog.countDocuments(query);
    res.json({
      success: true,
      clicks: clicks.map(serializeClickLogAdmin),
      total,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('[/api/admin/click-logs GET] Error:', error);
    res.status(error.statusCode || 500).json({ success: false, error: error.statusCode ? error.message : 'Failed to fetch click logs' });
  }
});

// POST /api/admin/click-logs/:clickId/approve — Manual override: approve a click.
// This is NOT a separate financial path: it resolves/creates the same Conversion
// used by the postback + manual-conversion flows and credits through processReward,
// so a click can only ever be credited once. A credited Conversion or an existing
// reward ledger transaction (even for historical records with no clickLog
// transactionId) short-circuits to a duplicate result instead of crediting again.
router.post('/click-logs/:clickId/approve', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const reason = parseAdminManualReason(req.body?.reason);
    if (!reason) return res.status(400).json({ success: false, error: 'A reason is required.' });

    const clickLog = await ClickLog.findOne({ clickId: req.params.clickId }).populate('offerId');
    if (!clickLog) return res.status(404).json({ success: false, error: 'Click log not found' });

    const offer = await DirectOffer.findById(clickLog.offerId?._id || clickLog.offerId);
    if (!offer) return res.status(404).json({ success: false, error: 'Offer not found' });
    if (offer.trackingMode === 'manual') {
      return res.status(400).json({ success: false, error: 'Manual offers must be approved from the manual proof queue.' });
    }

    const enabledGoals = Array.isArray(offer.goals) ? offer.goals.filter((goal) => goal && goal.enabled !== false) : [];
    const goalsSnapshot = clickLog.goalsSnapshot && typeof clickLog.goalsSnapshot === 'object'
      && Object.keys(clickLog.goalsSnapshot).length > 0
      ? clickLog.goalsSnapshot
      : null;

    // Multi-step offer: approve ONE step. Each step is credited at most once per
    // user + offer (same identity as the postback flow), with the click-time
    // step amount, through the shared processReward path. The click may already
    // be 'approved' because another step was credited, so no click-status check.
    if (enabledGoals.length > 0 || goalsSnapshot) {
      if (clickLog.status === 'rejected') {
        return res.status(400).json({ success: false, error: 'Click was rejected.' });
      }
      if (!goalsSnapshot) {
        return res.status(400).json({ success: false, error: 'This click was created before the offer had steps, so single steps cannot be approved for it.' });
      }
      const goalKey = cleanString(req.body?.goalKey, 120);
      if (!goalKey) {
        return res.status(400).json({ success: false, error: 'This is a multi-step offer. Choose the step to approve.' });
      }
      const goal = Object.prototype.hasOwnProperty.call(goalsSnapshot, goalKey) ? goalsSnapshot[goalKey] : null;
      if (!goal) return res.status(400).json({ success: false, error: 'Unknown step for this click.' });
      const stepLabel = humanizeDisplayLabel(goal.label || goalKey);

      const providerConfig = buildDirectOfferProviderConfig(offer);
      const existingStep = await findDirectOfferClickGoalConversion({
        identity: getDirectOfferRewardIdentity({ providerConfig, clickLog, goalKey }),
        conversionModel: Conversion,
      });
      if (existingStep) {
        const state = getGoalConversionState(existingStep);
        const error = state === 'credited'
          ? `Step "${stepLabel}" was already credited.`
          : state === 'reversed'
            ? `Step "${stepLabel}" was charged back and cannot be credited again.`
            : `Step "${stepLabel}" already has a ${existingStep.internalStatus} conversion. Approve it from the Conversions page.`;
        return res.status(400).json({ success: false, error });
      }

      const stepConversion = await createOrResolveConversion({
        providerConfig,
        mapped: {
          clickId: clickLog.clickId,
          transactionId: `manual:${clickLog.clickId}:${goalKey}`,
          status: 'approved',
          payout: null,
          eventType: goalKey,
          providerUserId: '',
          extra: {},
        },
        internalStatus: 'approved',
        clickLog,
        payoutAmount: 0,
        security: { checked: true, passed: true, method: 'admin_manual', reason: 'Manual admin step approval' },
        goalKey,
        rewardAmount: Number(goal.amount),
      });
      if (!stepConversion || !stepConversion.conversion) {
        return res.status(400).json({ success: false, error: 'Could not resolve a conversion for this step.' });
      }
      if (stepConversion.shouldProcess === false) {
        return res.json({ success: true, duplicate: true, message: `Step "${stepLabel}" was already recorded; no additional reward applied.` });
      }

      const stepReward = await processReward({
        conversion: stepConversion.conversion,
        hooks: {
          emitWalletUpdate,
          processVipLevelUp: (user, amount) => processVipLevelUp(user, amount, emitToUser),
        },
      });

      await createLog(req.dbUser._id, 'MANUAL_APPROVE_CLICK', clickLog.userId, {
        clickId: req.params.clickId,
        reason,
        actionType: 'manual_approve_click_step',
        goalKey,
        conversionId: stepConversion.conversion._id,
        result: stepReward.duplicate ? 'duplicate' : (stepReward.ok ? 'accepted' : 'error'),
      });

      if (!stepReward.ok) {
        return res.status(400).json({ success: false, error: stepReward.reason || 'Step could not be approved' });
      }
      return res.json({ success: true, duplicate: Boolean(stepReward.duplicate), message: `Step "${stepLabel}" approved` });
    }

    if (clickLog.status === 'approved') {
      return res.status(400).json({ success: false, error: 'Click already approved' });
    }

    // Double-credit guard: a credited Conversion or an existing reward ledger
    // transaction for this click means it was already credited somewhere.
    const existingCreditedConversion = await findCreditedConversionForClickLog({ clickLogId: clickLog._id });
    const existingRewardTransaction = await findExistingClickRewardTransaction({ clickLog });
    if (existingCreditedConversion || existingRewardTransaction) {
      clickLog.status = 'approved';
      clickLog.convertedAt = clickLog.convertedAt || new Date();
      if (!clickLog.transactionId && existingRewardTransaction) clickLog.transactionId = existingRewardTransaction._id;
      await clickLog.save();
      await createLog(req.dbUser._id, 'MANUAL_APPROVE_CLICK', clickLog.userId, {
        clickId: req.params.clickId,
        reason,
        actionType: 'manual_approve_click',
        result: 'duplicate',
      });
      return res.json({ success: true, duplicate: true, message: 'Click was already credited; no additional reward applied.' });
    }

    const providerConfig = buildDirectOfferProviderConfig(offer);
    const conversionResult = await createOrResolveConversion({
      providerConfig,
      mapped: {
        clickId: clickLog.clickId,
        transactionId: `manual:${clickLog.clickId}`,
        status: 'approved',
        payout: null,
        eventType: '',
        providerUserId: '',
        extra: {},
      },
      internalStatus: 'approved',
      clickLog,
      payoutAmount: 0,
      security: { checked: true, passed: true, method: 'admin_manual', reason: 'Manual admin click approval' },
      goalKey: null,
      rewardAmount: clickLog.rewardAmount,
    });

    if (!conversionResult || !conversionResult.conversion) {
      return res.status(400).json({ success: false, error: 'Could not resolve a conversion for this click approval.' });
    }

    const rewardResult = await processReward({
      conversion: conversionResult.conversion,
      hooks: {
        emitWalletUpdate,
        processVipLevelUp: (user, amount) => processVipLevelUp(user, amount, emitToUser),
      },
    });

    await createLog(req.dbUser._id, 'MANUAL_APPROVE_CLICK', clickLog.userId, {
      clickId: req.params.clickId,
      reason,
      actionType: 'manual_approve_click',
      conversionId: conversionResult.conversion._id,
      result: rewardResult.duplicate ? 'duplicate' : (rewardResult.ok ? 'accepted' : 'error'),
    });

    if (!rewardResult.ok) {
      return res.status(400).json({ success: false, error: rewardResult.reason || 'Click could not be approved' });
    }
    return res.json({ success: true, duplicate: Boolean(rewardResult.duplicate), message: 'Click approved' });
  } catch (error) {
    console.error('[/api/admin/click-logs/:clickId/approve] Error:', error);
    res.status(error.statusCode || 500).json({ success: false, error: error.statusCode ? error.message : 'Failed to approve click' });
  }
});

// POST /api/admin/click-logs/:clickId/chargeback — Manual chargeback of a credited click.
// Reason is required. It reverses the click's credited conversion through the same
// shared chargeback path as the Conversions page (processReversal, idempotent), so
// coins are deducted once and the reward can never be credited again.
router.post('/click-logs/:clickId/chargeback', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const reason = parseAdminManualReason(req.body?.reason);
    if (!reason) return res.status(400).json({ success: false, error: 'A reason is required.' });

    const clickLog = await ClickLog.findOne({ clickId: req.params.clickId });
    if (!clickLog) return res.status(404).json({ success: false, error: 'Click log not found' });

    const offer = clickLog.offerId ? await DirectOffer.findById(clickLog.offerId) : null;
    if (offer?.trackingMode === 'manual') {
      return res.status(400).json({ success: false, error: 'Manual offers must be charged back from the manual proof queue.' });
    }

    const credited = await Conversion.find({
      clickLogId: clickLog._id,
      internalStatus: 'approved',
      processingState: 'processed',
      rewardTransactionId: { $ne: null },
    });
    if (credited.length === 0) {
      const alreadyReversed = await Conversion.exists({ clickLogId: clickLog._id, internalStatus: 'reversed', reversalTransactionId: { $ne: null } });
      return res.status(400).json({
        success: false,
        error: alreadyReversed ? 'This click was already charged back.' : 'No credited reward found for this click.',
      });
    }
    if (credited.length > 1) {
      return res.status(400).json({ success: false, error: 'This is a multi-step offer. Charge back the specific step from the Conversions page.' });
    }

    return respondWithConversionChargeback({ req, res, conversion: credited[0], reason });
  } catch (error) {
    console.error('[/api/admin/click-logs/:clickId/chargeback] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to charge back click' });
  }
});

// POST /api/admin/click-logs/:clickId/reject — Manual override: reject a click.
// Reason is required. Rejection never credits; it also advances the conversion
// lifecycle where one can be resolved.
router.post('/click-logs/:clickId/reject', requirePermission('manage_offerwalls'), async (req, res) => {
  try {
    const reason = parseAdminManualReason(req.body?.reason);
    if (!reason) return res.status(400).json({ success: false, error: 'A reason is required.' });

    const clickLog = await ClickLog.findOne({ clickId: req.params.clickId }).populate('offerId');
    if (!clickLog) return res.status(404).json({ success: false, error: 'Click log not found' });
    if (clickLog.status === 'approved') {
      return res.status(400).json({ success: false, error: 'Cannot reject an already approved click' });
    }
    if (clickLog.status === 'rejected') {
      return res.status(400).json({ success: false, error: 'Click already rejected' });
    }
    if (clickLog.offerId?.trackingMode === 'manual') {
      return res.status(400).json({ success: false, error: 'Manual offers must be reviewed from the manual proof queue.' });
    }

    const existingCreditedConversion = await findCreditedConversionForClickLog({ clickLogId: clickLog._id });
    const existingRewardTransaction = await findExistingClickRewardTransaction({ clickLog });
    if (existingCreditedConversion || existingRewardTransaction) {
      return res.status(400).json({ success: false, error: 'Credited clicks must be reversed with chargeback, not rejected' });
    }

    clickLog.status = 'rejected';
    clickLog.convertedAt = new Date();
    await clickLog.save();

    if (clickLog.offerId) {
      await DirectOffer.findByIdAndUpdate(clickLog.offerId?._id || clickLog.offerId, { $inc: { totalRejected: 1 } });
    }

    // Advance the conversion lifecycle where practical. A credited click is
    // guarded above, so this only records a no-credit rejection. Transition
    // conflicts are ignored because the click is already explicitly rejected.
    const offer = clickLog.offerId && clickLog.offerId.goals !== undefined
      ? clickLog.offerId
      : await DirectOffer.findById(clickLog.offerId?._id || clickLog.offerId);
    if (offer) {
      try {
        await createOrResolveConversion({
          providerConfig: buildDirectOfferProviderConfig(offer),
          mapped: {
            clickId: clickLog.clickId,
            transactionId: `manual:${clickLog.clickId}`,
            status: 'rejected',
            payout: null,
            eventType: '',
            providerUserId: '',
            extra: {},
          },
          internalStatus: 'rejected',
          clickLog,
          payoutAmount: 0,
          security: { checked: true, passed: true, method: 'admin_manual', reason: 'Manual admin click rejection' },
          goalKey: null,
          rewardAmount: clickLog.rewardAmount,
        });
      } catch (conversionError) {
        console.warn('[click-logs reject] conversion lifecycle skip:', conversionError.message);
      }
    }

    await createLog(req.dbUser._id, 'MANUAL_REJECT_CLICK', clickLog.userId, { clickId: req.params.clickId, reason, actionType: 'manual_reject_click' });
    res.json({ success: true, message: 'Click rejected' });
  } catch (error) {
    console.error('[/api/admin/click-logs/:clickId/reject] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to reject click' });
  }
});

// ─── ANTI-FRAUD: Fraud Logs, Linked Accounts, Status Management ───────────

/* GET /api/admin/fraud-logs
   Paginated list of fraud check logs for admin review.
   Query: ?page=1&limit=20&action=blocked&userId=xxx */
router.get('/fraud-logs', verifyToken, requireAdmin, requirePermission('manage_users'), async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const filter = {};
    if (req.query.action) filter.action = req.query.action;
    if (req.query.userId) filter.userId = req.query.userId;
    if (req.query.ip) filter.ip = req.query.ip;

    const [logs, total] = await Promise.all([
      FraudLog.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('userId', 'displayName email avatarUrl fraudStatus fraudFlag'),
      FraudLog.countDocuments(filter),
    ]);

    res.json({
      success: true,
      logs,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('[/api/admin/fraud-logs] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch fraud logs' });
  }
});

/* GET /api/admin/linked-accounts/:userId
   Find accounts that share the same IP or device fingerprint with a given user.
   Used to detect multi-accounting. */
router.get('/linked-accounts/:userId', verifyToken, requireAdmin, requirePermission('manage_users'), async (req, res) => {
  try {
    const user = await User.findById(req.params.userId);
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const conditions = [];

    // Match by shared IPs
    if (user.ipHistory && user.ipHistory.length > 0) {
      conditions.push({ ipHistory: { $in: user.ipHistory } });
    }
    if (user.lastIp) {
      conditions.push({ lastIp: user.lastIp });
    }

    // Match by shared device fingerprints
    if (user.deviceFingerprints && user.deviceFingerprints.length > 0) {
      conditions.push({ deviceFingerprints: { $in: user.deviceFingerprints } });
    }

    if (conditions.length === 0) {
      return res.json({ success: true, linkedAccounts: [] });
    }

    const linkedAccounts = await User.find({
      $or: conditions,
      _id: { $ne: user._id },
    }).select('displayName email avatarUrl fraudFlag fraudStatus lastIp lastCountry createdAt ipHistory deviceFingerprints');

    // Annotate each linked account with match reasons
    const annotated = linkedAccounts.map(linked => {
      const reasons = [];
      const sharedIps = (linked.ipHistory || []).filter(ip => (user.ipHistory || []).includes(ip));
      if (sharedIps.length > 0) reasons.push(`Shared IPs: ${sharedIps.join(', ')}`);
      if (linked.lastIp && linked.lastIp === user.lastIp) reasons.push(`Same current IP: ${linked.lastIp}`);
      const sharedFp = (linked.deviceFingerprints || []).filter(fp => (user.deviceFingerprints || []).includes(fp));
      if (sharedFp.length > 0) reasons.push(`Shared device fingerprint`);
      return { ...linked.toObject(), matchReasons: reasons };
    });

    res.json({ success: true, linkedAccounts: annotated });
  } catch (error) {
    console.error('[/api/admin/linked-accounts] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch linked accounts' });
  }
});

/* PATCH /api/admin/fraud-status/:userId
   Manually update a user's fraud status (clean / suspicious / flagged / blocked). */
router.patch('/fraud-status/:userId', verifyToken, requireAdmin, requirePermission('manage_users'), async (req, res) => {
  try {
    const { fraudStatus } = req.body;
    const validStatuses = ['clean', 'suspicious', 'flagged', 'blocked'];
    if (!validStatuses.includes(fraudStatus)) {
      return res.status(400).json({ success: false, error: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
    }

    const user = await User.findByIdAndUpdate(
      req.params.userId,
      { fraudStatus },
      { returnDocument: 'after' }
    );
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    // Log the admin action
    const adminUser = await User.findOne({ firebaseUid: req.user.uid });
    await AdminLog.create({
      adminId: adminUser._id,
      action: 'update_fraud_status',
      targetUserId: user._id,
      details: { newStatus: fraudStatus },
    });

    res.json({ success: true, user });
  } catch (error) {
    console.error('[/api/admin/fraud-status] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to update fraud status' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// LEGAL PAGES MANAGEMENT (Impressum, Terms of Use, Privacy Policy)
// ═══════════════════════════════════════════════════════════════════════════
const LegalPage = require('../models/LegalPage');

// GET /api/admin/legal-pages — fetch all 3 legal pages
router.get('/legal-pages', async (req, res) => {
  try {
    if (req.dbUser.role === 'support_agent' && req.user.email !== process.env.PRIMARY_ADMIN_EMAIL) {
      return res.status(403).json({ success: false, error: 'Forbidden' });
    }
    const slugs = ['impressum', 'terms-of-use', 'privacy-policy', 'affiliate-policy', 'cookie-policy'];
    const pages = await Promise.all(slugs.map(s => LegalPage.getBySlug(s)));
    res.json({ success: true, pages });
  } catch (error) {
    console.error('[/api/admin/legal-pages] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch legal pages' });
  }
});

// PUT /api/admin/legal-pages/:slug — update a specific legal page
router.put('/legal-pages/:slug', async (req, res) => {
  try {
    if (req.dbUser.role === 'support_agent' && req.user.email !== process.env.PRIMARY_ADMIN_EMAIL) {
      return res.status(403).json({ success: false, error: 'Forbidden' });
    }
    const { slug } = req.params;
    const validSlugs = ['impressum', 'terms-of-use', 'privacy-policy', 'affiliate-policy', 'cookie-policy'];
    if (!validSlugs.includes(slug)) {
      return res.status(400).json({ success: false, error: 'Invalid page slug' });
    }

    const { title_en, content_en, title_de, content_de, title_fr, content_fr, title_es, content_es, title_ur, content_ur, title_ru, content_ru, title_pt, content_pt, title_it, content_it, title_pl, content_pl, title_tr, content_tr } = req.body;
    const adminUser = req.dbUser;

    const page = await LegalPage.getBySlug(slug);
    if (title_en !== undefined) page.title_en = title_en;
    if (content_en !== undefined) page.content_en = content_en;
    if (title_de !== undefined) page.title_de = title_de;
    if (content_de !== undefined) page.content_de = content_de;
    if (title_fr !== undefined) page.title_fr = title_fr;
    if (content_fr !== undefined) page.content_fr = content_fr;
    if (title_es !== undefined) page.title_es = title_es;
    if (content_es !== undefined) page.content_es = content_es;
    if (title_ur !== undefined) page.title_ur = title_ur;
    if (content_ur !== undefined) page.content_ur = content_ur;
    if (title_ru !== undefined) page.title_ru = title_ru;
    if (content_ru !== undefined) page.content_ru = content_ru;
    if (title_pt !== undefined) page.title_pt = title_pt;
    if (content_pt !== undefined) page.content_pt = content_pt;
    if (title_it !== undefined) page.title_it = title_it;
    if (content_it !== undefined) page.content_it = content_it;
    if (title_pl !== undefined) page.title_pl = title_pl;
    if (content_pl !== undefined) page.content_pl = content_pl;
    if (title_tr !== undefined) page.title_tr = title_tr;
    if (content_tr !== undefined) page.content_tr = content_tr;
    if (adminUser) page.lastEditedBy = adminUser._id;

    await page.save();

    // Log the action
    if (adminUser) {
      await createLog(adminUser._id, 'update_legal_page', null, { slug });
    }

    res.json({ success: true, page });
  } catch (error) {
    console.error('[/api/admin/legal-pages/:slug] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to update legal page' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
// COOKIE CONSENT & STORAGE MANAGEMENT
// ═══════════════════════════════════════════════════════════════════════════
const CookieItem = require('../models/CookieItem');

// GET /api/admin/cookies — fetch all cookies for admin management
router.get('/cookies', async (req, res) => {
  try {
    if (req.dbUser.role === 'support_agent' && req.user.email !== process.env.PRIMARY_ADMIN_EMAIL) {
      return res.status(403).json({ success: false, error: 'Forbidden' });
    }
    const cookies = await CookieItem.getOrSeedAll();
    res.json({ success: true, cookies });
  } catch (error) {
    console.error('[/api/admin/cookies] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch cookies' });
  }
});

// POST /api/admin/cookies — create a new cookie
router.post('/cookies', async (req, res) => {
  try {
    if (req.dbUser.role === 'support_agent' && req.user.email !== process.env.PRIMARY_ADMIN_EMAIL) {
      return res.status(403).json({ success: false, error: 'Forbidden' });
    }
    const { name, provider, category, duration, description_en, description_de, isActive, order } = req.body;
    if (!name || !provider || !category || !duration) {
      return res.status(400).json({ success: false, error: 'Name, provider, category, and duration are required' });
    }

    const cookie = await CookieItem.create({
      name: name.trim(),
      provider: provider.trim(),
      category,
      duration: duration.trim(),
      description_en: (description_en || '').trim(),
      description_de: (description_de || '').trim(),
      isActive: isActive !== false,
      order: Number(order) || 0,
      isDefault: false,
    });

    if (req.dbUser) {
      await createLog(req.dbUser._id, 'create_cookie_item', null, { name: cookie.name, category: cookie.category });
    }

    res.status(201).json({ success: true, cookie });
  } catch (error) {
    console.error('[/api/admin/cookies POST] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to create cookie' });
  }
});

// PUT /api/admin/cookies/:id — update a cookie
router.put('/cookies/:id', async (req, res) => {
  try {
    if (req.dbUser.role === 'support_agent' && req.user.email !== process.env.PRIMARY_ADMIN_EMAIL) {
      return res.status(403).json({ success: false, error: 'Forbidden' });
    }
    const { id } = req.params;
    const { name, provider, category, duration, description_en, description_de, isActive, order } = req.body;

    const cookie = await CookieItem.findById(id);
    if (!cookie) {
      return res.status(404).json({ success: false, error: 'Cookie not found' });
    }

    if (name !== undefined) cookie.name = name.trim();
    if (provider !== undefined) cookie.provider = provider.trim();
    if (category !== undefined) cookie.category = category;
    if (duration !== undefined) cookie.duration = duration.trim();
    if (description_en !== undefined) cookie.description_en = description_en.trim();
    if (description_de !== undefined) cookie.description_de = description_de.trim();
    if (isActive !== undefined) cookie.isActive = Boolean(isActive);
    if (order !== undefined) cookie.order = Number(order);

    await cookie.save();

    if (req.dbUser) {
      await createLog(req.dbUser._id, 'update_cookie_item', null, { id, name: cookie.name });
    }

    res.json({ success: true, cookie });
  } catch (error) {
    console.error('[/api/admin/cookies/:id PUT] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to update cookie' });
  }
});

// DELETE /api/admin/cookies/:id — delete a cookie
router.delete('/cookies/:id', async (req, res) => {
  try {
    if (req.dbUser.role === 'support_agent' && req.user.email !== process.env.PRIMARY_ADMIN_EMAIL) {
      return res.status(403).json({ success: false, error: 'Forbidden' });
    }
    const { id } = req.params;
    const cookie = await CookieItem.findById(id);
    if (!cookie) {
      return res.status(404).json({ success: false, error: 'Cookie not found' });
    }

    await CookieItem.findByIdAndDelete(id);

    if (req.dbUser) {
      await createLog(req.dbUser._id, 'delete_cookie_item', null, { id, name: cookie.name });
    }

    res.json({ success: true, message: 'Cookie deleted successfully' });
  } catch (error) {
    console.error('[/api/admin/cookies/:id DELETE] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to delete cookie' });
  }
});

router._phase8AdminHelpers = {
  getPagination,
  normalizeResponseConfig,
  parseWriteOnlySecret,
  serializeProviderConfig,
  serializeClickLogAdmin,
  serializeConversionAdmin,
  sanitizeDirectOfferAdmin,
  buildDirectOfferPostbackUrl,
  serializePostbackLog,
  applyWriteOnlyProviderSecret,
  boundAdminPayload,
  cleanString,
  parseAdminManualReason,
  validateProviderSettings,
  validateParameterMappings,
  validateSecurityConfig,
  validateStatusMappings,
};

// ── GET /api/admin/faqs ──────────────────────────────────────────────────
router.get('/faqs', verifyToken, requireAdmin, async (req, res) => {
  try {
    const faqs = await Faq.find().sort({ order: 1, createdAt: -1 });
    res.json({ success: true, faqs });
  } catch (err) {
    console.error('[/api/admin/faqs GET] Error:', err);
    res.status(500).json({ success: false, error: 'Failed to fetch FAQs' });
  }
});

// ── POST /api/admin/faqs ─────────────────────────────────────────────────
router.post('/faqs', verifyToken, requireAdmin, async (req, res) => {
  try {
    const {
      question, answer,
      questionDe, answerDe,
      questionUr, answerUr,
      questionFr, answerFr,
      questionEs, answerEs,
      questionRu, answerRu,
      questionPt, answerPt,
      questionIt, answerIt,
      questionPl, answerPl,
      questionTr, answerTr,
      order, isActive
    } = req.body;

    if (!question || !question.trim()) {
      return res.status(400).json({ success: false, error: 'Question is required' });
    }
    if (!answer || !answer.trim()) {
      return res.status(400).json({ success: false, error: 'Answer is required' });
    }

    const newFaq = new Faq({
      question: question.trim(),
      answer: answer.trim(),
      questionDe: questionDe ? questionDe.trim() : '',
      answerDe: answerDe ? answerDe.trim() : '',
      questionUr: questionUr ? questionUr.trim() : '',
      answerUr: answerUr ? answerUr.trim() : '',
      questionFr: questionFr ? questionFr.trim() : '',
      answerFr: answerFr ? answerFr.trim() : '',
      questionEs: questionEs ? questionEs.trim() : '',
      answerEs: answerEs ? answerEs.trim() : '',
      questionRu: questionRu ? questionRu.trim() : '',
      answerRu: answerRu ? answerRu.trim() : '',
      questionPt: questionPt ? questionPt.trim() : '',
      answerPt: answerPt ? answerPt.trim() : '',
      questionIt: questionIt ? questionIt.trim() : '',
      answerIt: answerIt ? answerIt.trim() : '',
      questionPl: questionPl ? questionPl.trim() : '',
      answerPl: answerPl ? answerPl.trim() : '',
      questionTr: questionTr ? questionTr.trim() : '',
      answerTr: answerTr ? answerTr.trim() : '',
      order: typeof order === 'number' ? order : 0,
      isActive: isActive !== undefined ? Boolean(isActive) : true,
    });

    await newFaq.save();
    res.json({ success: true, faq: newFaq, message: 'FAQ added successfully' });
  } catch (err) {
    console.error('[/api/admin/faqs POST] Error:', err);
    res.status(500).json({ success: false, error: 'Failed to create FAQ' });
  }
});

// ── PUT /api/admin/faqs/:id ──────────────────────────────────────────────
router.put('/faqs/:id', verifyToken, requireAdmin, async (req, res) => {
  try {
    const {
      question, answer,
      questionDe, answerDe,
      questionUr, answerUr,
      questionFr, answerFr,
      questionEs, answerEs,
      questionRu, answerRu,
      questionPt, answerPt,
      questionIt, answerIt,
      questionPl, answerPl,
      questionTr, answerTr,
      order, isActive
    } = req.body;

    const faq = await Faq.findById(req.params.id);
    if (!faq) {
      return res.status(404).json({ success: false, error: 'FAQ not found' });
    }

    if (question !== undefined) faq.question = question.trim();
    if (answer !== undefined) faq.answer = answer.trim();

    if (questionDe !== undefined) faq.questionDe = questionDe.trim();
    if (answerDe !== undefined) faq.answerDe = answerDe.trim();
    if (questionUr !== undefined) faq.questionUr = questionUr.trim();
    if (answerUr !== undefined) faq.answerUr = answerUr.trim();
    if (questionFr !== undefined) faq.questionFr = questionFr.trim();
    if (answerFr !== undefined) faq.answerFr = answerFr.trim();
    if (questionEs !== undefined) faq.questionEs = questionEs.trim();
    if (answerEs !== undefined) faq.answerEs = answerEs.trim();
    if (questionRu !== undefined) faq.questionRu = questionRu.trim();
    if (answerRu !== undefined) faq.answerRu = answerRu.trim();
    if (questionPt !== undefined) faq.questionPt = questionPt.trim();
    if (answerPt !== undefined) faq.answerPt = answerPt.trim();
    if (questionIt !== undefined) faq.questionIt = questionIt.trim();
    if (answerIt !== undefined) faq.answerIt = answerIt.trim();
    if (questionPl !== undefined) faq.questionPl = questionPl.trim();
    if (answerPl !== undefined) faq.answerPl = answerPl.trim();
    if (questionTr !== undefined) faq.questionTr = questionTr.trim();
    if (answerTr !== undefined) faq.answerTr = answerTr.trim();

    if (order !== undefined) faq.order = Number(order);
    if (isActive !== undefined) faq.isActive = Boolean(isActive);

    await faq.save();
    res.json({ success: true, faq, message: 'FAQ updated successfully' });
  } catch (err) {
    console.error('[/api/admin/faqs/:id PUT] Error:', err);
    res.status(500).json({ success: false, error: 'Failed to update FAQ' });
  }
});

// ── DELETE /api/admin/faqs/:id ───────────────────────────────────────────
router.delete('/faqs/:id', verifyToken, requireAdmin, async (req, res) => {
  try {
    const faq = await Faq.findByIdAndDelete(req.params.id);
    if (!faq) {
      return res.status(404).json({ success: false, error: 'FAQ not found' });
    }
    res.json({ success: true, message: 'FAQ deleted successfully' });
  } catch (err) {
    console.error('[/api/admin/faqs/:id DELETE] Error:', err);
    res.status(500).json({ success: false, error: 'Failed to delete FAQ' });
  }
});

// ── GET /api/admin/support-email (the admin page "Support Email"; restored from d941725) ──
router.get('/support-email', async (req, res) => {
  try {
    const settings = await Settings.getSingleton();
    res.json({ success: true, supportEmail: settings.supportEmail || 'support@taskmint.me' });
  } catch (err) {
    console.error('[/api/admin/support-email GET] Error:', err);
    res.status(500).json({ success: false, error: 'Failed to fetch support email' });
  }
});

// ── PUT /api/admin/support-email ──
router.put('/support-email', async (req, res) => {
  try {
    const { supportEmail } = req.body;
    if (!supportEmail || typeof supportEmail !== 'string') {
      return res.status(400).json({ success: false, error: 'Support email is required' });
    }
    const cleanEmail = supportEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ success: false, error: 'Please enter a valid email address' });
    }
    const settings = await Settings.getSingleton();
    const oldEmail = settings.supportEmail;
    settings.supportEmail = cleanEmail;
    await settings.save();
    if (req.dbUser) {
      await createLog(req.dbUser._id, 'update_support_email', null, { oldEmail, newEmail: cleanEmail });
    }
    res.json({ success: true, supportEmail: cleanEmail, message: 'Support email updated successfully' });
  } catch (err) {
    console.error('[/api/admin/support-email PUT] Error:', err);
    res.status(500).json({ success: false, error: 'Failed to update support email' });
  }
});

module.exports = router;
