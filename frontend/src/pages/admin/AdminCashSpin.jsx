import { useCallback, useEffect, useState } from 'react';
import { FiGift, FiSave } from 'react-icons/fi';
import toast from 'react-hot-toast';
import { useAuth } from '../../contexts/AuthContext';
import CashSpinStats from './CashSpinStats';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const usd = (coins) => `$${(coins / 1000).toFixed(2)}`;

// Cash Spin: switch it on or off and set the win probabilities. Only the admin
// sees these numbers; the user page shows no probabilities.
export default function AdminCashSpin() {
  const { currentUser } = useAuth();
  const [data, setData] = useState(null);
  const [enabled, setEnabled] = useState(false);
  const [weights, setWeights] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');

  const apply = (cashSpin) => {
    setData(cashSpin);
    setEnabled(cashSpin.enabled);
    setWeights(cashSpin.weights.map(String));
  };

  const call = useCallback(async (options = {}) => {
    const token = await currentUser.getIdToken();
    const res = await fetch(`${API}/admin/cash-spin`, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Request failed');
    return json.cashSpin;
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) return;
    call().then(apply).catch((error) => setLoadError(error.message));
  }, [currentUser, call]);

  if (loadError) return <p className="text-sm text-red-500">{loadError}</p>;
  if (!data) return <p className="text-sm text-gray-400">Loading Cash Spin settings...</p>;

  const numbers = weights.map((value) => (value.trim() === '' ? NaN : Number(value)));
  const valid = numbers.every((n) => Number.isFinite(n) && n >= 0);
  // In hundredths of a percent, so that decimals add up exactly.
  const total = valid ? numbers.reduce((sum, n) => sum + Math.round(n * 100), 0) / 100 : 0;
  const average = valid ? numbers.reduce((sum, n, i) => sum + (n / 100) * data.rewards[i], 0) : 0;
  const canSave = valid && total === 100 && !saving;

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      apply(await call({ method: 'PUT', body: JSON.stringify({ enabled, weights: numbers }) }));
      toast.success('Cash Spin saved');
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl xl:max-w-[1400px]">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2.5">
          <FiGift className="w-6 h-6 text-[#00D65D]" />
          Cash Spin
        </h1>
        <p className="text-sm text-gray-400 mt-1">
          1 spin for every $5 of offer earnings. Spins expire after 30 days.
        </p>
      </div>

    {/* Wide screens: settings on the left, statistics on the right. */}
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
    <form onSubmit={save} className="space-y-6">
      <div className="bg-[#1B1E22] border border-white/5 rounded-2xl p-6 space-y-2">
        <label className="flex items-center gap-3 cursor-pointer">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="w-4 h-4 accent-[#00D65D]" />
          <span className="text-sm font-semibold text-white">Cash Spin is on</span>
        </label>
        <p className="text-xs text-gray-400">
          Only earnings made after it was first switched on give spins.
          {data.startAt ? ` Counting since ${new Date(data.startAt).toLocaleString()}.` : ''}
        </p>
      </div>

      <div className="bg-[#1B1E22] border border-white/5 rounded-2xl p-6">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wider text-gray-400">
              <th className="pb-3">Reward</th>
              <th className="pb-3 text-right">Probability (%)</th>
            </tr>
          </thead>
          <tbody>
            {data.rewards.map((coins, i) => (
              <tr key={coins} className="border-t border-white/5">
                <td className="py-2 text-white">{usd(coins)}</td>
                <td className="py-2 text-right">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    aria-label={`Probability for ${usd(coins)}`}
                    value={weights[i]}
                    onChange={(e) => setWeights(weights.map((value, j) => (j === i ? e.target.value : value)))}
                    className="w-28 bg-[#121417] border border-white/10 rounded-lg px-3 py-1.5 text-right text-white focus:outline-none focus:border-[#00D65D]"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 mt-2 border-t border-white/5 text-sm">
          <span className={total === 100 ? 'text-gray-300' : 'text-red-400 font-semibold'}>
            Total: {valid ? `${total} %` : 'check the fields'}{total === 100 ? '' : ' (must be 100 %)'}
          </span>
          <span className="text-gray-300">
            Average per spin: <strong className="text-white">{valid ? `$${(average / 1000).toFixed(3)}` : '-'}</strong>
          </span>
        </div>
      </div>

      <button
        type="submit"
        disabled={!canSave}
        className="px-6 py-2.5 rounded-xl font-semibold text-sm bg-[#00D65D] hover:bg-[#00BD52] text-black flex items-center gap-2 disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
      >
        <FiSave className="w-4 h-4" />
        {saving ? 'Saving...' : 'Save'}
      </button>
    </form>

    <CashSpinStats />
    </div>
    </div>
  );
}
