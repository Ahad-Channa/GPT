import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

const DEFAULT_FAQS = [
  { q: 'How do I earn money?', a: 'By completing offers, surveys, and tasks on the platform.' },
  { q: 'When do I get paid?', a: 'You can withdraw your earnings instantly at any time.' },
  { q: 'How can I contact you?', a: 'Through our 24/7 support ticket system.' },
  { q: 'Is it free to use?', a: 'Yes, it is 100% free to join and start earning.' },
  { q: 'Why was my reward not credited?', a: 'Sometimes tracking takes a bit longer. Contact support if you need help.' },
  { q: 'What is the minimum payout?', a: '$5 for most withdrawal methods.' },
];

const CONTACT_EMAIL = 'contact@taskmint.me';

const STEPS_DATA = [
  { n: '01', title: 'Sign Up', body: 'Create a free account with your email in under a minute.', hot: false },
  { n: '02', title: 'Complete Tasks', body: 'Choose surveys, apps, games or offers. Each one shows its reward before you start.', hot: true },
  { n: '03', title: 'Earn Rewards', body: 'Cash out from $5 to PayPal, crypto or gift cards.', hot: false },
];

const FLOW_DATA = [
  {
    n: '01',
    title: 'A partner pays for a result',
    body: 'An app, game or research firm pays when a member tries their product or finishes a survey.',
    bd: 'var(--line)',
    fg: 'var(--muted)',
  },
  {
    n: '02',
    title: 'TaskMint verifies it',
    body: 'We confirm the task was completed and keep a small share to run the platform.',
    bd: 'var(--line)',
    fg: 'var(--muted)',
  },
  {
    n: '03',
    title: 'You get most of it',
    body: 'The rest is added to your balance, ready to withdraw from $5.',
    bd: 'var(--accent)',
    fg: 'var(--accent-ink)',
  },
];

const LEVEL_BARS = [30, 45, 38, 60, 52, 70, 48, 82, 64, 90, 58, 76, 95, 68, 84, 72, 100, 62, 88, 78];
const VIP_BARS = [18, 22, 20, 26, 30, 28, 34, 32, 38, 36, 42, 40, 46, 50, 48, 54, 58, 56, 62, 66, 64, 70, 74, 72, 78, 82, 80, 86, 90, 88, 94, 98];
const STREAK_DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const AVATARS = ['J', 'S', 'M'];

const METHOD_LABELS = {
  paypal: 'PayPal',
  litecoin: 'Litecoin',
  giftcard: 'Gift card',
  book: 'Book reward',
};

const TYPE_LABELS = {
  daily_bonus: 'Daily bonus',
  leaderboard_reward: 'Leaderboard prize',
  vip_reward: 'VIP reward',
  mission_reward: 'Mission reward',
  promo_code: 'Promo code',
  admin_adjustment: 'Bonus',
};

function formatRelativeTime(isoDate) {
  if (!isoDate) return 'just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  const days = Math.floor(hrs / 24);
  return `${days} d ago`;
}

function formatTransactionRow(tx) {
  const isPrivate = tx?.userId?.isPrivate;
  const rawName = isPrivate ? 'Anonymous' : (tx?.userId?.displayName || 'Member');
  const initial = (rawName.trim()[0] || 'M').toUpperCase();
  const usd = (Math.abs(Number(tx?.amount) || 0) / 1000).toFixed(2);

  let method = 'Task reward';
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
        method = METHOD_LABELS[tx.method] || tx.method;
      }
    }
  }

  return {
    id: tx?._id || `${rawName}-${tx?.createdAt || Math.random()}`,
    i: initial,
    name: rawName,
    method,
    ago: formatRelativeTime(tx?.createdAt),
    amt: `$${usd}`,
    isWithdrawal: tx?.transactionType === 'withdrawal',
  };
}

function LanguageDropdown({ up = false }) {
  const { i18n } = useTranslation();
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
        aria-label="Language"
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
              <span>{lang.label}</span>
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
  const { i18n } = useTranslation();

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

  // Fetch live payouts / earnings feed + socket + 30s poll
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
    const pollId = setInterval(fetchFeed, 30000);

    let socket;
    try {
      socket = io(SOCKET_URL, { transports: ['websocket', 'polling'] });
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
      // Polling handles updates if socket unavailable
    }

    return () => {
      active = false;
      clearInterval(pollId);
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

  const trustStats = useMemo(
    () => [
      {
        id: 'registered-users',
        k: 'Registered members',
        big: stats.totalUsers === null ? '—' : stats.totalUsers.toLocaleString('en-US'),
        small: 'members on TaskMint',
      },
      {
        id: 'total-paid-out',
        k: 'Paid out to members',
        big:
          stats.totalPaidOut === null
            ? '—'
            : `$${stats.totalPaidOut.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        small: 'total paid out so far',
      },
      {
        id: 'minimum-payout',
        k: 'Minimum payout',
        big: '$5',
        small: 'for most withdrawal methods',
      },
      {
        id: 'withdrawals',
        k: 'Withdrawals',
        big: 'Instant',
        small: 'withdraw any time',
      },
    ],
    [stats]
  );

  const { liveRows, hasWithdrawalsOnly } = useMemo(() => {
    const withdrawals = rawFeed.filter((tx) => tx.transactionType === 'withdrawal');
    const source = withdrawals.length > 0 ? withdrawals : rawFeed;
    return {
      liveRows: source.slice(0, 5).map(formatTransactionRow),
      hasWithdrawalsOnly: withdrawals.length > 0,
    };
  }, [rawFeed]);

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
        Skip to content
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
          <a href="#signup" aria-label="TaskMint home" style={{ display: 'flex', alignItems: 'center' }}>
            <img src={logoSrc} alt="TaskMint" width="140" height="26" style={{ display: 'block', width: 140, height: 'auto' }} />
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
            <a href="#how-it-works">How it works</a>
            <a href="#ways-to-earn">Ways to earn</a>
            <a href="#payouts">Payouts</a>
            <a href="#faq">FAQ</a>
          </nav>

          <div className="tm-actions" style={{ marginInlineStart: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
            <LanguageDropdown />

            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label="Toggle light or dark mode"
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
                Dashboard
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
                  Log in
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
                  Start earning
                </button>
              </>
            )}
          </div>

          <button
            className="tm-burger"
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open menu"
            aria-expanded={menuOpen}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="M4 8h16M4 16h16" />
            </svg>
          </button>
        </div>
      </header>

      {/* Mobile slide-down drawer */}
      <div className="tm-sheet" data-open={menuOpen ? 'on' : 'off'} role="dialog" aria-label="Menu" aria-hidden={!menuOpen}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <img src={logoSrc} alt="TaskMint" width="140" height="26" style={{ display: 'block', width: 140, height: 'auto' }} />
          <button
            type="button"
            onClick={() => setMenuOpen(false)}
            aria-label="Close menu"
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
          <a href="#how-it-works" onClick={() => setMenuOpen(false)}>How it works</a>
          <a href="#ways-to-earn" onClick={() => setMenuOpen(false)}>Ways to earn</a>
          <a href="#payouts" onClick={() => setMenuOpen(false)}>Payouts</a>
          <a href="#faq" onClick={() => setMenuOpen(false)}>FAQ</a>
          {!currentUser && (
            <button type="button" onClick={() => openAuthOrDashboard('login')}>
              Log in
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
            {currentUser ? 'Dashboard' : 'Start earning'}
          </button>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
            <LanguageDropdown up />
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label="Toggle light or dark mode"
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
              Light / Dark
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
                Your time has <span className="tm-hl">value.</span>{' '}
                <span style={{ color: 'var(--muted)' }}>Get rewarded for it.</span>
              </h1>
              <p style={{ margin: '28px 0 0', fontSize: 'clamp(16px, 1.4vw, 18px)', lineHeight: 1.6, color: 'var(--muted)', maxWidth: '31em', textWrap: 'pretty' }}>
                Complete offers, surveys and tasks to earn real money. Cash out from $5 to PayPal, crypto or gift cards.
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
                  {currentUser ? 'Go to dashboard' : 'Start earning'}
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
                    Log in
                  </button>
                )}
              </div>

              <p style={{ margin: '16px 0 0', fontSize: 13.5, color: 'var(--muted)' }}>
                Free to join. No credit card.
              </p>
            </div>

            <HeroPhone onStageStateChange={setHeroStage} />
          </div>

          {/* TRUST STATS RULER */}
          <div aria-label="Why members trust TaskMint" style={{ position: 'relative', maxWidth: 1280, margin: '0 auto', padding: 'clamp(40px, 5vw, 64px) clamp(20px, 4vw, 48px) clamp(72px, 9vw, 112px)' }}>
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
                {trustStats.map((t) => (
                  <div
                    key={t.id}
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
                      {t.k}
                    </div>
                    <div
                      data-stat={t.id}
                      style={{
                        fontSize: 'clamp(28px, 2.6vw, 36px)',
                        fontWeight: 300,
                        letterSpacing: '-.04em',
                        lineHeight: 1,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {t.big}
                    </div>
                    <div style={{ fontSize: 13.5, lineHeight: 1.5, color: 'var(--muted)' }}>{t.small}</div>
                  </div>
                ))}
              </div>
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
                How it works
              </div>
              <h2 data-reveal="" style={{ margin: '20px 0 0', fontSize: 'clamp(36px, 4.6vw, 60px)', lineHeight: 1.02, letterSpacing: '-.04em', fontWeight: 300, textWrap: 'balance' }}>
                Three steps to your <span className="tm-hl">first payout.</span>
              </h2>
              <p style={{ margin: '22px 0 0', fontSize: 15.5, lineHeight: 1.6, color: 'var(--muted)', maxWidth: '24em' }}>
                No credit card, no deposit, no hidden steps.
              </p>
            </div>

            <ol style={{ listStyle: 'none', margin: 0, padding: '24px 0 0', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '12px 0', alignItems: 'center' }}>
              {STEPS_DATA.map((s) => (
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
                        Start now <ArrowRightIcon size={15} />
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
                  Ways to earn
                </div>
                <h2 data-reveal="" style={{ margin: '20px 0 0', fontSize: 'clamp(36px, 4.6vw, 60px)', lineHeight: 1.02, letterSpacing: '-.04em', fontWeight: 300, maxWidth: '12em', textWrap: 'balance' }}>
                  Pick what <span className="tm-hl">fits your day.</span>
                </h2>
              </div>
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6, color: 'var(--muted)', maxWidth: '22em' }}>
                Every task shows its reward before you start. No guessing.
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
                  <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>Question 3 of 12</div>
                  <div style={{ fontSize: 14 }}>How often do you shop online?</div>
                  <div style={{ height: 28, borderRadius: 100, border: '1px solid var(--line-2)', padding: '0 12px', display: 'flex', alignItems: 'center', fontSize: 12, color: 'var(--muted)' }}>
                    Every week
                  </div>
                  <div style={{ height: 28, borderRadius: 100, border: '1px solid var(--accent)', padding: '0 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
                    A few times a month
                    <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--accent)' }} />
                  </div>
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 22, fontWeight: 400, letterSpacing: '-.02em' }}>Surveys</h3>
                  <p style={{ margin: '8px 0 0', fontSize: 14.5, lineHeight: 1.6, color: 'var(--muted)', textWrap: 'pretty' }}>
                    Share your opinion with research companies. Short questionnaires you can finish on your phone.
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
                      <div style={{ fontSize: 14 }}>Reach level 20</div>
                      <div style={{ fontSize: 11.5, color: '#8A93A8', marginTop: 2 }}>Puzzle game · 3 goals</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 40 }}>
                    {LEVEL_BARS.map((h, i) => (
                      <div key={i} style={{ flex: 1, height: `${h}%`, borderRadius: 2, background: i < 14 ? '#C9A86A' : 'rgba(244,241,234,.14)' }} />
                    ))}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: '#8A93A8' }}>
                    <span>Level 14 / 20</span>
                    <span style={{ fontFamily: "'JetBrains Mono', monospace", color: '#C9A86A' }}>+$4.20</span>
                  </div>
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 22, fontWeight: 500, letterSpacing: '-.02em' }}>Apps &amp; games</h3>
                  <p style={{ margin: '8px 0 0', fontSize: 14.5, lineHeight: 1.6, color: 'var(--on-fill-mu)', textWrap: 'pretty' }}>
                    Install a new app or game, reach the listed goals and get paid for each milestone you complete.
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
                        Top reward
                      </span>
                      <div style={{ fontSize: 14, marginTop: 10 }}>Open a free account</div>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>Partner offer · about 10 min</div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: 11, color: 'var(--muted)' }}>You earn</div>
                      <div style={{ fontSize: 34, fontWeight: 300, letterSpacing: '-.04em', lineHeight: 1.05, color: 'var(--accent-ink)' }}>$75.00</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <span className="tmh-chip ok">
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                        <path d="m5 12 5 5 9-10" />
                      </svg>
                      Sign up
                    </span>
                    <span className="tmh-chip ok">
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                        <path d="m5 12 5 5 9-10" />
                      </svg>
                      Verify
                    </span>
                    <span className="tmh-chip">Reward credited</span>
                  </div>
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 22, fontWeight: 400, letterSpacing: '-.02em' }}>Featured offers</h3>
                  <p style={{ margin: '8px 0 0', fontSize: 14.5, lineHeight: 1.6, color: 'var(--muted)', textWrap: 'pretty' }}>
                    The highest rewards on TaskMint. Partner offers such as free trials and sign-ups can pay $50 or more, hand-picked and clearly explained.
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
                Where the money comes from
              </div>
              <h2 data-reveal="" style={{ margin: '20px 0 0', fontSize: 'clamp(36px, 4.6vw, 60px)', lineHeight: 1.02, letterSpacing: '-.04em', fontWeight: 300, textWrap: 'balance' }}>
                Companies pay to reach <span className="tm-hl">new users.</span>{' '}
                <span style={{ color: 'var(--muted)' }}>We pass most of it to you.</span>
              </h2>
              <p style={{ margin: '28px 0 0', fontSize: 16, lineHeight: 1.7, color: 'var(--muted)', maxWidth: '32em', textWrap: 'pretty' }}>
                Apps, games and research firms spend money on advertising to find new users and opinions. Instead of paying for ads, they pay TaskMint when a member tries their product or completes a survey. We keep a small share to run the platform, and the rest goes to your balance.
              </p>
              <p style={{ margin: '14px 0 0', fontSize: 16, lineHeight: 1.7, color: 'var(--ink)', maxWidth: '32em' }}>
                TaskMint is free to join and will never ask you to pay.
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
                <span>Reward breakdown</span>
                <span>Example</span>
              </div>
              <div style={{ margin: '18px 0', borderTop: '1px dashed var(--line)' }} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                {FLOW_DATA.map((f) => (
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
                  Your balance
                  <span style={{ display: 'flex' }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="3" width="18" height="18" rx="5" />
                      <path d="m8 12 3 3 5-6" />
                    </svg>
                  </span>
                </div>
              </div>
              <div style={{ marginTop: 12, fontSize: 12, color: 'var(--faint)' }}>
                Illustration only. The exact share depends on the task.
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
                Payout options
              </div>
              <h2 data-reveal="" style={{ margin: '20px 0 0', fontSize: 'clamp(32px, 3.8vw, 48px)', lineHeight: 1.05, letterSpacing: '-.04em', fontWeight: 300 }}>
                Paid out fast, <span className="tm-hl">in the way you choose.</span>
              </h2>
              <div style={{ marginTop: 26, display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 'clamp(44px, 5vw, 64px)', fontWeight: 300, letterSpacing: '-.04em', lineHeight: 1, color: 'var(--accent-ink)' }}>$5</span>
                <span style={{ fontSize: 17, color: 'var(--ink)' }}>minimum cash out</span>
              </div>
              <p style={{ margin: '16px 0 0', fontSize: 15.5, lineHeight: 1.65, color: 'var(--muted)', maxWidth: '28em' }}>
                Choose PayPal, crypto or a gift card. Some payout methods may have a small fee, which is always shown before you confirm.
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
              Member benefits
            </div>
            <h2 data-reveal="" style={{ margin: '20px 0 0', fontSize: 'clamp(36px, 4.6vw, 60px)', lineHeight: 1.02, letterSpacing: '-.04em', fontWeight: 300, maxWidth: '13em', textWrap: 'balance' }}>
              The more you use TaskMint, the more it <span className="tm-hl">gives back.</span>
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
                  <h3 style={{ margin: 0, fontSize: 24, fontWeight: 400, letterSpacing: '-.02em' }}>VIP levels</h3>
                  <p style={{ margin: '8px 0 0', fontSize: 14.5, lineHeight: 1.6, color: 'var(--muted)', maxWidth: '26em' }}>
                    Earn XP with every completed task. Higher levels unlock bonus rewards on your earnings.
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
                    <span>Bronze</span>
                    <span>Silver</span>
                    <span style={{ color: 'var(--accent-ink)' }}>Gold</span>
                    <span>Platinum</span>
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
                        marginRight: -10,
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
                      marginLeft: 22,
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
                  <h3 style={{ margin: 0, fontSize: 24, fontWeight: 400, letterSpacing: '-.02em' }}>Referral</h3>
                  <p style={{ margin: '8px 0 0', fontSize: 14.5, lineHeight: 1.6, color: 'var(--muted)' }}>
                    Invite friends with your link and earn a share of what they make.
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
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6, paddingRight: 32 }}>
                  {STREAK_DAYS.map((l, i) => (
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
                  <h3 style={{ margin: 0, fontSize: 24, fontWeight: 400, letterSpacing: '-.02em' }}>Daily bonus</h3>
                  <p style={{ margin: '8px 0 0', fontSize: 14.5, lineHeight: 1.6, color: 'var(--muted)' }}>
                    Log in each day and complete a task to claim a daily reward.
                  </p>
                </div>
              </article>

              {/* Leaderboard & prizes */}
              <article
                data-reveal=""
                className="tm-benefit-card"
                style={{
                  position: 'relative',
                  flex: '2 1 520px',
                  minHeight: 280,
                  border: '1px solid var(--line)',
                  borderRadius: 20,
                  background: 'var(--card)',
                  padding: 26,
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 32,
                  alignItems: 'flex-end',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ flex: '1 1 240px' }}>
                  <h3 style={{ margin: 0, fontSize: 24, fontWeight: 400, letterSpacing: '-.02em' }}>Leaderboard &amp; prizes</h3>
                  <p style={{ margin: '8px 0 0', fontSize: 14.5, lineHeight: 1.6, color: 'var(--muted)', maxWidth: '22em' }}>
                    Every task you complete moves you up the ranks. Top earners win extra prizes.
                  </p>
                  <button
                    type="button"
                    onClick={() => openAuthOrDashboard('register', '/dashboard/leaderboard')}
                    className="tm-lb-cta"
                    style={{
                      marginTop: 18,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      fontSize: 14,
                      fontWeight: 600,
                      color: 'var(--accent-ink)',
                      background: 'transparent',
                      border: 0,
                      padding: 0,
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                    }}
                  >
                    {currentUser ? 'View leaderboard' : 'Join and climb the ranks'} <ArrowRightIcon size={15} />
                  </button>
                </div>

                {/* Example rows for the design (real leaderboard requires auth) */}
                <div className="tmh-lb" aria-label="Leaderboard example">
                  <div className="tmh-lb-row">
                    <span style={{ font: "500 12px 'JetBrains Mono', monospace", color: 'var(--accent-ink)' }}>01</span>
                    <span style={{ width: 30, height: 30, borderRadius: '50%', background: 'var(--accent)', color: '#0A1224', display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 600 }}>K</span>
                    <span>Kevin R.</span>
                    <b style={{ font: "500 13px 'JetBrains Mono', monospace" }}>$412.50</b>
                  </div>
                  <div className="tmh-lb-row">
                    <span style={{ font: "500 12px 'JetBrains Mono', monospace", color: 'var(--muted)' }}>02</span>
                    <span style={{ width: 30, height: 30, borderRadius: '50%', border: '1px solid var(--line)', display: 'grid', placeItems: 'center', fontSize: 12, color: 'var(--muted)' }}>E</span>
                    <span>Elif D.</span>
                    <b style={{ font: "500 13px 'JetBrains Mono', monospace" }}>$356.20</b>
                  </div>
                  <div className="tmh-lb-row">
                    <span style={{ font: "500 12px 'JetBrains Mono', monospace", color: 'var(--muted)' }}>03</span>
                    <span style={{ width: 30, height: 30, borderRadius: '50%', border: '1px solid var(--line)', display: 'grid', placeItems: 'center', fontSize: 12, color: 'var(--muted)' }}>N</span>
                    <span>Nora P.</span>
                    <b style={{ font: "500 13px 'JetBrains Mono', monospace" }}>$298.75</b>
                  </div>
                  <div style={{ padding: '8px 0 4px', fontSize: 11.5, color: 'var(--faint)' }}>Example</div>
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
                  Payout feed
                </div>
                <h2 data-reveal="" style={{ margin: '20px 0 0', fontSize: 'clamp(36px, 4.6vw, 60px)', lineHeight: 1.02, letterSpacing: '-.04em', fontWeight: 300, textWrap: 'balance' }}>
                  Recent <span className="tm-hl">{hasWithdrawalsOnly ? 'payouts.' : 'activity.'}</span>
                </h2>
                <p style={{ margin: '22px 0 0', fontSize: 15.5, lineHeight: 1.65, color: 'var(--muted)', maxWidth: '26em' }}>
                  {hasWithdrawalsOnly
                    ? 'Live member payouts processed across TaskMint in real time.'
                    : 'Live member rewards and payouts across TaskMint in real time.'}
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
                    <div style={{ width: 36, height: 36, borderRadius: '50%', border: '1px solid var(--line)', display: 'grid', placeItems: 'center', fontSize: 13, color: 'var(--muted)' }}>
                      {p.i}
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
                FAQ
              </div>
              <h2 data-reveal="" style={{ margin: '20px 0 0', fontSize: 'clamp(36px, 4.6vw, 60px)', lineHeight: 1.02, letterSpacing: '-.04em', fontWeight: 300 }}>
                Questions, answered.
              </h2>
              <p style={{ margin: '22px 0 0', fontSize: 15.5, lineHeight: 1.6, color: 'var(--muted)' }}>
                Can’t find what you need?{' '}
                <Link to="/faq" style={{ color: 'var(--ink)', textDecoration: 'underline', textUnderlineOffset: 3 }}>
                  See all questions on our FAQ page
                </Link>
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {DEFAULT_FAQS.map((f, i) => {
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
              Start earning <span className="tm-hl">in minutes.</span>{' '}
              <span style={{ color: 'var(--muted)' }}>It’s free.</span>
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
              {currentUser ? 'Go to dashboard' : 'Start earning for free'}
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
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>Complete tasks. Earn rewards.</p>
          </div>

          <nav aria-label="Quick links" style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 14, alignItems: 'flex-start' }}>
            <div style={{ font: "400 11.5px 'JetBrains Mono', monospace", textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--ink)' }}>
              Quick Links
            </div>
            <a href="#signup" onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
              Home
            </a>
            <button type="button" onClick={() => openAuthOrDashboard('register', '/dashboard/earn')} style={{ background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
              Earn
            </button>
            <button type="button" onClick={() => openAuthOrDashboard('register', '/dashboard/leaderboard')} style={{ background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
              Leaderboard
            </button>
            <button type="button" onClick={() => openAuthOrDashboard('register', '/dashboard/affiliates')} style={{ background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
              Affiliates
            </button>
            <button type="button" onClick={() => openAuthOrDashboard('register', '/dashboard/wallet')} style={{ background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
              Withdraw
            </button>
            <button type="button" onClick={() => openAuthOrDashboard('register', '/dashboard/daily-bonus')} style={{ background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
              Daily Bonus
            </button>
          </nav>

          <nav aria-label="Resources" style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 14 }}>
            <div style={{ font: "400 11.5px 'JetBrains Mono', monospace", textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--ink)' }}>
              Resources
            </div>
            <a href="#ways-to-earn">Features</a>
            <Link to="/faq">FAQ</Link>
            <a href={`mailto:${CONTACT_EMAIL}`}>Support</a>
            <a href={`mailto:${CONTACT_EMAIL}`} style={{ color: 'var(--ink)' }}>
              {CONTACT_EMAIL}
            </a>
          </nav>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 14 }}>
            <div style={{ font: "400 11.5px 'JetBrains Mono', monospace", textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--ink)' }}>
              Leaderboard
            </div>
            <div style={{ fontSize: 20, lineHeight: 1.25, letterSpacing: '-.02em', color: 'var(--ink)' }}>
              Will You Be The Next <span className="tm-hl">Top Earner?</span>
            </div>
            <p style={{ margin: 0, lineHeight: 1.6 }}>Complete tasks, climb the ranks, and win prizes.</p>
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
              View leaderboard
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
          <span>© {new Date().getFullYear()} TaskMint</span>
          <Link to="/terms-of-use">Terms of Service</Link>
          <Link to="/privacy-policy">Privacy Policy</Link>
          <Link to="/cookie-policy">Cookie Policy</Link>
          <button
            type="button"
            onClick={openCookieSettings}
            style={{ background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }}
          >
            Cookie Settings
          </button>
          <Link to="/affiliate-policy">Affiliate Policy</Link>
          <Link to="/impressum">Legal Notice</Link>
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
