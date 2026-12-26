// What the payout screen shows before sending. Same sums as backend/services/payouts/withdrawal.js (which decides).
const floorCents = (x) => Math.floor(x * 100 + 1e-6) / 100;
const ceilCents = (x) => Math.ceil(x * 100 - 1e-6) / 100;

export function payoutBreakdown(option, { coins, value }, { coinsPerUSD, feePercent, minUSD = 1 }) {
  if (option.fixed) {
    if (!option.fixed.includes(value)) return null;
    const net = Math.ceil(ceilCents(value / option.rate) * coinsPerUSD);
    const total = Math.ceil((net * 100) / (100 - feePercent));
    return { total, fee: total - net, value, ok: net / coinsPerUSD >= minUSD };
  }
  if (!Number.isInteger(coins) || coins <= 0) return null;
  const net = coins - Math.ceil((coins * feePercent) / 100);
  const local = floorCents(floorCents(net / coinsPerUSD) * option.rate);
  const ok = local >= option.range.min && local <= option.range.max && net / coinsPerUSD >= minUSD;
  return { total: coins, fee: coins - net, value: local, ok };
}

// Fewest coins that pass both the provider's minimum and ours.
export function minCoinsFor(option, { coinsPerUSD, feePercent, minUSD = 1 }) {
  const usd = option.fixed
    ? ceilCents(option.fixed[0] / option.rate)
    : Math.max(minUSD, ceilCents(option.range.min / option.rate));
  return Math.ceil((Math.ceil(usd * coinsPerUSD) * 100) / (100 - feePercent));
}

// Crypto coin request. Same sums as backend/services/payouts/cryptoCoins.js (quoteCrypto), which decides.
// The minimum counts on the requested coins; the fee is taken out of them.
export function cryptoBreakdown(coin, coins, { coinsPerUSD }) {
  if (!Number.isInteger(coins) || coins <= 0 || !(coinsPerUSD > 0)) return null;
  const fee = Math.ceil((coins * coin.feePercent) / 100);
  const net = coins - fee;
  return { total: coins, fee, net, usd: net / coinsPerUSD, ok: net > 0 && coins >= minCoinsForCrypto(coin, { coinsPerUSD }) };
}

export function minCoinsForCrypto(coin, { coinsPerUSD }) {
  return Math.ceil(coin.minUSD * coinsPerUSD);
}
