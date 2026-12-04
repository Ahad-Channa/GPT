import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const formatMoney = (cents) => `$${(cents / 100).toFixed(2)}`;

const REWARD_AMOUNTS = [2500, 1240, 800];

const INITIAL_STATE = {
  bal: 5460,
  heroCoins: false,
  cash: false,
  ready: false,
  press: false,
  sweep: false,
  toastOn: false,
  pulse: false,
  rowNew: false,
  toast: null,
  rows: ['start'],
};

/**
 * Hero phone visual: single WebP phone render with a perspective-matched HTML app screen
 * running a ~10.3s earning-to-cashout loop.
 */
export default function HeroPhone({ onStageStateChange }) {
  const { t, i18n } = useTranslation();
  const heroText = useMemo(() => ({
    greet: t('landingPage.phone.greet'),
    name: t('landingPage.phone.name'),
    balance: t('landingPage.phone.balance'),
    goal: t('landingPage.phone.goal'),
    cashout: t('landingPage.phone.cashout'),
    sent: t('landingPage.phone.sent'),
    recent: t('landingPage.phone.recent'),
    start: [t('landingPage.phone.startTitle'), t('landingPage.phone.startMeta'), '+$0.50'],
    rewards: [
      [t('landingPage.phone.r1Label'), t('landingPage.phone.r1Title'), t('landingPage.phone.r1Meta'), 2500],
      [t('landingPage.phone.r2Label'), t('landingPage.phone.r2Title'), t('landingPage.phone.r2Meta'), 1240],
      [t('landingPage.phone.r3Label'), t('landingPage.phone.r3Title'), t('landingPage.phone.r3Meta'), 800],
    ],
  }), [t, i18n.language]);

  const [state, setState] = useState(INITIAL_STATE);
  const imgRef = useRef(null);
  const timersRef = useRef([]);
  const rafRef = useRef(0);
  const onStageRef = useRef(onStageStateChange);
  onStageRef.current = onStageStateChange;

  useEffect(() => {
    let disposed = false;
    let started = false;
    let introTimer = 0;

    const clearAllTimers = () => {
      timersRef.current.forEach(clearTimeout);
      timersRef.current = [];
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };

    const later = (fn, ms) => {
      const id = setTimeout(() => {
        if (!disposed) fn();
      }, ms);
      timersRef.current.push(id);
    };

    const animateBal = (from, to, dur) => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      const t0 = performance.now();
      const step = (now) => {
        if (disposed) return;
        const p = Math.min(1, (now - t0) / dur);
        const eased = 1 - Math.pow(1 - p, 3);
        setState((prev) => ({ ...prev, bal: Math.round(from + (to - from) * eased) }));
        if (p < 1) {
          rafRef.current = requestAnimationFrame(step);
        } else {
          rafRef.current = 0;
        }
      };
      rafRef.current = requestAnimationFrame(step);
    };

    const playLoop = () => {
      if (disposed) return;
      clearAllTimers();
      let bal = 5460;
      setState(INITIAL_STATE);

      REWARD_AMOUNTS.forEach((amt, k) => {
        const at = 600 + k * 2100;
        const from = bal;
        const to = bal + amt;
        bal = to;

        later(() => {
          setState((prev) => ({
            ...prev,
            toast: { kind: 'reward', idx: k },
            toastOn: true,
            pulse: true,
            rowNew: true,
            rows: [k, ...prev.rows].slice(0, 3),
          }));
          animateBal(from, to, 900);
        }, at);

        later(() => setState((prev) => ({ ...prev, pulse: false, rowNew: false })), at + 900);
        later(() => setState((prev) => ({ ...prev, toastOn: false })), at + 1700);
      });

      later(() => setState((prev) => ({ ...prev, ready: true })), 5300);
      later(() => setState((prev) => ({ ...prev, press: true })), 6900);
      later(() => {
        setState((prev) => ({
          ...prev,
          press: false,
          cash: true,
          sweep: true,
          heroCoins: true,
          toast: { kind: 'cash' },
          toastOn: true,
        }));
      }, 7150);
      later(() => setState((prev) => ({ ...prev, sweep: false })), 8000);
      later(() => setState((prev) => ({ ...prev, toastOn: false, heroCoins: false })), 9300);
      later(() => onStageRef.current?.({ intro: '', go: true, fade: true }), 9600);
      later(() => setState(INITIAL_STATE), 10100);
      later(() => {
        onStageRef.current?.({ intro: '', go: true, fade: false });
        playLoop();
      }, 10300);
    };

    const begin = () => {
      if (started || disposed) return;
      started = true;
      clearTimeout(introTimer);
      onStageRef.current?.({ intro: '', go: true, fade: false });
      playLoop();
    };

    onStageRef.current?.({ intro: 'wait', go: false, fade: false });
    const img = imgRef.current;
    if (!img || (img.complete && img.naturalWidth > 0)) {
      begin();
    } else {
      img.addEventListener('load', begin, { once: true });
      img.addEventListener('error', begin, { once: true });
      introTimer = setTimeout(begin, 2500);
    }

    return () => {
      disposed = true;
      clearTimeout(introTimer);
      clearAllTimers();
      if (img) {
        img.removeEventListener('load', begin);
        img.removeEventListener('error', begin);
      }
    };
  }, []);

  const balDollars = `$${Math.floor(state.bal / 100)}`;
  const balCents = `.${String(state.bal % 100).padStart(2, '0')}`;
  const pct = Math.min(100, state.bal / 100).toFixed(1);
  const pctLabel = `${Math.min(100, Math.round(state.bal / 100))}%`;
  const btnLabel = state.cash ? `${heroText.sent} ✓` : heroText.cashout;
  const activeToast = state.toast
    ? state.toast.kind === 'cash'
      ? { l: heroText.sent, a: formatMoney(10000), cash: true }
      : { l: heroText.rewards[state.toast.idx][0], a: `+${formatMoney(heroText.rewards[state.toast.idx][3])}`, cash: false }
    : { l: heroText.rewards[0][0], a: '+$25.00', cash: false };

  return (
    <div
      className="tm-heroviz"
      aria-hidden="true"
      style={{ position: 'relative', display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '30px 0 50px', minHeight: 700 }}
    >
      <div className="tmh-halo" />
      <div className="tmh-stage">
        <div className="tmh-glow" data-on={state.heroCoins ? 'on' : 'off'} />
        <div className="tmh-float">
          <img
            ref={imgRef}
            className="tmh-f"
            data-f="07"
            src="/assets/spin/p07.webp"
            width="460"
            height="640"
            alt=""
            decoding="async"
            fetchPriority="high"
          />
          <div className="tmh-screenwrap">
            <div className="tmh-screen">
              <div className="tmh-sweep" data-on={state.sweep ? 'on' : 'off'} />
              <div className="tmh-sb">
                <span>9:41</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <svg width="16" height="11" viewBox="0 0 16 11" fill="currentColor">
                    <rect x="0" y="7" width="3" height="4" rx="1" />
                    <rect x="4.3" y="5" width="3" height="6" rx="1" />
                    <rect x="8.6" y="2.5" width="3" height="8.5" rx="1" />
                    <rect x="12.9" y="0" width="3" height="11" rx="1" />
                  </svg>
                  <i />
                </span>
              </div>

              <div className="tmh-head">
                <div className="tmh-logo">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="3" width="18" height="18" rx="5" />
                    <path d="m8 12 3 3 5-6" />
                  </svg>
                </div>
                <div>
                  <div className="tmh-mu">{heroText.greet}</div>
                  <div style={{ fontSize: 16, fontWeight: 600 }}>{heroText.name}</div>
                </div>
              </div>

              <div className="tmh-card">
                <div className="tmh-mu">{heroText.balance}</div>
                <div className="tmh-bal" data-fade="off" data-pulse={state.pulse ? 'on' : 'off'}>
                  {balDollars}
                  <span>{balCents}</span>
                </div>
                <div className="tmh-bar">
                  <i style={{ width: `${pct}%` }} />
                </div>
                <div className="tmh-row">
                  <span>{heroText.goal}</span>
                  <span>{pctLabel}</span>
                </div>
              </div>

              <div
                className="tmh-btn"
                data-cash={state.cash ? 'on' : 'off'}
                data-ready={state.ready && !state.cash ? 'on' : 'off'}
                data-press={state.press ? 'on' : 'off'}
              >
                {btnLabel}
              </div>

              <div className="tmh-mu" style={{ marginTop: 4 }}>{heroText.recent}</div>

              <div>
                {state.rows.map((id, k) => {
                  const r = id === 'start'
                    ? { t: heroText.start[0], m: heroText.start[1], a: heroText.start[2] }
                    : { t: heroText.rewards[id][1], m: heroText.rewards[id][2], a: `+${formatMoney(heroText.rewards[id][3])}` };
                  return (
                    <div className="tmh-li" key={`${id}-${k}`} data-new={k === 0 && state.rowNew ? 'on' : 'off'}>
                      <span className="tmh-ic">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="m5 12 5 5 9-10" />
                        </svg>
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5 }}>{r.t}</div>
                        <div className="tmh-mu" style={{ fontSize: 11.5 }}>{r.m}</div>
                      </div>
                      <b>{r.a}</b>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <div className="tmh-toast" data-on={state.toastOn ? 'on' : 'off'} data-cash={activeToast.cash ? 'on' : 'off'}>
          <span className="tmh-toast-ic">
            {activeToast.cash ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m22 2-7 20-4-9-9-4Z" />
                <path d="M22 2 11 13" />
              </svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 5v14M5 12h14" />
              </svg>
            )}
          </span>
          <div>
            <div className="tmh-toast-l">{activeToast.l}</div>
            <div className="tmh-toast-a">{activeToast.a}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
