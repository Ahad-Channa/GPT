import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const RANGES = [['1d', 'Last 1 day'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['custom', 'Custom']];
const RARITY_LABEL = { common: 'Common', rare: 'Rare', super: 'Super Rare' };

const usd = (coins) => `$${(coins / 1000).toFixed(2)}`;
const users = (n) => `${n} ${n === 1 ? 'user' : 'users'}`;

const Box = ({ label, value, note, className = '' }) => (
  <div className={`bg-[#121417] border border-white/5 rounded-xl p-4 ${className}`}>
    <p className="text-xs text-gray-400">{label}</p>
    <p className="text-xl font-bold text-white mt-1">{value}</p>
    {note && <p className="text-xs text-gray-500 mt-1">{note}</p>}
  </div>
);

// Pack opening + album statistics: what was opened and paid in a period, and what is open now.
export default function CollectionStats() {
  const { currentUser } = useAuth();
  const [range, setRange] = useState('7d');
  const [fromDay, setFromDay] = useState('');
  const [toDay, setToDay] = useState('');
  const [stats, setStats] = useState(null);
  const [claims, setClaims] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (params) => {
    setLoading(true);
    setError('');
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(`${API}/admin/collection/stats?${new URLSearchParams(params)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Request failed');
      setStats(json.stats);
    } catch (err) {
      setStats(null);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    if (currentUser && range !== 'custom') load({ range });
  }, [currentUser, range, load]);

  // The list of claims does not depend on the period.
  useEffect(() => {
    if (!currentUser) return;
    (async () => {
      try {
        const token = await currentUser.getIdToken();
        const res = await fetch(`${API}/admin/collection/claims`, { headers: { Authorization: `Bearer ${token}` } });
        const json = await res.json();
        if (json.success) setClaims(json.claims);
      } catch (err) {
        console.error('[CollectionStats] claims failed:', err);
      }
    })();
  }, [currentUser]);

  // Whole days in the admin's own time zone.
  const showCustom = () => {
    if (!fromDay || !toDay) return setError('Choose a start and an end date');
    return load({
      range: 'custom',
      from: new Date(`${fromDay}T00:00:00`).toISOString(),
      to: new Date(`${toDay}T23:59:59.999`).toISOString(),
    });
  };

  const selectRange = (value) => {
    setRange(value);
    setError('');
    if (value === 'custom') setStats(null);
  };

  const dateInput = 'bg-[#121417] border border-white/10 rounded-lg px-3 py-1.5 text-sm text-white [color-scheme:dark]';

  return (
    <section className="bg-[#1B1E22] border border-white/5 rounded-2xl p-6 space-y-4">
      <h2 className="text-base font-bold text-white">Statistics</h2>

      <div className="flex flex-wrap items-center gap-2">
        {RANGES.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={range === value}
            onClick={() => selectRange(value)}
            className={`px-3 py-1.5 rounded-lg text-sm font-semibold cursor-pointer ${range === value ? 'bg-[#00D65D] text-black' : 'bg-[#121417] text-gray-300 hover:text-white'}`}
          >
            {label}
          </button>
        ))}
        {range === 'custom' && (
          <span className="flex flex-wrap items-center gap-2">
            <input type="date" aria-label="From" value={fromDay} onChange={(e) => setFromDay(e.target.value)} className={dateInput} />
            <span className="text-gray-400 text-sm">to</span>
            <input type="date" aria-label="To" value={toDay} onChange={(e) => setToDay(e.target.value)} className={dateInput} />
            <button type="button" onClick={showCustom} className="px-3 py-1.5 rounded-lg text-sm font-semibold bg-white text-black cursor-pointer">Show</button>
          </span>
        )}
      </div>

      {error && <p className="text-sm text-red-400">{error}</p>}
      {loading && <p className="text-sm text-gray-400">Loading...</p>}

      {stats && !loading && (
        <>
          <p className="text-xs text-gray-500">
            {new Date(stats.from).toLocaleString()} - {new Date(stats.to).toLocaleString()}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Box label="Packs opened" value={stats.packsOpened} note={`All time: ${stats.allTime.packsOpened}`} />
            <Box label="Cards drawn" value={stats.cardsDrawn} />
            <Box
              label="Album prizes paid"
              value={usd(stats.prizesPaidCoins)}
              note={`On hold ${usd(stats.prizesHoldCoins)} · ${stats.prizesInRange} in this period`}
            />
            <Box label="Albums claimed (all time)" value={stats.albums.claimed} />
            <Box label="Album full, not claimed yet" value={stats.albums.fullNotClaimed} />
            <Box label="Open packs (now)" value={stats.current.openPacks} note={users(stats.current.usersWithPacks)} />
            <Box label="Minus packs (now)" value={stats.current.minusPacks} note={`${users(stats.current.usersInMinus)} after chargebacks`} />
          </div>

          <div className="overflow-x-auto">
            <p className="text-xs uppercase tracking-wider text-gray-400 mb-2">Users close to a full album (now)</p>
            <table className="w-full text-sm mb-4">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-gray-400">
                  <th className="pb-2">Cards missing</th>
                  <th className="pb-2 text-right">Users</th>
                </tr>
              </thead>
              <tbody>
                {stats.albums.missing.map((group) => (
                  <tr key={group.min} className="border-t border-white/5 text-white">
                    <td className="py-1.5">{group.min === group.max ? group.min : `${group.min} - ${group.max}`}</td>
                    <td className="py-1.5 text-right">{group.users}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="overflow-x-auto">
            <p className="text-xs uppercase tracking-wider text-gray-400 mb-2">Users who claimed the album prize</p>
            {claims.length === 0 ? (
              <p className="text-sm text-gray-500">Nobody has claimed it yet.</p>
            ) : (
              <table className="w-full text-sm mb-4">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wider text-gray-400">
                    <th className="pb-2">User</th>
                    <th className="pb-2">Claimed</th>
                    <th className="pb-2 text-right">Prize</th>
                    <th className="pb-2 text-right">Status</th>
                    <th className="pb-2 text-right">Total earned</th>
                  </tr>
                </thead>
                <tbody>
                  {claims.map((claim) => (
                    <tr key={claim.userId} className="border-t border-white/5 text-white">
                      <td className="py-1.5">{claim.name || '-'} <span className="text-gray-500">{claim.email}</span></td>
                      <td className="py-1.5">{new Date(claim.claimedAt).toLocaleString()}</td>
                      <td className="py-1.5 text-right">{usd(claim.prizeCoins)}</td>
                      <td className="py-1.5 text-right text-gray-400">{claim.status}</td>
                      <td className="py-1.5 text-right">{usd(claim.totalEarnedCoins)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-gray-400">
                  <th className="pb-2">Rarity</th>
                  <th className="pb-2 text-right">Cards drawn</th>
                  <th className="pb-2 text-right">Share</th>
                </tr>
              </thead>
              <tbody>
                {stats.rarities.map((row) => (
                  <tr key={row.rarity} className="border-t border-white/5 text-white">
                    <td className="py-1.5">{RARITY_LABEL[row.rarity]}</td>
                    <td className="py-1.5 text-right">{row.count}</td>
                    <td className="py-1.5 text-right text-gray-400">{row.share.toFixed(1)} %</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
