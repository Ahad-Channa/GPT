import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import DashboardLayout from '../components/layout/DashboardLayout';
import { useAuth } from '../contexts/AuthContext';
import {
  CASH_ICON, SPIN_MS, WIN_AT, buildStrip, burstHtml, coinsToUsd, createRun, createSpinSound, isShiny, moreCards, spinTier, warmUpReel, showsWin, wonCards,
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
  const [reelReady, setReelReady] = useState(false);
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
  const markerTickAnimation = useRef(null);
  const position = useRef(0);
  const frame = useRef(0);
  const timer = useRef(0);
  const sound = useRef(null);
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;
  const wonRef = useRef(null);
  const openRef = useRef(null);
  const busy = useRef(false); // no background refresh while a spin runs
  const warmUpRef = useRef(null); // ends the invisible warm-up (see warmUpReel)
  const winAt = useRef(WIN_AT); // place of the won card (further back after a late answer)
  const hasSpun = useRef(false);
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
    markerTickAnimation.current?.cancel();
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

  // The first spin after the page loads used to start with a jerk: the sound system and the
  // gold and jackpot graphics were made in the moment of the click. Make them now instead.
  const hasRewards = Boolean(rewards);
  useEffect(() => {
    if (!hasRewards) {
      setReelReady(false);
      return undefined;
    }
    let cancelled = false;
    setReelReady(false);
    const id = setTimeout(() => {
      if (busy.current) return;
      if (!sound.current) sound.current = createSpinSound();
      sound.current.prepare();
      if (reducedMotion()) {
        setReelReady(true);
        return;
      }
      try {
        warmUpRef.current = warmUpReel(
          reelRef.current,
          buildStrip({ rewards, win: rewards[rewards.length - 1], money, tierName }),
          1500,
          () => {
            warmUpRef.current = null;
            if (!cancelled) setReelReady(true);
          },
        );
      } catch (err) {
        console.warn('[Cash Spin] reel warm-up failed:', err);
        if (!cancelled) setReelReady(true);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(id);
      warmUpRef.current?.();
      warmUpRef.current = null;
    };
  }, [hasRewards]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the shown card centred when the window is resized.
  useEffect(() => {
    const onResize = () => {
      if (phase !== 'spinning' && stripRef.current?.firstElementChild) setX(xFor(phase === 'done' ? winAt.current : restIndex()));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  });

  const play = (name, ...args) => { if (soundOnRef.current) sound.current?.[name](...args); };

  const finish = (result) => {
    const tier = spinTier(result.amount);
    stripRef.current.children[winAt.current]?.classList.add('win');
    boxRef.current?.setAttribute('data-hot', isShiny(tier) ? tier : '');
    setStatus((prev) => ({ ...prev, ...result })); // the new spin count, now that the reel stands still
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

  // The card the reel stops on must show the amount the server booked, whatever happened before.
  const checkWonCard = (result) => {
    const strip = stripRef.current;
    if (showsWin(strip.children[winAt.current], result.amount)) return;
    console.error(`[spin] wrong card corrected, won=${result.amount}`);
    const look = { rewards, money, tierName };
    const missing = winAt.current + 2 - strip.children.length;
    if (missing > 0) strip.insertAdjacentHTML('beforeend', moreCards(look, missing));
    [strip.children[winAt.current].outerHTML] = wonCards({ ...look, win: result.amount });
  };

  // Starts the spin at the click, like the designer's page. The first spin runs the row that
  // is already on the page, from where it stands; after a result there is a new row. The reward is not known yet (nothing about it is decided here); the won card
  // is put in place by deliver() while it is still off screen.
  const beginSpin = () => {
    cancelAnimationFrame(frame.current);
    const keepRow = phase === 'idle' && Boolean(stripRef.current.firstElementChild);
    if (!keepRow) stripRef.current.innerHTML = buildStrip({ rewards, win: rewards[0], money, tierName });
    const step = pitch();
    const start = keepRow ? position.current : xFor(restIndex() - 1);
    // Stop somewhere on the card, not always in the middle.
    const end = xFor(WIN_AT, (Math.random() * 2 - 1) * (cardWidth() / 2 - 12) * 0.85);
    // Last point of the run where the won card is still one card outside the reel.
    const outside = (reelRef.current.clientWidth / 2 + step * 1.5) / (start - end);
    const initialIndex = Math.floor((reelRef.current.clientWidth / 2 - start) / step);
    const initialCard = stripRef.current.children[initialIndex];
    boxRef.current?.setAttribute('data-hot', initialCard?.classList.contains('jackpot') ? 'jackpot' : initialCard?.classList.contains('gold') ? 'gold' : '');
    winAt.current = WIN_AT;
    const diagnoseFirstSpin = !hasSpun.current;
    hasSpun.current = true;
    const ctl = {
      result: null,
      startedAt: performance.now(),
      answerMs: 0,
      run: createRun({
        x0: start,
        dist: end - start,
        ms: reducedMotion() ? 3800 : SPIN_MS,
        pitch: step,
        holdAt: Math.min(0.5, Math.max(0.05, 1 - Math.min(1, outside) ** (1 / 4.2))),
      }),
    };
    spinRef.current = ctl;
    setX(start);
    let last = null;
    let lastIndex = initialIndex;
    let firstFrameDelay = null;
    let firstMoveDelay = null;
    let worst = 0;
    const run = (now) => {
      if (spinRef.current !== ctl) return;
      if (firstFrameDelay === null) firstFrameDelay = now - ctl.startedAt;
      const gap = last === null ? 0 : now - last;
      worst = Math.max(worst, gap);
      const x = ctl.run.advance(gap);
      if (firstMoveDelay === null && Math.abs(x - start) > 0.5) firstMoveDelay = now - ctl.startedAt;
      // No answer yet: keep enough cards behind the place of the won card.
      if (!ctl.result && stripRef.current.children.length < WIN_AT + ctl.run.rolledCards + 8) {
        stripRef.current.insertAdjacentHTML('beforeend', moreCards({ rewards, money, tierName }, 12));
      }
      last = now;
      setX(x);
      const index = Math.floor((reelRef.current.clientWidth / 2 - x) / step); // card under the marker
      if (index !== lastIndex) {
        lastIndex = index;
        play('tick');
        const marker = markerRef.current;
        markerTickAnimation.current?.cancel();
        markerTickAnimation.current = marker.firstElementChild?.animate?.(
          [{ transform: 'translateY(0)' }, { transform: 'translateY(2px)' }, { transform: 'translateY(0)' }],
          { duration: 120, easing: 'ease-out' },
        ) || null;
        const under = stripRef.current.children[index];
        boxRef.current.setAttribute('data-hot', under?.classList.contains('jackpot') ? 'jackpot' : under?.classList.contains('gold') ? 'gold' : '');
      }
      if (!ctl.run.finished) {
        frame.current = requestAnimationFrame(run);
      } else {
        spinRef.current = null;
        // Only when something was slow: tells a late server from a busy browser.
        if (diagnoseFirstSpin || ctl.answerMs > 2000 || worst > 60) {
          const startTiming = diagnoseFirstSpin ? `first-frame=${Math.round(firstFrameDelay || 0)}ms first-move=${Math.round(firstMoveDelay || 0)}ms ` : '';
          console.info(`[spin] ${startTiming}answer=${Math.round(ctl.answerMs)}ms longest-frame=${Math.round(worst)}ms`);
        }
        checkWonCard(ctl.result);
        snap(xFor(winAt.current), ctl.result);
      }
    };
    frame.current = requestAnimationFrame(run);
  };

  // The server answered: put the won card and its neighbour in place, nothing else.
  const deliver = (result) => {
    const ctl = spinRef.current;
    if (!ctl) return;
    ctl.result = result;
    ctl.answerMs = performance.now() - ctl.startedAt;
    const back = ctl.run.answer({ longer: spinTier(result.amount) === 'jackpot' && !reducedMotion() ? 1800 : 0 });
    winAt.current = WIN_AT + back;
    wonCards({ rewards, win: result.amount, money, tierName }).forEach((html, i) => {
      stripRef.current.children[winAt.current + i].outerHTML = html;
    });
  };

  const openCase = async () => {
    if (phase === 'spinning' || !status || status.spins < 1 || !reelReady) return;
    if (!sound.current) sound.current = createSpinSound();
    sound.current.unlock();
    setError('');
    setPhase('spinning');
    setCollected(false);
    beginSpin(); // the reel moves at once; the reward request runs meanwhile
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch(`${API}/spin`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);
      deliver(data); // no state change here: it would draw the whole page again while the reel runs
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
                <button ref={openRef} type="button" className="open" onClick={openCase} disabled={phase === 'spinning' || !collected || spins < 1 || !reelReady}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={GIFT_PATH} /></svg>
                  <span>{!reelReady && phase === 'idle' && spins > 0 ? t('spin.preparing') : phase === 'spinning' ? t('spin.opening') : phase === 'done' ? t('spin.openAgain') : t('spin.open')}</span>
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
