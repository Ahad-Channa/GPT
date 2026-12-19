// Which Tremendous payout options a user sees: by the country of their IP, with the limits Tremendous gives.
const { createTremendousClient } = require('./tremendousClient');

const COUNTRY_CURRENCY = {
  US: 'USD', DE: 'EUR', GB: 'GBP', FR: 'EUR', IT: 'EUR', CA: 'CAD',
  AU: 'AUD', ES: 'EUR', NL: 'EUR', PL: 'PLN', BE: 'EUR', TR: 'TRY',
};
for (const code of ['AT', 'IE', 'PT', 'FI', 'GR', 'SK', 'SI', 'LT', 'LV', 'EE', 'LU', 'CY', 'MT', 'HR']) COUNTRY_CURRENCY[code] = 'EUR';
COUNTRY_CURRENCY.CH = 'CHF';
const KIND_BY_CATEGORY = {
  paypal: 'paypal', ach: 'bank', international_bank: 'bank', visa_card: 'visa', merchant_card: 'giftcard',
};
const KIND_ORDER = ['paypal', 'bank', 'visa', 'giftcard'];
const DEFAULT_BRANDS = ['Amazon', 'Netflix', 'Google Play', 'Steam', 'PlayStation', 'Xbox', 'Spotify', 'Apple'];
const CACHE_MS = 60 * 60 * 1000;

let cache = null;

// Products and exchange rates (units of a currency per 1 USD), fetched at most once an hour.
async function loadCatalog({ client, now = Date.now() } = {}) {
  if (!client && cache && now - cache.at < CACHE_MS) return cache;
  const tremendous = client || createTremendousClient();
  try {
    const [products, forex] = await Promise.all([tremendous.listProducts(), tremendous.getForex()]);
    const loaded = { at: now, products, rates: { ...forex, USD: 1 }, sandbox: tremendous.sandbox };
    if (!client) cache = loaded;
    return loaded;
  } catch (err) {
    if (!client && cache) return cache; // keep the last good list if Tremendous is briefly away
    throw err;
  }
}

function limitsFor(product, country, rates, { convertible }) {
  const skus = (product.skus || []).filter((s) => rates[s.currency_code] > 0 && Number(s.max) > 0);
  // Tremendous may state the limits of a product in one currency and pay it in others (PayPal: limits in AUD).
  // Then the user still gets their own currency, with the range converted.
  // Countries without a currency above get dollars. Gift cards belong to one store and keep its currency.
  const local = COUNTRY_CURRENCY[country] || 'USD';
  const base = skus.find((s) => s.currency_code === 'USD') || skus[0];
  if (convertible && base && rates[local] > 0 && (product.currency_codes || []).includes(local)
      && !skus.some((s) => s.currency_code === local) && Number(base.min) < Number(base.max)) {
    const convert = (amount) => (Number(amount) / rates[base.currency_code]) * rates[local];
    return {
      currency: local,
      range: { min: Math.ceil(convert(base.min) * 100) / 100, max: Math.floor(convert(base.max) * 100) / 100 },
    };
  }
  const currency = [local, 'USD', skus[0]?.currency_code]
    .find((code) => skus.some((s) => s.currency_code === code));
  if (!currency) return null;
  const own = skus.filter((s) => s.currency_code === currency);
  if (own.every((s) => Number(s.min) === Number(s.max))) {
    return { currency, fixed: [...new Set(own.map((s) => Number(s.min)))].sort((a, b) => a - b) };
  }
  return {
    currency,
    range: { min: Math.min(...own.map((s) => Number(s.min))), max: Math.max(...own.map((s) => Number(s.max))) },
  };
}

const imageOf = (product) =>
  (product.images || []).find((i) => i.type === 'logo')?.src || (product.images || [])[0]?.src || null;

function optionsFor(catalog, country, { brands = DEFAULT_BRANDS } = {}) {
  if (!country) return [];
  const wanted = brands.map((b) => String(b).trim().toLowerCase()).filter(Boolean);
  const brandIndex = (name) => wanted.findIndex((b) => name.toLowerCase().includes(b));

  return catalog.products
    .map((product) => {
      const kind = KIND_BY_CATEGORY[product.category];
      if (!kind || !(product.countries || []).some((c) => c.abbr === country)) return null;
      if (kind === 'giftcard' && brandIndex(product.name) === -1) return null;
      const limits = limitsFor(product, country, catalog.rates, { convertible: kind !== 'giftcard' });
      if (!limits) return null;
      return { id: product.id, kind, name: product.name, image: imageOf(product), country, ...limits };
    })
    .filter(Boolean)
    .sort((a, b) =>
      KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)
      || brandIndex(a.name) - brandIndex(b.name)
      || a.name.localeCompare(b.name));
}

// The countries Harun named first; only used by the check script and for testing from elsewhere.
const PAYOUT_COUNTRIES = ['US', 'DE', 'GB', 'FR', 'IT', 'CA', 'AU', 'ES', 'NL', 'PL', 'BE', 'TR'];

module.exports = { loadCatalog, optionsFor, PAYOUT_COUNTRIES, COUNTRY_CURRENCY, DEFAULT_BRANDS };
