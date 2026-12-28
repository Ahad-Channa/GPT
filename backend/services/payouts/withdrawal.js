// Money rules of a Tremendous withdrawal. Country, limits and fee are always worked out here, never taken from the browser.
const mongoose = require('mongoose');
const geoip = require('geoip-country');
const Transaction = require('../../models/Transaction');
const User = require('../../models/User');
const { getClientIp } = require('../../utils/geo');
const { loadCatalog, optionsFor, PAYOUT_COUNTRIES, DEFAULT_BRANDS } = require('./catalog');
const { sendPayout } = require('./payoutService');
const { isEstablishedUser } = require('./newUserRule');
const { normalizeCampaignId } = require('./tremendousClient');

// Feed / admin label for a gift card. "Amazon.de" already says the country, "Steam TR" ends with it,
// so the country is only added to plain names. (Harun saw "Amazon.de DE" as "de DE" twice.)
function brandLabel(name, country) {
  const n = String(name || '').trim();
  if (!n) return '';
  if (n.includes('.') || (country && n.toUpperCase().endsWith(` ${String(country).toUpperCase()}`))) return n;
  return country ? `${n} ${country}` : n;
}

const DEFAULT_FEES = { paypal: 5, bank: 5, visa: 0, giftcard: 0 };
const LABELS = { paypal: 'PayPal', bank: 'Bank Transfer', visa: 'Visa Card', giftcard: 'Gift Card' };
const MIN_USD = 1;
const DAY_MS = 24 * 60 * 60 * 1000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class WithdrawalError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const floorCents = (x) => Math.floor(x * 100 + 1e-6) / 100;
const ceilCents = (x) => Math.ceil(x * 100 - 1e-6) / 100;

function payoutConfig(settings) {
  const raw = settings.tremendousPayouts || {};
  const number = (value, fallback) => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Number(value) : fallback);
  return {
    enabled: raw.enabled === true,
    autoLimitUSD: number(raw.autoLimitUSD, 5),
    autoDailyUSD: number(raw.autoDailyUSD, 10),
    fees: Object.fromEntries(Object.entries(DEFAULT_FEES).map(([kind, fee]) => [kind, number(raw.fees?.[kind], fee)])),
    brands: raw.brands?.length ? [...raw.brands] : DEFAULT_BRANDS,
    campaignId: normalizeCampaignId(raw.campaignId),
  };
}

// The IP decides the country. Country headers are not used: nginx passes on whatever the browser sends.
function payoutCountry(req, { sandbox, env = process.env, lookup = (ip) => geoip.lookup(ip) } = {}) {
  const ip = getClientIp(req);
  const country = (ip && lookup(ip)?.country) || '';
  // For testing from a country without payouts. Ignored with the real (production) Tremendous account.
  const test = String(env.TREMENDOUS_TEST_COUNTRY || '').toUpperCase();
  if (sandbox && PAYOUT_COUNTRIES.includes(test) && !PAYOUT_COUNTRIES.includes(country)) return test;
  return country;
}

async function payoutOptions(req, settings, deps = {}) {
  const config = payoutConfig(settings);
  if (!config.enabled) return { enabled: false };
  const catalog = await (deps.loadCatalog || loadCatalog)();
  const country = payoutCountry(req, { sandbox: catalog.sandbox, ...deps });
  return {
    enabled: true,
    country,
    coinsPerUSD: settings.coinsPerUSD,
    fees: config.fees,
    minUSD: MIN_USD,
    options: optionsFor(catalog, country, config)
      .map((o) => ({ ...o, rate: catalog.rates[o.currency] })),
    catalog,
    config,
  };
}

// `rate` is units of the option's currency per 1 USD. Returns what is taken from the user and what is ordered.
function quote(option, { coins, value }, { feePercent, coinsPerUSD }) {
  if (!(feePercent >= 0 && feePercent < 100)) throw new WithdrawalError('This payout option is not available');
  let total;
  let net;
  let local;
  if (option.fixed) {
    local = Number(value);
    if (!option.fixed.includes(local)) throw new WithdrawalError('Choose one of the listed amounts');
    net = Math.ceil(ceilCents(local / option.rate) * coinsPerUSD);
    total = Math.ceil((net * 100) / (100 - feePercent));
  } else {
    total = Number(coins);
    if (!Number.isInteger(total) || total <= 0) throw new WithdrawalError('Amount must be a positive whole number');
    net = total - Math.ceil((total * feePercent) / 100);
    local = floorCents(floorCents(net / coinsPerUSD) * option.rate);
    if (local < option.range.min) throw new WithdrawalError(`Minimum is ${option.range.min} ${option.currency} after the fee`);
    if (local > option.range.max) throw new WithdrawalError(`Maximum is ${option.range.max} ${option.currency}`);
  }
  const usd = net / coinsPerUSD;
  if (usd < MIN_USD) throw new WithdrawalError(`Minimum withdrawal is $${MIN_USD} after the fee`);
  return { total, net, fee: total - net, usd, value: local, currency: option.currency };
}

async function createTremendousWithdrawal({ req, settings, user, body }, deps = {}) {
  const Tx = deps.Transaction || Transaction;
  const Users = deps.User || User;
  const email = String(body.payoutDestination || '').trim();
  if (!EMAIL.test(email)) throw new WithdrawalError('Please enter a valid email address');

  const available = await payoutOptions(req, settings, deps);
  if (!available.enabled) throw new WithdrawalError('This payout option is not available');
  const option = available.options.find((o) => o.id === body.productId);
  if (!option) throw new WithdrawalError('This payout option is not available in your country');

  const { config } = available;
  const feePercent = config.fees[option.kind];
  const coinsPerUSD = settings.coinsPerUSD;
  const q = quote(option, { coins: body.amount, value: body.value }, { feePercent, coinsPerUSD });
  if (user.walletBalance < q.total) {
    throw new WithdrawalError(`Insufficient balance. You need ${q.total.toLocaleString('en-US')} Coins`);
  }

  // Automatic only for small amounts from users nothing is flagged on.
  const clean = (user.fraudStatus || 'clean') === 'clean' && req.fraud?.flagged !== true;
  let auto = clean && q.usd <= config.autoLimitUSD;
  // New users: the first payouts always wait for an admin (see newUserRule.js).
  if (auto && !(await isEstablishedUser(user._id, settings, { Transaction: Tx }))) auto = false;

  // One database transaction: the coins leave the wallet and the payout record is written together, or neither.
  // A failure rolls the coins back, so no manual refund is needed (and none may be added: that would pay twice).
  let updatedUser;
  let transaction;
  const session = deps.startSession ? await deps.startSession() : await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      updatedUser = await Users.findOneAndUpdate(
        { _id: user._id, walletBalance: { $gte: q.total } },
        { $inc: { walletBalance: -q.total } },
        { returnDocument: 'after', session }
      );
      if (!updatedUser) throw new WithdrawalError('Balance changed during request. Please try again.', 409);
      const [created] = [].concat(await Tx.create([{
        userId: user._id,
        transactionType: 'withdrawal',
        amount: -q.net,
        fee: q.fee,
        balanceAfter: updatedUser.walletBalance,
        description: `Withdrawal via ${LABELS[option.kind]} — ${email}`,
        status: 'pending',
        method: option.kind,
        payoutDestination: email,
        metadata: {
          feePercent,
          coinsPerUSD,
          ...(option.kind === 'giftcard' && { brand: brandLabel(option.name, option.country) }),
          tremendous: {
            productId: option.id, productName: option.name, country: option.country,
            currency: q.currency, value: q.value, usd: q.usd, auto,
          },
        },
      }], { session }));
      transaction = created;
    });
  } finally {
    await session.endSession();
  }

  // Daily cap, counted after creating: requests sent at the same moment see each other.
  let dailyCapReached = false;
  if (auto && config.autoDailyUSD > 0) {
    const today = await Tx.find({
      userId: user._id,
      transactionType: 'withdrawal',
      'metadata.tremendous.auto': true,
      status: { $ne: 'rejected' },
      createdAt: { $gte: new Date(Date.now() - DAY_MS) },
      _id: { $lte: transaction._id },
    }).select('metadata').lean();
    const sum = today.reduce((total, t) => total + (t.metadata?.tremendous?.usd || 0), 0);
    if (sum > config.autoDailyUSD + 1e-9) {
      auto = false;
      dailyCapReached = true;
      await Tx.updateOne({ _id: transaction._id }, { $set: { 'metadata.tremendous.auto': false } });
    }
  }

  let sent = null;
  if (auto) {
    try {
      sent = await (deps.sendPayout || sendPayout)(transaction._id, { productId: option.id, campaignId: config.campaignId });
      if (sent?.state && sent.state !== 'sent') {
        console.error('[payout] not sent, left for the admin:', sent.tx?.metadata?.payout?.error);
      }
    } catch (err) {
      console.error('[payout] automatic send failed, left for the admin:', err.message);
    }
  }
  return { transaction, user: updatedUser, quote: q, completed: sent?.completed === true, dailyCapReached };
}

module.exports = {
  createTremendousWithdrawal, payoutOptions, payoutConfig, payoutCountry, quote,
  WithdrawalError, DEFAULT_FEES, brandLabel,
};
