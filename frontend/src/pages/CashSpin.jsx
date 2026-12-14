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
  const spinRef = useRef(null); // the spin that is running (see beginSpin)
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

  // The reel waits here if the server has not answered yet: the won card must never be seen
  // being swapped in. With a normal answer time this is never reached.
  const HOLD_AT = 0.38;

  // Starts the spin at the click: a short pull-back, then the full run. The reward is not
  // known yet; the won card sits far off screen until the end, so it is swapped in when the
  // answer arrives (deliver). Nothing about the result is decided here.
  const beginSpin = () => {
    cancelAnimationFrame(frame.current);
    const reduced = reducedMotion();
    const step = pitch();
    const start = xFor(restIndex() - 1);
    // Stop somewhere on the card, not always in the middle.
    const end = xFor(WIN_AT, (Math.random() * 2 - 1) * (cardWidth() / 2 - 12) * 0.85);
    const from = position.current;
    const windMs = reduced ? 0 : 300;
    const ctl = {
      result: null,
      settle: xFor(WIN_AT),
      seg: { x0: start, dist: end - start, t0: null, D: reduced ? 3800 : SPIN_MS, n: 4.2 },
    };
    spinRef.current = ctl;
    if (!reduced) play('tick');
    let began = null;
    let lastNow = null;
    let lastIndex = null;
    // Measurement aid: one console line after a spin that had slow frames.
    let frames = 0;
    let slow = 0;
    let worst = 0;
    const run = (now) => {
      if (spinRef.current !== ctl) return;
      if (began === null) began = now;
      const gap = lastNow === null ? 0 : now - lastNow;
      if (lastNow !== null) {
        frames += 1;
        if (gap > 50) slow += 1;
        if (gap > worst) worst = gap;
      }
      lastNow = now;
      if (now - began < windMs) {
        const w = (now - began) / windMs;
        setX(from + (start - from) * (1 - (1 - w) ** 3));
        frame.current = requestAnimationFrame(run);
        return;
      }
      const { seg } = ctl;
      if (seg.t0 === null) seg.t0 = now;
      if (!ctl.result && (now - seg.t0) / seg.D >= HOLD_AT) seg.t0 += gap; // wait for the answer
      const k = Math.min(1, (now - seg.t0) / seg.D);
      const x = seg.x0 + seg.dist * (1 - (1 - k) ** seg.n);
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
      if (k < 1) {
        frame.current = requestAnimationFrame(run);
      } else {
        if (slow > 0) console.info(`[spin] frames=${frames} over50ms=${slow} worst=${Math.round(worst)}ms`);
        spinRef.current = null;
        snap(ctl.settle, ctl.result);
      }
    };
    frame.current = requestAnimationFrame(run);
  };

  // The server answered: put the won card (and its neighbour) in place. A jackpot runs
  // longer and slower at the end, so the rest of the run is re-planned from where the
  // reel is now, with the same speed (no jump, no stop).
  const deliver = (result) => {
    const ctl = spinRef.current;
    if (!ctl) return;
    const fresh = document.createElement('div');
    fresh.innerHTML = buildStrip({ rewards, win: result.amount, money, tierName });
    [WIN_AT, WIN_AT + 1].forEach((i) => {
      const next = fresh.children[i];
      const old = stripRef.current.children[i];
      if (next && old) old.replaceWith(next);
    });
    if (stripRef.current.children.length !== fresh.children.length) stripRef.current.innerHTML = fresh.innerHTML;
    ctl.result = result;
    if (spinTier(result.amount) !== 'jackpot' || reducedMotion()) return;
    const { seg } = ctl;
    const longD = SPIN_MS + 1800;
    if (seg.t0 === null) {
      Object.assign(seg, { D: longD, n: 5.6 });
      return;
    }
    const now = performance.now();
    const q = Math.min(0.95, Math.max(0, (now - seg.t0) / seg.D));
    const xNow = seg.x0 + seg.dist * (1 - (1 - q) ** seg.n);
    const rest = seg.dist - (xNow - seg.x0);
    const speed = Math.abs((seg.dist * seg.n * (1 - q) ** (seg.n - 1)) / seg.D); // px per ms
    const D2 = Math.max(2000, longD - q * seg.D);
    const n2 = Math.min(9, Math.max(2.5, (speed * D2) / Math.abs(rest)));
    ctl.seg = { x0: xNow, dist: rest, t0: now, D: D2, n: n2 };
  };

  const openCase = async () => {
    if (phase === 'spinning' || !status || status.spins < 1) return;
    if (!sound.current) sound.current = createSpinSound();
    sound.current.unlock();
    setError('');
    if (phase === 'done') resetToStart();
    setPhase('spinning');
    setCollected(false);
    beginSpin(); // the reel moves at once; the reward request runs meanwhile
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(`${API}/spin`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);
      setStatus((prev) => ({ ...prev, ...data }));
      deliver(data);
    } catch (err) {
      console.error('[Cash Spin] spin failed:', err);
      spinRef.current = null;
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
