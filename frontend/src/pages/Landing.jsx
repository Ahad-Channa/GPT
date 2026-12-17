import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cardPicture } from '../utils/avatar';
import { mergeFeedRows } from '../utils/feedMerge';
import { Link, useNavigate } from 'react-router-dom';
import { getBonusFeedDisplay, getLiveFeedDisplay, getWithdrawalFeedDisplay } from '../utils/earningDisplay';
import { useTranslation } from 'react-i18next';
import { io } from 'socket.io-client';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useCookieConsent } from '../contexts/CookieConsentContext';
import { LANGUAGES, normalizeChatLang } from '../utils/chatLanguage';
import AuthModal from '../components/AuthModal';
import HeroPhone from '../components/landing/HeroPhone';
import PayoutOrbit from '../components/landing/PayoutOrbit';
import '../styles/landing.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const SOCKET_URL = import.meta.env.VITE_API_URL
  ? import.meta.env.VITE_API_URL.replace(/\/api\/?$/, '')
  : 'http://localhost:5000';

const CONTACT_EMAIL = 'contact@taskmint.me';

const LEVEL_BARS = [30, 45, 38, 60, 52, 70, 48, 82, 64, 90, 58, 76, 95, 68, 84, 72, 100, 62, 88, 78];
const VIP_BARS = [18, 22, 20, 26, 30, 28, 34, 32, 38, 36, 42, 40, 46, 50, 48, 54, 58, 56, 62, 66, 64, 70, 74, 72, 78, 82, 80, 86, 90, 88, 94, 98];
const AVATARS = ['J', 'S', 'M'];

const TYPE_LABELS = {
  daily_bonus: 'Daily bonus',
  spin_reward: 'Cash Spin',
  collection_reward: 'Card Album',
  leaderboard_reward: 'Leaderboard prize',
  vip_reward: 'VIP reward',
  mission_reward: 'Mission reward',
  promo_code: 'Promo code',
  admin_adjustment: 'Bonus',
};

function formatRelativeTime(isoDate, t) {
  if (!isoDate) return t('landingPage.feed.justNow');
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000));
  if (diffSec < 60) return t('landingPage.feed.justNow');
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return t('landingPage.feed.minAgo', { count: mins });
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return t('landingPage.feed.hoursAgo', { count: hrs });
  const days = Math.floor(hrs / 24);
  return t('landingPage.feed.daysAgo', { count: days });
}

function formatTransactionRow(tx, t) {
  const isPrivate = tx?.userId?.isPrivate;
  const rawName = isPrivate ? t('landingPage.feed.anonymous') : (tx?.userId?.displayName || t('landingPage.feed.member'));
  const initial = (rawName.trim()[0] || 'M').toUpperCase();
  const usd = (Math.abs(Number(tx?.amount) || 0) / 1000).toFixed(2);
  // Profile picture for the circle; private users keep the letter.
  const avatar = isPrivate ? '' : cardPicture(tx?.userId?.avatarUrl);

  const methodLabels = {
    paypal: 'PayPal',
    litecoin: 'Litecoin',
    giftcard: t('landingPage.feed.giftCard'),
    book: t('landingPage.feed.bookReward'),
  };

  let method = t('landingPage.feed.taskReward');
  const withdrawalInfo = getWithdrawalFeedDisplay(tx);
  if (withdrawalInfo) {
    method = withdrawalInfo.bookTitle ? `${withdrawalInfo.label} · ${withdrawalInfo.bookTitle}` : withdrawalInfo.label;
  } else {
    const liveInfo = getLiveFeedDisplay(tx);
    if (liveInfo) {
      method =
        liveInfo.detailLine && liveInfo.detailLine !== 'Offer details unavailable'
          ? `${liveInfo.sourceLine} · ${liveInfo.detailLine}`
          : liveInfo.sourceLine;
    } else {
      const bonusInfo = getBonusFeedDisplay(tx);
      if (bonusInfo) {
        method = bonusInfo.detailLine ? `${bonusInfo.sourceLine} · ${bonusInfo.detailLine}` : bonusInfo.sourceLine;
      } else if (tx?.metadata?.offerwall) {
        method = tx.metadata.offerwall;
      } else if (TYPE_LABELS[tx?.transactionType]) {
        method = TYPE_LABELS[tx.transactionType];
      } else if (tx?.method && tx.method !== 'none') {
        method = methodLabels[tx.method] || tx.method;
      }
    }
  }

  return {
    id: tx?._id || `${rawName}-${tx?.createdAt || Math.random()}`,
    i: initial,
    avatar,
    name: rawName,
    method,
    ago: formatRelativeTime(tx?.createdAt, t),
    amt: `$${usd}`,
    isWithdrawal: tx?.transactionType === 'withdrawal',
  };
}

function LanguageDropdown({ up = false }) {
  const { t, i18n } = useTranslation();
  const { hasConsent } = useCookieConsent();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const currentLang = normalizeChatLang(i18n.language);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
    };
  }, [open]);

  const handleSelect = (code) => {
    i18n.changeLanguage(code);
    if (typeof window !== 'undefined') {
      window.__taskmintCurrentLang = code;
      if (hasConsent && hasConsent('functional')) {
        localStorage.setItem('i18nextLng', code);
        document.cookie = `i18nextLng=${code}; max-age=31536000; path=/; SameSite=Lax`;
      } else {
        localStorage.removeItem('i18nextLng');
        document.cookie = 'i18nextLng=; max-age=0; path=/; SameSite=Lax';
      }
    }
    setOpen(false);
  };

  return (
    <div className="tm-lang-wrap" ref={wrapRef}>
      <button
        type="button"
        aria-label={t('landingPage.nav.languageAria')}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="tm-btn-outline"
        style={{
          height: up ? 40 : 38,
          padding: up ? '0 14px' : '0 12px',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          background: 'transparent',
          border: '1px solid var(--line)',
          borderRadius: 100,
          color: 'var(--ink)',
          font: "400 13px 'Manrope', sans-serif",
          cursor: 'pointer',
        }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20" />
        </svg>
        {currentLang.toUpperCase()}
      </button>

      {open && (
        <div className={`tm-lang-menu${up ? ' up' : ''}`} role="menu">
          {LANGUAGES.map((lang) => (
            <button
              key={lang.code}
              type="button"
              role="menuitem"
              data-active={currentLang === lang.code ? 'on' : 'off'}
              onClick={() => handleSelect(lang.code)}
              className="tm-lang-opt"
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                {lang.flag && (
                  <img
                    src={lang.flag}
                    alt={lang.alt || lang.label}
                    width="16"
                    height="12"
                    style={{ width: 16, height: 12, objectFit: 'cover', borderRadius: 2, flexShrink: 0 }}
                  />
                )}
                <span>{lang.label}</span>
              </span>
              <span style={{ fontSize: 11, fontFamily: "'JetBrains Mono', monospace", opacity: 0.7 }}>
                {lang.code.toUpperCase()}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const CheckBadgeIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="3" width="18" height="18" rx="5" />
    <path d="m8 12 3 3 5-6" />
  </svg>
);

const ArrowRightIcon = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

const Landing = () => {
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const { isDarkMode, toggleDarkMode } = useTheme();
  const { openCookieSettings } = useCookieConsent();
  const { t, i18n } = useTranslation();

  const lang = normalizeChatLang(i18n.language);
  const isUr = lang === 'ur';
  const theme = isDarkMode ? 'dark' : 'light';
  const logoSrc = isDarkMode ? '/assets/landing/logo-dark.svg' : '/assets/landing/logo-light.svg';

  const rootRef = useRef(null);
  const heroRef = useRef(null);

  const [menuOpen, setMenuOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState(0);
  const [authModal, setAuthModal] = useState({ isOpen: false, tab: 'login' });
  const [heroStage, setHeroStage] = useState({ intro: 'wait', go: false, fade: false });

  // Live API states
  const [stats, setStats] = useState({ totalUsers: null, totalPaidOut: null });
  const [rawFeed, setRawFeed] = useState([]);
  const [freshId, setFreshId] = useState(null);

  const openAuthOrDashboard = useCallback(
    (tab = 'register', dashboardPath = '/dashboard') => {
      setMenuOpen(false);
      if (currentUser) {
        navigate(dashboardPath);
      } else {
        setAuthModal({ isOpen: true, tab });
      }
    },
    [currentUser, navigate]
  );

  // Sync auth modal with ?tab= or #hash URL triggers
  useEffect(() => {
    const syncFromUrl = () => {
      if (currentUser) return;
      const params = new URLSearchParams(window.location.search);
      const qTab = params.get('tab');
      if (qTab === 'register' || qTab === 'login' || qTab === 'forgot') {
        setAuthModal({ isOpen: true, tab: qTab });
        return;
      }
      if (params.get('login') === 'true') {
        setAuthModal({ isOpen: true, tab: 'login' });
        return;
      }
      const hMatch = /^#(login|register|forgot)$/.exec(window.location.hash);
      if (hMatch) {
        setAuthModal({ isOpen: true, tab: hMatch[1] });
      }
    };
    syncFromUrl();
    window.addEventListener('hashchange', syncFromUrl);
    return () => window.removeEventListener('hashchange', syncFromUrl);
  }, [currentUser]);

  // Body background sync so overscroll edges match dark/light navy
  useEffect(() => {
    const prev = document.body.style.backgroundColor;
    document.body.style.backgroundColor = isDarkMode ? '#0A1224' : '#FAFAFA';
    return () => {
      document.body.style.backgroundColor = prev;
    };
  }, [isDarkMode]);

  // Fetch live stats + poll every 60s
  useEffect(() => {
    let active = true;
    const fetchStats = async () => {
      try {
        const res = await fetch(`${API}/public/stats`);
        const data = await res.json();
        if (active && data.success) {
          setStats({
            totalUsers: Number(data.totalUsers ?? 0),
            totalPaidOut: Number(data.totalPaidOut ?? 0),
          });
        }
      } catch (err) {
        console.error('Failed to fetch public stats', err);
      }
    };
    fetchStats();
    const id = setInterval(fetchStats, 60000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  // Live payouts / earnings feed: loaded once, then pushed by the server
  useEffect(() => {
    let active = true;
    let freshTimer = 0;

    const fetchFeed = async () => {
      try {
        const res = await fetch(`${API}/public/recent-earnings?limit=50&skip=0`);
        const data = await res.json();
        if (active && data.success && Array.isArray(data.earnings)) {
          setRawFeed(data.earnings);
        }
      } catch (err) {
        console.error('Failed to fetch recent earnings', err);
      }
    };
    fetchFeed();
    const onVisible = () => { if (!document.hidden) fetchFeed(); };
    document.addEventListener('visibilitychange', onVisible);

    let socket;
    try {
      socket = io(SOCKET_URL, { transports: ['websocket', 'polling'] });
      socket.io.on('reconnect', fetchFeed);
      socket.on('feedRows', (rows) => {
        if (active && Array.isArray(rows)) setRawFeed((prev) => mergeFeedRows(prev, rows).slice(0, 50));
      });
      socket.on('newEarning', (newTx) => {
        if (!active || !newTx) return;
        setRawFeed((prev) => [newTx, ...prev.filter((t) => t._id !== newTx._id)].slice(0, 50));
        setFreshId(newTx._id);
        clearTimeout(freshTimer);
        freshTimer = setTimeout(() => {
          if (active) setFreshId(null);
        }, 900);
      });
    } catch (_) {
      // Without a socket the feed still loads on page open and when the tab comes back
    }

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisible);
      clearTimeout(freshTimer);
      if (socket) socket.disconnect();
    };
  }, []);

  // Scroll reveal animation ([data-reveal])
  useEffect(() => {
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !('IntersectionObserver' in window) || !rootRef.current) return;

    let ioObserver;
    const tid = setTimeout(() => {
      const container = rootRef.current;
      if (!container) return;
      const els = Array.from(container.querySelectorAll('[data-reveal]'));
      const groups = new Map();
      els.forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.top < window.innerHeight * 0.9) return;
        const sib = groups.get(el.parentElement) || 0;
        groups.set(el.parentElement, sib + 1);
        el.style.transition = `opacity .55s cubic-bezier(.2,.8,.2,1) ${sib * 70}ms, transform .55s cubic-bezier(.2,.8,.2,1) ${sib * 70}ms, border-color .2s`;
        el.classList.add('tm-pre');
      });

      ioObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((en) => {
            if (!en.isIntersecting) return;
            en.target.classList.remove('tm-pre');
            ioObserver.unobserve(en.target);
          });
        },
        { threshold: 0.12 }
      );
      els.forEach((el) => ioObserver.observe(el));
    }, 60);

    return () => {
      clearTimeout(tid);
      if (ioObserver) ioObserver.disconnect();
    };
  }, [rawFeed.length]);

  const onHeroMove = (e) => {
    const el = heroRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - r.left}px`);
    el.style.setProperty('--my', `${e.clientY - r.top}px`);
  };

  const stepsData = useMemo(
    () => [
      { n: '01', title: t('landingPage.howItWorks.step1Title'), body: t('landingPage.howItWorks.step1Body'), hot: false },
      { n: '02', title: t('landingPage.howItWorks.step2Title'), body: t('landingPage.howItWorks.step2Body'), hot: true },
      { n: '03', title: t('landingPage.howItWorks.step3Title'), body: t('landingPage.howItWorks.step3Body'), hot: false },
    ],
    [t, i18n.language]
  );

  const flowData = useMemo(
    () => [
      {
        n: '01',
        title: t('landingPage.moneySource.flow1Title'),
        body: t('landingPage.moneySource.flow1Body'),
        bd: 'var(--line)',
        fg: 'var(--muted)',
      },
      {
        n: '02',
        title: t('landingPage.moneySource.flow2Title'),
        body: t('landingPage.moneySource.flow2Body'),
        bd: 'var(--line)',
        fg: 'var(--muted)',
      },
      {
        n: '03',
        title: t('landingPage.moneySource.flow3Title'),
        body: t('landingPage.moneySource.flow3Body'),
        bd: 'var(--accent)',
        fg: 'var(--accent-ink)',
      },
    ],
    [t, i18n.language]
  );

  const streakDays = useMemo(() => {
    const raw = t('landingPage.benefits.streakDays', { returnObjects: true });
    return Array.isArray(raw) && raw.length === 7 ? raw : ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  }, [t, i18n.language]);

  const defaultFaqs = useMemo(
    () => [
      { q: t('landingPage.faq.q1'), a: t('landingPage.faq.a1') },
      { q: t('landingPage.faq.q2'), a: t('landingPage.faq.a2') },
      { q: t('landingPage.faq.q3'), a: t('landingPage.faq.a3') },
      { q: t('landingPage.faq.q4'), a: t('landingPage.faq.a4') },
      { q: t('landingPage.faq.q5'), a: t('landingPage.faq.a5') },
      { q: t('landingPage.faq.q6'), a: t('landingPage.faq.a6') },
    ],
    [t, i18n.language]
  );

  const trustStats = useMemo(
    () => [
      {
        id: 'registered-users',
        k: t('landingPage.trust.usersLabel'),
        big: stats.totalUsers === null ? '—' : stats.totalUsers.toLocaleString('en-US'),
        small: t('landingPage.trust.usersSub'),
      },
      {
        id: 'total-paid-out',
        k: t('landingPage.trust.paidLabel'),
        big:
          stats.totalPaidOut === null
            ? '—'
            : `$${stats.totalPaidOut.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        small: t('landingPage.trust.paidSub'),
      },
      {
        id: 'minimum-payout',
        k: t('landingPage.trust.minLabel'),
        big: '$5',
        small: t('landingPage.trust.minSub'),
      },
      {
        id: 'withdrawals',
        k: t('landingPage.trust.withdrawLabel'),
        big: t('landingPage.trust.withdrawVal'),
        small: t('landingPage.trust.withdrawSub'),
      },
    ],
    [stats, t, i18n.language]
  );

  const { liveRows, hasWithdrawalsOnly } = useMemo(() => {
    const withdrawals = rawFeed.filter((tx) => tx.transactionType === 'withdrawal');
    const source = withdrawals.length > 0 ? withdrawals : rawFeed;
    return {
      liveRows: source.slice(0, 5).map((tx) => formatTransactionRow(tx, t)),
      hasWithdrawalsOnly: withdrawals.length > 0,
    };
  }, [rawFeed, t, i18n.language]);

  return (
    <div
      ref={rootRef}
      className="tm-landing js"
      data-theme={theme}
      data-accent="champagne"
      data-tmh-intro={heroStage.intro || undefined}
      data-tmh-go={heroStage.go ? '' : undefined}
      data-tmh-fade={heroStage.fade ? 'on' : undefined}
      dir={isUr ? 'rtl' : 'ltr'}
    >
      <a className="tm-skip" href="#main">
        {t('landingPage.skipToContent')}
      </a>

      {/* Header */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 20,
          background: 'color-mix(in srgb, var(--bg) 78%, transparent)',
          backdropFilter: 'blur(14px)',
          WebkitBackdropFilter: 'blur(14px)',
        }}
      >
        <div
          className="tm-hdr"
          style={{
            maxWidth: 1280,
            margin: '0 auto',
            padding: '18px clamp(20px, 4vw, 48px)',
            display: 'flex',
            alignItems: 'center',
            gap: 'clamp(20px, 4vw, 56px)',
            flexWrap: 'wrap',
          }}
        >
          <a href="#signup" aria-label={t('landingPage.nav.homeAria')} style={{ display: 'flex', alignItems: 'center' }}>
            <img src={logoSrc} alt="TaskMint" width="143" height="26" style={{ display: 'block', width: 'auto', height: 26 }} />
          </a>

          <nav
            className="tm-links"
            style={{
              display: 'flex',
              gap: 'clamp(20px, 3.5vw, 56px)',
              fontSize: 14,
              fontWeight: 400,
              color: 'var(--muted)',
              flexWrap: 'wrap',
            }}
          >
            <a href="#how-it-works">{t('landingPage.nav.howItWorks')}</a>
            <a href="#ways-to-earn">{t('landingPage.nav.waysToEarn')}</a>
            <a href="#payouts">{t('landingPage.nav.payouts')}</a>
            <a href="#faq">{t('landingPage.nav.faq')}</a>
          </nav>

          <div className="tm-actions" style={{ marginInlineStart: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
            <LanguageDropdown />

            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label={t('landingPage.nav.themeAria')}
              className="tm-btn-outline"
              style={{
                width: 38,
                height: 38,
                display: 'grid',
                placeItems: 'center',
                background: 'transparent',
                border: '1px solid var(--line)',
                borderRadius: '50%',
                color: 'var(--ink)',
                cursor: 'pointer',
              }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
              </svg>
            </button>

            {currentUser ? (
              <button
                type="button"
                onClick={() => navigate('/dashboard')}
                className="tm-btn-pill"
                style={{
                  height: 38,
                  padding: '0 18px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  background: 'var(--btn)',
                  color: 'var(--on-btn)',
                  border: 0,
                  borderRadius: 100,
                  fontSize: 14,
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                {t('landingPage.nav.dashboard')}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openAuthOrDashboard('login')}
                  style={{
                    height: 38,
                    padding: '0 14px',
                    display: 'flex',
                    alignItems: 'center',
                    fontSize: 14,
                    background: 'transparent',
                    border: 0,
                    color: 'var(--ink)',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                  }}
                >
                  {t('landingPage.nav.login')}
                </button>
                <button
                  type="button"
                  onClick={() => openAuthOrDashboard('register')}
                  className="tm-btn-pill"
                  style={{
                    height: 38,
                    padding: '0 18px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    background: 'var(--btn)',
                    color: 'var(--on-btn)',
                    border: 0,
                    borderRadius: 100,
                    fontSize: 14,
                    fontWeight: 500,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                  }}
                >
                  {t('landingPage.nav.startEarning')}
                </button>
              </>
            )}
          </div>

          <button
            className="tm-burger"
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label={t('landingPage.nav.openMenu')}
            aria-expanded={menuOpen}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="M4 8h16M4 16h16" />
            </svg>
          </button>
        </div>
      </header>

      {/* Mobile slide-down drawer */}
      <div className="tm-sheet" data-open={menuOpen ? 'on' : 'off'} role="dialog" aria-label={t('landingPage.nav.menuLabel')} aria-hidden={!menuOpen}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <img src={logoSrc} alt="TaskMint" width="140" height="26" style={{ display: 'block', width: 140, height: 'auto' }} />
          <button
            type="button"
            onClick={() => setMenuOpen(false)}
            aria-label={t('landingPage.nav.closeMenu')}
            style={{
              width: 42,
              height: 42,
              display: 'grid',
              placeItems: 'center',
              background: 'transparent',
              border: '1px solid var(--line)',
              borderRadius: '50%',
              color: 'var(--ink)',
              cursor: 'pointer',
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <nav className="tm-sheet-links">
          <a href="#how-it-works" onClick={() => setMenuOpen(false)}>{t('landingPage.nav.howItWorks')}</a>
          <a href="#ways-to-earn" onClick={() => setMenuOpen(false)}>{t('landingPage.nav.waysToEarn')}</a>
          <a href="#payouts" onClick={() => setMenuOpen(false)}>{t('landingPage.nav.payouts')}</a>
          <a href="#faq" onClick={() => setMenuOpen(false)}>{t('landingPage.nav.faq')}</a>
          {!currentUser && (
            <button type="button" onClick={() => openAuthOrDashboard('login')}>
              {t('landingPage.nav.login')}
            </button>
          )}
        </nav>

        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <button
            type="button"
            onClick={() => openAuthOrDashboard('register')}
            style={{
              height: 54,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'var(--btn)',
              color: 'var(--on-btn)',
              border: 0,
              borderRadius: 100,
              fontSize: 16,
              fontWeight: 500,
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            {currentUser ? t('landingPage.nav.dashboard') : t('landingPage.nav.startEarning')}
          </button>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
            <LanguageDropdown up />
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label={t('landingPage.nav.themeAria')}
              style={{
                height: 40,
                padding: '0 14px',
                background: 'transparent',
                border: '1px solid var(--line)',
                borderRadius: 100,
                color: 'var(--ink)',
                font: "400 13px 'Manrope', sans-serif",
                cursor: 'pointer',
              }}
            >
              {t('landingPage.nav.lightDark')}
            </button>
          </div>
        </div>
      </div>

      <main id="main">
        {/* HERO SECTION */}
        <section id="signup" ref={heroRef} onMouseMove={onHeroMove} style={{ position: 'relative' }}>
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: 560,
              height: 560,
              margin: '-280px 0 0 -280px',
              transform: 'translate(var(--mx, 72vw), var(--my, 320px))',
              background: 'radial-gradient(closest-side, var(--accent-soft), transparent)',
              pointerEvents: 'none',
              transition: 'transform .5s cubic-bezier(.2,.8,.2,1)',
            }}
          />
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              right: '-10%',
              top: '-20%',
              width: '70vw',
              height: '70vw',
              maxWidth: 900,
              maxHeight: 900,
              background: 'radial-gradient(closest-side, var(--glow), transparent)',
              pointerEvents: 'none',
            }}
          />
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: '-20%',
              bottom: '-40%',
              width: '60vw',
              height: '60vw',
              maxWidth: 800,
              maxHeight: 800,
              background: 'radial-gradient(closest-side, var(--glow-2), transparent)',
              pointerEvents: 'none',
            }}
          />

          <div
            style={{
              position: 'relative',
              maxWidth: 1280,
              margin: '0 auto',
              padding: 'clamp(40px, 7vw, 88px) clamp(20px, 4vw, 48px) 0',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 480px), 1fr))',
              gap: 'clamp(40px, 6vw, 72px)',
              alignItems: 'center',
            }}
          >
            <div style={{ animation: 'tmIn .6s cubic-bezier(.2,.8,.2,1) both' }}>
              <h1 style={{ margin: 0, fontSize: 'clamp(44px, 6.4vw, 88px)', lineHeight: 1, letterSpacing: '-.045em', fontWeight: 300, textWrap: 'balance' }}>
                {t('landingPage.hero.titleLead')}
                <span className="tm-hl">{t('landingPage.hero.titleHighlight')}</span>
                <span style={{ color: 'var(--muted)' }}>{t('landingPage.hero.titleRest')}</span>
              </h1>
              <p style={{ margin: '28px 0 0', fontSize: 'clamp(16px, 1.4vw, 18px)', lineHeight: 1.6, color: 'var(--muted)', maxWidth: '31em', textWrap: 'pretty' }}>
                {t('landingPage.hero.subtitle')}
              </p>

              <div className="tm-ctas" style={{ marginTop: 36, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => openAuthOrDashboard('register')}
                  className="tm-cta-primary"
                  style={{
                    minHeight: 54,
                    padding: '8px 8px 8px 24px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 14,
                    border: 0,
                    borderRadius: 100,
                    background: 'var(--btn)',
                    color: 'var(--on-btn)',
                    font: "500 16px 'Manrope', sans-serif",
                    cursor: 'pointer',
                  }}
                >
                  {currentUser ? t('landingPage.hero.goToDashboard') : t('landingPage.hero.startEarning')}
                  <span style={{ width: 38, height: 38, borderRadius: '50%', background: 'var(--accent)', color: '#0A1224', display: 'grid', placeItems: 'center' }}>
                    <ArrowRightIcon size={15} />
                  </span>
                </button>

                {!currentUser && (
                  <button
                    type="button"
                    onClick={() => openAuthOrDashboard('login')}
                    className="tm-cta-secondary"
                    style={{
                      minHeight: 54,
                      padding: '8px 26px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      borderRadius: 100,
                      border: '1px solid var(--line)',
                      background: 'transparent',
                      color: 'var(--ink)',
                      font: "500 16px 'Manrope', sans-serif",
                      cursor: 'pointer',
                    }}
                  >
                    {t('landingPage.hero.login')}
                  </button>
                )}
              </div>

              <p style={{ margin: '16px 0 0', fontSize: 13.5, color: 'var(--muted)' }}>
                {t('landingPage.hero.freeNote')}
              </p>
            </div>

            <HeroPhone onStageStateChange={setHeroStage} />
          </div>

          {/* TRUST STATS RULER */}
          <div aria-label={t('landingPage.trust.ariaLabel')} style={{ position: 'relative', maxWidth: 1280, margin: '0 auto', padding: 'clamp(40px, 5vw, 64px) clamp(20px, 4vw, 48px) clamp(72px, 9vw, 112px)' }}>
            <div style={{ borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)', overflow: 'hidden' }}>
              <div
                style={{
                  height: 16,
                  animation: 'tmRuler 8s linear infinite',
                  background: 'repeating-linear-gradient(90deg, var(--line) 0 1px, transparent 1px 10px)',
                  WebkitMaskImage: 'linear-gradient(180deg, #000, transparent)',
                  maskImage: 'linear-gradient(180deg, #000, transparent)',
                }}
              />
              <div className="tm-trust" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', marginLeft: -1 }}>
                {trustStats.map((stat) => (
                  <div
                    key={stat.id}
                    data-reveal=""
                    className="tm-trust-i"
                    style={{ padding: '18px 24px 30px', borderLeft: '1px solid var(--line-2)', display: 'flex', flexDirection: 'column', gap: 16 }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        font: "400 11px 'JetBrains Mono', monospace",
                        letterSpacing: '.08em',
                        textTransform: 'uppercase',
                        color: 'var(--muted)',
                      }}
                    >
                      <span style={{ color: 'var(--accent-ink)', display: 'flex' }}>
                        <CheckBadgeIcon />
                      </span>
                      {stat.k}
                    </div>
                    <div
                      data-stat={stat.id}
                      style={{
                        fontSize: 'clamp(28px, 2.6vw, 36px)',
                        fontWeight: 300,
                        letterSpacing: '-.04em',
                        lineHeight: 1,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {stat.big}
                    </div>
                    <div style={{ fontSize: 13.5, lineHeight: 1.5, color: 'var(--muted)' }}>{stat.small}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* CARD COLLECTION PROMO */}
        <section id="card-collection-wrap" style={{ position: 'relative', borderTop: '1px solid var(--line-2)', overflow: 'hidden' }}>
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              transform: 'translate(-50%, -50%)',
              width: '80vw',
              height: '60vw',
              maxWidth: 1100,
              maxHeight: 700,
              background: 'radial-gradient(closest-side, var(--glow), transparent)',
              pointerEvents: 'none',
            }}
          />
          <div style={{ position: 'relative', maxWidth: 1280, margin: '0 auto', padding: 'clamp(56px, 7vw, 96px) clamp(20px, 4vw, 48px)' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap' }}>
              <article id="card-collection" data-reveal="" className="tmc" aria-labelledby="tmc-title" style={{ scrollMarginTop: 96 }}>
                <div className="tmc-copy">
                  <div className="tmc-chip">
                    <span className="tmc-dot" />
                    {t('landingPage.cardCollection.chip')}
                  </div>
                  <h3 id="tmc-title" className="tmc-h">
                    {t('landingPage.cardCollection.titleLine1')}
                    <br />
                    {t('landingPage.cardCollection.titleLine2Lead')}
                    <span className="tmc-amt" dir="ltr">$999</span>
                    {t('landingPage.cardCollection.titleLine2Rest')}
                  </h3>
                  <p className="tmc-p">{t('landingPage.cardCollection.body')}</p>
                  <div className="tmc-stats">
                    <div>
                      <b>100</b>
                      <span>{t('landingPage.cardCollection.statCards')}</span>
                    </div>
                    <div>
                      <b>10</b>
                      <span>{t('landingPage.cardCollection.statWorlds')}</span>
                    </div>
                    <div>
                      <b>3</b>
                      <span>{t('landingPage.cardCollection.statRarities')}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="tmc-btn"
                    onClick={() => openAuthOrDashboard('register', '/dashboard/packs')}
                  >
                    {t('landingPage.cardCollection.cta')} <ArrowRightIcon size={15} />
                  </button>
                </div>
                <div className="tmc-stage" aria-hidden="true">
                  <div className="tmc-in">
                    <div className="tmc-glow" />
                    <div className="tmc-ray" />
                    <div className="tmc-card c1">
                      <img src="/assets/landing/card-1.webp" alt="" width="300" height="420" />
                    </div>
                    <div className="tmc-card c2">
                      <img src="/assets/landing/card-2.webp" alt="" width="300" height="420" />
                    </div>
                    <div className="tmc-card c3">
                      <img src="/assets/landing/card-3.webp" alt="" width="300" height="420" />
                    </div>
                    <div className="tmc-card c4">
                      <img src="/assets/landing/card-4.webp" alt="" width="300" height="420" />
                    </div>
                    <div className="tmc-pack">
                      <img src="/assets/landing/card-pack.webp" alt="" width="328" height="520" />
                      <i className="tmc-shine" />
                    </div>
                    <div className="tmc-spark s1" />
                    <div className="tmc-spark s2" />
                    <div className="tmc-spark s3" />
                    <div className="tmc-spark s4" />
                    <div className="tmc-badge">
                      <span>{t('landingPage.cardCollection.badgeLabel')}</span>
                      <b dir="ltr">$999</b>
                    </div>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* HOW IT WORKS */}
        <section id="how-it-works" style={{ position: 'relative', borderTop: '1px solid var(--line-2)' }}>
          <div aria-hidden="true" className="tm-grid" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />
          <div
            style={{
              position: 'relative',
              maxWidth: 1280,
              margin: '0 auto',
              padding: 'clamp(80px, 10vw, 136px) clamp(20px, 4vw, 48px)',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))',
              gap: 'clamp(40px, 6vw, 80px)',
              alignItems: 'start',
            }}
          >
            <div style={{ position: 'sticky', top: 110 }}>
              <div style={{ font: "400 12px 'JetBrains Mono', monospace", color: 'var(--muted)', letterSpacing: '.08em', textTransform: 'uppercase' }}>
                {t('landingPage.howItWorks.eyebrow')}
              </div>
              <h2 data-reveal="" style={{ margin: '20px 0 0', fontSize: 'clamp(36px, 4.6vw, 60px)', lineHeight: 1.02, letterSpacing: '-.04em', fontWeight: 300, textWrap: 'balance' }}>
                {t('landingPage.howItWorks.titleLead')}
                <span className="tm-hl">{t('landingPage.howItWorks.titleHighlight')}</span>
              </h2>
              <p style={{ margin: '22px 0 0', fontSize: 15.5, lineHeight: 1.6, color: 'var(--muted)', maxWidth: '24em' }}>
                {t('landingPage.howItWorks.subtitle')}
              </p>
            </div>

            <ol style={{ listStyle: 'none', margin: 0, padding: '24px 0 0', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '12px 0', alignItems: 'center' }}>
              {stepsData.map((s) => (
                <li
                  key={s.n}
                  data-reveal=""
                  style={{
                    position: 'relative',
                    zIndex: s.hot ? 2 : 1,
                    minHeight: s.hot ? 300 : 240,
                    border: `1px solid ${s.hot ? 'var(--fill)' : 'var(--line)'}`,
                    borderRadius: 18,
                    background: s.hot ? 'var(--fill)' : 'color-mix(in srgb, var(--bg) 70%, transparent)',
                    color: s.hot ? 'var(--on-fill)' : 'var(--ink)',
                    padding: 24,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 28,
                    boxShadow: s.hot ? '0 40px 80px -30px var(--glow)' : 'none',
                  }}
                >
                  <div style={{ font: "500 22px 'JetBrains Mono', monospace", letterSpacing: '-.02em', color: s.hot ? 'var(--on-fill)' : 'var(--accent-ink)' }}>
                    {s.n}.
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 21, letterSpacing: '-.02em', fontWeight: 500, lineHeight: 1.25 }}>{s.title}</h3>
                    <p style={{ margin: '10px 0 0', fontSize: 14.5, lineHeight: 1.6, color: s.hot ? 'var(--on-fill-mu)' : 'var(--muted)', textWrap: 'pretty' }}>
                      {s.body}
                    </p>
                    {s.hot && (
                      <button
                        type="button"
                        onClick={() => openAuthOrDashboard('register', '/dashboard/earn')}
                        className="tm-step-cta"
                        style={{
                          marginTop: 18,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 8,
                          fontSize: 14,
                          fontWeight: 600,
                          color: 'var(--on-fill)',
                          background: 'transparent',
                          border: 0,
                          padding: 0,
                          cursor: 'pointer',
                          fontFamily: 'inherit',
                        }}
                      >
                        {t('landingPage.howItWorks.step2Cta')} <ArrowRightIcon size={15} />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* WAYS TO EARN */}
        <section id="ways-to-earn" style={{ position: 'relative', background: 'var(--bg-2)', borderTop: '1px solid var(--line-2)', overflow: 'hidden' }}>
          <div aria-hidden="true" className="tm-grid" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: '-15%',
              top: '10%',
              width: '60vw',
              height: '60vw',
              maxWidth: 780,
              maxHeight: 780,
              background: 'radial-gradient(closest-side, var(--glow-2), transparent)',
              pointerEvents: 'none',
            }}
          />

          <div style={{ position: 'relative', maxWidth: 1280, margin: '0 auto', padding: 'clamp(80px, 10vw, 136px) clamp(20px, 4vw, 48px)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 24, flexWrap: 'wrap' }}>
              <div>
                <div style={{ font: "400 12px 'JetBrains Mono', monospace", color: 'var(--muted)', letterSpacing: '.08em', textTransform: 'uppercase' }}>
                  {t('landingPage.waysToEarn.eyebrow')}
                </div>
                <h2 data-reveal="" style={{ margin: '20px 0 0', fontSize: 'clamp(36px, 4.6vw, 60px)', lineHeight: 1.02, letterSpacing: '-.04em', fontWeight: 300, maxWidth: '12em', textWrap: 'balance' }}>
                  {t('landingPage.waysToEarn.titleLead')}
                  <span className="tm-hl">{t('landingPage.waysToEarn.titleHighlight')}</span>
                </h2>
              </div>
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6, color: 'var(--muted)', maxWidth: '22em' }}>
                {t('landingPage.waysToEarn.subtitle')}
              </p>
            </div>

            <div style={{ marginTop: 56, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 12 }}>
              {/* Card 1: Surveys */}
              <article
                data-reveal=""
                style={{
                  position: 'relative',
                  border: '1px solid var(--line)',
                  borderRadius: 20,
                  background: 'var(--card)',
                  padding: 24,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 32,
                }}
              >
                <div style={{ width: 56, height: 56, borderRadius: '50%', background: 'var(--accent-soft)', border: '1.5px solid var(--accent)', color: 'var(--accent-ink)', display: 'grid', placeItems: 'center' }}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M9 3h6a1 1 0 0 1 1 1v1H8V4a1 1 0 0 1 1-1ZM8 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2M9 12l2 2 4-4" />
                  </svg>
                </div>
                <div style={{ height: 150, borderRadius: 14, border: '1px solid var(--line-2)', padding: 16, display: 'flex', flexDirection: 'column', gap: 9 }}>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{t('landingPage.waysToEarn.surveyQLabel')}</div>
                  <div style={{ fontSize: 14 }}>{t('landingPage.waysToEarn.surveyQ')}</div>
                  <div style={{ height: 28, borderRadius: 100, border: '1px solid var(--line-2)', padding: '0 12px', display: 'flex', alignItems: 'center', fontSize: 12, color: 'var(--muted)' }}>
                    {t('landingPage.waysToEarn.surveyOpt1')}
                  </div>
                  <div style={{ height: 28, borderRadius: 100, border: '1px solid var(--accent)', padding: '0 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
                    {t('landingPage.waysToEarn.surveyOpt2')}
                    <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--accent)' }} />
                  </div>
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 22, fontWeight: 400, letterSpacing: '-.02em' }}>{t('landingPage.waysToEarn.surveysTitle')}</h3>
                  <p style={{ margin: '8px 0 0', fontSize: 14.5, lineHeight: 1.6, color: 'var(--muted)', textWrap: 'pretty' }}>
                    {t('landingPage.waysToEarn.surveysBody')}
                  </p>
                </div>
              </article>

              {/* Card 2: Apps & games */}
              <article
                data-reveal=""
                style={{
                  position: 'relative',
                  border: '1px solid var(--fill)',
                  borderRadius: 20,
                  background: 'var(--fill)',
                  color: 'var(--on-fill)',
                  padding: 24,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 32,
                  boxShadow: '0 30px 70px -30px var(--glow)',
                }}
              >
                <div style={{ width: 56, height: 56, borderRadius: '50%', background: 'var(--on-fill)', color: 'var(--fill)', display: 'grid', placeItems: 'center' }}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M6 11h4M8 9v4M15 12h.01M18 10h.01M17.3 5H6.7a4 4 0 0 0-4 3.6L2 15a3 3 0 0 0 5.2 2.1L9 15h6l1.8 2.1A3 3 0 0 0 22 15l-.7-6.4A4 4 0 0 0 17.3 5Z" />
                  </svg>
                </div>
                <div data-theme="dark" data-accent="champagne" style={{ height: 150, borderRadius: 14, background: '#0B1426', color: '#F4F1EA', padding: 16, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                    <div style={{ width: 42, height: 42, borderRadius: 12, border: '1px dashed rgba(244,241,234,.14)' }} />
                    <div>
                      <div style={{ fontSize: 14 }}>{t('landingPage.waysToEarn.gameTitle')}</div>
                      <div style={{ fontSize: 11.5, color: '#8A93A8', marginTop: 2 }}>{t('landingPage.waysToEarn.gameMeta')}</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 40 }}>
                    {LEVEL_BARS.map((h, i) => (
                      <div key={i} style={{ flex: 1, height: `${h}%`, borderRadius: 2, background: i < 14 ? '#C9A86A' : 'rgba(244,241,234,.14)' }} />
                    ))}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: '#8A93A8' }}>
                    <span>{t('landingPage.waysToEarn.gameProgress')}</span>
                    <span style={{ fontFamily: "'JetBrains Mono', monospace", color: '#C9A86A' }}>+$4.20</span>
                  </div>
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 22, fontWeight: 500, letterSpacing: '-.02em' }}>{t('landingPage.waysToEarn.appsTitle')}</h3>
                  <p style={{ margin: '8px 0 0', fontSize: 14.5, lineHeight: 1.6, color: 'var(--on-fill-mu)', textWrap: 'pretty' }}>
                    {t('landingPage.waysToEarn.appsBody')}
                  </p>
                </div>
              </article>

              {/* Card 3: Featured offers */}
              <article
                data-reveal=""
                style={{
                  position: 'relative',
                  border: '1px solid var(--accent)',
                  borderRadius: 20,
                  background: 'radial-gradient(90% 60% at 100% 0%, var(--accent-soft), transparent 70%), var(--card)',
                  padding: 24,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 32,
                  boxShadow: '0 30px 70px -40px var(--glow)',
                }}
              >
                <div style={{ width: 56, height: 56, borderRadius: '50%', background: 'var(--accent-soft)', border: '1.5px solid var(--accent)', color: 'var(--accent-ink)', display: 'grid', placeItems: 'center' }}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 2 15 8.5l7 .8-5.2 4.8 1.4 7L12 17.6 5.8 21.1l1.4-7L2 9.3l7-.8Z" />
                  </svg>
                </div>
                <div className="tmh-offer">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                    <div>
                      <span style={{ height: 22, padding: '0 9px', borderRadius: 100, background: 'var(--accent)', color: '#0A1224', fontSize: 11, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M12 2 15 8.5l7 .8-5.2 4.8 1.4 7L12 17.6 5.8 21.1l1.4-7L2 9.3l7-.8Z" />
                        </svg>
                        {t('landingPage.waysToEarn.topReward')}
                      </span>
                      <div style={{ fontSize: 14, marginTop: 10 }}>{t('landingPage.waysToEarn.offerTitle')}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>{t('landingPage.waysToEarn.offerMeta')}</div>
                    </div>
                    <div style={{ textAlign: 'end' }}>
                      <div style={{ fontSize: 11, color: 'var(--muted)' }}>{t('landingPage.waysToEarn.youEarn')}</div>
                      <div style={{ fontSize: 34, fontWeight: 300, letterSpacing: '-.04em', lineHeight: 1.05, color: 'var(--accent-ink)' }}>$75.00</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <span className="tmh-chip ok">
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                        <path d="m5 12 5 5 9-10" />
                      </svg>
                      {t('landingPage.waysToEarn.chipSignUp')}
                    </span>
                    <span className="tmh-chip ok">
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                        <path d="m5 12 5 5 9-10" />
                      </svg>
                      {t('landingPage.waysToEarn.chipVerify')}
                    </span>
                    <span className="tmh-chip">{t('landingPage.waysToEarn.chipCredited')}</span>
                  </div>
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 22, fontWeight: 400, letterSpacing: '-.02em' }}>{t('landingPage.waysToEarn.featuredTitle')}</h3>
                  <p style={{ margin: '8px 0 0', fontSize: 14.5, lineHeight: 1.6, color: 'var(--muted)', textWrap: 'pretty' }}>
                    {t('landingPage.waysToEarn.featuredBody')}
                  </p>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* WHERE THE MONEY COMES FROM */}
        <section style={{ position: 'relative', borderTop: '1px solid var(--line-2)' }}>
          <div
            style={{
              maxWidth: 1280,
              margin: '0 auto',
              padding: 'clamp(80px, 10vw, 136px) clamp(20px, 4vw, 48px)',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))',
              gap: 'clamp(40px, 6vw, 96px)',
              alignItems: 'center',
            }}
          >
            <div>
              <div style={{ font: "400 12px 'JetBrains Mono', monospace", color: 'var(--muted)', letterSpacing: '.08em', textTransform: 'uppercase' }}>
                {t('landingPage.moneySource.eyebrow')}
              </div>
              <h2 data-reveal="" style={{ margin: '20px 0 0', fontSize: 'clamp(36px, 4.6vw, 60px)', lineHeight: 1.02, letterSpacing: '-.04em', fontWeight: 300, textWrap: 'balance' }}>
                {t('landingPage.moneySource.titleLead')}
                <span className="tm-hl">{t('landingPage.moneySource.titleHighlight')}</span>
                <span style={{ color: 'var(--muted)' }}>{t('landingPage.moneySource.titleRest')}</span>
              </h2>
              <p style={{ margin: '28px 0 0', fontSize: 16, lineHeight: 1.7, color: 'var(--muted)', maxWidth: '32em', textWrap: 'pretty' }}>
                {t('landingPage.moneySource.p1')}
              </p>
              <p style={{ margin: '14px 0 0', fontSize: 16, lineHeight: 1.7, color: 'var(--ink)', maxWidth: '32em' }}>
                {t('landingPage.moneySource.p2')}
              </p>
            </div>

            <div
              data-reveal=""
              aria-hidden="true"
              style={{
                position: 'relative',
                maxWidth: 480,
                width: '100%',
                justifySelf: 'end',
                border: '1px solid var(--line)',
                borderRadius: 20,
                background: 'var(--card)',
                padding: '28px 28px 24px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', font: "400 11.5px 'JetBrains Mono', monospace", letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--muted)' }}>
                <span>{t('landingPage.moneySource.cardTitle')}</span>
                <span>{t('landingPage.moneySource.cardBadge')}</span>
              </div>
              <div style={{ margin: '18px 0', borderTop: '1px dashed var(--line)' }} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                {flowData.map((f) => (
                  <div key={f.n} style={{ display: 'grid', gridTemplateColumns: '32px minmax(0, 1fr)', gap: 14, alignItems: 'start' }}>
                    <span style={{ width: 32, height: 32, borderRadius: 9, border: `1px solid ${f.bd}`, color: f.fg, display: 'grid', placeItems: 'center', font: "500 11px 'JetBrains Mono', monospace" }}>
                      {f.n}
                    </span>
                    <div>
                      <div style={{ fontSize: 16 }}>{f.title}</div>
                      <div style={{ fontSize: 13.5, lineHeight: 1.5, color: 'var(--muted)', marginTop: 3 }}>{f.body}</div>
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ margin: '24px 0 18px', borderTop: '1px dashed var(--line)' }} />
              <div style={{ display: 'flex', gap: 4, height: 44 }}>
                <div style={{ flex: '0 0 22%', borderRadius: 10, border: '1px solid var(--line)', display: 'flex', alignItems: 'center', padding: '0 12px', fontSize: 12, color: 'var(--muted)' }}>
                  TaskMint
                </div>
                <div style={{ flex: 1, borderRadius: 10, background: 'var(--accent)', color: '#0A1224', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 14px', fontSize: 13, fontWeight: 500 }}>
                  {t('landingPage.moneySource.yourBalance')}
                  <span style={{ display: 'flex' }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="3" width="18" height="18" rx="5" />
                      <path d="m8 12 3 3 5-6" />
                    </svg>
                  </span>
                </div>
              </div>
              <div style={{ marginTop: 12, fontSize: 12, color: 'var(--faint)' }}>
                {t('landingPage.moneySource.disclaimer')}
              </div>
            </div>
          </div>
        </section>

        {/* PAYOUT OPTIONS */}
        <section id="payouts" style={{ borderTop: '1px solid var(--line-2)', background: 'var(--bg-2)', padding: 'clamp(64px, 8vw, 104px) 0', overflow: 'hidden' }}>
          <div
            style={{
              maxWidth: 1280,
              margin: '0 auto',
              padding: '0 clamp(20px, 4vw, 48px)',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))',
              gap: 'clamp(32px, 5vw, 72px)',
              alignItems: 'center',
            }}
          >
            <div>
              <div style={{ font: "400 12px 'JetBrains Mono', monospace", color: 'var(--muted)', letterSpacing: '.08em', textTransform: 'uppercase' }}>
                {t('landingPage.payouts.eyebrow')}
              </div>
              <h2 data-reveal="" style={{ margin: '20px 0 0', fontSize: 'clamp(32px, 3.8vw, 48px)', lineHeight: 1.05, letterSpacing: '-.04em', fontWeight: 300 }}>
                {t('landingPage.payouts.titleLead')}
                <span className="tm-hl">{t('landingPage.payouts.titleHighlight')}</span>
              </h2>
              <div style={{ marginTop: 26, display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 'clamp(44px, 5vw, 64px)', fontWeight: 300, letterSpacing: '-.04em', lineHeight: 1, color: 'var(--accent-ink)' }}>$5</span>
                <span style={{ fontSize: 17, color: 'var(--ink)' }}>{t('landingPage.payouts.minCashout')}</span>
              </div>
              <p style={{ margin: '16px 0 0', fontSize: 15.5, lineHeight: 1.65, color: 'var(--muted)', maxWidth: '28em' }}>
                {t('landingPage.payouts.body')}
              </p>
            </div>

            <PayoutOrbit />
          </div>
        </section>

        {/* MEMBER BENEFITS */}
        <section style={{ position: 'relative', borderTop: '1px solid var(--line-2)', overflow: 'hidden' }}>
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              right: '-20%',
              top: '-10%',
              width: '70vw',
              height: '70vw',
              maxWidth: 900,
              maxHeight: 900,
              background: 'radial-gradient(closest-side, var(--glow), transparent)',
              pointerEvents: 'none',
            }}
          />
          <div style={{ position: 'relative', maxWidth: 1280, margin: '0 auto', padding: 'clamp(80px, 10vw, 136px) clamp(20px, 4vw, 48px)' }}>
            <div style={{ font: "400 12px 'JetBrains Mono', monospace", color: 'var(--muted)', letterSpacing: '.08em', textTransform: 'uppercase' }}>
              {t('landingPage.benefits.eyebrow')}
            </div>
            <h2 data-reveal="" style={{ margin: '20px 0 0', fontSize: 'clamp(36px, 4.6vw, 60px)', lineHeight: 1.02, letterSpacing: '-.04em', fontWeight: 300, maxWidth: '13em', textWrap: 'balance' }}>
              {t('landingPage.benefits.titleLead')}
              <span className="tm-hl">{t('landingPage.benefits.titleHighlight')}</span>
            </h2>

            <div style={{ marginTop: 56, display: 'flex', flexWrap: 'wrap', gap: 12 }}>
              {/* VIP levels */}
              <article
                data-reveal=""
                className="tm-benefit-card"
                style={{
                  position: 'relative',
                  flex: '2 1 520px',
                  minHeight: 300,
                  border: '1px solid var(--line)',
                  borderRadius: 20,
                  background: 'var(--card)',
                  padding: 26,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 32,
                }}
              >
                <div>
                  <h3 style={{ margin: 0, fontSize: 24, fontWeight: 400, letterSpacing: '-.02em' }}>{t('landingPage.benefits.vipTitle')}</h3>
                  <p style={{ margin: '8px 0 0', fontSize: 14.5, lineHeight: 1.6, color: 'var(--muted)', maxWidth: '26em' }}>
                    {t('landingPage.benefits.vipBody')}
                  </p>
                </div>
                <div>
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 110 }}>
                    {VIP_BARS.map((h, i) => (
                      <div
                        key={i}
                        style={{
                          flex: 1,
                          height: `${h}%`,
                          borderRadius: 2,
                          background: i >= 16 && i < 24 ? 'var(--accent)' : 'var(--line)',
                          transition: 'height .4s',
                        }}
                      />
                    ))}
                  </div>
                  <div style={{ marginTop: 12, display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', font: "400 11.5px 'JetBrains Mono', monospace", color: 'var(--muted)' }}>
                    <span>{t('landingPage.benefits.bronze')}</span>
                    <span>{t('landingPage.benefits.silver')}</span>
                    <span style={{ color: 'var(--accent-ink)' }}>{t('landingPage.benefits.gold')}</span>
                    <span>{t('landingPage.benefits.platinum')}</span>
                  </div>
                </div>
              </article>

              {/* Referral */}
              <article
                data-reveal=""
                className="tm-benefit-card"
                style={{
                  position: 'relative',
                  flex: '1 1 280px',
                  minHeight: 300,
                  border: '1px solid var(--line)',
                  borderRadius: 20,
                  background: 'var(--card)',
                  padding: 26,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 32,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center' }}>
                  {AVATARS.map((a) => (
                    <div
                      key={a}
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: '50%',
                        border: '1px solid var(--line)',
                        background: 'var(--bg)',
                        marginInlineEnd: -10,
                        display: 'grid',
                        placeItems: 'center',
                        fontSize: 13,
                        color: 'var(--muted)',
                      }}
                    >
                      {a}
                    </div>
                  ))}
                  <div
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: '50%',
                      border: '1px dashed var(--accent)',
                      marginInlineStart: 22,
                      display: 'grid',
                      placeItems: 'center',
                      color: 'var(--accent-ink)',
                      fontSize: 18,
                      fontWeight: 300,
                    }}
                  >
                    +
                  </div>
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 24, fontWeight: 400, letterSpacing: '-.02em' }}>{t('landingPage.benefits.referralTitle')}</h3>
                  <p style={{ margin: '8px 0 0', fontSize: 14.5, lineHeight: 1.6, color: 'var(--muted)' }}>
                    {t('landingPage.benefits.referralBody')}
                  </p>
                </div>
              </article>

              {/* Daily bonus */}
              <article
                data-reveal=""
                className="tm-benefit-card"
                style={{
                  position: 'relative',
                  flex: '1 1 280px',
                  minHeight: 280,
                  border: '1px solid var(--line)',
                  borderRadius: 20,
                  background: 'var(--card)',
                  padding: 26,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 32,
                }}
              >
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6, paddingInlineEnd: 32 }}>
                  {streakDays.map((l, i) => (
                    <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 7 }}>
                      <div
                        style={{
                          width: '100%',
                          aspectRatio: '1',
                          borderRadius: '50%',
                          background: i < 4 ? 'var(--accent)' : 'transparent',
                          border: `1px solid ${i === 4 ? 'var(--accent)' : i < 4 ? 'transparent' : 'var(--line)'}`,
                        }}
                      />
                      <span style={{ font: "400 10.5px 'JetBrains Mono', monospace", color: 'var(--muted)' }}>{l}</span>
                    </div>
                  ))}
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 24, fontWeight: 400, letterSpacing: '-.02em' }}>{t('landingPage.benefits.dailyTitle')}</h3>
                  <p style={{ margin: '8px 0 0', fontSize: 14.5, lineHeight: 1.6, color: 'var(--muted)' }}>
                    {t('landingPage.benefits.dailyBody')}
                  </p>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* LIVE PAYOUTS / ACTIVITY FEED (real backend data only) */}
        {liveRows.length > 0 && (
          <section style={{ borderTop: '1px solid var(--line-2)', background: 'var(--bg-2)' }}>
            <div
              style={{
                maxWidth: 1280,
                margin: '0 auto',
                padding: 'clamp(80px, 10vw, 136px) clamp(20px, 4vw, 48px)',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))',
                gap: 'clamp(32px, 5vw, 80px)',
                alignItems: 'start',
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, font: "400 12px 'JetBrains Mono', monospace", color: 'var(--muted)', letterSpacing: '.08em', textTransform: 'uppercase' }}>
                  <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--accent)', animation: 'tmPulse 2s ease-in-out infinite' }} />
                  {t('landingPage.feed.eyebrow')}
                </div>
                <h2 data-reveal="" style={{ margin: '20px 0 0', fontSize: 'clamp(36px, 4.6vw, 60px)', lineHeight: 1.02, letterSpacing: '-.04em', fontWeight: 300, textWrap: 'balance' }}>
                  {t('landingPage.feed.titleLead')}
                  <span className="tm-hl">{hasWithdrawalsOnly ? t('landingPage.feed.titlePayouts') : t('landingPage.feed.titleActivity')}</span>
                </h2>
                <p style={{ margin: '22px 0 0', fontSize: 15.5, lineHeight: 1.65, color: 'var(--muted)', maxWidth: '26em' }}>
                  {hasWithdrawalsOnly
                    ? t('landingPage.feed.subPayouts')
                    : t('landingPage.feed.subActivity')}
                </p>
              </div>

              <div style={{ border: '1px solid var(--line)', borderRadius: 20, background: 'var(--card)', overflow: 'hidden' }}>
                {liveRows.map((p, k) => (
                  <div
                    key={p.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '36px minmax(0, 1fr) auto',
                      gap: 14,
                      alignItems: 'center',
                      padding: '16px 20px',
                      borderBottom: k < liveRows.length - 1 ? '1px solid var(--line-2)' : '0',
                      background: p.id === freshId ? 'var(--accent-soft)' : 'transparent',
                      transition: 'background 1.4s ease-out',
                    }}
                  >
                    <div style={{ width: 36, height: 36, borderRadius: '50%', border: '1px solid var(--line)', display: 'grid', placeItems: 'center', fontSize: 13, color: 'var(--muted)', position: 'relative', overflow: 'hidden' }}>
                      {p.i}
                      {p.avatar && (
                        <img
                          src={p.avatar}
                          alt=""
                          loading="lazy"
                          onLoad={(e) => { e.currentTarget.parentElement.style.color = 'transparent'; }}
                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      )}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 15 }}>{p.name}</div>
                      <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 2 }}>
                        {p.method} · {p.ago}
                      </div>
                    </div>
                    <div style={{ font: "500 14px 'JetBrains Mono', monospace" }}>{p.amt}</div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* FAQ */}
        <section id="faq" style={{ borderTop: '1px solid var(--line-2)' }}>
          <div
            style={{
              maxWidth: 1280,
              margin: '0 auto',
              padding: 'clamp(80px, 10vw, 136px) clamp(20px, 4vw, 48px)',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))',
              gap: 'clamp(32px, 5vw, 80px)',
              alignItems: 'start',
            }}
          >
            <div>
              <div style={{ font: "400 12px 'JetBrains Mono', monospace", color: 'var(--muted)', letterSpacing: '.08em', textTransform: 'uppercase' }}>
                {t('landingPage.faq.eyebrow')}
              </div>
              <h2 data-reveal="" style={{ margin: '20px 0 0', fontSize: 'clamp(36px, 4.6vw, 60px)', lineHeight: 1.02, letterSpacing: '-.04em', fontWeight: 300 }}>
                {t('landingPage.faq.title')}
              </h2>
              <p style={{ margin: '22px 0 0', fontSize: 15.5, lineHeight: 1.6, color: 'var(--muted)' }}>
                {t('landingPage.faq.subPrefix')}
                <Link to="/faq" style={{ color: 'var(--ink)', textDecoration: 'underline', textUnderlineOffset: 3 }}>
                  {t('landingPage.faq.subLink')}
                </Link>
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {defaultFaqs.map((f, i) => {
                const isOpen = openFaq === i;
                return (
                  <div
                    key={`${f.q}-${i}`}
                    style={{
                      border: `1px solid ${isOpen ? 'var(--muted)' : 'var(--line)'}`,
                      borderRadius: 16,
                      background: 'var(--card)',
                      transition: 'border-color .2s',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? -1 : i)}
                      aria-expanded={isOpen}
                      style={{
                        width: '100%',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 20,
                        padding: '20px 20px 20px 22px',
                        background: 'none',
                        border: 0,
                        color: 'var(--ink)',
                        font: "400 16.5px/1.4 'Manrope', sans-serif",
                        textAlign: 'start',
                        cursor: 'pointer',
                      }}
                    >
                      <span>{f.q}</span>
                      <span
                        style={{
                          flex: 'none',
                          width: 26,
                          height: 26,
                          borderRadius: '50%',
                          border: '1px solid var(--line)',
                          display: 'grid',
                          placeItems: 'center',
                          transition: 'transform .25s',
                          transform: isOpen ? 'rotate(45deg)' : 'none',
                        }}
                      >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                          <path d="M12 5v14M5 12h14" />
                        </svg>
                      </span>
                    </button>
                    {isOpen && (
                      <p style={{ margin: 0, padding: '0 60px 22px 22px', fontSize: 15, lineHeight: 1.7, color: 'var(--muted)', animation: 'tmIn .25s ease-out both' }}>
                        {f.a}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* BOTTOM CTA */}
        <section style={{ position: 'relative', borderTop: '1px solid var(--line-2)', overflow: 'hidden' }}>
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: '50%',
              top: '-30%',
              width: '80vw',
              height: '80vw',
              maxWidth: 1000,
              maxHeight: 1000,
              transform: 'translateX(-50%)',
              background: 'radial-gradient(closest-side, var(--glow), transparent)',
              pointerEvents: 'none',
            }}
          />
          <div
            style={{
              position: 'relative',
              maxWidth: 1280,
              margin: '0 auto',
              padding: 'clamp(80px, 10vw, 136px) clamp(20px, 4vw, 48px) clamp(72px, 9vw, 120px)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-end',
              gap: 40,
              flexWrap: 'wrap',
            }}
          >
            <h2 data-reveal="" style={{ margin: 0, fontSize: 'clamp(44px, 6.6vw, 96px)', lineHeight: 1.1, letterSpacing: '-.03em', fontWeight: 300, maxWidth: '10em', textWrap: 'balance' }}>
              {t('landingPage.cta.titleLead')}
              <span className="tm-hl">{t('landingPage.cta.titleHighlight')}</span>
              <span style={{ color: 'var(--muted)' }}>{t('landingPage.cta.titleRest')}</span>
            </h2>
            <button
              type="button"
              onClick={() => openAuthOrDashboard('register')}
              className="tm-bottom-cta"
              style={{
                minHeight: 56,
                padding: '8px 8px 8px 26px',
                display: 'flex',
                alignItems: 'center',
                gap: 16,
                border: 0,
                borderRadius: 100,
                background: 'var(--fill)',
                color: 'var(--on-fill)',
                fontSize: 16,
                fontWeight: 600,
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              {currentUser ? t('landingPage.cta.btnAuth') : t('landingPage.cta.btnGuest')}
              <span style={{ width: 40, height: 40, borderRadius: '50%', background: '#0A1224', color: 'var(--fill)', display: 'grid', placeItems: 'center' }}>
                <ArrowRightIcon size={16} />
              </span>
            </button>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer style={{ borderTop: '1px solid var(--line-2)', color: 'var(--muted)' }}>
        <div
          style={{
            maxWidth: 1280,
            margin: '0 auto',
            padding: '56px clamp(20px, 4vw, 48px) 36px',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))',
            gap: 40,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <img src={logoSrc} alt="TaskMint" width="140" height="26" style={{ display: 'block', width: 140, height: 'auto' }} />
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>{t('landingPage.footer.tagline')}</p>
          </div>

          <nav aria-label={t('landingPage.footer.quickLinks')} style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 14, alignItems: 'flex-start' }}>
            <div style={{ font: "400 11.5px 'JetBrains Mono', monospace", textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--ink)' }}>
              {t('landingPage.footer.quickLinks')}
            </div>
            <a href="#signup" onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
              {t('landingPage.footer.home')}
            </a>
            <button type="button" onClick={() => openAuthOrDashboard('register', '/dashboard/earn')} style={{ background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
              {t('landingPage.footer.earn')}
            </button>
            <button type="button" onClick={() => openAuthOrDashboard('register', '/dashboard/leaderboard')} style={{ background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
              {t('landingPage.footer.leaderboard')}
            </button>
            <button type="button" onClick={() => openAuthOrDashboard('register', '/dashboard/affiliates')} style={{ background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
              {t('landingPage.footer.affiliates')}
            </button>
            <button type="button" onClick={() => openAuthOrDashboard('register', '/dashboard/wallet')} style={{ background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
              {t('landingPage.footer.withdraw')}
            </button>
            <button type="button" onClick={() => openAuthOrDashboard('register', '/dashboard/daily-bonus')} style={{ background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
              {t('landingPage.footer.dailyBonus')}
            </button>
          </nav>

          <nav aria-label={t('landingPage.footer.resources')} style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 14 }}>
            <div style={{ font: "400 11.5px 'JetBrains Mono', monospace", textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--ink)' }}>
              {t('landingPage.footer.resources')}
            </div>
            <a href="#ways-to-earn">{t('landingPage.footer.features')}</a>
            <Link to="/faq">{t('landingPage.footer.faq')}</Link>
            <a href={`mailto:${CONTACT_EMAIL}`}>{t('landingPage.footer.support')}</a>
            <a href={`mailto:${CONTACT_EMAIL}`} style={{ color: 'var(--ink)' }}>
              {CONTACT_EMAIL}
            </a>
          </nav>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 14 }}>
            <div style={{ font: "400 11.5px 'JetBrains Mono', monospace", textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--ink)' }}>
              {t('landingPage.footer.lbHeading')}
            </div>
            <div style={{ fontSize: 20, lineHeight: 1.25, letterSpacing: '-.02em', color: 'var(--ink)' }}>
              {t('landingPage.footer.lbTitleLead')}
              <span className="tm-hl">{t('landingPage.footer.lbTitleHighlight')}</span>
            </div>
            <p style={{ margin: 0, lineHeight: 1.6 }}>{t('landingPage.footer.lbDesc')}</p>
            <button
              type="button"
              onClick={() => openAuthOrDashboard('register', '/dashboard/leaderboard')}
              className="tm-footer-cta"
              style={{
                alignSelf: 'flex-start',
                marginTop: 4,
                padding: '9px 16px',
                borderRadius: 100,
                border: '1px solid var(--line)',
                background: 'transparent',
                color: 'var(--ink)',
                font: 'inherit',
                cursor: 'pointer',
              }}
            >
              {t('landingPage.footer.lbBtn')}
            </button>
          </div>
        </div>

        <div
          className="tm-legal"
          style={{
            maxWidth: 1280,
            margin: '0 auto',
            padding: '20px clamp(20px, 4vw, 48px) 32px',
            borderTop: '1px solid var(--line-2)',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '8px 0',
            fontSize: 12.5,
          }}
        >
          <span>{t('landingPage.footer.copyright', { year: new Date().getFullYear() })}</span>
          <Link to="/terms-of-use">{t('landingPage.footer.terms')}</Link>
          <Link to="/privacy-policy">{t('landingPage.footer.privacy')}</Link>
          <Link to="/cookie-policy">{t('landingPage.footer.cookies')}</Link>
          <button
            type="button"
            onClick={openCookieSettings}
            style={{ background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }}
          >
            {t('landingPage.footer.cookieSettings')}
          </button>
          <Link to="/affiliate-policy">{t('landingPage.footer.affiliatePolicy')}</Link>
          <Link to="/impressum">{t('landingPage.footer.legalNotice')}</Link>
        </div>
      </footer>

      <AuthModal
        isOpen={authModal.isOpen}
        onClose={() => setAuthModal((prev) => ({ ...prev, isOpen: false }))}
        initialTab={authModal.tab}
      />
    </div>
  );
};

export default Landing;
