import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import DashboardLayout from '../components/layout/DashboardLayout';
import { useAuth } from '../contexts/AuthContext';
import {
  CASH_ICON, SPIN_MS, WIN_AT, buildStrip, burstHtml, coinsToUsd, createSpinSound, isShiny, spinTier,
} from '../utils/spinReel';
import './CashSpin.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const SOUND_KEY = 'tm-spin-sound';
const REFRESH_MS = 15000;
const COUNT_UP_MS = 900;
const GIFT_PATH = 'M20 12v9H4v-9M2 7h20v5H2zM12 21V7M12 7H7.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 1 0 0-5C13 2 12 7 12 7z';

const reducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

export default function CashSpin() {
  const { t, i18n } = useTranslation();
  const { currentUser, mongoUser, setMongoUser } = useAuth();
  const language = i18n.resolvedLanguage || i18n.language || 'en';

  const [status, setStatus] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [phase, setPhase] = useState('idle'); // idle | spinning | done
  const [collected, setCollected] = useState(true); // false from the result until "Collect"
  const [prize, setPrize] = useState(null);
  const [error, setError] = useState('');
  const [soundOn, setSoundOn] = useState(() => localStorage.getItem(SOUND_KEY) !== 'off');

  const boxRef = useRef(null);
  const reelRef = useRef(null);
  const stripRef = useRef(null);
  const markerRef = useRef(null);
  const position = useRef(0);
  const frame = useRef(0);
  const timer = useRef(0);
  const sound = useRef(null);
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;
  const wonRef = useRef(null);
  const openRef = useRef(null);
  const busy = useRef(false); // no background refresh while a spin runs
  busy.current = phase === 'spinning' || !collected;

  const money = useCallback(
    (coins) => new Intl.NumberFormat(language, { style: 'currency', currency: 'USD' }).format(coinsToUsd(coins)),
    [language],
  );
  const tierName = useCallback((tier) => t(`spin.${tier}`), [t]);

  const loadStatus = useCallback(async () => {
    if (!currentUser) return;
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(`${API}/spin/status`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);
      setStatus(data);
      setLoadError(false);
    } catch (err) {
      console.error('[Cash Spin] status failed:', err);
      setLoadError(true);
    }
  }, [currentUser]);

  // Fresh numbers when the page opens, when the balance changes, when the tab
  // comes back and every few seconds (held earnings change no balance).
  const balance = mongoUser?.walletBalance;
  useEffect(() => { if (!busy.current) loadStatus(); }, [loadStatus, balance]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden && !busy.current) loadStatus(); };
    const interval = setInterval(refresh, REFRESH_MS);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [loadStatus]);

  useEffect(() => () => {
    cancelAnimationFrame(frame.current);
    clearTimeout(timer.current);
    sound.current?.close();
  }, []);

  // ---------- reel ----------
  const cardWidth = () => stripRef.current?.firstElementChild?.offsetWidth || 128;
  const pitch = () => cardWidth() + (parseFloat(getComputedStyle(stripRef.current).columnGap) || 10);
  const setX = (x) => {
    position.current = x;
    if (stripRef.current) stripRef.current.style.transform = `translate3d(${x.toFixed(2)}px,0,0)`;
  };
  const xFor = (index, offset = 0) => reelRef.current.clientWidth / 2 - (index * pitch() + cardWidth() / 2) - offset;

  // Card under the marker while the reel rests: far enough in that a wide reel
  // has no empty space on its left.
  const restIndex = () => Math.max(4, Math.ceil(reelRef.current.clientWidth / 2 / pitch()) + 1);

  const rewards = status?.rewards;

  // First view: a full row of cards.
  useLayoutEffect(() => {
    if (!rewards || !stripRef.current || phase !== 'idle') return;
    stripRef.current.innerHTML = buildStrip({ rewards, win: rewards[rewards.length - 1], money, tierName });
    setX(xFor(restIndex()));
  }, [rewards?.join(), money, tierName]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the shown card centred when the window is resized.
  useEffect(() => {
    const onResize = () => {
      if (phase !== 'spinning' && stripRef.current?.firstElementChild) setX(xFor(phase === 'done' ? WIN_AT : restIndex()));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  });

  const play = (name, ...args) => { if (soundOnRef.current) sound.current?.[name](...args); };

  const finish = (result) => {
    const tier = spinTier(result.amount);
    stripRef.current.children[WIN_AT]?.classList.add('win');
    boxRef.current?.setAttribute('data-hot', isShiny(tier) ? tier : '');
    setPhase('done');
    play('win', tier);
    timer.current = setTimeout(() => setPrize({ ...result, tier }), 550);
  };

  // Slide to the centre of the won card.
  const snap = (to, result) => {
    const from = position.current;
    let start = null;
    const step = (now) => {
      if (start === null) start = now;
      const k = Math.min(1, (now - start) / 420);
      setX(from + (to - from) * (1 - (1 - k) ** 3));
      if (k < 1) frame.current = requestAnimationFrame(step);
      else finish(result);
    };
    frame.current = requestAnimationFrame(step);
  };

  // After a result the reel rests on the won card, far from where a spin starts.
  // Put the cards that are on screen back to the start position without any visible
  // change, so the next spin needs no long rewind across 50 cards.
  const resetToStart = () => {
    const strip = stripRef.current;
    if (!strip?.firstElementChild || !reelRef.current) return;
    const rest = restIndex();
    const reach = Math.ceil(reelRef.current.clientWidth / pitch() / 2) + 2; // cards on screen to each side
    const cards = [...strip.children];
    if (rest + reach >= WIN_AT - reach) return;
    for (let d = -reach; d <= reach; d += 1) {
      const from = cards[WIN_AT + d];
      const target = cards[rest + d];
      if (!from || !target) continue;
      const copy = from.cloneNode(true);
      copy.classList.remove('win');
      target.replaceWith(copy);
    }
    cards[WIN_AT]?.classList.remove('win');
    setX(xFor(rest));
  };

  // Short pull-back to where the spin starts, so the click reacts before the server answers.
  const windUp = () => {
    if (!stripRef.current?.firstElementChild || reducedMotion()) return;
    cancelAnimationFrame(frame.current);
    const from = position.current;
    const to = xFor(restIndex() - 1);
    let start = null;
    play('tick');
    const step = (now) => {
      if (start === null) start = now;
      const k = Math.min(1, (now - start) / 300);
      setX(from + (to - from) * (1 - (1 - k) ** 3));
      if (k < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };

  const animate = (result) => {
    cancelAnimationFrame(frame.current);
    const tier = spinTier(result.amount);
    const jackpot = tier === 'jackpot';
    // Keep the cards the user already sees; only the won card (and its neighbour) change.
    const fresh = document.createElement('div');
    fresh.innerHTML = buildStrip({ rewards, win: result.amount, money, tierName });
    [WIN_AT, WIN_AT + 1].forEach((i) => {
      const next = fresh.children[i];
      const old = stripRef.current.children[i];
      if (next && old) old.replaceWith(next);
    });
    if (stripRef.current.children.length !== fresh.children.length) stripRef.current.innerHTML = fresh.innerHTML;
    const step = pitch();
    const start = xFor(restIndex() - 1);
    // Stop somewhere on the card, not always in the middle.
    const end = xFor(WIN_AT, (Math.random() * 2 - 1) * (cardWidth() / 2 - 12) * 0.85);
    const settle = xFor(WIN_AT);
    const duration = reducedMotion() ? 3800 : SPIN_MS + (jackpot ? 1800 : 0);
    const ease = (q) => 1 - (1 - q) ** (jackpot ? 5.6 : 4.2);
    setX(start);
    let startedAt = null;
    let lastIndex = null;
    // Measurement aid: one console line after a spin that had slow frames.
    let lastNow = null;
    let frames = 0;
    let slow = 0;
    let worst = 0;
    const run = (now) => {
      if (startedAt === null) startedAt = now;
      if (lastNow !== null) {
        const gap = now - lastNow;
        frames += 1;
        if (gap > 50) slow += 1;
        if (gap > worst) worst = gap;
      }
      lastNow = now;
      const k = Math.min(1, (now - startedAt) / duration);
      const x = start + (end - start) * ease(k);
      setX(x);
      const index = Math.floor((reelRef.current.clientWidth / 2 - x) / step); // card under the marker
      if (index !== lastIndex) {
        lastIndex = index;
        play('tick');
        const marker = markerRef.current;
        marker.classList.remove('tick');
        void marker.offsetWidth;
        marker.classList.add('tick');
        const under = stripRef.current.children[index];
        boxRef.current.setAttribute('data-hot', under?.classList.contains('jackpot') ? 'jackpot' : under?.classList.contains('gold') ? 'gold' : '');
      }
      if (k < 1) frame.current = requestAnimationFrame(run);
      else {
        if (slow > 0) console.info(`[spin] frames=${frames} over50ms=${slow} worst=${Math.round(worst)}ms`);
        snap(settle, result);
      }
    };
    frame.current = requestAnimationFrame(run);
  };

  const openCase = async () => {
    if (phase === 'spinning' || !status || status.spins < 1) return;
    if (!sound.current) sound.current = createSpinSound();
    sound.current.unlock();
    setError('');
    if (phase === 'done') resetToStart();
    setPhase('spinning');
    setCollected(false);
    windUp(); // move at once; the reward request runs meanwhile
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(`${API}/spin`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);
      setStatus((prev) => ({ ...prev, ...data }));
      animate(data);
    } catch (err) {
      console.error('[Cash Spin] spin failed:', err);
      cancelAnimationFrame(frame.current);
      if (stripRef.current?.firstElementChild) setX(xFor(restIndex()));
      setError(t('spin.error'));
      setPhase('idle');
      setCollected(true);
      loadStatus();
    }
  };

  const collect = () => {
    if (Number.isFinite(prize?.balance)) {
      setMongoUser((prev) => (prev ? { ...prev, walletBalance: prize.balance } : prev));
    }
    setPrize(null);
    setCollected(true);
    loadStatus();
    setTimeout(() => openRef.current?.focus(), 0);
  };

  // The amount in the popup counts up, as in the design.
  useEffect(() => {
    if (!prize) return undefined;
    let id = 0;
    let start = null;
    const step = (now) => {
      if (start === null) start = now;
      const k = Math.min(1, (now - start) / COUNT_UP_MS);
      if (wonRef.current) wonRef.current.textContent = money(prize.amount * (1 - (1 - k) ** 3));
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [prize, money]);

  // Confetti is random: build it once per win, not on every render.
  const confetti = useMemo(() => (prize ? burstHtml(prize.tier, reducedMotion()) : ''), [prize]);

  useEffect(() => {
    if (!prize) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') collect(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const toggleSound = () => {
    localStorage.setItem(SOUND_KEY, soundOn ? 'off' : 'on');
    setSoundOn(!soundOn);
  };

  if (status && status.enabled === false) return <Navigate to="/dashboard" replace />;

  const spins = status?.spins ?? 0;
  const expiryDate = status?.nextExpiry
    ? new Date(status.nextExpiry).toLocaleDateString(language, { day: '2-digit', month: '2-digit', year: 'numeric' })
    : '';

  return (
    <DashboardLayout hideStartEarning fullWidth>
      <div className="tm-spin tm-spin-page">
        {/* Same frame as the VIP page: title and status card on a banner. */}
        <div className="banner">
          <div className="wrap">
            <div className="title-row">
              <h1>Cash Spin</h1>
              <p className="sub">{t('spin.sub', { amount: money(status?.coinsPerSpin || 5000) })}</p>
            </div>

            {loadError && !status && <p className="message">{t('spin.unavailable')}</p>}

            {status?.enabled && (
              <div className="summary">
                <div className="count">
                  <span className="coin" aria-hidden="true" />
                  <div>
                    <span className="count-label">{t('spin.spinsLabel')}</span>
                    <strong className={spins < 0 ? 'negative' : ''}>{spins}</strong>
                  </div>
                </div>
                <div className="info">
                  {spins < 0 && <p className="debt">{t('spin.debt')}</p>}
                  {/* Rounded up to a whole cent: 2 missing coins must not read as $0.00. */}
                  <p>{t('spin.progress', { amount: money(Math.ceil((status.coinsPerSpin - status.progressCoins) / 10) * 10) })}</p>
                  <div className="bar" aria-hidden="true"><i style={{ width: `${(status.progressCoins / status.coinsPerSpin) * 100}%` }} /></div>
                  {expiryDate && <p>{t('spin.expiring', { count: status.expiringNext, date: expiryDate })}</p>}
                  <p>{t('spin.expiryRule')}</p>
                </div>
                <div className="max">{t('spin.upTo')}<strong>{money(rewards[rewards.length - 1])}</strong></div>
              </div>
            )}
          </div>
        </div>

        {status?.enabled && (
          <div className="wrap stage">
            <section className="case" ref={boxRef} data-state={phase} aria-label="Cash Spin">
              <div className="case-top">
                <span className={`status${spins < 1 ? ' empty' : ''}`}>
                  <i />
                  {phase === 'spinning' ? t('spin.opening') : collected ? t('spin.yourSpins', { count: spins }) : t('spin.done')}
                </span>
                <button type="button" className="sound" onClick={toggleSound} aria-pressed={soundOn}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M11 5 6 9H2v6h4l5 4V5z" />
                    <path d={soundOn ? 'M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14' : 'm22 9-6 6M16 9l6 6'} />
                  </svg>
                  {t('spin.sound')}
                </button>
              </div>

              <div className={`reel${phase === 'done' ? ' done' : ''}`} ref={reelRef}>
                <div className="strip" ref={stripRef} />
                <div className="marker" ref={markerRef}><b className="t" /><b className="btm" /></div>
              </div>

              <div className="actions">
                <button ref={openRef} type="button" className="open" onClick={openCase} disabled={phase === 'spinning' || !collected || spins < 1}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={GIFT_PATH} /></svg>
                  <span>{phase === 'spinning' ? t('spin.opening') : phase === 'done' ? t('spin.openAgain') : t('spin.open')}</span>
                </button>
                {error && <p className="message">{error}</p>}
              </div>
            </section>
          </div>
        )}
      </div>

      {prize && createPortal(
        <div className="tm-spin tm-spin-pop" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) collect(); }}>
          {prize.tier === 'jackpot' && <div className="flash" aria-hidden="true" />}
          <div className="prize" data-tier={prize.tier}>
            <div className="rays" />
            <div className="fx" dangerouslySetInnerHTML={{ __html: confetti }} />
            <div className="big">
              {prize.tier === 'common'
                ? <span className="ico" dangerouslySetInnerHTML={{ __html: CASH_ICON }} />
                : <span className="coin" />}
            </div>
            <span className="label">{tierName(prize.tier)}</span>
            <h3>{t('spin.youWon')}</h3>
            <div className="won" ref={wonRef}>{money(0)}</div>
            <p>
              {prize.status === 'hold'
                ? t('spin.onHold', { days: prize.holdDays })
                : t(prize.tier === 'jackpot' ? 'spin.popSubJackpot' : prize.tier === 'gold' ? 'spin.popSubGold' : 'spin.popSub')}
            </p>
            <button type="button" className="open" onClick={collect} autoFocus>
              {t('spin.collect', { amount: money(prize.amount) })}
            </button>
          </div>
        </div>,
        document.body,
      )}
    </DashboardLayout>
  );
}
