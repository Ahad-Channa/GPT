// Thin NOWPayments payout client (Phase 1: the connection only, nothing calls it yet).
// Login, API key and 2FA secret come from the server .env only and are never logged or put into an error text.
// Endpoints checked against the official collection https://documenter.getpostman.com/view/7907941/2s93JusNJt
const crypto = require('node:crypto');

const DEFAULT_BASE_URL = 'https://api.nowpayments.io/v1';
const TIMEOUT_MS = 20000;
const TOKEN_TTL_MS = 4 * 60 * 1000; // the JWT lives 5 minutes
const REQUIRED_ENV = ['NOWPAYMENTS_API_KEY', 'NOWPAYMENTS_EMAIL', 'NOWPAYMENTS_PASSWORD', 'NOWPAYMENTS_2FA_SECRET'];

// status === null means no usable answer came back (timeout, network): the request may still have worked.
class NowPaymentsError extends Error {
  constructor(message, status = null, code = null) {
    super(message);
    this.name = 'NowPaymentsError';
    this.status = status;
    this.code = code;
  }
}

// Crypto payouts only run when all four values exist; otherwise the admin keeps paying by hand.
function isConfigured(env = process.env) {
  return REQUIRED_ENV.every((key) => typeof env[key] === 'string' && env[key].trim() !== '');
}

// ---- 2FA code (RFC 6238, HMAC-SHA1) ----
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(text) {
  const clean = String(text).toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of clean) {
    const index = BASE32.indexOf(ch);
    if (index < 0) throw new NowPaymentsError('The 2FA secret is not valid base32');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  if (!bytes.length) throw new NowPaymentsError('The 2FA secret is empty');
  return Buffer.from(bytes);
}

// The one-time code Google Authenticator would show for this secret at this time.
function totp(secret, { now = Date.now(), digits = 6, period = 30 } = {}) {
  const counter = Math.floor(now / 1000 / period);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', base32Decode(secret)).update(message).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary = ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3];
  return String(binary % 10 ** digits).padStart(digits, '0');
}

// ---- payout status ----
// NOWPayments: only FINISHED and REJECTED are final. FAILED may still be processed later,
// so after FAILED (or anything unknown) the caller must NEVER create a second payout.
function describeStatus(status) {
  const name = String(status || '').toUpperCase();
  switch (name) {
    case 'FINISHED': return { status: name, state: 'paid', final: true, safeToResend: false };
    case 'REJECTED': return { status: name, state: 'refused', final: true, safeToResend: true };
    case 'CREATING':
    case 'WAITING':
    case 'PROCESSING':
    case 'SENDING': return { status: name, state: 'in_progress', final: false, safeToResend: false };
    case 'FAILED': return { status: name, state: 'failed', final: false, safeToResend: false };
    default: return { status: name, state: 'unknown', final: false, safeToResend: false };
  }
}

// Custody conversion (POST /v1/conversion): WAITING and PROCESSING are not final, FINISHED and REJECTED are.
function describeConversion(status) {
  const name = String(status || '').toUpperCase();
  switch (name) {
    case 'FINISHED': return { status: name, state: 'finished' };
    case 'REJECTED': return { status: name, state: 'rejected' };
    case 'WAITING':
    case 'PROCESSING': return { status: name, state: 'in_progress' };
    default: return { status: name, state: 'unknown' };
  }
}

function createNowPaymentsClient({ env = process.env, fetchImpl = globalThis.fetch, timeoutMs = TIMEOUT_MS, now = () => Date.now() } = {}) {
  if (!isConfigured(env)) {
    throw new NowPaymentsError('NOWPayments is not configured (NOWPAYMENTS_API_KEY, NOWPAYMENTS_EMAIL, NOWPAYMENTS_PASSWORD, NOWPAYMENTS_2FA_SECRET)');
  }
  const apiKey = env.NOWPAYMENTS_API_KEY.trim();
  const email = env.NOWPAYMENTS_EMAIL.trim();
  const password = env.NOWPAYMENTS_PASSWORD;
  const twoFactorSecret = env.NOWPAYMENTS_2FA_SECRET;
  const baseUrl = String(env.NOWPAYMENTS_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
  try { new URL(baseUrl); } catch { throw new NowPaymentsError('NOWPAYMENTS_BASE_URL is not a valid URL'); }

  let token = null;
  let tokenAt = 0;

  // One HTTP call. Answers may be JSON or plain text ("OK").
  async function request(method, path, { body, jwt } = {}) {
    let response;
    let text;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers: {
          'x-api-key': apiKey,
          Accept: 'application/json',
          ...(jwt && { Authorization: `Bearer ${jwt}` }),
          ...(body && { 'Content-Type': 'application/json' }),
        },
        ...(body && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      text = await response.text();
    } catch (err) {
      throw new NowPaymentsError(`No answer from NOWPayments (${err.name})`);
    }
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!response.ok) {
      throw new NowPaymentsError(data?.message || `NOWPayments answered ${response.status}`, response.status, data?.code || null);
    }
    return { status: response.status, data, text };
  }

  async function login() {
    // The login call itself needs no key, but sending it does no harm and keeps one code path.
    const { data } = await request('POST', '/auth', { body: { email, password } });
    if (!data?.token) throw new NowPaymentsError('NOWPayments login gave no token');
    token = data.token;
    tokenAt = now();
    return token;
  }

  async function getToken() {
    if (token && now() - tokenAt < TOKEN_TTL_MS) return token;
    return login();
  }

  // Calls that need the JWT: one fresh login and one retry when the token was refused.
  async function withJwt(method, path, body) {
    const jwt = await getToken(); // a refused login is final: no retry
    try {
      return await request(method, path, { body, jwt });
    } catch (err) {
      if (err.status !== 401) throw err;
      token = null;
      return request(method, path, { body, jwt: await login() });
    }
  }

  function readWithdrawal(data) {
    const w = Array.isArray(data?.withdrawals) ? data.withdrawals[0] : data;
    if (!w || w.id === undefined || w.id === null) throw new NowPaymentsError('Unreadable payout answer from NOWPayments');
    return w;
  }

  function shape(w, batchId) {
    return {
      payoutId: String(w.id),
      batchId: String(w.batch_withdrawal_id ?? batchId ?? ''),
      ...describeStatus(w.status),
      txid: w.hash || null,
      error: w.error || null,
      fee: w.fee ?? null,
      address: w.address || null,
      currency: w.currency || null,
      amount: w.amount ?? null,
    };
  }

  function shapeConversion(r) {
    if (!r || r.id === undefined || r.id === null) throw new NowPaymentsError('Unreadable conversion answer from NOWPayments');
    const toAmount = r.to_amount === null || r.to_amount === undefined ? null : Number(r.to_amount);
    return {
      conversionId: String(r.id),
      ...describeConversion(r.status),
      from: r.from_currency ? String(r.from_currency).toLowerCase() : null,
      to: r.to_currency ? String(r.to_currency).toLowerCase() : null,
      fromAmount: r.from_amount === null || r.from_amount === undefined ? null : Number(r.from_amount),
      toAmount: Number.isFinite(toAmount) ? toAmount : null,
    };
  }

  return {
    baseUrl,

    // true / false for the address; anything but a clear answer throws (no guessing).
    async validateAddress({ address, currency, extraId = null }) {
      try {
        await request('POST', '/payout/validate-address', { body: { address, currency: String(currency).toLowerCase(), extra_id: extraId } });
        return true;
      } catch (err) {
        if (err.status === 400) return false;
        throw err;
      }
    },

    // Smallest payout NOWPayments accepts for a coin, in that coin.
    async getMinAmount(coin) {
      const { data } = await request('GET', `/payout-withdrawal/min-amount/${encodeURIComponent(String(coin).toLowerCase())}`);
      const value = Number(data?.result);
      if (!(value >= 0)) throw new NowPaymentsError('Unreadable minimum amount from NOWPayments');
      return value;
    },

    // The amount is given in USD (fiat_amount), so we need no coin rate of our own.
    // externalId (our transaction id) makes the payout unique at NOWPayments.
    // After a timeout (error.status === null) the payout may exist: the caller must look it up, never blindly create again.
    async createPayout({ externalId, address, currency, usd, extraId = null, description }) {
      const fiatAmount = Number(usd);
      if (!externalId || !address || !currency || !(fiatAmount > 0)) throw new NowPaymentsError('Payout needs externalId, address, currency and a USD amount');
      const { data } = await withJwt('POST', '/payout', {
        withdrawals: [{
          address,
          currency: String(currency).toLowerCase(),
          fiat_amount: Math.round(fiatAmount * 100) / 100,
          fiat_currency: 'usd',
          unique_external_id: String(externalId),
          ...(extraId && { extra_id: String(extraId) }),
          ...(description && { payout_description: String(description) }),
        }],
      });
      const w = readWithdrawal(data);
      return { ...shape(w, data?.id), batchId: String(data?.id ?? w.batch_withdrawal_id ?? '') };
    },

    // Confirms a created payout with the 2FA code of the account (generated here unless a code is given).
    async verifyPayout(batchId, { code } = {}) {
      if (!batchId) throw new NowPaymentsError('Verify needs the batch id');
      const verification = code || totp(twoFactorSecret, { now: now() });
      await withJwt('POST', `/payout/${encodeURIComponent(batchId)}/verify`, { verification_code: String(verification) });
      return true;
    },

    // Changes custody balance from one coin to another (NOWPayments support: needs the JWT only, no 2FA, fee 0.5 %, usually minutes).
    // `amount` is in the from-coin. A timeout (error.status === null) means the conversion may exist.
    async createConversion({ from, to, amount }) {
      const value = Number(amount);
      if (!from || !to || !(value > 0)) throw new NowPaymentsError('Conversion needs from, to and an amount');
      const { data } = await withJwt('POST', '/conversion', {
        amount: Math.round(value * 100) / 100,
        from_currency: String(from).toLowerCase(),
        to_currency: String(to).toLowerCase(),
      });
      return shapeConversion(data?.result);
    },

    async getConversion(conversionId) {
      if (!conversionId) throw new NowPaymentsError('Status needs the conversion id');
      const { data } = await withJwt('GET', `/conversion/${encodeURIComponent(conversionId)}`);
      return shapeConversion(data?.result);
    },

    // Status of one payout by its payout id (the collection lists only the API key for this call).
    async getPayout(payoutId) {
      if (!payoutId) throw new NowPaymentsError('Status needs the payout id');
      const { data } = await request('GET', `/payout/${encodeURIComponent(payoutId)}`);
      return shape(readWithdrawal(data), data?.id);
    },
  };
}

module.exports = { createNowPaymentsClient, NowPaymentsError, isConfigured, totp, base32Decode, describeStatus, describeConversion, REQUIRED_ENV };
