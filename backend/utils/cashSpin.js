// Cash Spin rules shared by the user routes, the admin settings and the Live Feed.
// Money is stored in coins; 1000 coins = $1.

// The 13 rewards of the design, in coins ($0.01 ... $50).
const SPIN_REWARDS = Object.freeze([10, 20, 50, 100, 200, 500, 750, 1000, 2000, 5000, 10000, 25000, 50000]);

// Chance of each reward in percent, same order. Average about $0.15 per spin.
const DEFAULT_SPIN_WEIGHTS = Object.freeze([32, 24, 17, 12, 7, 4, 1.6, 1.2, 0.7, 0.3, 0.13, 0.05, 0.02]);

const COINS_PER_SPIN = 5000;        // one spin per $5 of offer earnings
const SPIN_EXPIRY_DAYS = 30;
const SPIN_FEED_MIN_COINS = 1000;   // only wins from $1 appear in the Live Feed
// The reel needs about 8 seconds; the Live Feed must not show the win earlier.
const SPIN_FEED_DELAY_MS = 9000;

// Weights have at most two decimals, so they are handled as whole hundredths.
const WEIGHT_SCALE = 100;
const WEIGHT_TOTAL = 100 * WEIGHT_SCALE;

const toUnits = (weight) => Math.round(Number(weight) * WEIGHT_SCALE);

const validateSpinWeights = (weights) => {
  if (!Array.isArray(weights) || weights.length !== SPIN_REWARDS.length) {
    return `Exactly ${SPIN_REWARDS.length} probabilities are required.`;
  }
  for (const weight of weights) {
    const value = typeof weight === 'number' ? weight : Number.NaN;
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      return 'Every probability must be a number between 0 and 100.';
    }
    if (Math.abs(value * WEIGHT_SCALE - toUnits(value)) > 1e-6) {
      return 'Probabilities can have at most two decimal places.';
    }
  }
  const total = weights.reduce((sum, weight) => sum + toUnits(weight), 0);
  if (total !== WEIGHT_TOTAL) {
    return `The probabilities must add up to exactly 100 % (now ${total / WEIGHT_SCALE} %).`;
  }
  return null;
};

const averageSpinCoins = (weights) =>
  SPIN_REWARDS.reduce((sum, coins, i) => sum + coins * toUnits(weights[i]), 0) / WEIGHT_TOTAL;

// `roll` is a whole number from 0 to WEIGHT_TOTAL - 1.
const pickSpinReward = (weights, roll) => {
  let upper = 0;
  for (let i = 0; i < SPIN_REWARDS.length; i += 1) {
    upper += toUnits(weights[i]);
    if (roll < upper) return SPIN_REWARDS[i];
  }
  throw new Error('Spin probabilities do not add up to 100 %.');
};

// Stored settings with safe fallbacks. The spin is off until an admin enables it.
const resolveSpinConfig = (settings) => {
  const stored = settings?.cashSpin || {};
  const weights = Array.from(stored.weights || []);
  return {
    enabled: stored.enabled === true,
    startAt: stored.startAt || null,
    weights: validateSpinWeights(weights) === null ? weights : [...DEFAULT_SPIN_WEIGHTS],
  };
};

module.exports = {
  COINS_PER_SPIN,
  DEFAULT_SPIN_WEIGHTS,
  SPIN_EXPIRY_DAYS,
  SPIN_FEED_DELAY_MS,
  SPIN_FEED_MIN_COINS,
  SPIN_REWARDS,
  WEIGHT_TOTAL,
  averageSpinCoins,
  pickSpinReward,
  resolveSpinConfig,
  validateSpinWeights,
};
