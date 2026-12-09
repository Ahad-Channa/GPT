import catalog from '../data/collectionCards.json';

// Pack opening + card album helpers shared by the Pack page, the Album page and the menus.
export const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
export const CARDS = catalog.cards;
export const WORLDS = catalog.worlds;
export const WORLD_BY_ID = Object.fromEntries(WORLDS.map((world) => [world.id, world]));
export const CARD_BY_ID = Object.fromEntries(CARDS.map((card) => [card.id, card]));
export const RARITIES = ['common', 'rare', 'super'];
export const RARITY_TOTALS = Object.fromEntries(RARITIES.map((r) => [r, CARDS.filter((c) => c.rarity === r).length]));

export const cardImage = (id, width) => `/collection/img/${width}/${id}.webp`;

// 1000 coins = $1. Whole dollars are shown without cents ($250).
export const formatCoins = (coins, language = 'en') => {
  const usd = coins / 1000;
  return new Intl.NumberFormat(language, {
    style: 'currency', currency: 'USD', minimumFractionDigits: Number.isInteger(usd) ? 0 : 2,
  }).format(usd);
};

export async function collectionRequest(currentUser, path, options = {}) {
  const token = await currentUser.getIdToken();
  const res = await fetch(`${API}/collection${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...(options.headers || {}) },
  });
  const data = await res.json();
  if (!data.success) {
    const error = new Error(data.error || 'Request failed');
    error.code = data.code;
    throw error;
  }
  return data;
}

// Small round icon of a world (the designer's SVG paths, one gradient each).
export function WorldIcon({ world, size = 24 }) {
  const gradient = `ig-${world.id}-${size}`;
  const inner = world.icon.replaceAll('url(#ig)', `url(#${gradient})`);
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={world.a} />
          <stop offset="1" stopColor={world.b} />
        </linearGradient>
      </defs>
      <g dangerouslySetInnerHTML={{ __html: inner }} />
    </svg>
  );
}

// Same calculation as the server (backend/utils/collection.js), so the admin page
// can show the average earnings until the album is complete while the numbers are edited.
const CARDS_PER_PACK = 3;
const COINS_PER_PACK = 5000;
export function averageCostToCompleteCoins(odds) {
  const groups = RARITIES.map((rarity) => ({
    p: odds[rarity] / 100 / RARITY_TOTALS[rarity],
    n: RARITY_TOTALS[rarity],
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
  return ((sum * dt) / CARDS_PER_PACK) * COINS_PER_PACK;
}
