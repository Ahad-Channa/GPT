import { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FiLink, FiPlus, FiTrash2, FiToggleLeft, FiToggleRight,
  FiExternalLink, FiCheckCircle, FiXCircle, FiClock,
  FiLoader, FiRefreshCw, FiEye, FiCopy, FiActivity,
  FiChevronDown, FiChevronUp, FiSettings, FiFileText, FiBookOpen
} from 'react-icons/fi';
import { writeClipboardText } from '../../utils/clipboard';
import { readImageAsDataUrl } from '../../utils/imageUpload.js';
import { createAdminApi } from '../../utils/adminApi';
import { getEnabledGoalRewardTotal, formatGoalLabel, formatGoalRewardInstruction } from '../../utils/offerGoalDisplay.js';
import { buildDirectOfferTextPayload, buildGoalTextPayload, createEmptyGoal, seedOfferTextTranslations } from '../../utils/directOfferPayload.js';
import { getGoalTranslation, getGoalEditorText } from '../../utils/offerTranslations.js';
import { GOAL_KEY_PATTERN, slugifyGoalKey } from '../../utils/goalKey.js';
import {
  buildConfiguredPostbackExample,
  getEnabledPostbackGoals,
  maskPostbackSecret,
} from '../../utils/postbackGuide.js';
import i18n from '../../i18n/i18n';
import { REQUIRED_OFFER_LOCALE, getLocaleNativeName, ENABLED_LOCALE_CODES as supportedLanguages } from '../../i18n/localeRegistry.js';
import OfferEditorErrorBoundary from '../../components/admin/OfferEditorErrorBoundary.jsx';
import { validateOfferText, getOfferLocaleText, updateOfferLocaleField } from '../../utils/offerLocalePolicy.js';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const CLICK_STATUS_COLORS = {
  clicked:  { text: 'text-slate-300',   bg: 'bg-slate-500/10',   border: 'border-slate-500/20'  },
  pending:  { text: 'text-amber-400',   bg: 'bg-amber-500/10',   border: 'border-amber-500/20'  },
  approved: { text: 'text-emerald-400', bg: 'bg-emerald-500/10', border: 'border-emerald-500/20' },
  rejected: { text: 'text-rose-400',    bg: 'bg-rose-500/10',    border: 'border-rose-500/20'   },
};

const Badge = ({ status }) => {
  const c = CLICK_STATUS_COLORS[status] || CLICK_STATUS_COLORS.clicked;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${c.text} ${c.bg} border ${c.border}`}>
      {status}
    </span>
  );
};

const MAX_GOALS = 25;
// Every step gets its own colour (border + header) so fields never get mixed up between steps.
const GOAL_COLORS = ['#6366F1', '#10B981', '#F59E0B', '#EC4899', '#06B6D4', '#8B5CF6', '#EF4444', '#84CC16', '#F97316', '#14B8A6'];
// Languages come from the central locale registry (src/i18n/localeRegistry.js).
const supportedLocales = () => supportedLanguages;
const localeLabel = (locale) => getLocaleNativeName(locale);

// Coin rewards must be whole numbers of at least 1. This mirrors the backend rule
// (parseCoinReward in backend/utils/offerGoals.js); the backend stays the
// authority. Nothing is rounded: 1.9, "1.9", 0.5, 0, blanks and "1e2" are rejected.
// The HTML step="1" attribute is only a hint, so it is NOT relied upon.
const isValidCoinReward = (value) => {
  let amount;
  if (typeof value === 'number') amount = value;
  else if (typeof value === 'string' && /^\d+$/.test(value.trim())) amount = Number(value.trim());
  else return false;
  return Number.isSafeInteger(amount) && amount >= 1;
};
const isValidGoalReward = isValidCoinReward;

const normalizeClientGoals = (goals) => (Array.isArray(goals) ? goals : [])
  .filter(g => g && g.goalKey)
  .map(g => ({
    goalKey: g.goalKey,
    label: g.label || '',
    labelDe: g.labelDe || '',
    description: g.description || '',
    descriptionDe: g.descriptionDe || '',
    translations: g.translations || {},
    externalEventId: g.externalEventId || '',
    externalEventAliases: Array.isArray(g.externalEventAliases) ? g.externalEventAliases.join(', ') : (g.externalEventAliases || ''),
    rewardAmount: g.rewardAmount ?? '',
    payoutAmount: g.payoutAmount ?? '',
    timeLimitDays: g.timeLimitDays ?? '',
    enabled: g.enabled !== false,
  }));

// Unlimited ISO-2 country tag input (no 3-country cap).
const CountryTagInput = ({ value, onChange, inputCls }) => {
  const [draft, setDraft] = useState('');
  const countries = value ? value.split(',').map(c => c.trim().toUpperCase()).filter(Boolean) : [];

  const commit = (raw) => {
    const code = String(raw || '').trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) return;
    if (countries.includes(code)) { setDraft(''); return; }
    onChange([...countries, code].join(', '));
    setDraft('');
  };

  const remove = (code) => onChange(countries.filter(c => c !== code).join(', '));

  return (
    <div>
      <div className="flex gap-2">
        <input
          className={inputCls}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(draft); }
          }}
          placeholder="Type ISO-2 code (e.g. US) and press Enter"
        />
        <button
          type="button"
          onClick={() => commit(draft)}
          className="shrink-0 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-xs font-semibold text-slate-300 hover:bg-white/10"
        >
          Add
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5 mt-2">
        {countries.length === 0 ? (
          <span className="text-[11px] text-slate-500">No countries selected — offer is global.</span>
        ) : countries.map((code) => (
          <span key={code} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
            {code}
            <button type="button" onClick={() => remove(code)} className="text-indigo-300/70 hover:text-white">✕</button>
          </span>
        ))}
      </div>
    </div>
  );
};

// ─── Create / Edit Offer Modal ────────────────────────────────────────────────
export const OfferFormModal = ({ offer, onClose, onSaved, adminApi, initialLanguage }) => {
  const isEdit = Boolean(offer);
  const [activeLanguage, setActiveLanguage] = useState(() => (supportedLocales().includes(initialLanguage) ? initialLanguage : REQUIRED_OFFER_LOCALE));
  const [translations, setTranslations] = useState(() => seedOfferTextTranslations(offer, supportedLocales()));
  const [form, setForm] = useState({
    title: offer?.title || '',
    titleDe: offer?.titleDe || '',
    description: offer?.description || '',
    descriptionDe: offer?.descriptionDe || '',
    trackingMode: offer?.trackingMode === 'manual' ? 'manual' : 'postback',
    proofInstructions: offer?.proofInstructions || '',
    proofInstructionsDe: offer?.proofInstructionsDe || '',
    rewardAmount: offer?.rewardAmount || '',
    advertiserPayoutAmount: offer?.advertiserPayoutAmount || '',
    maxTotalClicks: offer?.maxTotalClicks ?? '',
    holdEnabled: offer?.holdEnabled === true,
    holdDays: String(offer?.holdDays ?? 30),
    holdThreshold: String(offer?.holdThreshold ?? 0),
    advertiserUrl: offer?.advertiserUrl || '',
    expirationDate: offer?.expirationDate ? offer.expirationDate.slice(0, 10) : '',
    icon: offer?.icon || '',
    coverImage: offer?.coverImage || '',
    requirements: (offer?.requirements || []).join('\n'),
    requirementsDe: (offer?.requirementsDe || []).join('\n'),
    requirementType: offer?.requirementType || 'bullets',
    allowedCountries: (offer?.allowedCountries || []).join(', '),
    displayPlacements: {
      featured: offer?.displayPlacements?.featured !== undefined ? offer.displayPlacements.featured : true,
      brandedOfferwall: offer?.displayPlacements?.brandedOfferwall || false,
    },
    platforms: offer?.platforms || { desktop: true, android: true, ios: true },
    isActive: offer?.isActive !== undefined ? offer.isActive : true,
    visibility: offer?.visibility === 'selected' ? 'selected' : 'everyone',
    allowedUsersText: (offer?.allowedUsers || []).map((u) => u.email || u._id).join('\n'),
    goals: normalizeClientGoals(offer?.goals),
    postbackMapping: {
      clickIdParam:       offer?.postbackMapping?.clickIdParam       || 'click_id',
      transactionIdParam: offer?.postbackMapping?.transactionIdParam || 'txn_id',
      payoutParam:        offer?.postbackMapping?.payoutParam        || 'payout',
      statusParam:        offer?.postbackMapping?.statusParam        || 'status',
      eventTypeParam:     offer?.postbackMapping?.eventTypeParam     || 'event_type',
      approvedValue:      offer?.postbackMapping?.approvedValue      || 'approved',
      rejectedValue:      offer?.postbackMapping?.rejectedValue      || 'rejected',
      reversedValue:      offer?.postbackMapping?.reversedValue      || offer?.postbackMapping?.chargebackValue || 'reversed',
    },
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showMapping, setShowMapping] = useState(false);
  const isManual = form.trackingMode === 'manual';
  const hasEnabledGoals = !isManual && form.goals.some((goal) => goal && goal.enabled !== false);
  const calculatedGoalReward = getEnabledGoalRewardTotal(form.goals);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const localized = getOfferLocaleText(translations, activeLanguage);
  const isRequiredLocale = activeLanguage === REQUIRED_OFFER_LOCALE;
  // Goal label/description are optional in every language. Say what happens when empty.
  const goalTextHint = isRequiredLocale
    ? '(optional · base language: if empty, a readable name is generated from the Goal Key)'
    : `(optional · if empty, ${localeLabel(activeLanguage)} users see the English text)`;
  const setLocalized = (field, value) => setTranslations((current) =>
    updateOfferLocaleField(current, activeLanguage, field, value)
  );
  const setGoalLocalized = (index, field, value) => setForm((current) => ({
    ...current,
    goals: current.goals.map((goal, goalIndex) => {
      if (goalIndex !== index) return goal;
      const next = {
        ...goal,
        translations: { ...(goal.translations || {}), [activeLanguage]: { ...(goal.translations?.[activeLanguage] || {}), [field]: value } },
      };
      // New steps get their Goal Key from the English label until the admin edits the key.
      if (field === 'label' && goal.keyAuto && activeLanguage === REQUIRED_OFFER_LOCALE) {
        const others = current.goals.filter((_, i) => i !== index).map((g) => g.goalKey);
        next.goalKey = slugifyGoalKey(value, others);
      }
      return next;
    }),
  }));
  const setMapping = (k) => (e) => setForm((f) => ({ ...f, postbackMapping: { ...f.postbackMapping, [k]: e.target.value } }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const textCheck = validateOfferText(translations);
    if (!textCheck.valid) {
      setActiveLanguage(textCheck.locale);
      return setError(`Please add the ${localeLabel(textCheck.locale)} ${textCheck.missingFields.join(' and ')} before saving. ${localeLabel(textCheck.locale)} is the required base language; all other languages are optional.`);
    }
    const parsedHoldDays = Number(form.holdDays);
    const parsedHoldThreshold = Number(form.holdThreshold);
    if (form.holdEnabled && (!Number.isInteger(parsedHoldDays) || parsedHoldDays < 0)) {
      return setError('Hold days must be a non-negative integer.');
    }
    if (form.holdEnabled && (!Number.isInteger(parsedHoldThreshold) || parsedHoldThreshold < 0)) {
      return setError('Hold threshold must be a non-negative integer.');
    }
    if (!isManual) {
      // Collect every problem so the admin can fix them in one go. Key rules mirror the
      // server (offerGoals.js) so no step is silently dropped on save.
      const goalErrors = [];
      const seenKeys = new Map();
      form.goals.forEach((goal, i) => {
        const n = i + 1;
        const enabled = goal?.enabled !== false;
        const key = String(goal?.goalKey || '').trim();
        if (!key) {
          goalErrors.push(`Step ${n} has no Goal Key. Enter one (for example register or level_10), or remove the step.`);
        } else if (!GOAL_KEY_PATTERN.test(key)) {
          goalErrors.push(`Step ${n}: Goal Key "${key}" is not valid. Use only letters, numbers, _ or -, start with a letter, no spaces, max 64 characters (for example register or level_10).`);
        } else if (seenKeys.has(key.toLowerCase())) {
          goalErrors.push(`Step ${n}: Goal Key "${key}" is already used by step ${seenKeys.get(key.toLowerCase())}. Each step needs its own Goal Key.`);
        } else {
          seenKeys.set(key.toLowerCase(), n);
        }
        if (enabled && !String(getGoalTranslation(goal, REQUIRED_OFFER_LOCALE).label || '').trim()) {
          goalErrors.push(`Step ${n}: the ${localeLabel(REQUIRED_OFFER_LOCALE)} step label is missing.`);
        }
        if (enabled && !isValidGoalReward(goal?.rewardAmount)) {
          goalErrors.push(`Goal #${n} is enabled but its coin reward must be a whole number of at least 1 (no decimals such as 1.9). Enter the coins or disable the step.`);
        }
      });
      if (goalErrors.length > 0) return setError(goalErrors.join('\n'));
    }
    // Single-step, manual, and all-steps-disabled offers use the typed reward.
    // (With enabled steps the total is calculated and the typed value is ignored.)
    if (!hasEnabledGoals && !isValidCoinReward(form.rewardAmount)) {
      return setError('Reward (Coins) must be a whole number of at least 1 (no decimals such as 1.9).');
    }
    const allowedUsers = String(form.allowedUsersText || '').split(/[\s,;]+/).map((v) => v.trim()).filter(Boolean);
    if (form.visibility === 'selected' && allowedUsers.length === 0) {
      return setError('Test mode: add at least one test user (email or user ID), or make the offer visible to everyone.');
    }
    setLoading(true);
    try {
      const path = isEdit ? `/admin/direct-offers/${offer._id}` : '/admin/direct-offers';
      const method = isEdit ? 'PUT' : 'POST';
      const textPayload = buildDirectOfferTextPayload({ form, translations });
      const res = await adminApi(path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          ...textPayload,
          rewardAmount: hasEnabledGoals ? calculatedGoalReward : Number(form.rewardAmount),
          advertiserPayoutAmount: Number(form.advertiserPayoutAmount) || 0,
          expirationDate: form.expirationDate || null,
          requirementType: form.requirementType,
          allowedCountries: form.allowedCountries.split(',').map(c => c.trim()).filter(Boolean),
          displayPlacements: form.displayPlacements,
          goals: form.goals.map(g => ({
            goalKey: g.goalKey,
            ...buildGoalTextPayload(g),
            externalEventId: g.externalEventId,
            externalEventAliases: String(g.externalEventAliases || '')
              .split(',')
              .map((alias) => alias.trim())
              .filter(Boolean),
            rewardAmount: Number(g.rewardAmount) || 0,
            payoutAmount: Number(g.payoutAmount) || 0,
            timeLimitDays: (g.timeLimitDays === '' || g.timeLimitDays == null) ? null : Number(g.timeLimitDays),
            enabled: g.enabled !== false,
          })),
          platforms: form.platforms,
          postbackMapping: form.postbackMapping,
          maxTotalClicks: (form.maxTotalClicks === '' || form.maxTotalClicks == null) ? null : Number(form.maxTotalClicks),
          holdEnabled: Boolean(form.holdEnabled),
          holdDays: Number.isInteger(parsedHoldDays) && parsedHoldDays >= 0 ? parsedHoldDays : 0,
          holdThreshold: Number.isInteger(parsedHoldThreshold) && parsedHoldThreshold >= 0 ? parsedHoldThreshold : 0,
          allowedUsersText: undefined,
          visibility: form.visibility,
          allowedUsers,
        }),
      });
      const data = await res.json();
      if (data.success) {
        onSaved(data.offer);
        onClose();
      } else {
        setError(data.error || 'Failed to save offer');
      }
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const inputCls = 'w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500/50';
  const labelCls = 'block text-xs font-semibold text-slate-400 mb-1';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="bg-[#0e1726] border border-white/10 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 shrink-0">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <FiLink className="text-indigo-400" />
            {isEdit ? 'Edit Direct Offer' : 'New Direct Offer'}
          </h2>
          <button onClick={onClose} className="text-slate-400 hover:text-white transition-colors text-lg">✕</button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1 custom-scrollbar">
          {error && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-lg text-rose-400 text-sm">
              {error}
            </div>
          )}

          <section className="rounded-xl border border-indigo-500/20 bg-indigo-500/[0.04] p-3 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div><p className="text-xs font-semibold text-white">Offer text by language</p><p className="text-[11px] text-slate-500">Choose one language at a time. {localeLabel(REQUIRED_OFFER_LOCALE)} title and description are required (base language); every other language is optional. Users in a language with no translation see a “translation unavailable” notice instead of another language’s text.</p></div>
              <select className="bg-[#182338] border border-white/10 rounded-lg px-3 py-2 text-sm text-white" value={activeLanguage} onChange={(e) => setActiveLanguage(e.target.value)}>
                {supportedLocales().map((locale) => <option key={locale} value={locale}>{localeLabel(locale)}</option>)}
              </select>
            </div>
            <p className="rounded-lg border border-indigo-500/20 bg-indigo-500/10 px-3 py-2 text-[11px] text-indigo-200">
              {isRequiredLocale
                ? `${localeLabel(REQUIRED_OFFER_LOCALE)} is the required base language. Its title and description are mandatory because they are stored as the offer’s base record and used for older offers and as the reference text; every other language is optional.`
                : `Editing ${localeLabel(activeLanguage)} (optional translation). The required base language is ${localeLabel(REQUIRED_OFFER_LOCALE)}; switch back to it to fill the mandatory title and description. If left empty, ${localeLabel(activeLanguage)} users see a “translation unavailable” notice, never another language’s text.`}
            </p>
            <div><label className={labelCls}>Offer Title {isRequiredLocale ? '*' : ''}</label><input className={inputCls} value={localized.title || ''} onChange={(e) => setLocalized('title', e.target.value)} required={isRequiredLocale} placeholder="Offer title" /></div>
            <div><label className={labelCls}>Description {isRequiredLocale ? '*' : ''}</label><textarea className={inputCls} rows={3} value={localized.description || ''} onChange={(e) => setLocalized('description', e.target.value)} required={isRequiredLocale} placeholder="Description shown to users" /></div>
            <div><label className={labelCls}>Requirements</label><textarea className={inputCls} rows={3} value={Array.isArray(localized.requirements) ? localized.requirements.join('\n') : (localized.requirements || '')} onChange={(e) => setLocalized('requirements', e.target.value)} placeholder="One requirement per line" /></div>
            {isManual && <div><label className={labelCls}>Proof Instructions</label><textarea className={inputCls} rows={2} value={localized.proofInstructions || ''} onChange={(e) => setLocalized('proofInstructions', e.target.value)} placeholder="Instructions shown when submitting proof" /></div>}
          </section>

          <div>
            <label className={labelCls}>Offer Type</label>
            <div className="grid grid-cols-2 gap-2">
              {[
                ['manual', 'Manual Offer', 'User submits proof; admin approves.'],
                ['postback', 'Postback Offer', 'Advertiser confirms via S2S postback.'],
              ].map(([value, label, hint]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setForm(f => ({ ...f, trackingMode: value }))}
                  className={`text-left rounded-xl border px-3 py-2 transition-colors ${
                    form.trackingMode === value
                      ? 'bg-indigo-500/20 border-indigo-500/50 text-white'
                      : 'bg-white/5 border-white/10 text-slate-400 hover:bg-white/10'
                  }`}
                >
                  <span className="block text-xs font-bold">{label}</span>
                  <span className="block text-[10px] mt-0.5 opacity-80">{hint}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>{hasEnabledGoals ? 'Total Reward (Coins)' : 'Reward (Coins) *'}</label>
              <input
                type="number"
                className={inputCls}
                value={hasEnabledGoals ? calculatedGoalReward : form.rewardAmount}
                onChange={hasEnabledGoals ? undefined : set('rewardAmount')}
                readOnly={hasEnabledGoals}
                required
                min="1"
                placeholder="e.g. 500"
              />
              {hasEnabledGoals && <p className="mt-1 text-[11px] text-slate-500">Calculated automatically from enabled step rewards.</p>}
            </div>
            <div>
              <label className={labelCls}>Advertiser Payout (USD)</label>
              <input type="number" step="0.01" className={inputCls} value={form.advertiserPayoutAmount} onChange={set('advertiserPayoutAmount')} placeholder="e.g. 2.50" />
              <p className="mt-1 text-[11px] text-slate-500">Optional internal record of the expected advertiser payment for this offer. Admin only; it is not shown to users and does not affect coin rewards.</p>

            </div>
          </div>
          <div>
            <label className={labelCls}>
              {isManual ? 'Affiliate / External URL *' : 'Advertiser URL *'}{' '}
              <span className="text-slate-600 font-normal">(where user is sent)</span>
            </label>
            <input className={inputCls} value={form.advertiserUrl} onChange={set('advertiserUrl')} required placeholder="https://advertiser.com/landing?ref=taskmint" />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className={labelCls}>Max Total Clicks <span className="text-slate-600 font-normal">(overall · blank = unlimited)</span></label>
              <span className="text-[11px] text-slate-400">
                Clicks: {isEdit ? (offer?.totalClicks ?? 0) : 0} / {(form.maxTotalClicks === '' || form.maxTotalClicks == null) ? 'Unlimited' : form.maxTotalClicks}
              </span>
            </div>
            <input type="number" min="1" step="1" className={inputCls} value={form.maxTotalClicks} onChange={set('maxTotalClicks')} placeholder="Leave blank for unlimited" />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className={labelCls}>Requirements Format</label>
              <div className="flex items-center gap-1 bg-white/5 p-0.5 rounded-lg border border-white/10">
                <button
                  type="button"
                  onClick={() => setForm(f => ({ ...f, requirementType: 'bullets' }))}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${
                    form.requirementType === 'bullets'
                      ? 'bg-indigo-500/30 text-indigo-300 border border-indigo-500/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Bullet Points
                </button>
                <button
                  type="button"
                  onClick={() => setForm(f => ({ ...f, requirementType: 'paragraph' }))}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${
                    form.requirementType === 'paragraph'
                      ? 'bg-indigo-500/30 text-indigo-300 border border-indigo-500/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Paragraph
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className={labelCls}>Cover Image</label>
            <div className="flex items-center gap-3">
              {form.coverImage ? (
                <img src={form.coverImage} alt="Cover preview" className="w-16 h-16 object-cover rounded-lg border border-white/10" />
              ) : (
                <div className="w-16 h-16 rounded-lg border border-dashed border-white/20 flex items-center justify-center text-[10px] text-slate-500">No image</div>
              )}
              <div className="flex flex-col gap-1.5">
                <label className="inline-flex items-center justify-center px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-500/20 text-indigo-200 border border-indigo-500/30 cursor-pointer hover:bg-indigo-500/30">
                  {form.coverImage ? 'Replace image' : 'Upload image'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      try {
                        const dataUrl = await readImageAsDataUrl(file);
                        setForm((f) => ({ ...f, coverImage: dataUrl }));
                        setError('');
                      } catch (err) {
                        setError(err.message || 'Could not upload the image.');
                      }
                    }}
                  />
                </label>
                {form.coverImage && (
                  <button type="button" onClick={() => setForm((f) => ({ ...f, coverImage: '' }))} className="text-xs text-rose-300 hover:text-rose-200 text-left">
                    Remove image
                  </button>
                )}
                <span className="text-[10px] text-slate-500">PNG, JPG, WebP or GIF, up to 5 MB. For a sharp card use a square image of at least 800 x 800 px (it is never enlarged, so a small file stays blurry).</span>
              </div>
            </div>
          </div>
          <div>
            <label className={labelCls}>Expiration Date</label>
            <input type="date" className={inputCls} value={form.expirationDate} onChange={set('expirationDate')} />
          </div>
          <div>
            <label className={labelCls}>Allowed Countries <span className="text-slate-600 font-normal">(ISO-2; add as many as needed; none = global)</span></label>
            <CountryTagInput
              value={form.allowedCountries}
              onChange={(next) => setForm(f => ({ ...f, allowedCountries: next }))}
              inputCls={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Who can see this offer?</label>
            <div className="flex flex-wrap gap-3">
              {[
                ['everyone', 'Everyone (live)'],
                ['selected', 'Only selected test users'],
              ].map(([value, label]) => (
                <label key={value} className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="radio"
                    name="offerVisibility"
                    checked={form.visibility === value}
                    onChange={() => setForm(f => ({ ...f, visibility: value }))}
                    className="accent-indigo-500"
                  />
                  {label}
                </label>
              ))}
            </div>
            {form.visibility === 'selected' && (
              <div className="mt-2 space-y-1">
                <textarea
                  rows={3}
                  className={inputCls}
                  value={form.allowedUsersText}
                  onChange={set('allowedUsersText')}
                  placeholder={'tester@example.com\nanother@example.com'}
                />
                <p className="text-[11px] text-amber-700">
                  Test mode: only these users (email or user ID, one per line) see and can start the offer. Their rewards are not shown in the public Live Feed. Switch to "Everyone" to make it live for all users.
                </p>
              </div>
            )}
          </div>
          <div>
            <label className={labelCls}>Placements</label>
            <div className="flex flex-wrap gap-3">
              {[
                ['featured', 'Featured Offers'],
                ['brandedOfferwall', 'Branded Offerwall'],
              ].map(([key, label]) => (
                <label key={key} className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.displayPlacements[key]}
                    onChange={e => setForm(f => ({ ...f, displayPlacements: { ...f.displayPlacements, [key]: e.target.checked } }))}
                    className="accent-indigo-500"
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>
          <div>
            <label className={labelCls}>Platforms</label>
            <div className="flex gap-3">
              {['desktop', 'android', 'ios'].map(p => (
                <label key={p} className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={form.platforms[p]} onChange={e => setForm(f => ({ ...f, platforms: { ...f.platforms, [p]: e.target.checked } }))} className="accent-indigo-500" />
                  {p.charAt(0).toUpperCase() + p.slice(1)}
                </label>
              ))}
            </div>
          </div>

          {/* Optional offer-specific hold policy — shared by Featured and Goodpicks */}
          <div className="border border-white/10 rounded-lg p-3 space-y-2">
            <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.holdEnabled}
                onChange={e => setForm(f => ({ ...f, holdEnabled: e.target.checked }))}
                className="accent-indigo-500"
              />
              Custom Hold Period
            </label>
            <p className="text-[11px] text-slate-500">
              Overrides the global Earnings Hold settings for this offer. When off, global settings are used.
            </p>
            {form.holdEnabled ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={labelCls}>Hold Days</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      className={inputCls}
                      value={form.holdDays}
                      onChange={set('holdDays')}
                      placeholder="e.g. 10"
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Hold Threshold (Coins)</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      className={inputCls}
                      value={form.holdThreshold}
                      onChange={set('holdThreshold')}
                      placeholder="e.g. 0"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  Set days to 0 for instant credit with no hold.
                </p>
              </>
            ) : (
              <p className="text-[11px] text-slate-500">
                Global fallback: configure it in Platform Settings → Earnings Hold System.
              </p>
            )}
          </div>

          {/* Optional multi-step goals — empty keeps single-reward behavior */}
          {!isManual && (
          <div className="border border-white/10 rounded-lg p-3 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-300">Multi-step Goals <span className="text-slate-600 font-normal">(optional)</span></p>
                <p className="text-[11px] text-slate-500 mt-0.5">Use this when the user must complete several steps (for example register, then deposit). Click <strong>Add Goal</strong> once per step; each step has its own reward. Add a reward for each enabled step; the total is calculated above. In the postback, <code>event_type</code> can contain the Goal Key or the partner Event ID.</p>
              </div>
              <button
                type="button"
                disabled={form.goals.length >= MAX_GOALS}
                onClick={() => setForm(f => ({ ...f, goals: [...f.goals, { ...createEmptyGoal(), keyAuto: true }] }))}
                className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500/20 border border-indigo-500/40 text-[11px] font-semibold text-indigo-300 hover:bg-indigo-500/30 disabled:opacity-40"
              >
                <FiPlus /> Add Goal
              </button>
            </div>
            {form.goals.length > 0 && (
              <div className="space-y-3">
                <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                  After changing a Goal Key, Event ID, alias, or reward, create a fresh user click before testing. Existing clicks keep their trusted click-time configuration.
                </div>
                {form.goals.map((goal, idx) => {
                  const stepColor = GOAL_COLORS[idx % GOAL_COLORS.length];
                  const updateGoal = (patch) => setForm(f => ({ ...f, goals: f.goals.map((g, i) => i === idx ? { ...g, ...patch } : g) }));
                  return (
                  <div
                    key={idx}
                    data-testid="goal-step"
                    className="rounded-xl p-3 space-y-3 bg-white/[0.02]"
                    style={{ border: `2px solid ${stepColor}`, boxShadow: `inset 5px 0 0 ${stepColor}` }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-2 text-[12px] font-bold" style={{ color: stepColor }}>
                        <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: stepColor }} />
                        Step {idx + 1} of {form.goals.length}
                      </span>
                      <div className="flex items-center gap-2">
                        <label className="flex items-center gap-1 text-[11px] text-slate-400 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={goal.enabled}
                            onChange={e => updateGoal({ enabled: e.target.checked })}
                            className="accent-indigo-500"
                          />
                          Enabled
                        </label>
                        <button
                          type="button"
                          onClick={() => setForm(f => ({ ...f, goals: f.goals.filter((_, i) => i !== idx) }))}
                          className="text-rose-400 hover:text-rose-300 text-sm"
                        >
                          <FiTrash2 />
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className={`${labelCls} mb-0`}>Step label ({localeLabel(activeLanguage)}) *</label>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] text-slate-500">Language</span>
                          <select
                            aria-label={`Step ${idx + 1} language`}
                            className="bg-[#182338] border border-white/10 rounded-lg px-2 py-1 text-[11px] text-white"
                            value={activeLanguage}
                            onChange={(e) => setActiveLanguage(e.target.value)}
                          >
                            {supportedLocales().map((locale) => {
                              const filled = Boolean(getGoalTranslation(goal, locale).label);
                              return <option key={locale} value={locale}>{localeLabel(locale)}{filled ? ' ✓' : ''}</option>;
                            })}
                          </select>
                        </div>
                      </div>
                      <input className={inputCls} value={getGoalEditorText(goal, activeLanguage).label} onChange={e => setGoalLocalized(idx, 'label', e.target.value)} placeholder="e.g. Fight 20 Battles" />
                      <p className="mt-1 text-[10px] text-slate-500">What the user sees for this step. Same language as the switcher at the top. ✓ = text exists in that language; empty languages show the English text.</p>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className={labelCls}>Reward (Coins) *</label>
                        <input type="number" min="1" step="1" className={inputCls} value={goal.rewardAmount} onChange={e => updateGoal({ rewardAmount: e.target.value })} placeholder="e.g. 250" />
                        <p className="mt-1 text-[10px] text-slate-500">Whole coins the user receives for this step.</p>
                        {goal.enabled !== false && !isValidGoalReward(goal.rewardAmount) && (
                          <p className="mt-1 text-[10px] text-amber-300">An enabled step needs a whole-number reward of at least 1 coin (no decimals). Enter coins or disable the step; saving is blocked until then.</p>
                        )}
                      </div>
                      <div>
                        <label className={labelCls}>Goal Key * <span className="text-slate-600 font-normal">(event_type value)</span></label>
                        <input className={inputCls} value={goal.goalKey} onChange={e => updateGoal({ goalKey: e.target.value, keyAuto: false })} placeholder="created from the label" />
                        <p className="mt-1 text-[10px] text-slate-500">{goal.keyAuto ? 'Created automatically from the English label. You can change it.' : 'Letters, numbers, _ or -; start with a letter; unique per step.'}</p>
                      </div>
                    </div>

                    <div data-testid="step-preview" className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-emerald-300/80 font-semibold mb-1">Preview · how the user sees this step ({localeLabel(activeLanguage)})</p>
                      <p className="text-sm text-white">
                        {formatGoalRewardInstruction({ ...goal, rewardAmount: Number(goal.rewardAmount) || 0 }, activeLanguage, i18n.getFixedT(activeLanguage))}
                      </p>
                      {!getGoalTranslation(goal, activeLanguage).label && activeLanguage !== REQUIRED_OFFER_LOCALE && (
                        <p className="text-[10px] text-amber-300/80 mt-1">No label in this language: users see the English text.</p>
                      )}
                    </div>

                    <details data-testid="goal-advanced" className="rounded-lg border border-white/10 bg-white/[0.02]">
                      <summary className="cursor-pointer select-none px-3 py-2 text-[11px] font-semibold text-slate-400">Advanced (optional)</summary>
                      <div className="grid grid-cols-2 gap-2 p-3 pt-1">
                        <div>
                          <label className={labelCls}>External Event ID <span className="text-slate-600 font-normal">(partner value)</span></label>
                          <input className={inputCls} value={goal.externalEventId || ''} onChange={e => updateGoal({ externalEventId: e.target.value })} placeholder="e.g. Game Event 269" />
                          <p className="mt-1 text-[10px] text-slate-500">Only if the partner sends their own event name instead of the Goal Key.</p>
                        </div>
                        <div>
                          <label className={labelCls}>External Aliases <span className="text-slate-600 font-normal">(comma separated)</span></label>
                          <input className={inputCls} value={goal.externalEventAliases || ''} onChange={e => updateGoal({ externalEventAliases: e.target.value })} placeholder="e.g. GE-269, Event 269" />
                          <p className="mt-1 text-[10px] text-slate-500">Extra names the partner might send for this step.</p>
                        </div>
                        <p className="col-span-2 text-[11px] text-slate-500">
                          {goal.externalEventId
                            ? `Postback event “${goal.externalEventId}” or “${goal.goalKey || 'goal_key'}” maps to “${formatGoalLabel(goal)}”.`
                            : `Postback event “${goal.goalKey || 'goal_key'}” maps to “${formatGoalLabel(goal)}”. Add the partner Event ID if they send a different value.`}
                        </p>
                        <div>
                          <label className={labelCls}>Time (days) <span className="text-slate-600 font-normal">(display only)</span></label>
                          <input type="number" min="1" step="1" className={inputCls} value={goal.timeLimitDays ?? ''} onChange={e => updateGoal({ timeLimitDays: e.target.value })} placeholder="e.g. 3" />
                          <p className="mt-1 text-[10px] text-slate-500">Shown to the user as a hint; not enforced.</p>
                        </div>
                        <div>
                          <label className={labelCls}>Payout Metadata (USD) <span className="text-slate-600 font-normal">(optional · record only)</span></label>
                          <input type="number" min="0" step="1" className={inputCls} value={goal.payoutAmount} onChange={e => updateGoal({ payoutAmount: e.target.value })} placeholder="e.g. 1" />
                          <p className="mt-1 text-[10px] text-slate-500">Admin note of what the advertiser pays, whole USD. Only pre-fills <code>{'{PAYOUT}'}</code> in the example postback URL; never shown to users and never changes their coins.</p>
                        </div>
                      </div>
                    </details>
                  </div>
                  );
                })}
              </div>
            )}
          </div>
          )}

          {isEdit && (
            <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
              <input type="checkbox" checked={form.isActive} onChange={e => setForm(f => ({ ...f, isActive: e.target.checked }))} className="accent-indigo-500" />
              Offer is Active
            </label>
          )}

          {/* Postback Parameter Mapping — Collapsible */}
          {!isManual && (
          <div className="border border-white/10 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => setShowMapping(m => !m)}
              className="w-full flex items-center justify-between px-3 py-2 bg-white/[0.03] hover:bg-white/[0.06] transition-colors text-left"
            >
              <span className="flex items-center gap-2 text-xs font-semibold text-slate-400">
                <FiSettings className="text-indigo-400" /> Postback Parameter Mapping
              </span>
              {showMapping ? <FiChevronUp className="text-slate-500" /> : <FiChevronDown className="text-slate-500" />}
            </button>
            {showMapping && (
              <div className="p-3 space-y-3 border-t border-white/5">
                <p className="text-[11px] text-slate-500">
                  Configure which query parameter names this advertiser uses. Leave defaults if unsure.
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={labelCls}>Click ID Parameter</label>
                    <input className={inputCls} value={form.postbackMapping.clickIdParam} onChange={setMapping('clickIdParam')} placeholder="e.g. clickid, subid, click_id" />
                  </div>
                  <div>
                    <label className={labelCls}>Transaction ID Parameter</label>
                    <input className={inputCls} value={form.postbackMapping.transactionIdParam} onChange={setMapping('transactionIdParam')} placeholder="e.g. txn_id, tid" />
                  </div>
                  <div>
                    <label className={labelCls}>Payout / Revenue Parameter</label>
                    <input className={inputCls} value={form.postbackMapping.payoutParam} onChange={setMapping('payoutParam')} placeholder="e.g. payout, reward, commission" />
                  </div>
                  <div>
                    <label className={labelCls}>Status Parameter</label>
                    <input className={inputCls} value={form.postbackMapping.statusParam} onChange={setMapping('statusParam')} placeholder="e.g. status, event, action" />
                  </div>
                  <div>
                        <label className={labelCls}>Event / Goal Parameter <span className="text-slate-600 font-normal">(default: event_type)</span></label>
                        <input className={inputCls} value={form.postbackMapping.eventTypeParam} onChange={setMapping('eventTypeParam')} placeholder="e.g. event_type, event_id, event, goal" />
                  </div>
                  <div>
                    <label className={labelCls}>Approved Value</label>
                    <input className={inputCls} value={form.postbackMapping.approvedValue} onChange={setMapping('approvedValue')} placeholder="e.g. approved, conversion, 1" />
                  </div>
                  <div>
                    <label className={labelCls}>Rejected Value</label>
                    <input className={inputCls} value={form.postbackMapping.rejectedValue} onChange={setMapping('rejectedValue')} placeholder="e.g. rejected, declined, 0" />
                  </div>
                  <div>
                    <label className={labelCls}>Reversal / Chargeback Value</label>
                    <input className={inputCls} value={form.postbackMapping.reversedValue} onChange={setMapping('reversedValue')} placeholder="e.g. reversed, chargeback" />
                  </div>
                </div>
              </div>
            )}
          </div>
          )}

          {error && <p className="text-rose-400 text-sm whitespace-pre-line">{error}</p>}

          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose} className="flex-1 py-2 rounded-lg bg-white/5 border border-white/10 text-slate-400 hover:text-white text-sm font-semibold transition-colors">
              Cancel
            </button>
            <button type="submit" disabled={loading} className="flex-1 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition-colors">
              {loading ? <FiLoader className="animate-spin" /> : isEdit ? 'Save Changes' : 'Create Offer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ─── Click Logs Modal ─────────────────────────────────────────────────────────
const ClickLogsModal = ({ offer, adminApi, onClose }) => {
  const [clicks, setClicks] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');
  const [loadError, setLoadError] = useState('');
  const [actionLoading, setActionLoading] = useState('');
  const [actionPrompt, setActionPrompt] = useState(null);
  const [reasonValue, setReasonValue] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [copiedClickId, setCopiedClickId] = useState('');
  const [copyError, setCopyError] = useState('');

  const load = useCallback(async () => {
    if (!adminApi) return;
    setLoading(true);
    setLoadError('');
    try {
      const params = filter ? `?status=${filter}` : '';
      const res = await adminApi(`/admin/direct-offers/${offer._id}/clicks${params}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setClicks([]);
        setTotal(0);
        if (res.status === 401) {
          setLoadError('Your session expired. Please refresh the page and sign in again.');
        } else {
          setLoadError(data.error || 'Failed to load click logs.');
        }
        return;
      }
      setClicks(data.clicks || []);
      setTotal(data.total || 0);
    } catch (e) {
      setClicks([]);
      setTotal(0);
      setLoadError(
        e?.code === 'AUTH_REFRESH_FAILED' || e?.code === 'NOT_AUTHENTICATED'
          ? 'Your session expired. Please refresh the page and sign in again.'
          : 'Failed to load click logs.'
      );
    } finally { setLoading(false); }
  }, [offer._id, adminApi, filter]);

  useEffect(() => { load(); }, [load]);

  const openAction = (clickId, action, steps = null) => {
    if (actionLoading) return;
    setReasonValue('');
    setReasonError('');
    const openStep = Array.isArray(steps) ? steps.find((step) => step.state === 'open') : null;
    setActionPrompt({ clickId, action, steps, goalKey: openStep?.goalKey || '' });
  };

  const closeAction = () => {
    if (actionLoading) return;
    setActionPrompt(null);
    setReasonValue('');
    setReasonError('');
  };

  const handleAction = async (clickId, action, actionReason, goalKey = '') => {
    const trimmed = (actionReason || '').trim();
    if (!trimmed) {
      setReasonError('A reason is required.');
      return;
    }
    if (action === 'approve' && actionPrompt?.steps?.length && !goalKey) {
      setReasonError('Choose the step to approve.');
      return;
    }
    setActionLoading(clickId + action);
    try {
      const res = await adminApi(`/admin/click-logs/${clickId}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(goalKey ? { reason: trimmed, goalKey } : { reason: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        setActionPrompt(null);
        setReasonValue('');
        setReasonError('');
        await load();
      } else {
        setReasonError(data.error || `Failed to ${action} click`);
      }
    } catch { setReasonError('Network error'); }
    finally { setActionLoading(''); }
  };

  const copyToClipboard = async (clickId) => {
    if (!clickId) {
      setCopyError('No click ID available to copy.');
      return;
    }
    setCopyError('');
    try {
      await writeClipboardText(clickId);
      setCopiedClickId(clickId);
      setTimeout(() => setCopiedClickId((current) => (current === clickId ? '' : current)), 1500);
    } catch {
      // Do not swallow: surface a clear fallback with the full ID for manual copy.
      setCopyError(`Could not copy this Click ID automatically. Copy it manually: ${clickId}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="bg-[#1a1f2e] border border-white/10 rounded-2xl p-6 w-full max-w-4xl max-h-[90vh] flex flex-col gap-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-white">Click Logs — <span className="text-indigo-300">{offer.title}</span></h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-xl font-bold">&times;</button>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-sm text-slate-400">{total} total clicks</span>
          <div className="flex gap-2">
            {['', 'clicked', 'approved', 'rejected'].map(s => (
              <button key={s} onClick={() => setFilter(s)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold ${filter === s ? 'bg-indigo-500/30 text-indigo-300 border border-indigo-500/40' : 'bg-white/5 text-slate-400 border border-white/10 hover:text-white'}`}>
                {s || 'All'}
              </button>
            ))}
          </div>
          <button onClick={load} className="ml-auto p-1.5 text-slate-400 hover:text-white">
            <FiRefreshCw className={loading ? 'animate-spin' : ''} />
          </button>
        </div>

        {loadError && (
          <div className="text-rose-400 text-sm break-all">{loadError}</div>
        )}

        {copyError && (
          <div className="text-rose-400 text-xs break-all">{copyError}</div>
        )}

        <div className="overflow-y-auto flex-1">
          {loading ? (
            <div className="text-center text-slate-500 py-10"><FiLoader className="animate-spin inline text-2xl" /></div>
          ) : loadError ? (
            <div className="text-center text-slate-500 py-10">Click logs are unavailable until the request succeeds.</div>
          ) : clicks.length === 0 ? (
            <div className="text-center text-slate-500 py-10">No click logs found.</div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-slate-500 border-b border-white/5 text-left">
                  <th className="pb-2 pr-3">User</th>
                  <th className="pb-2 pr-3">Click ID</th>
                  <th className="pb-2 pr-3">Device</th>
                  <th className="pb-2 pr-3">Status</th>
                  <th className="pb-2 pr-3">Date</th>
                  <th className="pb-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {clicks.map(click => {
                  const user = click.user || click.userId;
                  const steps = Array.isArray(click.goalSteps) ? click.goalSteps : [];
                  const isMultiStep = steps.length > 0;
                  const creditedSteps = steps.filter(step => step.state === 'credited').length;
                  const hasOpenStep = steps.some(step => step.state === 'open');
                  const approveButton = (
                    <button
                      onClick={() => openAction(click.clickId, 'approve', isMultiStep ? steps : null)}
                      disabled={actionLoading === click.clickId + 'approve'}
                      className="px-2 py-1 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-semibold hover:bg-emerald-500/25 disabled:opacity-50"
                    >
                      {actionLoading === click.clickId + 'approve' ? <FiLoader className="animate-spin" /> : (isMultiStep ? '✓ Approve step' : '✓ Approve')}
                    </button>
                  );
                  return (
                  <tr key={click._id} className="border-b border-white/[0.04] hover:bg-white/[0.02]">
                    <td className="py-2 pr-3">
                      <div className="text-white font-medium">{user?.displayName || user?.email || 'Unknown'}</div>
                      <div className="text-slate-500 text-xs">{user?.email}</div>
                    </td>
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-1">
                        <span className="text-slate-400 text-xs font-mono truncate max-w-[100px]" title={click.clickId}>
                          {click.clickId?.slice(0, 8)}...
                        </span>
                        <button
                          onClick={() => copyToClipboard(click.clickId)}
                          className={copiedClickId === click.clickId ? 'text-emerald-400' : 'text-slate-500 hover:text-white'}
                          title={copiedClickId === click.clickId ? 'Copied' : 'Copy full click ID'}
                        >
                          {copiedClickId === click.clickId ? <FiCheckCircle className="text-xs" /> : <FiCopy className="text-xs" />}
                        </button>
                      </div>
                    </td>
                    <td className="py-2 pr-3 text-slate-400 text-xs">{click.device || 'unknown'}</td>
                    <td className="py-2 pr-3">
                      <Badge status={click.status} />
                      {isMultiStep && (
                        <div className="mt-1 text-[11px] text-slate-400">{creditedSteps}/{steps.length} steps credited</div>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-slate-500 text-xs">{new Date(click.createdAt).toLocaleDateString()}</td>
                    <td className="py-2">
                      {offer.trackingMode === 'manual' ? (
                        <span className="text-sky-300 text-xs">Use Manual Proofs</span>
                      ) : click.status !== 'approved' && click.status !== 'rejected' && (
                        <div className="flex gap-2">
                          {(!isMultiStep || hasOpenStep) && approveButton}
                          <button
                            onClick={() => openAction(click.clickId, 'reject')}
                            disabled={actionLoading === click.clickId + 'reject'}
                            className="px-2 py-1 rounded bg-rose-500/15 border border-rose-500/30 text-rose-400 text-xs font-semibold hover:bg-rose-500/25 disabled:opacity-50"
                          >
                            {actionLoading === click.clickId + 'reject' ? <FiLoader className="animate-spin" /> : '✗ Reject'}
                          </button>
                        </div>
                      )}
                      {click.status === 'approved' && click.chargedBack && (
                        <span className="text-amber-400 text-xs">Charged back</span>
                      )}
                      {click.status === 'approved' && !click.chargedBack && (
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-emerald-400 text-xs">Credited ✓</span>
                          {offer.trackingMode !== 'manual' && isMultiStep && hasOpenStep && approveButton}
                          {offer.trackingMode !== 'manual' && (
                            <button
                              onClick={() => openAction(click.clickId, 'chargeback')}
                              disabled={actionLoading === click.clickId + 'chargeback'}
                              className="px-2 py-1 rounded bg-amber-500/15 border border-amber-500/30 text-amber-400 text-xs font-semibold hover:bg-amber-500/25 disabled:opacity-50"
                            >
                              {actionLoading === click.clickId + 'chargeback' ? <FiLoader className="animate-spin" /> : '↺ Chargeback'}
                            </button>
                          )}
                        </div>
                      )}
                      {click.status === 'rejected' && <span className="text-rose-400 text-xs">Rejected</span>}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </motion.div>

      {actionPrompt && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/60 p-4" onClick={(e) => { e.stopPropagation(); closeAction(); }}>
          <div className="w-full max-w-md rounded-xl border border-white/10 bg-[#12161f] p-5" onClick={(e) => e.stopPropagation()}>
            <h4 className="text-sm font-bold text-white capitalize">{actionPrompt.action} click</h4>
            <p className="mt-1 text-xs text-slate-400">Click ID: <code>{actionPrompt.clickId}</code></p>
            {actionPrompt.action === 'approve' && actionPrompt.steps?.length > 0 && (
              <>
                <label className="mt-4 block text-xs font-semibold text-slate-300">Step to approve</label>
                <select
                  className="admin-input mt-1 w-full"
                  value={actionPrompt.goalKey}
                  onChange={(e) => { setActionPrompt(prev => ({ ...prev, goalKey: e.target.value })); if (reasonError) setReasonError(''); }}
                >
                  {actionPrompt.steps.map(step => (
                    <option key={step.goalKey} value={step.goalKey} disabled={step.state !== 'open'}>
                      {step.label} ({step.amount} coins){step.state === 'credited' ? ' - credited' : step.state === 'reversed' ? ' - charged back' : step.state === 'pending' ? ' - pending in Conversions' : ''}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-slate-400">Only this step is credited. Each step can be credited once.</p>
              </>
            )}
            {actionPrompt.action === 'chargeback' && (
              <p className="mt-2 text-xs text-amber-300">The credited coins are deducted from the user once. This cannot be undone and the offer cannot be credited again.</p>
            )}
            <label className="mt-4 block text-xs font-semibold text-slate-300">Reason (required)</label>
            <textarea
              className="admin-input mt-1 w-full"
              rows={3}
              value={reasonValue}
              onChange={(e) => { setReasonValue(e.target.value); if (reasonError) setReasonError(''); }}
              placeholder="Explain why this manual action is being taken"
              autoFocus
            />
            {reasonError && <p className="mt-2 text-xs text-rose-400">{reasonError}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-slate-300 text-sm"
                onClick={closeAction}
                disabled={Boolean(actionLoading)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm inline-flex items-center gap-2 disabled:opacity-50"
                onClick={() => handleAction(actionPrompt.clickId, actionPrompt.action, reasonValue, actionPrompt.goalKey)}
                disabled={Boolean(actionLoading)}
              >
                {actionLoading && <FiLoader className="animate-spin" />} Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ─── Manual Proof Review Modal ────────────────────────────────────────────────
const ManualProofsModal = ({ adminApi, onClose }) => {
  const [tab, setTab] = useState('pending');
  const [proofs, setProofs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pendingAction, setPendingAction] = useState(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [actionLoading, setActionLoading] = useState('');

  const load = useCallback(async () => {
    if (!adminApi) return;
    setLoading(true);
    setError('');
    try {
      const res = await adminApi(`/admin/direct-offers/proofs?status=${tab}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load manual proofs');
      setProofs(data.proofs || []);
    } catch (err) {
      setError(err.message || 'Failed to load manual proofs');
    } finally {
      setLoading(false);
    }
  }, [adminApi, tab]);

  useEffect(() => { load(); }, [load]);

  const openAction = (proof, action) => {
    if (!proof.conversionId || actionLoading) return;
    setReason('');
    setReasonError('');
    setPendingAction({ proof, action });
  };

  const closeAction = () => {
    if (actionLoading) return;
    setPendingAction(null);
    setReason('');
    setReasonError('');
  };

  const runAction = async () => {
    const trimmed = reason.trim();
    if (!trimmed) {
      setReasonError('A reason is required.');
      return;
    }
    const { proof, action } = pendingAction;
    setActionLoading(`${proof.conversionId}:${action}`);
    setReasonError('');
    try {
      const res = await adminApi(`/admin/conversions/${proof.conversionId}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || `Failed to ${action} manual proof`);
      setPendingAction(null);
      setReason('');
      await load();
    } catch (err) {
      setReasonError(err.message || `Failed to ${action} manual proof`);
    } finally {
      setActionLoading('');
    }
  };

  const statusColor = (status) => {
    if (status === 'approved') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (status === 'rejected') return 'bg-rose-50 text-rose-700 border-rose-200';
    if (status === 'chargebacked') return 'bg-orange-50 text-orange-700 border-orange-200';
    return 'bg-sky-50 text-sky-700 border-sky-200';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div className="bg-[#0e1726] border border-white/10 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 shrink-0">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <FiActivity className="text-sky-400" /> Manual Direct Offer Proofs
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">Approvals use the same Conversion reward path; chargebacks use reversal.</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-lg">✕</button>
        </div>

        <div className="flex items-center gap-2 px-6 py-3 border-b border-white/5">
          {[
            ['pending', 'Pending'],
            ['history', 'History'],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                tab === value
                  ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                  : 'bg-white/5 text-slate-400 border-white/10 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
          <button onClick={load} className="ml-auto p-1.5 text-slate-400 hover:text-white">
            <FiRefreshCw className={loading ? 'animate-spin' : ''} />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1 space-y-3 custom-scrollbar">
          {error && <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-lg text-rose-400 text-sm">{error}</div>}
          {loading ? (
            <div className="text-center text-slate-500 py-10"><FiLoader className="animate-spin inline text-2xl" /></div>
          ) : proofs.length === 0 ? (
            <div className="text-center text-slate-500 py-10">No {tab === 'pending' ? 'pending' : 'processed'} manual proofs.</div>
          ) : proofs.map((proof) => {
            const conversion = proof.conversion || {};
            return (
              <div key={proof._id} className="border border-white/10 rounded-xl p-4 bg-white/[0.02] space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-white font-semibold text-sm">{proof.offer?.title || 'Removed offer'}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${statusColor(proof.status)}`}>
                    {proof.status}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {proof.user?.displayName || proof.user?.email || 'Unknown user'} · {proof.offer?.rewardAmount || 0} coins
                  </span>
                  <span className="ml-auto text-[10px] text-slate-500">
                    {proof.submittedAt ? new Date(proof.submittedAt).toLocaleString() : ''}
                  </span>
                </div>

                {proof.proofText && (
                  <p className="text-xs text-slate-300 whitespace-pre-wrap bg-white/[0.03] rounded-lg p-2">{proof.proofText}</p>
                )}
                {Array.isArray(proof.proofImages) && proof.proofImages.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {proof.proofImages.map((image, index) => (
                      <a
                        key={index}
                        href={image}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block w-16 h-16 rounded-lg overflow-hidden border border-white/10 bg-black/20"
                        title="Open proof"
                      >
                        <img src={image} alt={`Proof ${index + 1}`} className="w-full h-full object-cover" />
                      </a>
                    ))}
                  </div>
                )}
                {proof.adminNote && (
                  <p className="text-[11px] text-amber-300">Admin note: {proof.adminNote}</p>
                )}
                <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                  <span>Click: <code>{proof.clickId || '-'}</code></span>
                  <span>Conversion: <code>{proof.conversionId || '-'}</code></span>
                  {conversion.internalStatus && <span>State: {conversion.internalStatus} / {conversion.processingState}</span>}
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  {proof.status === 'pending' && proof.conversionId && (
                    <>
                      <button
                        type="button"
                        onClick={() => openAction(proof, 'approve')}
                        className="px-2.5 py-1.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-semibold hover:bg-emerald-500/25"
                      >
                        ✓ Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => openAction(proof, 'reject')}
                        className="px-2.5 py-1.5 rounded bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-semibold hover:bg-rose-500/25"
                      >
                        ✗ Reject
                      </button>
                    </>
                  )}
                  {proof.status === 'approved' && proof.conversionId && (
                    <button
                      type="button"
                      onClick={() => openAction(proof, 'chargeback')}
                      className="px-2.5 py-1.5 rounded bg-orange-500/15 border border-orange-500/30 text-orange-300 text-xs font-semibold hover:bg-orange-500/25"
                    >
                      ↺ Chargeback
                    </button>
                  )}
                  {!proof.conversionId && (
                    <span className="text-[11px] text-amber-300">No linked Conversion found for this proof.</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {pendingAction && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/60 p-4" onClick={(e) => { e.stopPropagation(); closeAction(); }}>
          <div className="w-full max-w-md rounded-xl border border-white/10 bg-[#12161f] p-5" onClick={(e) => e.stopPropagation()}>
            <h4 className="text-sm font-bold text-white capitalize">{pendingAction.action} manual proof</h4>
            <p className="mt-1 text-xs text-slate-400">{pendingAction.proof.offer?.title} · {pendingAction.proof.user?.displayName || pendingAction.proof.user?.email}</p>
            <label className="mt-4 block text-xs font-semibold text-slate-300">Reason (required)</label>
            <textarea
              className="admin-input mt-1 w-full"
              rows={3}
              value={reason}
              onChange={(e) => { setReason(e.target.value); if (reasonError) setReasonError(''); }}
              placeholder="Explain why this manual action is being taken"
              autoFocus
            />
            {reasonError && <p className="mt-2 text-xs text-rose-400">{reasonError}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-slate-300 text-sm" onClick={closeAction} disabled={Boolean(actionLoading)}>
                Cancel
              </button>
              <button type="button" className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm inline-flex items-center gap-2 disabled:opacity-50" onClick={runAction} disabled={Boolean(actionLoading)}>
                {actionLoading && <FiLoader className="animate-spin" />} Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ─── Main Page ────────────────────────────────────────────────────────────────
const AdminDirectOffers = () => {
  const { currentUser } = useAuth();
  const adminApi = useMemo(() => (currentUser ? createAdminApi(currentUser, API) : null), [currentUser]);
  const [offers, setOffers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [editOffer, setEditOffer] = useState(null);
  const [logsOffer, setLogsOffer] = useState(null);
  const [showProofs, setShowProofs] = useState(false);
  const [copiedId, setCopiedId] = useState('');
  const [postbackPreviews, setPostbackPreviews] = useState({});

  const load = useCallback(async () => {
    if (!adminApi) return;
    setLoading(true);
    try {
      const res = await adminApi('/admin/direct-offers');
      const data = await res.json().catch(() => ({}));
      if (data.success) setOffers(data.offers || []);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, [adminApi]);

  useEffect(() => { load(); }, [load]);

  const handleToggle = async (offer) => {
    if (!adminApi) return;
    try {
      const res = await adminApi(`/admin/direct-offers/${offer._id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !offer.isActive }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) setOffers(prev => prev.map(o => o._id === offer._id ? data.offer : o));
    } catch { alert('Failed to toggle offer'); }
  };

  // Test mode -> live for everyone (the tester list is kept for a later re-test).
  const handleGoLive = async (offer) => {
    if (!adminApi) return;
    if (!window.confirm(`Make "${offer.title}" visible to ALL users now?`)) return;
    try {
      const res = await adminApi(`/admin/direct-offers/${offer._id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visibility: 'everyone' }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) setOffers(prev => prev.map(o => o._id === offer._id ? data.offer : o));
      else alert(data.error || 'Failed to make the offer live');
    } catch { alert('Failed to make the offer live'); }
  };

  const handleDelete = async (offer) => {
    if (!window.confirm(`Deactivate "${offer.title}"?`)) return;
    if (!adminApi) return;
    try {
      const res = await adminApi(`/admin/direct-offers/${offer._id}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) setOffers(prev => prev.map(o => o._id === offer._id ? { ...o, isActive: false } : o));
    } catch { alert('Failed to deactivate'); }
  };

  const copyPostbackUrl = async (offer) => {
    if (!adminApi) return;
    try {
      const res = await adminApi(`/admin/direct-offers/${offer._id}/postback-url`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.postbackUrl) {
        throw new Error(data.error || 'Failed to copy postback URL');
      }
      await writeClipboardText(data.postbackUrl);
      setPostbackPreviews((prev) => ({ ...prev, [offer._id]: data.postbackUrl }));
      setCopiedId(`${offer._id}url`);
      setTimeout(() => setCopiedId(''), 1500);
    } catch (error) {
      console.error('Failed to copy postback URL:', error);
      alert('Could not copy the postback URL. Please try again from a secure browser context or copy it manually from a secure environment.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-950 flex items-center gap-2">
            <FiLink className="text-indigo-400" /> Direct Offers
          </h2>
          <p className="text-slate-600 text-sm mt-1">
            S2S postback tracking for direct advertiser partnerships. Rewards are credited automatically when advertisers confirm conversions.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          <button onClick={load} className="p-2 text-slate-600 hover:text-slate-950 transition-colors">
            <FiRefreshCw className={loading ? 'animate-spin' : ''} />
          </button>
          <a
            href="/admin/partner-integration"
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 hover:bg-slate-200 text-xs font-semibold"
          >
            <FiFileText /> Partner Integration
          </a>
          <a
            href="/admin/testing-guides"
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 hover:bg-slate-200 text-xs font-semibold"
          >
            <FiBookOpen /> Testing Guides
          </a>
          <button
            onClick={() => setShowProofs(true)}
            className="flex items-center gap-2 px-3 py-2 rounded-xl bg-sky-50 border border-sky-200 text-sky-700 hover:bg-sky-100 text-xs font-semibold"
          >
            <FiActivity /> Manual Proofs
          </button>
          <button
            onClick={() => setShowCreate(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition-colors"
          >
            <FiPlus /> New Offer
          </button>
        </div>
      </div>

      {/* Offers Grid */}
      {loading ? (
        <div className="text-center py-16 text-slate-500"><FiLoader className="animate-spin inline text-3xl" /></div>
      ) : offers.length === 0 ? (
        <div className="glass-card p-16 text-center">
          <FiLink className="text-slate-600 text-4xl mx-auto mb-3" />
          <p className="text-slate-400 font-semibold">No direct offers yet</p>
          <p className="text-slate-500 text-sm mt-1">Create your first direct offer to start tracking advertiser conversions.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {offers.map(offer => (
            <motion.div
              key={offer._id}
              layout
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              className="glass-card p-4"
            >
              <div className="flex flex-col lg:flex-row gap-4">
                {/* Left: Info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-start gap-3 flex-wrap">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xl">{offer.icon || '🔗'}</span>
                        <h4 className="text-slate-950 font-bold text-base">{offer.title}</h4>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${offer.isActive ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-700 border border-slate-200'}`}>
                          {offer.isActive ? 'Active' : 'Inactive'}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${offer.trackingMode === 'manual' ? 'bg-sky-50 text-sky-700 border border-sky-200' : 'bg-violet-50 text-violet-700 border border-violet-200'}`}>
                          {offer.trackingMode === 'manual' ? 'Manual' : 'Postback'}
                        </span>
                        {offer.visibility === 'selected' && (
                          <span
                            className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-50 text-amber-700 border border-amber-200"
                            title={(offer.allowedUsers || []).map((u) => u.email || u._id).join(', ')}
                          >
                            Test · {(offer.allowedUsers || []).length} user{(offer.allowedUsers || []).length === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>
                      <p className="text-slate-600 text-sm mt-1 line-clamp-2">{offer.description}</p>
                    </div>
                  </div>

                  {/* Stats row */}
                  <div className="flex flex-wrap gap-4 mt-3 text-xs text-slate-700">
                    <span>💰 <strong className="text-amber-700">{offer.rewardAmount?.toLocaleString()}</strong> coins reward</span>
                    <span title="Admin record only. Does not affect user coins.">💵 ${offer.advertiserPayoutAmount || 0} advertiser payout (record)</span>
                    <span>Placement: <strong className="text-slate-950">{[
                      offer.displayPlacements?.featured !== false ? 'Featured' : null,
                      offer.displayPlacements?.brandedOfferwall ? 'Branded Offerwall' : null,
                    ].filter(Boolean).join(' + ') || 'Hidden'}</strong></span>
                    <span>Countries: <strong className="text-slate-950">{offer.allowedCountries?.length ? offer.allowedCountries.join(', ') : 'Global'}</strong></span>
                    <span>
                      👆 Clicks: <strong className="text-slate-950">{offer.totalClicks || 0}</strong>
                      {' / '}
                      <strong className="text-slate-950">
                        {offer.maxTotalClicks == null ? 'Unlimited' : offer.maxTotalClicks}
                      </strong>
                    </span>
                    <span>✓ <strong className="text-emerald-700">{offer.totalApproved || 0}</strong> approved</span>
                    <span>✗ <strong className="text-rose-700">{offer.totalRejected || 0}</strong> rejected</span>
                  </div>

                  {offer.trackingMode === 'manual' ? (
                    <div className="mt-3 bg-sky-50 border border-sky-200 rounded-lg p-3 space-y-2">
                      <p className="text-xs text-slate-800 font-semibold uppercase tracking-wide">Manual Proof Setup</p>
                      <p className="text-[11px] text-slate-600">
                        Users start the offer, open the external URL and submit proof. Admins review it from Manual Proofs or Conversions.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                        <div className="bg-white/70 border border-sky-100 rounded-lg p-2">
                          <p className="font-semibold text-slate-700 mb-0.5">Proof instructions (EN)</p>
                          <p className="text-slate-600 whitespace-pre-wrap">{offer.proofInstructions || 'No English proof instructions set.'}</p>
                        </div>
                        <div className="bg-white/70 border border-sky-100 rounded-lg p-2">
                          <p className="font-semibold text-slate-700 mb-0.5">Proof instructions (DE)</p>
                          <p className="text-slate-600 whitespace-pre-wrap">{offer.proofInstructionsDe || 'No German proof instructions set (English fallback).'}</p>
                        </div>
                      </div>
                      <span className={`inline-flex text-xs font-semibold px-2 py-0.5 rounded border ${offer.postbackSecretConfigured ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : 'text-slate-600 bg-slate-50 border-slate-200'}`}>
                        S2S postback disabled for manual offers
                      </span>
                    </div>
                  ) : (
                  <div className="mt-3 bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                    <p className="text-xs text-slate-800 font-semibold uppercase tracking-wide">Postback Setup</p>

                    <div>
                      <p className="text-[11px] text-slate-700 mb-1">Security:</p>
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-semibold px-2 py-0.5 rounded border ${offer.postbackSecretConfigured ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : 'text-amber-700 bg-amber-50 border-amber-200'}`}>
                          {offer.postbackSecretConfigured ? 'Secret configured' : 'Secret not configured'}
                        </span>
                        <span className="text-[11px] text-slate-600">Stored server-side only.</span>
                      </div>
                    </div>

                    {/* Parameter mapping summary */}
                    {offer.postbackMapping && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-slate-700">
                        <span>Click ID: <strong className="text-slate-950">{offer.postbackMapping.clickIdParam || 'click_id'}</strong></span>
                        <span>Transaction ID: <strong className="text-slate-950">{offer.postbackMapping.transactionIdParam || 'txn_id'}</strong></span>
                        <span>Status: <strong className="text-slate-950">{offer.postbackMapping.statusParam || 'status'}</strong></span>
                        <span>Payout: <strong className="text-slate-950">{offer.postbackMapping.payoutParam || 'payout'}</strong></span>
                        <span>Event / Goal: <strong className="text-slate-950">{offer.postbackMapping.eventTypeParam || 'event_type'}</strong></span>
                        <span>Approved: <strong className="text-emerald-700">{offer.postbackMapping.approvedValue || 'approved'}</strong></span>
                        <span>Rejected: <strong className="text-rose-700">{offer.postbackMapping.rejectedValue || 'rejected'}</strong></span>
                        <span>Reversal: <strong className="text-orange-700">{offer.postbackMapping.reversedValue || offer.postbackMapping.chargebackValue || 'reversed'}</strong></span>
                      </div>
                    )}

                    {Array.isArray(offer.goals) && offer.goals.some((goal) => goal?.externalEventId) && (
                      <div className="text-[10px] text-slate-700">
                        <span className="font-semibold">External event mappings:</span>{' '}
                        {offer.goals
                          .filter((goal) => goal?.externalEventId)
                          .map((goal) => `${goal.externalEventId} → ${goal.goalKey}`)
                          .join(' · ')}
                      </div>
                    )}

                    <div className="space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:justify-between">
                        <p className="text-xs font-semibold text-slate-800">
                          Postback URL is configured securely.
                        </p>
                        <button
                          type="button"
                          onClick={() => copyPostbackUrl(offer)}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white hover:bg-slate-800 text-xs font-semibold transition-colors w-fit"
                        >
                          {copiedId === offer._id + 'url' ? <FiCheckCircle className="text-emerald-300" /> : <FiCopy />}
                          {copiedId === offer._id + 'url' ? 'Copied' : 'Show & Copy Advertiser Postback URL'}
                        </button>
                      </div>
                      {postbackPreviews[offer._id] && (
                        <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3">
                          <div>
                            <p className="mb-1 text-[11px] font-semibold text-slate-800">1. Original generated postback URL — keep unchanged</p>
                            <input
                              readOnly
                              value={postbackPreviews[offer._id]}
                              onFocus={(e) => e.target.select()}
                              className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-[10px] font-mono text-slate-700"
                            />
                            <p className="mt-1 text-[10px] text-slate-500">
                              The advertiser replaces the placeholders. Keep the real secret private; use the masked examples below in screenshots.
                            </p>
                          </div>

                          {getEnabledPostbackGoals(offer).length > 0 && (
                            <>
                              <div>
                                <p className="mb-1 text-[11px] font-semibold text-slate-800">2. Step and event mapping</p>
                                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                                  <table className="w-full min-w-[680px] text-left text-[10px] text-slate-700">
                                    <thead className="bg-slate-100 text-slate-900">
                                      <tr>
                                        <th className="px-2 py-1.5">User-facing step</th>
                                        <th className="px-2 py-1.5">Event parameter</th>
                                        <th className="px-2 py-1.5">Partner Event ID</th>
                                        <th className="px-2 py-1.5">Internal Goal Key</th>
                                        <th className="px-2 py-1.5">Reward</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {getEnabledPostbackGoals(offer).map((goal) => (
                                        <tr key={goal.goalKey} className="border-t border-slate-100">
                                          <td className="px-2 py-1.5 font-semibold text-slate-900">{formatGoalLabel(goal)}</td>
                                          <td className="px-2 py-1.5 font-mono">{offer.postbackMapping?.eventTypeParam || 'event_type'}</td>
                                          <td className="px-2 py-1.5 font-mono">{goal.externalEventId || 'Not configured'}</td>
                                          <td className="px-2 py-1.5 font-mono">{goal.goalKey}</td>
                                          <td className="px-2 py-1.5">{Number(goal.rewardAmount || 0).toLocaleString()} coins</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </div>

                              <div className="space-y-2">
                                <p className="text-[11px] font-semibold text-slate-800">3. Correctly configured examples</p>
                                {getEnabledPostbackGoals(offer).map((goal, index) => (
                                  <div key={goal.goalKey} className="rounded-lg border border-slate-200 bg-white p-2">
                                    <p className="mb-1 text-[10px] font-semibold text-slate-800">
                                      Step {index + 1}: {formatGoalLabel(goal)}
                                    </p>
                                    <input
                                      readOnly
                                      value={buildConfiguredPostbackExample(postbackPreviews[offer._id], goal, index)}
                                      onFocus={(e) => e.target.select()}
                                      className="w-full rounded border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-[10px] text-slate-700"
                                    />
                                    <p className="mt-1 text-[10px] text-slate-500">
                                      The internal key <code>{goal.goalKey}</code> is also accepted as this step&apos;s event value.
                                    </p>
                                  </div>
                                ))}
                              </div>

                              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5">
                                <p className="text-[11px] font-semibold text-emerald-900">4. Test and verify each step</p>
                                <ol className="mt-1 list-decimal space-y-1 pl-4 text-[10px] text-emerald-900/80">
                                  <li>Save the final step configuration, then start the offer from a user account to create a fresh Click ID.</li>
                                  <li>Copy that Click ID from Click Logs and replace <code>FRESH_CLICK_ID</code> in one example.</li>
                                  <li>Use a new transaction ID for every step. Send the first postback once.</li>
                                  <li>Confirm Postback Logs shows <strong>accepted</strong>, Conversions shows the expected Goal Key, and the reward ledger/wallet shows the exact configured coins.</li>
                                  <li>Repeat with the same Click ID and a new transaction ID for the next step.</li>
                                  <li>Replay one completed step and confirm it is duplicate and does not credit coins again.</li>
                                </ol>
                              </div>

                              <div className="text-[10px] text-slate-500">
                                Screenshot-safe template: <code className="break-all">{maskPostbackSecret(postbackPreviews[offer._id])}</code>
                              </div>
                            </>
                          )}
                        </div>
                      )}
                      <p className="text-[11px] text-slate-600">
                        Send this URL to your advertiser. Their system will replace the placeholders automatically when a conversion happens.
                      </p>
                    </div>
                  </div>
                  )}
                </div>

                {/* Right: Actions */}
                <div className="flex flex-row lg:flex-col gap-2 lg:items-end flex-shrink-0">
                  <button
                    onClick={() => setLogsOffer(offer)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 hover:bg-slate-200 text-xs font-semibold transition-colors"
                  >
                    <FiActivity /> Click Logs
                  </button>
                  <button
                    onClick={() => setEditOffer(offer)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-100 text-xs font-semibold transition-colors"
                  >
                    <FiEye /> Edit
                  </button>
                  <button
                    onClick={() => handleToggle(offer)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${offer.isActive ? 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100' : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'}`}
                  >
                    {offer.isActive ? <><FiToggleRight /> Deactivate</> : <><FiToggleLeft /> Activate</>}
                  </button>
                  {offer.visibility === 'selected' && (
                    <button
                      onClick={() => handleGoLive(offer)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 text-xs font-semibold transition-colors"
                    >
                      Go live for everyone
                    </button>
                  )}
                  <a
                    href={offer.advertiserUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 hover:bg-slate-200 text-xs font-semibold transition-colors"
                  >
                    <FiExternalLink /> Preview URL
                  </a>
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {/* Modals */}
      <AnimatePresence>
        {showCreate && (
          <OfferEditorErrorBoundary onClose={() => setShowCreate(false)}>
            <OfferFormModal
            offer={null}
            adminApi={adminApi}
            onClose={() => setShowCreate(false)}
            onSaved={(offer) => setOffers(prev => [offer, ...prev])}
          />
          </OfferEditorErrorBoundary>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {editOffer && (
          <OfferEditorErrorBoundary onClose={() => setEditOffer(null)}>
            <OfferFormModal
            offer={editOffer}
            adminApi={adminApi}
            onClose={() => setEditOffer(null)}
            onSaved={(updated) => {
              setOffers(prev => prev.map(o => o._id === updated._id ? updated : o));
              setEditOffer(null);
            }}
          />
          </OfferEditorErrorBoundary>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {logsOffer && (
          <ClickLogsModal
            offer={logsOffer}
            adminApi={adminApi}
            onClose={() => setLogsOffer(null)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {showProofs && (
          <ManualProofsModal
            adminApi={adminApi}
            onClose={() => setShowProofs(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
};

export default AdminDirectOffers;
