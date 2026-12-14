import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import {
  FiBox, FiToggleLeft, FiToggleRight,
  FiAlertCircle, FiLoader, FiAlertTriangle
} from 'react-icons/fi';
import { getConversionControl, describeMultiplierExample } from '../../utils/offerwallConversion';

const NumberInput = ({ value, onChange, min, max, step = 1, prefix, suffix, disabled }) => (
  <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
    {prefix && (
      <span style={{ position: 'absolute', left: '0.75rem', color: '#6B7280', fontSize: '0.85rem', pointerEvents: 'none' }}>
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
        paddingLeft: prefix ? '2rem' : '0.875rem',
        paddingRight: suffix ? '3rem' : '0.875rem',
        width: '100%',
        fontFamily: "'Barlow', system-ui, sans-serif",
        fontFeatureSettings: "'zero' 0",
        fontVariantNumeric: 'normal',
        fontSize: '0.95rem',
        fontWeight: 600,
        color: '#0E0F0C',
        background: '#FFFFFF',
        border: '1px solid #D1D5DB',
        borderRadius: '10px',
      }}
    />
    {suffix && (
      <span style={{ position: 'absolute', right: '0.75rem', color: '#6B7280', fontSize: '0.82rem', pointerEvents: 'none', fontFamily: "'Barlow', system-ui, sans-serif" }}>
        {suffix}
      </span>
    )}
  </div>
);

const parseOrderValue = (raw) => {
  if (raw === '' || raw === null || raw === undefined) return undefined;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0) return null;
  return parsed;
};

// Fields are only editable for providers whose user-side wall builder actually
// consumes them, so admin never saves a control that has no effect.
const IFRAME_URL_PROVIDERS = new Set(['lootably', 'primeearn', 'torox', 'revu', 'adtowall', 'adgem', 'ayet', 'adscend']);
const OFFERWALL_URL_PROVIDERS = new Set(['lootably']);
const PLACEMENT_ID_PROVIDERS = new Set(['lootably']);

const providerFieldNote = (providerId, field) => {
  if (providerId === 'cpx') return 'The CPX link is signed on the server (CPX_APP_ID, CPX_HASH_KEY).';
  if (providerId === 'arcscale') return 'The ArcScale link is signed on the server (ARCSCALE_WALL_TOKEN, ARCSCALE_SIGNING_KEY).';
  if (providerId === 'goodpicks') return 'Goodpicks is a branded Direct Offers area; no URL config.';
  if (field === 'offerwallUrl' || field === 'placementId') return 'Used by Lootably only.';
  return 'Not configurable for this provider.';
};

const ProviderCard = ({ provider, onUpdate, loadingProvider }) => {
  const [enabled, setEnabled] = useState(provider.enabled);
  const [ratio, setRatio] = useState(String(provider.conversionRatio || 1.0));
  const [order, setOrder] = useState(provider.order != null ? String(provider.order) : '');
  const [holdEnabled, setHoldEnabled] = useState(Boolean(provider.holdEnabled));
  const [holdDays, setHoldDays] = useState(String(provider.holdDays ?? 30));
  const [holdThreshold, setHoldThreshold] = useState(String(provider.holdThreshold ?? 0));
  const [label, setLabel] = useState(provider.label || '');
  const [iframeUrl, setIframeUrl] = useState(provider.iframeUrl || '');
  const [offerwallUrl, setOfferwallUrl] = useState(provider.offerwallUrl || '');
  const [placementId, setPlacementId] = useState(provider.placementId || '');
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setEnabled(provider.enabled);
    setRatio(String(provider.conversionRatio || 1.0));
    setOrder(provider.order != null ? String(provider.order) : '');
    setHoldEnabled(Boolean(provider.holdEnabled));
    setHoldDays(String(provider.holdDays ?? 30));
    setHoldThreshold(String(provider.holdThreshold ?? 0));
    setLabel(provider.label || '');
    setIframeUrl(provider.iframeUrl || '');
    setOfferwallUrl(provider.offerwallUrl || '');
    setPlacementId(provider.placementId || '');
    setDirty(false);
  }, [provider]);

  const supportsIframeUrl = IFRAME_URL_PROVIDERS.has(provider.id);
  const supportsOfferwallUrl = OFFERWALL_URL_PROVIDERS.has(provider.id);
  const supportsPlacementId = PLACEMENT_ID_PROVIDERS.has(provider.id);
  const conversionControl = getConversionControl(provider.id);
  const usesRatio = conversionControl.showRatioInput;

  const handleRatioChange = (val) => {
    setRatio(val);
    setDirty(true);
  };

  const handleOrderChange = (val) => {
    setOrder(val);
    setDirty(true);
  };

  const buildUpdates = (overrides = {}) => {
    const parsedOrder = parseOrderValue(order);
    if (parsedOrder === null) {
      toast.error('Display order must be a non-negative integer');
      return null;
    }
    const parsedHoldDays = Number(holdDays);
    const parsedHoldThreshold = Number(holdThreshold);
    if (holdEnabled && (!Number.isInteger(parsedHoldDays) || parsedHoldDays < 0)) {
      toast.error('Hold days must be a non-negative integer');
      return null;
    }
    if (holdEnabled && (!Number.isInteger(parsedHoldThreshold) || parsedHoldThreshold < 0)) {
      toast.error('Hold threshold must be a non-negative integer');
      return null;
    }
    const trimmedLabel = label.trim();
    return {
      ...(usesRatio ? { conversionRatio: Number(ratio) } : {}),
      ...(parsedOrder === undefined ? {} : { order: parsedOrder }),
      holdEnabled,
      holdDays: Number.isInteger(parsedHoldDays) && parsedHoldDays >= 0 ? parsedHoldDays : 0,
      holdThreshold: Number.isInteger(parsedHoldThreshold) && parsedHoldThreshold >= 0 ? parsedHoldThreshold : 0,
      // Label is editable for all providers (skip if blank to preserve existing).
      ...(trimmedLabel ? { label: trimmedLabel } : {}),
      // URL/placement only for providers whose runtime actually uses them.
      ...(supportsIframeUrl ? { iframeUrl: iframeUrl.trim() } : {}),
      ...(supportsOfferwallUrl ? { offerwallUrl: offerwallUrl.trim() } : {}),
      ...(supportsPlacementId ? { placementId: placementId.trim() } : {}),
      ...overrides,
    };
  };

  const handleToggle = () => {
    const updates = buildUpdates({ enabled: !enabled });
    if (updates) onUpdate(provider.id, updates);
  };

  const handleSaveRatio = () => {
    if (usesRatio && (isNaN(Number(ratio)) || Number(ratio) <= 0)) {
      toast.error('Multiplier must be a positive number');
      return;
    }
    const updates = buildUpdates({ enabled });
    if (updates) onUpdate(provider.id, updates);
  };

  const isLoading = loadingProvider === provider.id;
  const readiness = provider.providerConfig?.readiness || 'legacy_provider';
  const readinessLabel = readiness === 'generic_tracking_ready'
    ? 'Generic tracking ready'
    : readiness === 'configured_paused'
    ? 'Configured, paused'
    : 'Legacy route';

  return (
    <motion.div
      layout
      style={{
        padding: '1.25rem',
        background: '#FFFFFF',
        border: `1px solid ${enabled ? '#CBD5E1' : '#E5E7EB'}`,
        borderRadius: '16px',
        boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 1px 2px rgba(0,0,0,0.02)',
        transition: 'all 0.2s',
        opacity: enabled || isLoading ? 1 : 0.65,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.875rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <span style={{
            width: 36, height: 36, borderRadius: 10, background: '#F5F3FF',
            border: '1px solid #DDD6FE', display: 'inline-flex',
            alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem', color: '#7C3AED'
          }}>
            <FiBox />
          </span>
          <div>
            <p style={{ color: '#0E0F0C', fontWeight: 700, fontSize: '0.95rem', margin: 0, textTransform: 'capitalize', fontFamily: "'Bricolage Grotesque', sans-serif" }}>
              {provider.label || provider.name || provider.id}
            </p>
            {!provider.secretConfigured && (
              <p style={{ color: '#DC2626', fontSize: '0.75rem', margin: '2px 0 0 0', display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 500 }}>
                <FiAlertTriangle /> Missing Secret in .env
              </p>
            )}
            {provider.id === 'lootably' && (
              <p style={{ color: provider.webhookConfigured && provider.webhookEnabled ? '#059669' : '#B45309', fontSize: '0.72rem', margin: '3px 0 0', fontWeight: 600 }}>
                {provider.webhookConfigured
                  ? (provider.webhookEnabled ? 'Secure webhook active' : 'Webhook configured; server activation is off')
                  : 'Webhook setup incomplete; rewards stay disabled'}
              </p>
            )}
            <p style={{ color: readiness === 'generic_tracking_ready' ? '#34d399' : '#94a3b8', fontSize: '0.68rem', margin: '2px 0 0' }}>
              {readinessLabel}{provider.providerConfig?.securityMethod ? ` · ${provider.providerConfig.securityMethod}` : ''}
            </p>
          </div>
        </div>

        <button
          onClick={handleToggle}
          disabled={isLoading}
          style={{ background: 'none', border: 'none', cursor: isLoading ? 'not-allowed' : 'pointer', padding: 0, display: 'flex', alignItems: 'center', gap: '0.35rem' }}
        >
          {enabled
            ? <FiToggleRight style={{ fontSize: '1.75rem', color: '#10B981' }} />
            : <FiToggleLeft style={{ fontSize: '1.75rem', color: '#9CA3AF' }} />
          }
          <span style={{ fontSize: '0.75rem', color: enabled ? '#059669' : '#6B7280', fontWeight: 700 }}>
            {enabled ? 'ON' : 'OFF'}
          </span>
        </button>
      </div>

      {!usesRatio ? (
        <div data-testid="conversion-note" style={{ marginTop: '1rem', padding: '0.85rem', background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
          <div>
            <p style={{ color: '#1E3A8A', fontWeight: 700, fontSize: '0.78rem', margin: 0 }}>{conversionControl.title}</p>
            <p style={{ color: '#1E40AF', fontSize: '0.72rem', lineHeight: 1.5, margin: '0.35rem 0 0' }}>
              {conversionControl.note}
            </p>
          </div>
          {dirty && (
            <button
              onClick={handleSaveRatio}
              disabled={isLoading}
              style={{ height: '40px', padding: '0 1.25rem', borderRadius: '10px', background: '#1E2538', border: 'none', color: 'white', fontSize: '0.82rem', fontWeight: 700, cursor: isLoading ? 'not-allowed' : 'pointer', flexShrink: 0 }}
            >
              {isLoading ? <FiLoader className="spin" /> : 'Save'}
            </button>
          )}
        </div>
      ) : (
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '0.75rem', marginTop: '1rem' }}>
        <div style={{ flex: 1 }}>
          <label style={{ display: 'block', fontSize: '0.7rem', color: '#6B7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.35rem' }}>
            Provider-specific multiplier
          </label>
          <NumberInput
            value={ratio}
            onChange={handleRatioChange}
            min={0.1}
            step={0.1}
            disabled={!enabled || isLoading}
          />
        </div>
        {dirty && (
          <button
            onClick={handleSaveRatio}
            disabled={isLoading}
            style={{
              height: '40px',
              padding: '0 1.25rem',
              borderRadius: '10px',
              background: '#1E2538',
              border: 'none',
              color: 'white',
              fontSize: '0.82rem',
              fontWeight: 700,
              cursor: isLoading ? 'not-allowed' : 'pointer',
              boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
            }}
          >
            {isLoading ? <FiLoader className="spin" /> : 'Save'}
          </button>
        )}
      </div>
      )}
      <div style={{ marginTop: '1rem' }}>
        <label style={{ display: 'block', fontSize: '0.7rem', color: '#6B7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.35rem' }}>
          Display Order
        </label>
        <NumberInput
          value={order}
          onChange={handleOrderChange}
          min={0}
          step={1}
          disabled={isLoading}
        />
        <p style={{ fontSize: '0.68rem', color: '#9CA3AF', margin: '0.35rem 0 0' }}>
          Lower shows first. Leave blank to keep the current position.
        </p>
      </div>

      <div style={{ marginTop: '1rem' }}>
        <label style={{ display: 'block', fontSize: '0.7rem', color: '#6B7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.35rem' }}>
          Provider Name
        </label>
        <input
          className="admin-input"
          value={label}
          onChange={(e) => { setLabel(e.target.value); setDirty(true); }}
          disabled={isLoading}
          style={{ width: '100%' }}
        />
      </div>

      <div style={{ marginTop: '1rem', padding: '0.85rem', background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: '12px' }}>
        <p style={{ color: '#0E0F0C', fontWeight: 600, fontSize: '0.82rem', margin: 0 }}>Wall URL / Placement</p>
        <p style={{ color: '#6B7280', fontSize: '0.7rem', margin: '2px 0 0' }}>
          Only fields the user-side wall actually uses are editable.
        </p>

        <div style={{ marginTop: '0.7rem' }}>
          <label style={{ display: 'block', fontSize: '0.68rem', color: '#6B7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.35rem' }}>
            Iframe URL
          </label>
          <input
            className="admin-input"
            value={supportsIframeUrl ? iframeUrl : (provider.iframeUrl || '')}
            onChange={(e) => { setIframeUrl(e.target.value); setDirty(true); }}
            disabled={!supportsIframeUrl || isLoading}
            placeholder="https://..."
            style={{ width: '100%', opacity: supportsIframeUrl ? 1 : 0.6 }}
          />
          {!supportsIframeUrl && (
            <p style={{ fontSize: '0.68rem', color: '#9CA3AF', margin: '0.3rem 0 0' }}>{providerFieldNote(provider.id, 'iframeUrl')}</p>
          )}
        </div>

        <div style={{ marginTop: '0.7rem' }}>
          <label style={{ display: 'block', fontSize: '0.68rem', color: '#6B7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.35rem' }}>
            Offerwall URL
          </label>
          <input
            className="admin-input"
            value={supportsOfferwallUrl ? offerwallUrl : (provider.offerwallUrl || '')}
            onChange={(e) => { setOfferwallUrl(e.target.value); setDirty(true); }}
            disabled={!supportsOfferwallUrl || isLoading}
            placeholder="https://..."
            style={{ width: '100%', opacity: supportsOfferwallUrl ? 1 : 0.6 }}
          />
          {!supportsOfferwallUrl && (
            <p style={{ fontSize: '0.68rem', color: '#9CA3AF', margin: '0.3rem 0 0' }}>{providerFieldNote(provider.id, 'offerwallUrl')}</p>
          )}
        </div>

        <div style={{ marginTop: '0.7rem' }}>
          <label style={{ display: 'block', fontSize: '0.68rem', color: '#6B7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.35rem' }}>
            Placement ID
          </label>
          <input
            className="admin-input"
            value={supportsPlacementId ? placementId : (provider.placementId || '')}
            onChange={(e) => { setPlacementId(e.target.value); setDirty(true); }}
            disabled={!supportsPlacementId || isLoading}
            placeholder="e.g. 12345"
            style={{ width: '100%', opacity: supportsPlacementId ? 1 : 0.6 }}
          />
          {!supportsPlacementId && (
            <p style={{ fontSize: '0.68rem', color: '#9CA3AF', margin: '0.3rem 0 0' }}>{providerFieldNote(provider.id, 'placementId')}</p>
          )}
        </div>
      </div>

      <div style={{ marginTop: '1rem', padding: '0.85rem', background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
          <div>
            <p style={{ color: '#0E0F0C', fontWeight: 600, fontSize: '0.82rem', margin: 0 }}>Custom Hold Period</p>
            <p style={{ color: '#6B7280', fontSize: '0.7rem', margin: '2px 0 0' }}>
              Overrides the global Earnings Hold settings for this provider. When off, global settings are used.
            </p>
          </div>
          <button
            type="button"
            onClick={() => { setHoldEnabled(!holdEnabled); setDirty(true); }}
            disabled={isLoading}
            style={{ background: 'none', border: 'none', cursor: isLoading ? 'not-allowed' : 'pointer', padding: 0, display: 'flex', alignItems: 'center', gap: '0.35rem' }}
          >
            {holdEnabled
              ? <FiToggleRight style={{ fontSize: '1.5rem', color: '#10B981' }} />
              : <FiToggleLeft style={{ fontSize: '1.5rem', color: '#9CA3AF' }} />
            }
            <span style={{ fontSize: '0.7rem', color: holdEnabled ? '#059669' : '#6B7280', fontWeight: 700 }}>
              {holdEnabled ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>

        {holdEnabled ? (
          <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.75rem' }}>
            <div style={{ flex: 1 }}>
              <label style={{ display: 'block', fontSize: '0.68rem', color: '#6B7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.35rem' }}>
                Hold Days
              </label>
              <NumberInput
                value={holdDays}
                onChange={(v) => { setHoldDays(v); setDirty(true); }}
                min={0}
                step={1}
                disabled={isLoading}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label style={{ display: 'block', fontSize: '0.68rem', color: '#6B7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.35rem' }}>
                Hold Threshold (Coins)
              </label>
              <NumberInput
                value={holdThreshold}
                onChange={(v) => { setHoldThreshold(v); setDirty(true); }}
                min={0}
                step={1}
                disabled={isLoading}
              />
            </div>
          </div>
        ) : (
          <p style={{ fontSize: '0.7rem', color: '#9CA3AF', margin: '0.6rem 0 0' }}>
            Global fallback: configure it in Platform Settings → Earnings Hold System.
          </p>
        )}
        {holdEnabled && (
          <p style={{ fontSize: '0.68rem', color: '#9CA3AF', margin: '0.45rem 0 0' }}>
            Set days to 0 for instant credit with no hold.
          </p>
        )}
      </div>

      {conversionControl.showFormula && (
        <div data-testid="conversion-formula" style={{ fontSize: '0.75rem', color: '#6B7280', marginTop: '0.75rem', padding: '0.5rem 0.75rem', background: '#F9FAFB', border: '1px solid #F3F4F6', borderRadius: '8px', fontFamily: "'Barlow', system-ui, sans-serif", fontFeatureSettings: "'zero' 0" }}>
          <p style={{ margin: 0 }}>{conversionControl.note}</p>
          {Number(ratio) > 0 && (
            <p style={{ margin: '0.35rem 0 0' }}>{describeMultiplierExample(ratio)}</p>
          )}
          <p style={{ margin: '0.35rem 0 0', color: '#B45309', fontWeight: 600 }}>{conversionControl.integrationStatus}</p>
        </div>
      )}
    </motion.div>
  );
};

const AdminOfferwalls = () => {
  const { currentUser, isPrimaryAdmin, mongoUser } = useAuth();
  const [providers, setProviders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingProvider, setLoadingProvider] = useState(null);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('all');

  const fetchProviders = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const token = await currentUser.getIdToken();
      const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/admin/offerwall-providers`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);
      setProviders(data.providers || []);
    } catch (err) {
      setError(err.message || 'Failed to loaded offerwalls');
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => { fetchProviders(); }, [fetchProviders]);

  const updateProvider = async (providerId, updates) => {
    try {
      setLoadingProvider(providerId);
      const token = await currentUser.getIdToken();
      const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/admin/offerwalls/${providerId}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);

      setProviders(prev => prev.map(p => p.id === providerId ? { ...p, ...updates } : p));
      toast.success(`${providerId} updated!`);
    } catch (err) {
      toast.error(err.message || 'Update failed');
    } finally {
      setLoadingProvider(null);
    }
  };

  const canManage = isPrimaryAdmin || mongoUser?.adminPermissions?.includes('manage_offerwalls');

  const sortedProviders = [...providers].sort((a, b) => {
    const aOrder = Number.isFinite(a.order) ? a.order : Number.MAX_SAFE_INTEGER;
    const bOrder = Number.isFinite(b.order) ? b.order : Number.MAX_SAFE_INTEGER;
    if (aOrder !== bOrder) return aOrder - bOrder;
    return String(a.id).localeCompare(String(b.id));
  });

  // Goodpicks is a branded Direct Offer (category 'gaming') and Lootably is a
  // mixed survey/gaming wall. Show both in the admin Surveys tab while keeping
  // their configured categories unchanged; Lootably also stays in Gaming & App.
  const visibleProviders = sortedProviders.filter((p) => {
    if (activeTab === 'all') return true;
    const isSurvey = p.category === 'surveys';
    const isGoodpicks = p.id === 'goodpicks';
    const isLootably = p.id === 'lootably';
    if (activeTab === 'surveys') return isSurvey || isGoodpicks || isLootably;
    return !isSurvey || isGoodpicks; // gaming & app
  });

  const tabCounts = {
    all: sortedProviders.length,
    gaming: sortedProviders.filter((p) => p.category !== 'surveys' || p.id === 'goodpicks').length,
    surveys: sortedProviders.filter((p) => p.category === 'surveys' || p.id === 'goodpicks' || p.id === 'lootably').length,
  };

  if (!canManage) {
    return (
      <div>
        <h1 className="admin-page-title">Offerwalls</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '1.5rem', background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: '16px', marginTop: '1rem' }}>
          <FiAlertCircle style={{ color: '#DC2626', fontSize: '1.25rem' }} />
          <p style={{ color: '#B91C1C', fontWeight: 600 }}>Access Restricted. You need 'manage_offerwalls' permission.</p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div>
        <h1 className="admin-page-title">Offerwalls Management</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', color: '#6B7280', padding: '3rem', justifyContent: 'center' }}>
          <FiLoader style={{ animation: 'spin 1s linear infinite', fontSize: '1.1rem' }} /> Loading...
        </div>
      </div>
    );
  }

  return (
    <div>
      <div style={{ marginBottom: '1.75rem' }}>
        <h1 className="admin-page-title" style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <FiBox style={{ color: '#7C3AED' }} />
          Offerwalls Management
        </h1>
        <p className="admin-page-sub">
          Manage provider settings and coin conversion behavior.
        </p>
      </div>

      {error && (
        <div style={{ marginBottom: '1rem', padding: '1rem', background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: '12px', color: '#DC2626', display: 'flex', alignItems: 'center' }}>
          <FiAlertCircle style={{ flexShrink: 0, marginRight: '0.5rem' }} /> {error}
        </div>
      )}

      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
        {[['all', 'All'], ['gaming', 'Gaming & App'], ['surveys', 'Surveys']].map(([key, tabLabel]) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveTab(key)}
            style={{
              padding: '0.5rem 0.9rem',
              borderRadius: '10px',
              border: `1px solid ${activeTab === key ? '#7C3AED' : '#E5E7EB'}`,
              background: activeTab === key ? '#F5F3FF' : '#FFFFFF',
              color: activeTab === key ? '#6D28D9' : '#374151',
              fontWeight: 700,
              fontSize: '0.82rem',
              cursor: 'pointer',
            }}
          >
            {tabLabel} ({tabCounts[key]})
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '1.25rem' }}>
        {visibleProviders.map(provider => (
          <ProviderCard
            key={provider.id}
            provider={provider}
            onUpdate={updateProvider}
            loadingProvider={loadingProvider}
          />
        ))}
      </div>
      <style>{`
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
};

export default AdminOfferwalls;

