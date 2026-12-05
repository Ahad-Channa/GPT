import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const RANGES = [['1d', 'Last 1 day'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['custom', 'Custom']];

const usd = (coins) => `$${(coins / 1000).toFixed(2)}`;
const average = ({ spinsUsed, wonCoins }) => (spinsUsed ? `$${(wonCoins / spinsUsed / 1000).toFixed(3)}` : '-');
const users = (n) => `${n} ${n === 1 ? 'user' : 'users'}`;

const Box = ({ label, value, note, className = '' }) => (
  <div className={`bg-[#121417] border border-white/5 rounded-xl p-4 ${className}`}>
    <p className="text-xs text-gray-400">{label}</p>
    <p className="text-xl font-bold text-white mt-1">{value}</p>
    {note && <p className="text-xs text-gray-500 mt-1">{note}</p>}
  </div>
);

// Cash Spin statistics: what was played and won in a period, and what is open now.
export default function CashSpinStats() {
  const { currentUser } = useAuth();
  const [range, setRange] = useState('7d');
  const [fromDay, setFromDay] = useState('');
  const [toDay, setToDay] = useState('');
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (params) => {
    setLoading(true);
    setError('');
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(`${API}/admin/cash-spin/stats?${new URLSearchParams(params)}`, {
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
            <Box label="Spins used" value={stats.spinsUsed} />
            <Box label="Total won with spins" value={usd(stats.wonCoins)} note={`Paid ${usd(stats.paidCoins)}, on hold ${usd(stats.holdCoins)}`} />
            <Box
              className="sm:col-span-2"
              label="Average win per spin"
              value={average(stats)}
              note={`All time: ${average(stats.allTime)} (${stats.allTime.spinsUsed} spins)`}
            />
            <Box
              label="Open spins (now)"
              value={stats.current.openSpins}
              note={users(stats.current.usersWithSpins)}
            />
            <Box
              label="Minus spins (now)"
              value={stats.current.minusSpins}
              note={`${users(stats.current.usersInMinus)} after chargebacks`}
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-gray-400">
                  <th className="pb-2">Reward</th>
                  <th className="pb-2 text-right">Times won</th>
                  <th className="pb-2 text-right">Share</th>
                  <th className="pb-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {stats.rewards.map((row) => (
                  <tr key={row.coins} className="border-t border-white/5 text-white">
                    <td className="py-1.5">{usd(row.coins)}</td>
                    <td className="py-1.5 text-right">{row.count}</td>
                    <td className="py-1.5 text-right text-gray-400">{row.share.toFixed(1)} %</td>
                    <td className="py-1.5 text-right">{usd(row.totalCoins)}</td>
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
