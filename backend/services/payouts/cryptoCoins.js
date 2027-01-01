// Crypto payouts, user side (Phase 2): which coins exist, what the admin switched on, and the money rules of a request.
// Nothing here sends anything to NOWPayments except the optional address check; the payout itself is Phase 3.
// Country, limits and fee are always worked out here, never taken from the browser.
const mongoose = require('mongoose');
const Transaction = require('../../models/Transaction');
const User = require('../../models/User');
const { WithdrawalError } = require('./withdrawal');
const { createNowPaymentsClient, isConfigured, NowPaymentsError } = require('./nowpaymentsClient');
const { sendCryptoPayout } = require('./cryptoPayout');
const { isEstablishedUser } = require('./newUserRule');

const DAY_MS = 24 * 60 * 60 * 1000;

const MAX_ENABLED_COINS = 8; // Harun 28 Dec: up to 8 coins at once (the first scope said 4).
const DEFAULT_MIN_USD = 1;
const DEFAULT_FEE_PERCENT = 5;

// Coins without a memo / tag only. `id` is the NOWPayments currency code.
const COIN_CATALOG = Object.freeze([
  { id: 'ltc', symbol: 'LTC', label: 'Litecoin', network: 'Litecoin', address: /^(ltc1[a-z0-9]{20,90}|[LM3][a-km-zA-HJ-NP-Z1-9]{25,34})$/ },
  { id: 'btc', symbol: 'BTC', label: 'Bitcoin', network: 'Bitcoin', address: /^(bc1[a-z0-9]{20,90}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/ },
  { id: 'eth', symbol: 'ETH', label: 'Ethereum', network: 'Ethereum', address: /^0x[a-fA-F0-9]{40}$/ },
  { id: 'usdttrc20', symbol: 'USDT', label: 'USDT (TRC20)', network: 'Tron (TRC20)', address: /^T[1-9A-HJ-NP-Za-km-z]{33}$/ },
  { id: 'doge', symbol: 'DOGE', label: 'Dogecoin', network: 'Dogecoin', address: /^D[5-9A-HJ-NP-U][1-9A-HJ-NP-Za-km-z]{32}$/ },
  { id: 'trx', symbol: 'TRX', label: 'TRON', network: 'Tron', address: /^T[1-9A-HJ-NP-Za-km-z]{33}$/ },
  // Solana without memo / tag (not needed for Solana). NOWPayments checks the address again when it is configured.
  { id: 'sol', symbol: 'SOL', label: 'Solana', network: 'Solana', address: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/ },
  // USDC on Solana (the 8th coin Harun named). Same address format as Solana; no memo / tag.
  { id: 'usdcsol', symbol: 'USDC', label: 'USDC (Solana)', network: 'Solana', address: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/ },
]);

const coinById = (id) => COIN_CATALOG.find((c) => c.id === String(id || '').toLowerCase()) || null;

const number = (value, fallback, { min = 0, max = Infinity } = {}) => {
  const n = Number(value);
  return value !== '' && value !== null && value !== undefined && Number.isFinite(n) && n >= min && n <= max ? n : fallback;
};

// What the admin saved, cleaned up. `coins` lists every known coin (the admin card shows all of them);
// `enabledCoins` is what users may use: switched on, in catalog order, never more than MAX_ENABLED_COINS.
function cryptoConfig(settings) {
  const raw = settings?.cryptoPayouts || {};
  const saved = Array.isArray(raw.coins) ? raw.coins : [];
  const hasSaved = saved.length > 0;
  const coins = COIN_CATALOG.map((coin) => {
    const own = saved.find((c) => String(c?.id).toLowerCase() === coin.id);
    return {
      id: coin.id,
      symbol: coin.symbol,
      label: coin.label,
      network: coin.network,
      // Nothing saved yet: Litecoin only, like today.
      enabled: own ? own.enabled === true : (!hasSaved && coin.id === 'ltc'),
      minUSD: number(own?.minUSD, DEFAULT_MIN_USD, { min: 0.01, max: 100000 }),
      feePercent: number(own?.feePercent, DEFAULT_FEE_PERCENT, { min: 0, max: 50 }),
    };
  });
  return {
    enabled: raw.enabled === true,
    coins,
    enabledCoins: coins.filter((c) => c.enabled).slice(0, MAX_ENABLED_COINS),
    autoLimitUSD: number(raw.autoLimitUSD, 5, { min: 0, max: 1000 }),
    autoDailyUSD: number(raw.autoDailyUSD, 10, { min: 0, max: 10000 }),
  };
}

// What a logged-in user may see: no limits of the automatic payout, no secrets.
function cryptoOptions(settings) {
  const config = cryptoConfig(settings);
  if (!config.enabled) return { enabled: false };
  return {
    enabled: true,
    coinsPerUSD: settings.coinsPerUSD,
    coins: config.enabledCoins.map(({ id, symbol, label, network, minUSD, feePercent }) => ({ id, symbol, label, network, minUSD, feePercent })),
  };
}

// Local format check. NOWPayments checks it again when it is configured.
function checkAddress(coinId, address) {
  const coin = coinById(coinId);
  const text = typeof address === 'string' ? address.trim() : '';
  return Boolean(coin) && text.length > 0 && text.length <= 128 && coin.address.test(text);
}

// Same maths as the old Litecoin withdrawal: the minimum counts on the requested amount, the fee is taken out of it.
function quoteCrypto(coin, coins, { coinsPerUSD }) {
  const total = Number(coins);
  if (!Number.isInteger(total) || total <= 0) throw new WithdrawalError('Amount must be a positive whole number');
  if (!(coinsPerUSD > 0)) throw new WithdrawalError('This payout option is not available');
  const minimumCoins = Math.ceil(coin.minUSD * coinsPerUSD);
  if (total < minimumCoins) {
    throw new WithdrawalError(`Minimum withdrawal for ${coin.label} is ${minimumCoins.toLocaleString('en-US')} Coins ($${coin.minUSD} USD)`);
  }
  const fee = Math.ceil((total * coin.feePercent) / 100);
  const net = total - fee;
  if (!(net > 0)) throw new WithdrawalError('Amount is too small after the fee');
  return { total, net, fee, usd: net / coinsPerUSD };
}

async function createCryptoWithdrawal({ req, settings, user, body }, deps = {}) {
  const Tx = deps.Transaction || Transaction;
  const Users = deps.User || User;
  const config = cryptoConfig(settings);
  if (!config.enabled) throw new WithdrawalError('This payout option is not available');
  const coin = config.enabledCoins.find((c) => c.id === String(body.coin || '').toLowerCase());
  if (!coin) throw new WithdrawalError('This coin is not available');

  const address = String(body.payoutDestination || '').trim();
  if (!checkAddress(coin.id, address)) throw new WithdrawalError(`Please enter a valid ${coin.label} address`);

  const coinsPerUSD = settings.coinsPerUSD;
  const q = quoteCrypto(coin, body.amount, { coinsPerUSD });
  if (user.walletBalance < q.total) {
    throw new WithdrawalError(`Insufficient balance. You need ${q.total.toLocaleString('en-US')} Coins`);
  }

  // The provider checks the address too, before any coin leaves the wallet. A wrong address cannot be taken back.
  // Not configured (no .env values): the local check above is all there is. Unreachable: refuse, never guess.
  const env = deps.env || process.env;
  const client = deps.client || (isConfigured(env) ? createNowPaymentsClient({ env }) : null);

  // Automatic only when NOWPayments is set up, for users nothing is flagged on, and for small amounts (limit 0 = never).
  const clean = (user.fraudStatus || 'clean') === 'clean' && req?.fraud?.flagged !== true;
  let auto = Boolean(client) && clean && config.autoLimitUSD > 0 && q.usd <= config.autoLimitUSD;
  // New users: the first payouts always wait for an admin (see newUserRule.js).
  if (auto && !(await isEstablishedUser(user._id, settings, { Transaction: Tx }))) auto = false;
  if (client) {
    let valid;
    try {
      valid = await client.validateAddress({ address, currency: coin.id });
    } catch (err) {
      if (err instanceof NowPaymentsError) throw new WithdrawalError('The address check is not available right now. Please try again in a moment.', 503);
      throw err;
    }
    if (!valid) throw new WithdrawalError(`Please enter a valid ${coin.label} address`);
  }

  // One database transaction: the coins leave the wallet and the request is written together, or neither.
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
        description: `Withdrawal via ${coin.label} — ${address}`,
        status: 'pending',
        // Litecoin stays in its old family so old rows, export and admin stay one list.
        method: coin.id === 'ltc' ? 'litecoin' : 'crypto',
        payoutDestination: address,
        metadata: {
          feePercent: coin.feePercent,
          coinsPerUSD,
          crypto: { coin: coin.id, symbol: coin.symbol, label: coin.label, network: coin.network, address, usd: q.usd, auto },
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
      'metadata.crypto.auto': true,
      status: { $ne: 'rejected' },
      createdAt: { $gte: new Date(Date.now() - DAY_MS) },
      _id: { $lte: transaction._id },
    }).select('metadata').lean();
    const sum = today.reduce((total, t) => total + (t.metadata?.crypto?.usd || 0), 0);
    if (sum > config.autoDailyUSD + 1e-9) {
      auto = false;
      dailyCapReached = true;
      await Tx.updateOne({ _id: transaction._id }, { $set: { 'metadata.crypto.auto': false } });
    }
  }

  // Anything that goes wrong here leaves the request pending for the admin; the coins are already taken, so it is never lost.
  let sent = null;
  if (auto) {
    try {
      sent = await (deps.sendCryptoPayout || sendCryptoPayout)(transaction._id, { client, env, approvedBy: 'automatic' });
      if (sent?.state !== 'sent') console.error('[crypto payout] not finished, left for the admin:', sent?.state, sent?.tx?.metadata?.cryptoPayout?.error);
    } catch (err) {
      console.error('[crypto payout] automatic send failed, left for the admin:', err.message);
    }
  }
  return { transaction, user: updatedUser, quote: q, completed: sent?.completed === true, dailyCapReached };
}

module.exports = {
  COIN_CATALOG, MAX_ENABLED_COINS, coinById, cryptoConfig, cryptoOptions, checkAddress, quoteCrypto, createCryptoWithdrawal,
};
