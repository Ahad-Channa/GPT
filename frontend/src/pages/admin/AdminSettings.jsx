import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import {
  FiSettings, FiPercent, FiDollarSign, FiToggleLeft,
  FiToggleRight, FiSave, FiRefreshCw, FiLoader,
  FiAlertCircle, FiCheckCircle, FiInfo, FiEdit2, FiLock, FiZap, FiShield,
} from 'react-icons/fi';
import CoinDisplay from '../../components/CoinDisplay';

/* ─────────────────────────────────────────────────────────────────
   AdminSettings.jsx — Platform Fee & Withdrawal Settings
   Only accessible to the Primary Admin.
   Uses GET /api/admin/settings and PUT /api/admin/settings
────────────────────────────────────────────────────────────────── */

const METHOD_ICONS = {
  litecoin: { icon: 'Ł', color: '#D97706', bg: '#FFFBEB', border: '#FDE68A' },
  paypal:   { icon: '💳', color: '#2563EB', bg: '#EFF6FF', border: '#BFDBFE' },
  giftcard: { icon: '🎁', color: '#7C3AED', bg: '#F5F3FF', border: '#DDD6FE' },
};

const Field = ({ label, hint, children }) => (
  <div style={{ marginBottom: '1.25rem' }}>
    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#4B5563', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '0.5rem', fontFamily: "'Poppins', sans-serif" }}>
      {label}
    </label>
    {children}
    {hint && (
      <p style={{ fontSize: '0.75rem', color: '#6B7280', marginTop: '0.4rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
        <FiInfo style={{ flexShrink: 0 }} /> {hint}
      </p>
    )}
  </div>
);

const NumberInput = ({ value, onChange, min, max, step = 1, prefix, suffix, disabled }) => (
  <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
    {prefix && (
      <span style={{ position: 'absolute', left: '0.85rem', color: '#6B7280', fontSize: '0.875rem', pointerEvents: 'none', fontWeight: 600 }}>
        {prefix}
      </span>
    )}
    <input
      type="number"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      className="admin-input"
      style={{
        paddingLeft: prefix ? '2.25rem' : '1rem',
        paddingRight: suffix ? '3.5rem' : '1rem',
        width: '100%',
        fontFamily: "'Bricolage Grotesque', sans-serif",
        fontSize: '1rem',
        fontWeight: 700,
        color: '#0E0F0C',
        background: disabled ? '#F9FAFB' : '#FFFFFF',
      }}
    />
    {suffix && (
      <span style={{ position: 'absolute', right: '0.85rem', color: '#6B7280', fontSize: '0.82rem', pointerEvents: 'none', fontWeight: 500, fontFamily: "'Poppins', sans-serif" }}>
        {suffix}
      </span>
    )}
  </div>
);

const TREMENDOUS_FEES = { paypal: 'PayPal', bank: 'Bank', visa: 'Visa', giftcard: 'Gift cards' };
const tremendousForm = (saved) => ({
  enabled: saved?.enabled === true,
  autoLimitUSD: saved?.autoLimitUSD ?? 5,
  autoDailyUSD: saved?.autoDailyUSD ?? 10,
  fees: { paypal: 5, bank: 5, visa: 5, giftcard: 0, ...saved?.fees },
  brands: (saved?.brands || ['Amazon', 'Netflix', 'Google Play', 'Steam', 'PlayStation', 'Xbox', 'Spotify', 'Apple']).join(', '),
  campaignId: saved?.campaignId || '',
});

// Same coins as backend/services/payouts/cryptoCoins.js (a test keeps the two lists equal). At most 8 may be switched on.
export const CRYPTO_COINS = [
  { id: 'ltc', label: 'Litecoin' },
  { id: 'btc', label: 'Bitcoin' },
  { id: 'eth', label: 'Ethereum' },
  { id: 'usdttrc20', label: 'USDT (TRC20)' },
  { id: 'doge', label: 'Dogecoin' },
  { id: 'trx', label: 'TRON' },
  { id: 'sol', label: 'Solana' },
  { id: 'usdcsol', label: 'USDC (Solana)' },
];
export const MAX_CRYPTO_COINS = 8;
const cryptoForm = (saved) => {
  const stored = Array.isArray(saved?.coins) ? saved.coins : [];
  return {
    enabled: saved?.enabled === true,
    autoLimitUSD: saved?.autoLimitUSD ?? 5,
    autoDailyUSD: saved?.autoDailyUSD ?? 10,
    coins: CRYPTO_COINS.map(({ id }) => {
      const own = stored.find((c) => c.id === id);
      return { id, enabled: own ? own.enabled === true : (stored.length === 0 && id === 'ltc'), minUSD: own?.minUSD ?? 1, feePercent: own?.feePercent ?? 5 };
    }),
  };
};

const newUserForm = (saved) => ({ manualPayouts: saved?.manualPayouts ?? 10, manualUSD: saved?.manualUSD ?? 0 });

const AdminSettings = () => {
  const { currentUser, isPrimaryAdmin } = useAuth();

  // Raw settings from backend
  const [settings, setSettings] = useState(null);
  const [loading,  setLoading]  = useState(true);

  // Local editable state — separate from settings so we can cancel
  const [cpusd,   setCpusd]   = useState('');
  const [methods, setMethods] = useState([]);
  const [newBrand, setNewBrand] = useState('');
  const [refGlobalPct, setRefGlobalPct] = useState('');
  const [earnGate, setEarnGate] = useState([]);
  const [earnReward, setEarnReward] = useState([]);
  const [showGlobalStats, setShowGlobalStats] = useState(false);
  const [tremendous, setTremendous] = useState(tremendousForm());
  const [cryptoPay, setCryptoPay] = useState(cryptoForm());
  const [newUser, setNewUser] = useState(newUserForm());
  const [earnHoldEnabled, setEarnHoldEnabled] = useState(false);
  const [earnHoldThreshold, setEarnHoldThreshold] = useState('');
  const [earnHoldDays, setEarnHoldDays] = useState('');

  const [saving,   setSaving]  = useState(false);
  const [dirty,    setDirty]   = useState(false);
  const [error,    setError]   = useState('');
  const [success,  setSuccess] = useState('');
  const [releaseLoading, setReleaseLoading] = useState(false);
  const [releaseEarningsLoading, setReleaseEarningsLoading] = useState(false);

  /* ── Fetch current settings ─────────────────── */
  const fetchSettings = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const token = await currentUser.getIdToken();
      const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/admin/settings`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);
      setSettings(data.settings);
      // Populate local edit state
      setCpusd(String(data.settings.coinsPerUSD));
      setMethods(JSON.parse(JSON.stringify(data.settings.withdrawalMethods))); // deep copy
      setRefGlobalPct(String(data.settings.referralConfig?.globalPercentage ?? 5));
      setEarnGate(data.settings.rewardEngine?.dailyBonusEarnGate ?? Array(30).fill(1000));
      setEarnReward(data.settings.rewardEngine?.dailyBonusReward ?? Array.from({length: 30}, (_, i) => {
        if (i+1===10) return 500; if(i+1===20) return 1000; if(i+1===30) return 2500; return 100+(i*10);
      }));
      setEarnHoldEnabled(Boolean(data.settings.earningHoldConfig?.enabled));
      setEarnHoldThreshold(String(data.settings.earningHoldConfig?.threshold ?? 5000));
      setEarnHoldDays(String(data.settings.earningHoldConfig?.holdDays ?? 30));
      setShowGlobalStats(Boolean(data.settings.showGlobalStats));
      setTremendous(tremendousForm(data.settings.tremendousPayouts));
      setCryptoPay(cryptoForm(data.settings.cryptoPayouts));
      setNewUser(newUserForm(data.settings.newUserManual));
      setDirty(false);
    } catch (err) {
      setError(err.message || 'Failed to load settings');
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => { fetchSettings(); }, [fetchSettings]);

  /* ── Dirty tracking ─────────────────────────── */
  const markDirty = () => { setDirty(true); setSuccess(''); setError(''); };

  const updateTremendous = (field, value) => {
    setTremendous((prev) => ({ ...prev, [field]: value }));
    markDirty();
  };

  const updateNewUser = (field, value) => {
    setNewUser((prev) => ({ ...prev, [field]: value }));
    markDirty();
  };

  const updateCrypto = (field, value) => {
    setCryptoPay((prev) => ({ ...prev, [field]: value }));
    markDirty();
  };
  const updateCryptoCoin = (id, field, value) => {
    setCryptoPay((prev) => ({ ...prev, coins: prev.coins.map((c) => (c.id === id ? { ...c, [field]: value } : c)) }));
    markDirty();
  };

  /* ── Method helpers ─────────────────────────── */
  const updateMethod = (id, field, value) => {
    setMethods((prev) => prev.map((m) => m.id === id ? { ...m, [field]: value } : m));
    markDirty();
  };

  /* ── Save ───────────────────────────────────── */
  const handleSave = async () => {
    setError('');
    setSuccess('');

    const cpusdNum = Number(cpusd);

    if (isNaN(cpusdNum) || cpusdNum <= 0)                return setError('Coins per USD must be a positive number.');
    if (isNaN(Number(refGlobalPct)) || Number(refGlobalPct) < 0 || Number(refGlobalPct) > 100) return setError('Referral Global Percentage must be between 0 and 100.');
    
    if (earnHoldEnabled) {
      if (isNaN(Number(earnHoldThreshold)) || Number(earnHoldThreshold) < 0) return setError('Earning Hold Threshold must be 0 or greater.');
      if (isNaN(Number(earnHoldDays)) || Number(earnHoldDays) < 0) return setError('Earning Hold Days must be 0 or greater.');
    }

    for (const m of methods) {
      if (isNaN(Number(m.minUSD)) || Number(m.minUSD) <= 0) {
        return setError(`Minimum for "${m.label}" must be a positive number.`);
      }
      if (isNaN(Number(m.feePercent)) || Number(m.feePercent) < 0 || Number(m.feePercent) > 100) {
        return setError(`Fee % for "${m.label}" must be between 0 and 100.`);
      }
    }

    if (cryptoPay.coins.filter((c) => c.enabled).length > MAX_CRYPTO_COINS) return setError(`At most ${MAX_CRYPTO_COINS} crypto coins can be switched on.`);
    for (const c of cryptoPay.coins) {
      if (isNaN(Number(c.minUSD)) || Number(c.minUSD) < 0.01) return setError(`Minimum for ${c.id.toUpperCase()} must be at least 0.01.`);
      if (isNaN(Number(c.feePercent)) || Number(c.feePercent) < 0 || Number(c.feePercent) > 50) return setError(`Fee % for ${c.id.toUpperCase()} must be between 0 and 50.`);
    }

    setSaving(true);
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/admin/settings`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coinsPerUSD: cpusdNum,
          withdrawalMethods: methods.map((m) => ({ ...m, minUSD: Number(m.minUSD), feePercent: Number(m.feePercent) })),
          referralConfig: {
            globalPercentage: Number(refGlobalPct)
          },
          earningHoldConfig: {
            enabled: earnHoldEnabled,
            threshold: Number(earnHoldThreshold),
            holdDays: Number(earnHoldDays)
          },
          rewardEngine: {
            dailyBonusEarnGate: earnGate.map(Number),
            dailyBonusReward: earnReward.map(Number),
          },
          showGlobalStats,
          newUserManual: { manualPayouts: Number(newUser.manualPayouts), manualUSD: Number(newUser.manualUSD) },
          tremendousPayouts: { ...tremendous, brands: tremendous.brands.split(',').map((b) => b.trim()).filter(Boolean) },
          cryptoPayouts: {
            enabled: cryptoPay.enabled,
            autoLimitUSD: Number(cryptoPay.autoLimitUSD),
            autoDailyUSD: Number(cryptoPay.autoDailyUSD),
            coins: cryptoPay.coins.map((c) => ({ id: c.id, enabled: c.enabled, minUSD: Number(c.minUSD), feePercent: Number(c.feePercent) })),
          },
        }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);

      setSettings(data.settings);
      setDirty(false);
      setSuccess('Settings saved successfully!');
      toast.success('Platform settings updated!');
    } catch (err) {
      setError(err.message || 'Failed to save settings');
      toast.error('Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  /* ── Manual Referral Hold Release ──────────────── */
  const handleReleaseHolds = async () => {
    if (releaseLoading) return;
    setReleaseLoading(true);
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(
        `${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/admin/referral-holds/release-now`,
        { method: 'POST', headers: { Authorization: `Bearer ${token}` } }
      );
      const data = await res.json();
      if (!data.success) throw new Error(data.error);
      if (data.releasedCount === 0) {
        toast('No referral holds found to release.', { icon: '💡' });
      } else {
        toast.success(`✅ Released ${data.releasedCount} referral hold(s)! Wallets updated.`);
      }
    } catch (err) {
      toast.error(err.message || 'Failed to release holds');
    } finally {
      setReleaseLoading(false);
    }
  };

  /* ── Manual Earnings Hold Release ──────────────── */
  const handleReleaseEarningsHolds = async () => {
    if (releaseEarningsLoading) return;
    setReleaseEarningsLoading(true);
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(
        `${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/admin/earnings-holds/release-now`,
        { method: 'POST', headers: { Authorization: `Bearer ${token}` } }
      );
      const data = await res.json();
      if (!data.success) throw new Error(data.error);
      if (data.releasedCount === 0) {
        toast('No earnings holds found to release.', { icon: '💡' });
      } else {
        toast.success(`✅ Released ${data.releasedCount} earning hold(s)! Wallets updated.`);
      }
    } catch (err) {
      toast.error(err.message || 'Failed to release earnings holds');
    } finally {
      setReleaseEarningsLoading(false);
    }
  };

  /* ── Cancel / discard changes ───────────────── */
  const handleDiscard = () => {
    if (!settings) return;
    setCpusd(String(settings.coinsPerUSD));
    setMethods(JSON.parse(JSON.stringify(settings.withdrawalMethods)));
    setRefGlobalPct(String(settings.referralConfig?.globalPercentage ?? 5));
    setEarnGate(settings.rewardEngine?.dailyBonusEarnGate ?? Array(30).fill(1000));
    setEarnReward(settings.rewardEngine?.dailyBonusReward ?? Array.from({length: 30}, (_, i) => {
      if (i+1===10) return 500; if(i+1===20) return 1000; if(i+1===30) return 2500; return 100+(i*10);
    }));
    setEarnHoldEnabled(Boolean(settings.earningHoldConfig?.enabled));
    setEarnHoldThreshold(String(settings.earningHoldConfig?.threshold ?? 5000));
    setEarnHoldDays(String(settings.earningHoldConfig?.holdDays ?? 30));
    setShowGlobalStats(Boolean(settings.showGlobalStats));
    setDirty(false);
    setError('');
    setSuccess('');
  };

  /* ── Guard: primary admin only ──────────────── */
  if (!isPrimaryAdmin) {
    return (
      <div>
        <h1 className="admin-page-title">Platform Settings</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '1.5rem', background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: '16px', marginTop: '1rem' }}>
          <FiLock style={{ color: '#DC2626', fontSize: '1.25rem', flexShrink: 0 }} />
          <div>
            <p style={{ color: '#DC2626', fontWeight: 700, fontSize: '0.95rem' }}>Access Restricted</p>
            <p style={{ color: '#6B7280', fontSize: '0.85rem', marginTop: '0.2rem' }}>
              Platform settings are only accessible to the Primary Admin account.
            </p>
          </div>
        </div>
      </div>
    );
  }

  /* ── Loading skeleton ───────────────────────── */
  if (loading) {
    return (
      <div>
        <h1 className="admin-page-title">Platform Settings</h1>
        <p className="admin-page-sub">Fee rates, payout methods, and economy configuration.</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', color: '#6B7280', padding: '3rem', textAlign: 'center', justifyContent: 'center' }}>
          <FiLoader style={{ animation: 'spin 1s linear infinite', fontSize: '1.25rem', color: '#1E2538' }} />
          Loading settings...
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* ── Page Header ──────────────────────────── */}
      <div style={{ marginBottom: '1.75rem' }}>
        <h1 className="admin-page-title" style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <FiSettings style={{ color: '#1E2538' }} />
          Platform Settings
        </h1>
        <p className="admin-page-sub" style={{ marginBottom: 0 }}>
          Adjust withdrawal fees, payout method minimums, and economy rates. Changes take effect immediately for all users.
        </p>
      </div>

      {/* ── Primary Admin Notice ─────────────────── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.75rem 1rem', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: '12px', marginBottom: '1.5rem' }}>
        <FiInfo style={{ color: '#D97706', flexShrink: 0 }} />
        <p style={{ fontSize: '0.82rem', color: '#92400E', margin: 0, fontWeight: 500 }}>
          You are editing as <span style={{ fontWeight: 700 }}>Primary Admin</span>. All changes are recorded in the Audit Log.
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.25rem' }}>

        {/* ── Section 1: Fee & Economy ────────────── */}
        <div className="admin-card" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '1.5rem', paddingBottom: '1rem', borderBottom: '1px solid #E5E7EB' }}>
            <div style={{ width: 32, height: 32, borderRadius: 10, background: '#EFF6FF', color: '#2563EB', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <FiPercent style={{ fontSize: 16 }} />
            </div>
            <div>
              <h3 style={{ color: '#0E0F0C', fontSize: '0.95rem', fontWeight: 700, margin: 0, fontFamily: "'Bricolage Grotesque', sans-serif" }}>Fee & Economy</h3>
              <p style={{ color: '#6B7280', fontSize: '0.75rem', margin: 0 }}>Controls how Coins map to real-world value</p>
            </div>
          </div>

          {/* Coins per USD */}
          <Field
            label="Coins per USD"
            hint="How many platform Coins equal $1 USD. Affects minimum withdrawal calculations."
          >
            <NumberInput
              value={cpusd}
              onChange={(v) => { setCpusd(v); markDirty(); }}
              min={1}
              suffix="per $1"
            />
            {cpusd && !isNaN(Number(cpusd)) && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.6rem', padding: '0.6rem 0.9rem', background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: '10px', fontSize: '0.8rem', color: '#1E40AF', fontFamily: "'Barlow', system-ui, sans-serif" }}>
                <CoinDisplay amount={1000} size={14} compact={false} /> = <span style={{ fontWeight: 700 }}>${(1000 / Number(cpusd)).toFixed(2)} USD</span>
              </div>
            )}
          </Field>

          {/* Show Global Stats Toggle */}
          <div style={{ marginTop: '1.25rem' }}>
            <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#4B5563', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '0.5rem', fontFamily: "'Poppins', sans-serif" }}>
              Show Global Stats
            </label>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.75rem 1rem', background: '#F9FAFB', borderRadius: '12px', border: '1px solid #E5E7EB' }}>
              <div>
                <p style={{ color: '#0E0F0C', fontWeight: 600, fontSize: '0.85rem', margin: 0 }}>Homepage Statistics</p>
                <p style={{ color: '#6B7280', fontSize: '0.75rem', margin: 0 }}>Show "Total Users" and "Total Cashout" on the homepage</p>
              </div>
              <button
                onClick={() => { setShowGlobalStats(!showGlobalStats); markDirty(); }}
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center', gap: '0.35rem' }}
              >
                {showGlobalStats
                  ? <FiToggleRight style={{ fontSize: '1.85rem', color: '#059669' }} />
                  : <FiToggleLeft  style={{ fontSize: '1.85rem', color: '#9CA3AF' }} />
                }
              </button>
            </div>
          </div>
        </div>

        {/* ── Section 2: Referrals ────────────── */}
        <div className="admin-card" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '1.5rem', paddingBottom: '1rem', borderBottom: '1px solid #E5E7EB' }}>
            <div style={{ width: 32, height: 32, borderRadius: 10, background: '#F5F3FF', color: '#7C3AED', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <FiPercent style={{ fontSize: 16 }} />
            </div>
            <div>
              <h3 style={{ color: '#0E0F0C', fontSize: '0.95rem', fontWeight: 700, margin: 0, fontFamily: "'Bricolage Grotesque', sans-serif" }}>Referral System</h3>
              <p style={{ color: '#6B7280', fontSize: '0.75rem', margin: 0 }}>Settings for global referral tracking</p>
            </div>
          </div>

          <Field
            label="Global Referral Percentage"
            hint="The default percentage of earnings users make from their active referrals."
          >
            <NumberInput
              value={refGlobalPct}
              onChange={(v) => { setRefGlobalPct(v); markDirty(); }}
              min={0}
              max={100}
              suffix="%"
            />
          </Field>

          <p style={{ color: '#6B7280', fontSize: '0.8rem', margin: '0 0 1rem 0' }}>
            Hold: a referral earning always has exactly the same hold as the offer earning it comes from (no hold on the offer means it is credited at once). If the offer is charged back, the referral earning is charged back too. There is no separate referral hold setting.
          </p>

          {/* Release Holds Now Button */}
          <div style={{ marginTop: '0.5rem' }}>
            <button
              onClick={handleReleaseHolds}
              disabled={releaseLoading}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.5rem',
                padding: '0.7rem 1rem',
                borderRadius: '12px',
                background: releaseLoading ? '#F3F4F6' : '#ECFDF5',
                border: '1px solid #A7F3D0',
                color: releaseLoading ? '#9CA3AF' : '#059669',
                cursor: releaseLoading ? 'not-allowed' : 'pointer',
                fontSize: '0.85rem',
                fontWeight: 700,
                fontFamily: "'Poppins', sans-serif",
                transition: 'all 0.2s',
              }}
            >
              {releaseLoading
                ? <><FiLoader style={{ animation: 'spin 1s linear infinite' }} /> Releasing...</>
                : <><FiZap style={{ fontSize: '0.95rem' }} /> Force Release All Referral Holds Now</>
              }
            </button>
            <p style={{ fontSize: '0.72rem', color: '#6B7280', marginTop: '0.4rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
              <FiInfo style={{ flexShrink: 0 }} />
              Instantly credits all referral commissions to user wallets.
            </p>
          </div>
        </div>

        {/* ── Section 3: Real Earnings Hold ────────────── */}
        <div className="admin-card" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '1.5rem', paddingBottom: '1rem', borderBottom: '1px solid #E5E7EB' }}>
            <div style={{ width: 32, height: 32, borderRadius: 10, background: '#EFF6FF', color: '#2563EB', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <FiShield style={{ fontSize: 16 }} />
            </div>
            <div>
              <h3 style={{ color: '#0E0F0C', fontSize: '0.95rem', fontWeight: 700, margin: 0, fontFamily: "'Bricolage Grotesque', sans-serif" }}>Earnings Hold System</h3>
              <p style={{ color: '#6B7280', fontSize: '0.75rem', margin: 0 }}>Lock large earnings to protect the economy</p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.75rem 1rem', background: '#F9FAFB', borderRadius: '12px', border: '1px solid #E5E7EB', marginBottom: '1.25rem' }}>
            <div>
              <p style={{ color: '#0E0F0C', fontWeight: 600, fontSize: '0.85rem', margin: 0 }}>Enable Earnings Hold</p>
              <p style={{ color: '#6B7280', fontSize: '0.75rem', margin: 0 }}>Place large offerwall/custom earnings on hold automatically</p>
            </div>
            <button
              onClick={() => { setEarnHoldEnabled(!earnHoldEnabled); markDirty(); }}
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center', gap: '0.35rem' }}
            >
              {earnHoldEnabled
                ? <FiToggleRight style={{ fontSize: '1.85rem', color: '#059669' }} />
                : <FiToggleLeft  style={{ fontSize: '1.85rem', color: '#9CA3AF' }} />
              }
            </button>
          </div>

          <Field
            label="Hold Threshold (Coins)"
            hint="Any single earning equal to or above this amount will be placed on hold."
          >
            <NumberInput
              value={earnHoldThreshold}
              onChange={(v) => { setEarnHoldThreshold(v); markDirty(); }}
              min={0}
              disabled={!earnHoldEnabled}
              suffix="Coins"
            />
          </Field>

          <Field
            label="Holds Duration (Days)"
            hint="Number of days the earning will remain locked before being credited to the wallet."
          >
            <NumberInput
              value={earnHoldDays}
              onChange={(v) => { setEarnHoldDays(v); markDirty(); }}
              min={0}
              disabled={!earnHoldEnabled}
              suffix="Days"
            />
          </Field>

          {/* Release Earnings Holds Now Button */}
          <div style={{ marginTop: '0.5rem' }}>
            <button
              onClick={handleReleaseEarningsHolds}
              disabled={releaseEarningsLoading}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.5rem',
                padding: '0.7rem 1rem',
                borderRadius: '12px',
                background: releaseEarningsLoading ? '#F3F4F6' : '#ECFDF5',
                border: '1px solid #A7F3D0',
                color: releaseEarningsLoading ? '#9CA3AF' : '#059669',
                cursor: releaseEarningsLoading ? 'not-allowed' : 'pointer',
                fontSize: '0.85rem',
                fontWeight: 700,
                fontFamily: "'Poppins', sans-serif",
                transition: 'all 0.2s',
              }}
            >
              {releaseEarningsLoading
                ? <><FiLoader style={{ animation: 'spin 1s linear infinite' }} /> Releasing...</>
                : <><FiZap style={{ fontSize: '0.95rem' }} /> Force Release All Earnings Holds Now</>
              }
            </button>
            <p style={{ fontSize: '0.72rem', color: '#6B7280', marginTop: '0.4rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
              <FiInfo style={{ flexShrink: 0 }} />
              Instantly credits all offerwall/custom earnings on hold to user wallets.
            </p>
          </div>
        </div>

        {/* ── Section 4: Daily Bonus ────────────── */}
        <div className="admin-card" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '1.5rem', paddingBottom: '1rem', borderBottom: '1px solid #E5E7EB' }}>
            <div style={{ width: 32, height: 32, borderRadius: 10, background: '#ECFDF5', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <FiRefreshCw style={{ fontSize: 16 }} />
            </div>
            <div>
              <h3 style={{ color: '#0E0F0C', fontSize: '0.95rem', fontWeight: 700, margin: 0, fontFamily: "'Bricolage Grotesque', sans-serif" }}>Daily Bonus System</h3>
              <p style={{ color: '#6B7280', fontSize: '0.75rem', margin: 0 }}>Configure requirements & rewards for Day 1–30</p>
            </div>
          </div>

          <div style={{ maxHeight: '350px', overflowY: 'auto', paddingRight: '0.5rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '50px 1fr 1fr', gap: '0.5rem', marginBottom: '0.25rem', padding: '0 0.5rem' }}>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#6B7280', textTransform: 'uppercase' }}>Day</div>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#6B7280', textTransform: 'uppercase' }}>Earn Gate</div>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#6B7280', textTransform: 'uppercase' }}>Reward</div>
            </div>
            {Array.from({ length: 30 }).map((_, i) => (
              <div key={`day-${i}`} style={{ display: 'grid', gridTemplateColumns: '50px 1fr 1fr', gap: '0.5rem', alignItems: 'center', background: '#F9FAFB', padding: '0.5rem', borderRadius: '10px', border: '1px solid #E5E7EB' }}>
                <div style={{ fontSize: '0.875rem', color: '#0E0F0C', fontWeight: 700, textAlign: 'center', fontFamily: "'Bricolage Grotesque', sans-serif" }}>{i + 1}</div>
                <input
                  type="number"
                  value={earnGate[i] ?? 1000}
                  onChange={(e) => {
                    const newGate = [...earnGate];
                    newGate[i] = Number(e.target.value);
                    setEarnGate(newGate);
                    markDirty();
                  }}
                  className="admin-input"
                  style={{ width: '100%', fontSize: '0.85rem', padding: '0.4rem 0.6rem' }}
                />
                <input
                  type="number"
                  value={earnReward[i] ?? 100}
                  onChange={(e) => {
                    const newReward = [...earnReward];
                    newReward[i] = Number(e.target.value);
                    setEarnReward(newReward);
                    markDirty();
                  }}
                  className="admin-input"
                  style={{ width: '100%', fontSize: '0.85rem', padding: '0.4rem 0.6rem' }}
                />
              </div>
            ))}
          </div>
        </div>
        
        {/* Tremendous automatic payouts */}
        <div style={{ background: '#FFFFFF', border: '1px solid #E5E7EB', borderRadius: 16, padding: '1.25rem', marginBottom: '1.25rem' }}>
          <h3 style={{ color: '#0E0F0C', fontSize: '0.95rem', fontWeight: 700, margin: 0, fontFamily: "'Bricolage Grotesque', sans-serif" }}>Tremendous Payouts</h3>
          <p style={{ color: '#6B7280', fontSize: '0.75rem', margin: '4px 0 12px' }}>When on, users see the options of their IP country. PayPal, bank, Visa and gift cards come from Tremendous. Litecoin keeps its own minimum and fee here.</p>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem', color: '#0E0F0C', fontWeight: 600, marginBottom: 12 }}>
            <input id="tremendous-enabled" type="checkbox" checked={tremendous.enabled} onChange={(e) => updateTremendous('enabled', e.target.checked)} /> Automatic payouts on
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.75rem' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.75rem', color: '#6B7280', fontWeight: 600 }}>Automatic up to ($ per request)
              <input type="number" min="0" value={tremendous.autoLimitUSD} onChange={(e) => updateTremendous('autoLimitUSD', e.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #E5E7EB', fontSize: '0.85rem' }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.75rem', color: '#6B7280', fontWeight: 600 }}>Automatic per user in 24 h ($, 0 = no cap)
              <input type="number" min="0" value={tremendous.autoDailyUSD} onChange={(e) => updateTremendous('autoDailyUSD', e.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #E5E7EB', fontSize: '0.85rem' }} />
            </label>
            {Object.entries(TREMENDOUS_FEES).map(([kind, name]) => (
              <label key={kind} style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.75rem', color: '#6B7280', fontWeight: 600 }}>Fee {name} (%)
                <input type="number" min="0" max="50" value={tremendous.fees[kind]} onChange={(e) => updateTremendous('fees', { ...tremendous.fees, [kind]: e.target.value })} style={{ width: '100%', boxSizing: 'border-box', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #E5E7EB', fontSize: '0.85rem' }} />
              </label>
            ))}
          </div>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.75rem', color: '#6B7280', fontWeight: 600, marginTop: 12, maxWidth: 360 }}>Tremendous campaign ID (branded payout e-mail, optional)
            <input type="text" maxLength={20} value={tremendous.campaignId} onChange={(e) => updateTremendous('campaignId', e.target.value.toUpperCase())} placeholder="e.g. ABCD1234 (empty = Tremendous default look)" style={{ width: '100%', boxSizing: 'border-box', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #E5E7EB', fontSize: '0.85rem' }} />
          </label>
          {(() => {
            const lc = methods.find((m) => m.id === 'litecoin');
            if (!lc) return null;
            const box = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.75rem', color: '#6B7280', fontWeight: 600 };
            const input = { width: '100%', boxSizing: 'border-box', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #E5E7EB', fontSize: '0.85rem' };
            return (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.75rem', marginTop: 12 }}>
                <label style={box}>Litecoin minimum ($)
                  <input type="number" min="0" step="0.01" value={lc.minUSD} onChange={(e) => updateMethod('litecoin', 'minUSD', e.target.value)} style={input} />
                </label>
                <label style={box}>Litecoin fee (%)
                  <input type="number" min="0" max="100" step="0.5" value={lc.feePercent} onChange={(e) => updateMethod('litecoin', 'feePercent', e.target.value)} style={input} />
                </label>
              </div>
            );
          })()}
          <div style={{ marginTop: 14 }}>
            <div style={{ fontSize: '0.75rem', color: '#6B7280', fontWeight: 600, marginBottom: 6 }}>Gift card brands shown</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              {tremendous.brands.split(',').map((b) => b.trim()).filter(Boolean).map((brand, i, all) => (
                <span key={brand} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 999, background: '#F3F4F6', fontSize: '0.8rem', fontWeight: 600, color: '#0E0F0C' }}>
                  {brand}
                  <button type="button" aria-label={`Remove ${brand}`} onClick={() => updateTremendous('brands', all.filter((x) => x !== brand).join(', '))} style={{ border: 0, background: 'none', color: '#B91C1C', fontWeight: 700, cursor: 'pointer', padding: 0 }}>×</button>
                </span>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input type="text" value={newBrand} onChange={(e) => setNewBrand(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.nextSibling.click(); } }} placeholder="e.g. Amazon" style={{ flex: 1, boxSizing: 'border-box', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #E5E7EB', fontSize: '0.85rem' }} />
              <button type="button" onClick={() => {
                const name = newBrand.trim();
                const current = tremendous.brands.split(',').map((b) => b.trim()).filter(Boolean);
                if (name && !current.some((b) => b.toLowerCase() === name.toLowerCase())) updateTremendous('brands', [...current, name].join(', '));
                setNewBrand('');
              }} style={{ padding: '0.5rem 0.9rem', borderRadius: 8, border: 0, background: '#24324D', color: '#FFFFFF', fontWeight: 600, fontSize: '0.85rem', cursor: 'pointer' }}>Add</button>
            </div>
          </div>
        </div>

        {/* New users: first payouts are always manual (all payout methods) */}
        <div style={{ gridColumn: '1 / -1', background: '#FFFFFF', border: '1px solid #E5E7EB', borderRadius: 16, padding: '1.25rem', marginBottom: '1.25rem' }}>
          <h3 style={{ color: '#0E0F0C', fontSize: '0.95rem', fontWeight: 700, margin: 0, fontFamily: "'Bricolage Grotesque', sans-serif" }}>New users: first payouts manual</h3>
          <p style={{ color: '#6B7280', fontSize: '0.75rem', margin: '4px 0 12px', maxWidth: 820, lineHeight: 1.5 }}>Until a user has this many completed payouts, or has been paid this many dollars (whichever is reached first), every payout of that user waits for an admin, even when it is under the automatic limit. Counts completed payouts of every method. 0 switches one of the two off; both 0 = no such rule. Applies to Tremendous and crypto.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.75rem', maxWidth: 560 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.75rem', color: '#6B7280', fontWeight: 600 }}>Manual until this many payouts are completed (0 = off)
              <input type="number" min="0" step="1" value={newUser.manualPayouts} onChange={(e) => updateNewUser('manualPayouts', e.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #E5E7EB', fontSize: '0.85rem' }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.75rem', color: '#6B7280', fontWeight: 600 }}>Or until this many dollars are paid out ($, 0 = off)
              <input type="number" min="0" step="1" value={newUser.manualUSD} onChange={(e) => updateNewUser('manualUSD', e.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #E5E7EB', fontSize: '0.85rem' }} />
            </label>
          </div>
        </div>

        {/* Crypto payouts (NOWPayments): coin list for the users. Sending comes in a later step. */}
        <div style={{ gridColumn: '1 / -1', background: '#FFFFFF', border: '1px solid #E5E7EB', borderRadius: 16, padding: '1.25rem', marginBottom: '1.25rem' }}>
          <h3 style={{ color: '#0E0F0C', fontSize: '0.95rem', fontWeight: 700, margin: 0, fontFamily: "'Bricolage Grotesque', sans-serif" }}>Crypto Payouts</h3>
          <p style={{ color: '#6B7280', fontSize: '0.75rem', margin: '4px 0 12px', maxWidth: 820, lineHeight: 1.5 }}>When on, the Crypto section of the withdraw page shows the coins ticked below (at most {MAX_CRYPTO_COINS}) instead of the single Litecoin tile. Off = Litecoin works as before. With NOWPayments set up on the server, requests up to the automatic limit are paid at once; bigger ones wait for an admin, and approving sends them (TXID comes from NOWPayments). Without it, requests wait and the TXID is typed in when approving.</p>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem', color: '#0E0F0C', fontWeight: 600, marginBottom: 12 }}>
            <input id="crypto-enabled" type="checkbox" checked={cryptoPay.enabled} onChange={(e) => updateCrypto('enabled', e.target.checked)} /> Crypto coins on
          </label>
          <div style={{ fontSize: '0.75rem', color: cryptoPay.coins.filter((c) => c.enabled).length > MAX_CRYPTO_COINS ? '#B91C1C' : '#6B7280', fontWeight: 600, marginBottom: 8 }} data-testid="crypto-coin-count">
            {cryptoPay.coins.filter((c) => c.enabled).length} of {MAX_CRYPTO_COINS} coins on
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 560 }}>
            {cryptoPay.coins.map((coin) => (
              <div key={coin.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(150px, 1.3fr) repeat(2, minmax(100px, 1fr))', gap: '0.75rem', alignItems: 'end', paddingBottom: 10, borderBottom: '1px solid #F3F4F6' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem', color: '#0E0F0C', fontWeight: 600, paddingBottom: '0.5rem' }}>
                  <input type="checkbox" checked={coin.enabled} onChange={(e) => updateCryptoCoin(coin.id, 'enabled', e.target.checked)} />
                  {CRYPTO_COINS.find((c) => c.id === coin.id)?.label || coin.id}
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.75rem', color: '#6B7280', fontWeight: 600 }}>Minimum ($)
                  <input type="number" min="0.01" step="0.01" value={coin.minUSD} onChange={(e) => updateCryptoCoin(coin.id, 'minUSD', e.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #E5E7EB', fontSize: '0.85rem' }} />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.75rem', color: '#6B7280', fontWeight: 600 }}>Fee (%)
                  <input type="number" min="0" max="50" step="0.5" value={coin.feePercent} onChange={(e) => updateCryptoCoin(coin.id, 'feePercent', e.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #E5E7EB', fontSize: '0.85rem' }} />
                </label>
              </div>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.75rem', marginTop: 14, maxWidth: 560 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.75rem', color: '#6B7280', fontWeight: 600 }}>Automatic up to ($ per request, 0 = every request waits for an admin)
              <input type="number" min="0" value={cryptoPay.autoLimitUSD} onChange={(e) => updateCrypto('autoLimitUSD', e.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #E5E7EB', fontSize: '0.85rem' }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.75rem', color: '#6B7280', fontWeight: 600 }}>Automatic per user in 24 h ($, 0 = no cap)
              <input type="number" min="0" value={cryptoPay.autoDailyUSD} onChange={(e) => updateCrypto('autoDailyUSD', e.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #E5E7EB', fontSize: '0.85rem' }} />
            </label>
          </div>
        </div>

      </div>

      {/* ── Error / Success Banners ──────────────── */}
      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginTop: '1.25rem', padding: '0.85rem 1.1rem', background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: '12px', color: '#DC2626', fontSize: '0.85rem', fontWeight: 500 }}
          >
            <FiAlertCircle style={{ flexShrink: 0 }} /> {error}
          </motion.div>
        )}
        {success && (
          <motion.div
            initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginTop: '1.25rem', padding: '0.85rem 1.1rem', background: '#ECFDF5', border: '1px solid #A7F3D0', borderRadius: '12px', color: '#059669', fontSize: '0.85rem', fontWeight: 500 }}
          >
            <FiCheckCircle style={{ flexShrink: 0 }} /> {success}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Action Bar ──────────────────────────── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginTop: '1.5rem', padding: '1rem 1.25rem', background: '#FFFFFF', border: '1px solid #E5E7EB', borderRadius: '16px', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          {dirty && (
            <motion.span
              initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
              style={{ fontSize: '0.8rem', color: '#D97706', display: 'flex', alignItems: 'center', gap: '0.35rem', fontWeight: 600 }}
            >
              <FiEdit2 style={{ fontSize: '0.75rem' }} /> Unsaved changes
            </motion.span>
          )}
          {!dirty && settings && (
            <span style={{ fontSize: '0.8rem', color: '#6B7280', fontWeight: 500 }}>
              Last saved: {new Date(settings.updatedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: '0.6rem' }}>
          <button
            id="settings-refresh-btn"
            className="action-btn"
            onClick={fetchSettings}
            disabled={loading || saving}
            style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', height: '40px', padding: '0 1rem' }}
          >
            <FiRefreshCw className={loading ? 'spin' : ''} /> Discard & Refresh
          </button>

          {dirty && (
            <button
              id="settings-discard-btn"
              className="action-btn"
              onClick={handleDiscard}
              disabled={saving}
              style={{ height: '40px', padding: '0 1rem' }}
            >
              Cancel
            </button>
          )}

          <button
            id="settings-save-btn"
            onClick={handleSave}
            disabled={!dirty || saving}
            style={{
              display: 'flex', alignItems: 'center', gap: '0.4rem',
              padding: '0 1.25rem', borderRadius: '10px', height: '40px',
              background: dirty ? '#1E2538' : '#F3F4F6',
              border: `1px solid ${dirty ? '#1E2538' : '#E5E7EB'}`,
              color: dirty ? '#FFFFFF' : '#9CA3AF',
              cursor: dirty && !saving ? 'pointer' : 'not-allowed',
              fontSize: '0.85rem', fontWeight: 600, fontFamily: "'Poppins', sans-serif",
              transition: 'all 0.2s',
              boxShadow: dirty ? '0 4px 12px rgba(30,37,56,0.2)' : 'none',
            }}
          >
            {saving
              ? <><FiLoader style={{ animation: 'spin 1s linear infinite' }} /> Saving...</>
              : <><FiSave /> Save Settings</>
            }
          </button>
        </div>
      </div>
    </div>
  );
};

export default AdminSettings;
