import { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const usd = (coins) => `$${(coins / 1000).toFixed(2)}`;

// Status text for the admin: a hold always shows the day it ends.
const statusText = (claim) => {
  if (claim.status === 'hold' && claim.holdUntil) {
    const end = new Date(claim.holdUntil);
    const daysLeft = Math.max(0, Math.ceil((end.getTime() - Date.now()) / 86400000));
    return `On hold until ${end.toLocaleDateString()} (${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left)`;
  }
  if (claim.status === 'hold') return 'On hold';
  return claim.status || '-';
};

// Users who claimed the album prize, newest first (own section, separate from the statistics).
export default function CollectionClaims() {
  const { currentUser } = useAuth();
  const [claims, setClaims] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!currentUser) return;
    (async () => {
      try {
        const token = await currentUser.getIdToken();
        const res = await fetch(`${API}/admin/collection/claims`, { headers: { Authorization: `Bearer ${token}` } });
        const json = await res.json();
        if (!json.success) throw new Error(json.error || 'Request failed');
        setClaims(json.claims);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    })();
  }, [currentUser]);

  return (
    <section className="bg-[#1B1E22] border border-white/5 rounded-2xl p-6 space-y-4">
      <h2 className="text-base font-bold text-white">Users who claimed the album prize</h2>
      {error && <p className="text-sm text-red-400">{error}</p>}
      {loading && <p className="text-sm text-gray-400">Loading...</p>}
      {!loading && !error && claims.length === 0 && <p className="text-sm text-gray-500">Nobody has claimed it yet.</p>}
      {claims.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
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
                  <td className="py-1.5 text-right text-gray-400">{statusText(claim)}</td>
                  <td className="py-1.5 text-right">{usd(claim.totalEarnedCoins)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
