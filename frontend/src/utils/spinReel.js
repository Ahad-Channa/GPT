// The Cash Spin reel from the designer's page. It only SHOWS a result: the
// amount always comes from the server (POST /api/spin).

export const SPIN_MS = 6400;
const CARDS = 64;
export const WIN_AT = 55;

export const coinsToUsd = (coins) => coins / 1000;

export const spinTier = (coins) => (coins >= 50000 ? 'jackpot' : coins >= 10000 ? 'gold' : coins >= 1000 ? 'rare' : 'common');

export const isShiny = (tier) => tier === 'gold' || tier === 'jackpot';

export const CASH_ICON = '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"><rect x="5" y="13" width="38" height="22" rx="4"/><circle cx="24" cy="24" r="5"/><path d="M11 19v10M37 19v10" stroke-linecap="round"/></svg>';

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const cardHtml = (coins, money, tierName) => {
  const tier = spinTier(coins);
  const icon = tier === 'common' ? `<span class="ico">${CASH_ICON}</span>` : '<span class="ico coin"></span>';
  const sparks = '<i class="spark s1"></i><i class="spark s2"></i><i class="spark s3"></i>';
  const extra = tier === 'jackpot'
    ? `<span class="jfoil"></span><span class="jface"></span>${sparks}`
    : tier === 'gold' ? `<span class="glow"></span>${sparks}` : '';
  return `<div class="card ${tier}" data-coins="${Number(coins)}">${extra}<span class="tier">${escapeHtml(tierName(tier))}</span>${icon}<span class="amt">${escapeHtml(money(coins))}</span></div>`;
};

// Filler cards show rare and legendary rewards more often than they are won
// (the designer's look). These weights have nothing to do with the real odds.
const showWeight = (coins) => ({ common: 7, rare: 5, gold: 3, jackpot: 1.6 })[spinTier(coins)];

const pickShown = (rewards) => {
  let x = Math.random() * rewards.reduce((sum, coins) => sum + showWeight(coins), 0);
  for (const coins of rewards) {
    x -= showWeight(coins);
    if (x <= 0) return coins;
  }
  return rewards[0];
};

// The won card and its right neighbour as HTML. "Near miss": a big reward often
// stops right next to a smaller win.
export const wonCards = ({ rewards, win, money, tierName }) => {
  const big = rewards.filter((coins) => coins >= 10000);
  const nearMiss = big.length > 0 && !isShiny(spinTier(win)) && Math.random() < 0.55;
  const next = nearMiss ? big[Math.floor(Math.random() * big.length)] : pickShown(rewards);
  return [cardHtml(win, money, tierName), cardHtml(next, money, tierName)];
};

// Last check before the reel stops: does this card really show the won amount?
export const showsWin = (card, win) => Number.isFinite(win) && card?.dataset?.coins === String(win);

// A new random row of cards around the won amount (card WIN_AT).
export const buildStrip = ({ rewards, win, money, tierName }) => {
  const cards = Array.from({ length: CARDS }, () => cardHtml(pickShown(rewards), money, tierName));
  cards.splice(WIN_AT, 2, ...wonCards({ rewards, win, money, tierName }));
  return cards.join('');
};

// More cards for the end of the row, for a run that has to wait (see createRun).
export const moreCards = ({ rewards, money, tierName }, count) => (
  Array.from({ length: count }, () => cardHtml(pickShown(rewards), money, tierName)).join('')
);

// ---------- the run ----------
// The designer's run: x = x0 + dist * (1 - (1 - q)^n), q goes from 0 to 1 in `ms`.
// The reel starts at the click, the won card is only known when the server has
// answered. `holdAt` is the last point where the won card is still off screen. If the
// answer is later than that, the reel keeps rolling with the speed it has there and the
// won card moves back by whole cards (`pitch` px each); after the answer the rest of the
// designer's run follows. So the reel only ever keeps its speed or gets slower: a reel
// that gets faster again looks like a glitch. Only `softStart` (ms, first spin of the page)
// is different: the reel takes that long to reach its full speed.
export const createRun = ({ x0, dist, ms, n = 4.2, holdAt, pitch, softStart = 0 }) => {
  let seg = { x0, dist, ms, n };
  let q = 0;
  let rolled = 0; // px rolled while waiting
  let goal = null; // px to roll in total, known with the answer
  let started = 0; // ms of the soft start that are over
  const sign = Math.sign(dist);
  const x = () => seg.x0 + sign * rolled + seg.dist * (1 - (1 - q) ** seg.n);
  const speed = () => (Math.abs(seg.dist) * seg.n * (1 - q) ** (seg.n - 1)) / seg.ms; // px per ms
  return {
    x,
    get finished() { return q >= 1; },
    get rolledCards() { return Math.max(0, Math.ceil(rolled / pitch - 1e-9)); },
    advance(gap) {
      // A hiccup of the browser pauses the reel for a moment instead of making it jump.
      let time = Math.min(gap, 50);
      if (started < softStart) {
        const before = started;
        started = Math.min(softStart, started + time);
        time += (started ** 2 - before ** 2) / (2 * softStart) - (started - before);
      }
      if (goal === null && q < holdAt) {
        const used = Math.min(time, (holdAt - q) * seg.ms);
        q += used / seg.ms;
        time -= used;
      }
      if (time > 0 && (goal === null || rolled < goal)) {
        const v = speed();
        const used = goal === null ? time : Math.min(time, (goal - rolled) / v);
        rolled += used * v;
        time -= used;
      }
      if (goal !== null && time > 0) q = Math.min(1, q + time / seg.ms);
      return x();
    },
    // Returns by how many cards the won card has moved back (0 with a normal answer time).
    // `longer`: the jackpot crawls in slowly, the rest is re-planned with the same speed.
    answer({ longer = 0 } = {}) {
      const cards = Math.max(0, Math.ceil(rolled / pitch - 1e-9));
      goal = cards * pitch;
      if (longer) {
        const from = x();
        const rest = x0 + sign * goal + dist - from;
        const left = Math.max(2000, (1 - q) * seg.ms + longer);
        seg = { x0: from, dist: rest, ms: left, n: Math.min(9, Math.max(2.5, (speed() * left) / Math.abs(rest))) };
        q = 0;
        rolled = 0;
        goal = 0;
      }
      return cards;
    },
  };
};

// The first spin after the page opens: the reel waits until the browser is done with the work
// of the click, seen by a few even frames in a row, but never longer than `max` ms.
// Call it once per frame with the time since the last one; true = the reel may start.
export const createReadyCheck = ({ even = 3, max = 300 } = {}) => {
  let inARow = 0;
  let waited = 0;
  return (gap) => {
    waited += gap;
    inARow = gap > 0 && gap < 35 ? inARow + 1 : 0;
    return inARow >= even || waited >= max;
  };
};

// Runs a second, invisible row across the reel once, so the graphics card has already drawn
// every kind of card before the first spin. Returns a function that ends it early.
export const warmUpReel = (reel, html, ms = 1500) => {
  if (!reel) return () => {};
  const ghost = document.createElement('div');
  ghost.className = 'reel';
  ghost.setAttribute('aria-hidden', 'true');
  // Not opacity 0: the browser would skip drawing it.
  ghost.style.cssText = 'position:absolute;inset:0;margin:0;opacity:.01;pointer-events:none';
  const strip = document.createElement('div');
  strip.className = 'strip';
  strip.innerHTML = html;
  ghost.appendChild(strip);
  reel.appendChild(ghost);
  const far = strip.scrollWidth - reel.clientWidth;
  let id = 0;
  let startedAt = null;
  const stop = () => {
    cancelAnimationFrame(id);
    ghost.remove();
  };
  const run = (now) => {
    if (startedAt === null) startedAt = now;
    const k = (now - startedAt) / ms;
    strip.style.transform = `translate3d(${(-far * k).toFixed(1)}px,0,0)`;
    if (k < 1) id = requestAnimationFrame(run);
    else stop();
  };
  id = requestAnimationFrame(run);
  return stop;
};

export const burstHtml = (tier, reduced) => {
  if (tier === 'common') return '';
  const count = tier === 'jackpot' ? (reduced ? 24 : 64) : tier === 'gold' ? (reduced ? 18 : 40) : (reduced ? 8 : 18);
  const coins = tier === 'jackpot' ? 12 : tier === 'gold' ? 8 : 3;
  const colors = isShiny(tier) ? ['#F5B82E', '#FFE08A', '#FFFFFF', '#E09B12'] : ['#5B5BF6', '#8B5CF6', '#C4B5FD', '#FFFFFF'];
  let html = '';
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 90 + Math.random() * 170;
    const style = `--x:${(Math.cos(angle) * radius).toFixed(0)}px;--y:${(Math.sin(angle) * radius * 0.8 + 60).toFixed(0)}px;--r:${(Math.random() * 720 - 360).toFixed(0)}deg;--d:${(Math.random() * 0.25).toFixed(2)}s`;
    html += i < coins ? `<i class="c" style="${style}"></i>` : `<i style="${style};background:${colors[i % colors.length]}"></i>`;
  }
  return html;
};

// Tiny tones made in code (no files).
export const createSpinSound = () => {
  let context = null;
  const beep = (frequency, duration, volume, type = 'triangle', delay = 0) => {
    if (!context) return;
    const at = context.currentTime + delay;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(gain);
    gain.connect(context.destination);
    osc.start(at);
    osc.stop(at + duration + 0.02);
  };
  // Making the context stops the page for about 0.1 s, so it is done before the click.
  const prepare = () => {
    if (context) return;
    try { context = new (window.AudioContext || window.webkitAudioContext)(); } catch { context = null; }
  };
  return {
    prepare,
    // Must be called from a click, or the browser keeps audio muted.
    unlock() {
      prepare();
      if (context?.state === 'suspended') context.resume();
    },
    tick() { beep(1900, 0.03, 0.035, 'square'); },
    win(tier) {
      if (tier === 'common') {
        beep(660, 0.18, 0.06);
        beep(880, 0.25, 0.05, 'triangle', 0.09);
        return;
      }
      const notes = tier === 'jackpot' ? [523, 659, 784, 1047, 1319, 1568, 2093] : tier === 'gold' ? [523, 659, 784, 1047, 1319] : [587, 740, 880];
      notes.forEach((f, i) => {
        beep(f, 0.35, 0.07, 'triangle', i * 0.08);
        beep(f * 2, 0.2, 0.02, 'sine', i * 0.08);
      });
    },
    close() { context?.close?.(); context = null; },
  };
};
