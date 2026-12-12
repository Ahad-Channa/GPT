// Pure spin bookkeeping (no database).
//
// State: counted = offer earnings already taken into account, lots = spins not
// used yet (each with an expiry date), debt = spins taken back after they had
// already been used. The balance can therefore be negative.
const { COINS_PER_SPIN, SPIN_EXPIRY_DAYS } = require('../../utils/cashSpin');
const { ACTIVE_EARNING_STATUSES } = require('../../utils/earningTypes');

const DAY_MS = 24 * 60 * 60 * 1000;
const FREE_LOT_PREFIX = 'welcome:';

const emptyState = () => ({ counted: [], lots: [], debt: 0 });
const isAvailable = (lot, now) => new Date(lot.expiresAt).getTime() > now.getTime();
const units = (coins) => Math.floor(coins / COINS_PER_SPIN);

// `rows` = the user's offer earning transactions since the spin started, in any
// status. `expiryDays` is 30 for the spin; the pack ledger passes a very long time. New active rows add spins; counted rows that are no longer active
// (charged back, rejected) take them away again.
const syncSpinState = (state, rows, now = new Date(), { expiryDays = SPIN_EXPIRY_DAYS } = {}) => {
  const counted = state.counted.map((row) => ({ txId: String(row.txId), amount: row.amount }));
  let lots = state.lots.map((lot) => ({ txId: String(lot.txId), expiresAt: new Date(lot.expiresAt) }));
  let debt = state.debt || 0;
  let total = counted.reduce((sum, row) => sum + row.amount, 0);
  let changed = false;

  const countedIds = new Set(counted.map((row) => row.txId));
  const isActive = (row) => ACTIVE_EARNING_STATUSES.includes(row.status) && row.amount > 0;
  const oldestFirst = [...rows].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

  for (const row of oldestFirst) {
    const txId = String(row._id);
    if (countedIds.has(txId) || !isActive(row)) continue;
    let earned = units(total + row.amount) - units(total);
    total += row.amount;
    counted.push({ txId, amount: row.amount });
    countedIds.add(txId);
    changed = true;
    for (; earned > 0; earned -= 1) {
      if (debt > 0) debt -= 1;
      else lots.push({ txId, expiresAt: new Date(new Date(row.createdAt).getTime() + expiryDays * DAY_MS) });
    }
  }

  for (const row of oldestFirst) {
    const txId = String(row._id);
    const index = counted.findIndex((entry) => entry.txId === txId);
    if (index < 0 || isActive(row)) continue;
    const { amount } = counted[index];
    let lost = units(total) - units(total - amount);
    total -= amount;
    counted.splice(index, 1);
    changed = true;

    // First the spins this earning created itself. One that already expired
    // unused is simply dropped: the user never got anything from it.
    const own = lots.filter((lot) => lot.txId === txId).slice(0, lost);
    lots = lots.filter((lot) => !own.includes(lot));
    lost -= own.length;

    // Then other unused spins (newest first), then debt.
    for (; lost > 0; lost -= 1) {
      // Free welcome packs (pack opening) do not come from earnings: a chargeback never takes them.
      const newest = lots
        .filter((lot) => isAvailable(lot, now) && !lot.txId.startsWith(FREE_LOT_PREFIX))
        .sort((a, b) => b.expiresAt - a.expiresAt)[0];
      if (newest) lots.splice(lots.indexOf(newest), 1);
      else debt += 1;
    }
  }

  return { state: { counted, lots, debt }, changed };
};

// Uses the spin that expires first. Returns null when there is none.
const consumeSpin = (state, now = new Date()) => {
  if ((state.debt || 0) > 0) return null;
  const next = state.lots
    .filter((lot) => isAvailable(lot, now))
    .sort((a, b) => new Date(a.expiresAt) - new Date(b.expiresAt))[0];
  if (!next) return null;
  return { ...state, lots: state.lots.filter((lot) => lot !== next) };
};

const summarizeSpinState = (state, now = new Date()) => {
  const available = state.lots.filter((lot) => isAvailable(lot, now));
  const total = state.counted.reduce((sum, row) => sum + row.amount, 0);
  const nextExpiry = available.map((lot) => new Date(lot.expiresAt)).sort((a, b) => a - b)[0] || null;
  return {
    spins: available.length - (state.debt || 0),
    nextExpiry,
    expiringNext: nextExpiry
      ? available.filter((lot) => new Date(lot.expiresAt).toDateString() === nextExpiry.toDateString()).length
      : 0,
    progressCoins: total % COINS_PER_SPIN,
    coinsPerSpin: COINS_PER_SPIN,
  };
};

module.exports = { FREE_LOT_PREFIX, consumeSpin, emptyState, summarizeSpinState, syncSpinState };
