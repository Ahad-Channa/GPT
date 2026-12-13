import { useCallback, useEffect, useState } from 'react';
import { FiLayers, FiSave } from 'react-icons/fi';
import toast from 'react-hot-toast';
import { useAuth } from '../../contexts/AuthContext';
import { RARITIES, RARITY_TOTALS, averageCostToCompleteCoins } from '../../utils/collection.jsx';
import CollectionStats from './CollectionStats';
import CollectionClaims from './CollectionClaims';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const LABEL = { common: 'Common', rare: 'Rare', super: 'Super Rare' };

const usd = (coins) => `$${Math.round(coins / 1000).toLocaleString('en-US')}`;

// Pack opening + card album: switch it on or off, set the rarity probabilities
// and the album prize. They can be changed at any time; every change is in the
// audit log and every opened pack stores the probabilities it used.
export default function AdminCollection() {
  const { currentUser } = useAuth();
  const [data, setData] = useState(null);
  const [enabled, setEnabled] = useState(false);
  const [odds, setOdds] = useState({ common: '', rare: '', super: '' });
  const [prizeUsd, setPrizeUsd] = useState('');
  const [welcome, setWelcome] = useState('0');
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');

  const apply = (collection) => {
    setData(collection);
    setEnabled(collection.enabled);
    setOdds({
      common: String(collection.odds.common), rare: String(collection.odds.rare), super: String(collection.odds.super),
    });
    setPrizeUsd(String(collection.prizeCoins / 1000));
    setWelcome(String(collection.welcomePacks ?? 0));
  };

  const call = useCallback(async (options = {}) => {
    const token = await currentUser.getIdToken();
    const res = await fetch(`${API}/admin/collection`, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Request failed');
    return json.collection;
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) return;
    call().then(apply).catch((error) => setLoadError(error.message));
  }, [currentUser, call]);

  if (loadError) return <p className="text-sm text-red-500">{loadError}</p>;
  if (!data) return <p className="text-sm text-gray-400">Loading pack opening settings...</p>;

  const numbers = Object.fromEntries(RARITIES.map((r) => [r, odds[r].trim() === '' ? NaN : Number(odds[r])]));
  const valid = RARITIES.every((r) => Number.isFinite(numbers[r]) && numbers[r] > 0 && numbers[r] < 100);
  // In hundredths of a percent, so that decimals add up exactly.
  const total = valid ? RARITIES.reduce((sum, r) => sum + Math.round(numbers[r] * 100), 0) / 100 : 0;
  const prizeCoins = Math.round(Number(prizeUsd) * 1000);
  const prizeValid = prizeUsd.trim() !== '' && Number.isFinite(prizeCoins) && prizeCoins >= 1000;
  const average = valid && total === 100 ? averageCostToCompleteCoins(numbers) : null;
  const welcomePacks = Number(welcome);
  const welcomeValid = welcome.trim() !== '' && Number.isInteger(welcomePacks) && welcomePacks >= 0 && welcomePacks <= 20;
  const canSave = valid && total === 100 && prizeValid && welcomeValid && !saving;

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      apply(await call({ method: 'PUT', body: JSON.stringify({ enabled, odds: numbers, prizeCoins, welcomePacks }) }));
      toast.success('Pack opening saved');
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  const input = 'w-28 bg-[#121417] border border-white/10 rounded-lg px-3 py-1.5 text-right text-white focus:outline-none focus:border-[#00D65D]';

  return (
    <div className="space-y-6 max-w-2xl xl:max-w-[1400px]">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2.5">
          <FiLayers className="w-6 h-6 text-[#00D65D]" />
          Pack opening + card album
        </h1>
        <p className="text-sm text-gray-400 mt-1">
          1 pack (3 cards) for every $5 of offer earnings. Packs never expire. Probabilities and the prize can be changed at any time; every change is saved in the audit log.
        </p>
      </div>

      {/* Wide screens: settings on the left, statistics on the right. */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        <form onSubmit={save} className="space-y-6">
          <div className="bg-[#1B1E22] border border-white/5 rounded-2xl p-6 space-y-2">
            <label className="flex items-center gap-3 cursor-pointer">
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="w-4 h-4 accent-[#00D65D]" />
              <span className="text-sm font-semibold text-white">Pack opening and album are on</span>
            </label>
            <p className="text-xs text-gray-400">
              Only earnings made after it was first switched on give packs.
              {data.startAt ? ` Counting since ${new Date(data.startAt).toLocaleString()}.` : ''}
            </p>
          </div>

          <div className="bg-[#1B1E22] border border-white/5 rounded-2xl p-6">
            <p className="text-xs text-gray-400 mb-3">Chance that one drawn card has this rarity. Users see these numbers.</p>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-gray-400">
                  <th className="pb-3">Rarity</th>
                  <th className="pb-3 text-right">Probability (%)</th>
                </tr>
              </thead>
              <tbody>
                {RARITIES.map((rarity) => (
                  <tr key={rarity} className="border-t border-white/5">
                    <td className="py-2 text-white">{LABEL[rarity]} <span className="text-gray-500 text-xs">({RARITY_TOTALS[rarity]} cards)</span></td>
                    <td className="py-2 text-right">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        aria-label={`Probability for ${LABEL[rarity]}`}
                        value={odds[rarity]}
                        onChange={(e) => setOdds({ ...odds, [rarity]: e.target.value })}
                        className={input}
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
                Average earnings until the album is complete: <strong className="text-white">{average === null ? '-' : usd(average)}</strong>
              </span>
            </div>
          </div>

          <div className="bg-[#1B1E22] border border-white/5 rounded-2xl p-6 space-y-2">
            <label className="flex flex-wrap items-center justify-between gap-3 text-sm text-white">
              <span className="font-semibold">Album prize (USD, paid once per user)</span>
              <input
                type="number"
                min="1"
                step="1"
                aria-label="Album prize in USD"
                value={prizeUsd}
                onChange={(e) => setPrizeUsd(e.target.value)}
                className={input}
              />
            </label>
            <p className="text-xs text-gray-400">Paid in coins (1000 coins = $1). It follows the same hold rules as other large bonuses.</p>
          </div>

          <div className="bg-[#1B1E22] border border-white/5 rounded-2xl p-6 space-y-2">
            <label className="flex flex-wrap items-center justify-between gap-3 text-sm text-white">
              <span className="font-semibold">Free packs for new users</span>
              <input
                type="number"
                min="0"
                max="20"
                step="1"
                aria-label="Free packs for new users"
                value={welcome}
                onChange={(e) => setWelcome(e.target.value)}
                className={input}
              />
            </label>
            <p className="text-xs text-gray-400">
              Given once to every user who registers after pack opening was first switched on (0 = none). They do not count towards the $5 steps, and a chargeback never takes them away.
            </p>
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

        <CollectionClaims />

        <CollectionStats />
      </div>
    </div>
  );
}
