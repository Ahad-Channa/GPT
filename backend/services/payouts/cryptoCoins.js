// Crypto payouts, user side (Phase 2): which coins exist, what the admin switched on, and the money rules of a request.
// Nothing here sends anything to NOWPayments except the optional address check; the payout itself is Phase 3.
// Country, limits and fee are always worked out here, never taken from the browser.
const mongoose = require('mongoose');
const Transaction = require('../../models/Transaction');
const User = require('../../models/User');
const { WithdrawalError } = require('./withdrawal');
const { createNowPaymentsClient, isConfigured, NowPaymentsError } = require('./nowpaymentsClient');

const MAX_ENABLED_COINS = 4; // agreed scope: at most 4 coins. More is an extension, not a setting.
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
]);

const coinById = (id) => COIN_CATALOG.find((c) => c.id === String(id || '').toLowerCase()) || null;

const number = (value, fallback, { min = 0, max = Infinity } = {}) => {
  const n = Number(value);
  return value !== '' && value !== null && value !== undefined && Number.isFinite(n) && n >= min && n <= max ? n : fallback;
};

// What the admin saved, cleaned up. `coins` lists every known coin (the admin card shows all of them);
// `enabledCoins` is what users may use: switched on, in catalog order, never more than 4.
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

async function createCryptoWithdrawal({ settings, user, body }, deps = {}) {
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
          crypto: { coin: coin.id, symbol: coin.symbol, label: coin.label, network: coin.network, address },
        },
      }], { session }));
      transaction = created;
    });
  } finally {
    await session.endSession();
  }
  return { transaction, user: updatedUser, quote: q };
}

module.exports = {
  COIN_CATALOG, MAX_ENABLED_COINS, coinById, cryptoConfig, cryptoOptions, checkAddress, quoteCrypto, createCryptoWithdrawal,
};
