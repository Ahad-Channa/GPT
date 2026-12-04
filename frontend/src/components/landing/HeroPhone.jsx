import { useEffect, useRef, useState } from 'react';

const HERO_TEXT = {
  greet: 'Good evening',
  name: 'Lena',
  balance: 'Your balance',
  goal: 'Goal: $100',
  cashout: 'Cash out',
  sent: 'Sent to PayPal',
  recent: 'Recent',
  start: ['Daily bonus', 'Bonus', '+$0.50'],
  rewards: [
    ['Offer completed', 'Open a free account', 'Featured offer', 2500],
    ['Level 10 reached', 'Puzzle game', 'Apps & Games', 1240],
    ['Survey completed', 'Shopping habits', 'Survey · 8 min', 800],
  ],
};

const formatMoney = (cents) => `$${(cents / 100).toFixed(2)}`;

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
  rows: [{ t: HERO_TEXT.start[0], m: HERO_TEXT.start[1], a: HERO_TEXT.start[2] }],
};

/**
 * Hero phone visual: single WebP phone render with a perspective-matched HTML app screen
 * running a ~10.3s earning-to-cashout loop.
 */
export default function HeroPhone({ onStageStateChange }) {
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

      HERO_TEXT.rewards.forEach(([label, title, meta, amt], k) => {
        const at = 600 + k * 2100;
        const from = bal;
        const to = bal + amt;
        bal = to;

        later(() => {
          setState((prev) => ({
            ...prev,
            toast: { l: label, a: `+${formatMoney(amt)}`, cash: false },
            toastOn: true,
            pulse: true,
            rowNew: true,
            rows: [{ t: title, m: meta, a: `+${formatMoney(amt)}` }, ...prev.rows].slice(0, 3),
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
          toast: { l: HERO_TEXT.sent, a: formatMoney(10000), cash: true },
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
  const btnLabel = state.cash ? `${HERO_TEXT.sent} ✓` : HERO_TEXT.cashout;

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
                  <div className="tmh-mu">{HERO_TEXT.greet}</div>
                  <div style={{ fontSize: 16, fontWeight: 600 }}>{HERO_TEXT.name}</div>
                </div>
              </div>

              <div className="tmh-card">
                <div className="tmh-mu">{HERO_TEXT.balance}</div>
                <div className="tmh-bal" data-fade="off" data-pulse={state.pulse ? 'on' : 'off'}>
                  {balDollars}
                  <span>{balCents}</span>
                </div>
                <div className="tmh-bar">
                  <i style={{ width: `${pct}%` }} />
                </div>
                <div className="tmh-row">
                  <span>{HERO_TEXT.goal}</span>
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

              <div className="tmh-mu" style={{ marginTop: 4 }}>{HERO_TEXT.recent}</div>

              <div>
                {state.rows.map((r, k) => (
                  <div className="tmh-li" key={`${r.t}-${k}`} data-new={k === 0 && state.rowNew ? 'on' : 'off'}>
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
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="tmh-toast" data-on={state.toastOn ? 'on' : 'off'} data-cash={state.toast?.cash ? 'on' : 'off'}>
          <span className="tmh-toast-ic">
            {state.toast?.cash ? (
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
            <div className="tmh-toast-l">{state.toast ? state.toast.l : HERO_TEXT.rewards[0][0]}</div>
            <div className="tmh-toast-a">{state.toast ? state.toast.a : '+$25.00'}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
