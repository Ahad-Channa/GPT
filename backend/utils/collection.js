// Pack opening + card album rules shared by the user routes, the admin settings
// and the Live Feed. Money is stored in coins; 1000 coins = $1.
const catalog = require('../data/collectionCards.json');

const COINS_PER_PACK = 5000;   // one pack per $5 of offer earnings
const CARDS_PER_PACK = 3;
const RARITIES = Object.freeze(['common', 'rare', 'super']);
const PACK_EXPIRY_DAYS = 36500; // packs never expire

// Chance of each rarity for ONE drawn card, in percent. Average about $8,000 of
// earnings until the album is complete.
const DEFAULT_COLLECTION_ODDS = Object.freeze({ common: 78.5, rare: 20, super: 1.5 });
const DEFAULT_PRIZE_COINS = 250000; // $250
const MIN_PRIZE_COINS = 1000;
const MAX_PRIZE_COINS = 100000000;
const COLLECTION_FEED_MIN_COINS = 1000;

const ODDS_SCALE = 100;
const ODDS_TOTAL = 100 * ODDS_SCALE;
const toUnits = (value) => Math.round(Number(value) * ODDS_SCALE);

const CARDS = Object.freeze(catalog.cards.map((card) => Object.freeze({ ...card })));
const WORLDS = Object.freeze(catalog.worlds.map((world) => Object.freeze({ ...world })));
const CARD_IDS = new Set(CARDS.map((card) => card.id));
const CARDS_BY_RARITY = Object.freeze(Object.fromEntries(
  RARITIES.map((rarity) => [rarity, CARDS.filter((card) => card.rarity === rarity)])
));
const TOTAL_CARDS = CARDS.length;

// A card can be used as profile picture; these are the only pictures there are.
const cardAvatarUrl = (cardId) => `/collection/img/440/${cardId}.webp`;
const cardIdFromAvatarUrl = (url) => {
  const match = /^\/collection\/img\/440\/([\w-]+)\.webp$/.exec(typeof url === 'string' ? url : '');
  return match && CARD_IDS.has(match[1]) ? match[1] : null;
};

const validateCollectionOdds = (odds) => {
  if (!odds || typeof odds !== 'object') return 'The probabilities for common, rare and super are required.';
  for (const rarity of RARITIES) {
    const value = typeof odds[rarity] === 'number' ? odds[rarity] : Number.NaN;
    if (!Number.isFinite(value) || value <= 0 || value >= 100) {
      return `The probability of "${rarity}" must be a number above 0 and below 100.`;
    }
    if (Math.abs(value * ODDS_SCALE - toUnits(value)) > 1e-6) {
      return 'Probabilities can have at most two decimal places.';
    }
  }
  const total = RARITIES.reduce((sum, rarity) => sum + toUnits(odds[rarity]), 0);
  if (total !== ODDS_TOTAL) {
    return `The probabilities must add up to exactly 100 % (now ${total / ODDS_SCALE} %).`;
  }
  return null;
};

const validatePrizeCoins = (coins) => {
  if (!Number.isInteger(coins) || coins < MIN_PRIZE_COINS || coins > MAX_PRIZE_COINS) {
    return `The album prize must be a whole number of coins between ${MIN_PRIZE_COINS} and ${MAX_PRIZE_COINS}.`;
  }
  return null;
};

// `roll` is a whole number from 0 to ODDS_TOTAL - 1.
const pickRarity = (odds, roll) => {
  let upper = 0;
  for (const rarity of RARITIES) {
    upper += toUnits(odds[rarity]);
    if (roll < upper) return rarity;
  }
  throw new Error('Collection probabilities do not add up to 100 %.');
};

// `randomInt(max)` returns a whole number from 0 to max - 1.
const drawCard = (odds, randomInt) => {
  const rarity = pickRarity(odds, randomInt(ODDS_TOTAL));
  const pool = CARDS_BY_RARITY[rarity];
  return pool[randomInt(pool.length)];
};

// Expected number of drawn cards until every card was seen at least once
// (coupon collector with unequal chances), by numerical integration of
// E = integral of 1 - prod(1 - e^(-p t)) dt.
const expectedCardsToComplete = (odds) => {
  const groups = RARITIES.map((rarity) => ({
    p: odds[rarity] / 100 / CARDS_BY_RARITY[rarity].length,
    n: CARDS_BY_RARITY[rarity].length,
  }));
  const slowest = Math.min(...groups.map((group) => group.p));
  const end = 60 / slowest;
  const steps = 60000;
  const dt = end / steps;
  const missing = (t) => {
    let logSeen = 0;
    for (const { p, n } of groups) logSeen += n * Math.log(Math.max(-Math.expm1(-p * t), 1e-300));
    return 1 - Math.exp(logSeen);
  };
  let sum = 0.5 * (missing(0) + missing(end));
  for (let i = 1; i < steps; i += 1) sum += missing(i * dt);
  return sum * dt;
};

// Average earnings (in coins) a user needs until the album is complete.
const averageCostToCompleteCoins = (odds) =>
  (expectedCardsToComplete(odds) / CARDS_PER_PACK) * COINS_PER_PACK;

// Free packs for users who register after the feature was first switched on.
const MAX_WELCOME_PACKS = 20;
const validateWelcomePacks = (count) => {
  if (!Number.isInteger(count) || count < 0 || count > MAX_WELCOME_PACKS) {
    return `Free packs for new users must be a whole number from 0 to ${MAX_WELCOME_PACKS}.`;
  }
  return null;
};

// Stored settings with safe fallbacks. The feature is off until an admin enables it.
const resolveCollectionConfig = (settings) => {
  const stored = settings?.collection || {};
  const odds = {
    common: stored.odds?.common, rare: stored.odds?.rare, super: stored.odds?.super,
  };
  return {
    enabled: stored.enabled === true,
    startAt: stored.startAt || null,
    odds: validateCollectionOdds(odds) === null ? odds : { ...DEFAULT_COLLECTION_ODDS },
    prizeCoins: validatePrizeCoins(stored.prizeCoins) === null ? stored.prizeCoins : DEFAULT_PRIZE_COINS,
    welcomePacks: validateWelcomePacks(stored.welcomePacks) === null ? stored.welcomePacks : 0,
  };
};

module.exports = {
  CARDS,
  CARDS_BY_RARITY,
  CARDS_PER_PACK,
  CARD_IDS,
  COINS_PER_PACK,
  COLLECTION_FEED_MIN_COINS,
  DEFAULT_COLLECTION_ODDS,
  DEFAULT_PRIZE_COINS,
  ODDS_TOTAL,
  PACK_EXPIRY_DAYS,
  RARITIES,
  TOTAL_CARDS,
  WORLDS,
  averageCostToCompleteCoins,
  cardAvatarUrl,
  cardIdFromAvatarUrl,
  drawCard,
  expectedCardsToComplete,
  pickRarity,
  resolveCollectionConfig,
  validateCollectionOdds,
  validatePrizeCoins,
  validateWelcomePacks,
  MAX_WELCOME_PACKS,
};
