// Thin Tremendous API client. Key and URL come from .env only; the key is never logged.
const TIMEOUT_MS = 20000;
const SANDBOX_HOST = 'testflight.tremendous.com';

// A Tremendous campaign id (4-20 capital letters / digits) or '' when the text is not one.
function normalizeCampaignId(value) {
  const id = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return /^[A-Z0-9]{4,20}$/.test(id) ? id : '';
}

// status === null means no usable answer came back (timeout, network), so the order may exist.
class TremendousError extends Error {
  constructor(message, status = null) {
    super(message);
    this.name = 'TremendousError';
    this.status = status;
  }
}

function createTremendousClient({ env = process.env, fetchImpl = globalThis.fetch, timeoutMs = TIMEOUT_MS } = {}) {
  const apiKey = env.TREMENDOUS_API_KEY;
  const baseUrl = String(env.TREMENDOUS_BASE_URL || '').replace(/\/+$/, '');
  if (!apiKey || !baseUrl) throw new TremendousError('Tremendous is not configured (TREMENDOUS_API_KEY, TREMENDOUS_BASE_URL)');

  // Real money only with an explicit switch in .env.
  let host = '';
  try { host = new URL(baseUrl).hostname; } catch { throw new TremendousError('TREMENDOUS_BASE_URL is not a valid URL'); }
  const sandbox = host === SANDBOX_HOST;
  if (!sandbox && env.TREMENDOUS_ALLOW_LIVE !== 'true') {
    throw new TremendousError('Live Tremendous is blocked: set TREMENDOUS_ALLOW_LIVE=true on the live server only');
  }
  const fundingSourceId = env.TREMENDOUS_FUNDING_SOURCE_ID || 'BALANCE';

  async function request(method, path, body) {
    let response;
    let data;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
          ...(body && { 'Content-Type': 'application/json' }),
        },
        ...(body && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      data = await response.json().catch(() => null);
    } catch (err) {
      throw new TremendousError(`No answer from Tremendous (${err.name})`);
    }
    if (!response.ok) {
      throw new TremendousError(data?.errors?.message || `Tremendous answered ${response.status}`, response.status);
    }
    if (!data) throw new TremendousError('Unreadable answer from Tremendous');
    return { status: response.status, data };
  }

  return {
    sandbox,
    // externalId makes the order idempotent: the same id never creates a second order.
    async createOrder({ externalId, amountUSD, value, currency = 'USD', productId, recipient, delivery = 'EMAIL', campaignId }) {
      // The campaign only carries the look and text of the e-mail; our product and amount stay as chosen.
      const campaign = normalizeCampaignId(campaignId);
      const { status, data } = await request('POST', '/orders', {
        external_id: String(externalId),
        payment: { funding_source_id: fundingSourceId },
        reward: {
          products: [productId],
          value: { denomination: value ?? amountUSD, currency_code: currency },
          recipient: { name: recipient.name, email: recipient.email },
          delivery: { method: delivery },
          ...(campaign && { campaign_id: campaign }),
        },
      });
      return { httpStatus: status, order: data.order };
    },
    async listProducts() {
      const { data } = await request('GET', '/products');
      return data.products || [];
    },
    // Units of each currency per 1 USD.
    async getForex() {
      const { data } = await request('GET', '/forex?base=USD');
      return data.forex || {};
    },
    // Returns null when Tremendous has no order with this id.
    async getOrder(externalId) {
      try {
        const { data } = await request('GET', `/orders/${encodeURIComponent(externalId)}`);
        return data.order;
      } catch (err) {
        if (err.status === 404) return null;
        throw err;
      }
    },
  };
}

module.exports = { createTremendousClient, TremendousError, normalizeCampaignId };
