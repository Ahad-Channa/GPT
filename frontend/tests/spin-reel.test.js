import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SPIN_MS, WIN_AT, buildStrip, createRun, wonCards } from '../src/utils/spinReel.js';

// These tests RUN the reel code. On 2026-12-15 the reel stopped on $0.10 while the user
// won $10: the tests of that time only read the source text and did not notice.
const rewards = [10, 20, 50, 100, 200, 500, 750, 1000, 2000, 5000, 10000, 25000, 50000];
const look = { rewards, money: (coins) => `#${coins}#`, tierName: (tier) => tier };
const amounts = (html) => [...html.matchAll(/class="amt">#(\d+)#</g)].map((m) => Number(m[1]));

test('the won card always shows the won amount', () => {
  for (const win of rewards) {
    for (let i = 0; i < 100; i += 1) {
      const cards = wonCards({ ...look, win });
      assert.equal(cards.length, 2);
      assert.deepEqual(cards.map((html) => amounts(html).length), [1, 1]);
      assert.equal(amounts(cards[0])[0], win);
      const strip = amounts(buildStrip({ ...look, win }));
      assert.equal(strip.length, 64);
      assert.equal(strip[WIN_AT], win);
    }
  }
});

test('the answer changes the won card and its neighbour only, never the whole row', () => {
  const page = fs.readFileSync(new URL('../src/pages/CashSpin.jsx', import.meta.url), 'utf8');
  const deliver = page.slice(page.indexOf('const deliver'), page.indexOf('const openCase'));
  assert.match(deliver, /wonCards\(\{ rewards, win: result\.amount/);
  assert.match(deliver, /children\[WIN_AT \+ i\]\.outerHTML = html/);
  assert.doesNotMatch(deliver, /innerHTML|buildStrip/);
});

const X0 = -250;
const DIST = -7000;
const FRAME = 1000 / 60;
// Plays a run frame by frame; the server answers after `answerAt` ms.
const play = ({ answerAt, longer = 0, holdAt = 0.4, gap = () => FRAME }) => {
  const run = createRun({ x0: X0, dist: DIST, ms: SPIN_MS, holdAt });
  const path = [X0];
  let time = 0;
  let answered = false;
  for (let i = 0; i < 5000 && !run.finished; i += 1) {
    if (!answered && time >= answerAt) { run.answer({ longer }); answered = true; }
    const step = gap(i);
    time += step;
    path.push(run.advance(step));
  }
  return { path, time, finished: run.finished };
};

test('with a normal answer time the run is exactly the one of the designer', () => {
  const { path } = play({ answerAt: 1100 });
  path.forEach((x, i) => {
    const k = Math.min(1, (i * FRAME) / SPIN_MS);
    assert.ok(Math.abs(x - (X0 + DIST * (1 - (1 - k) ** 4.2))) < 0.01, `frame ${i}`);
  });
});

test('the reel starts forward at once, never goes back and always ends on the won card', () => {
  for (const answerAt of [0, 100, 1100, 1800, 4000, 12000]) {
    for (const longer of [0, 1800]) {
      const { path, finished } = play({ answerAt, longer });
      const steps = path.slice(1).map((x, i) => x - path[i]);
      assert.ok(finished);
      assert.ok(steps[0] < -50, 'moves in the first frame');
      assert.ok(steps.every((d) => d <= 1e-6), `no step back (answer ${answerAt}, longer ${longer})`);
      assert.ok(Math.abs(path.at(-1) - (X0 + DIST)) < 0.01);
      // No jolt: the speed never changes abruptly between two frames.
      const jolt = Math.max(...steps.slice(1).map((d, i) => Math.abs(d - steps[i])));
      assert.ok(jolt < 8, `jolt ${jolt.toFixed(1)} px (answer ${answerAt}, longer ${longer})`);
    }
  }
});

test('without an answer the won card stays off screen', () => {
  const run = createRun({ x0: X0, dist: DIST, ms: SPIN_MS, holdAt: 0.4 });
  for (let i = 0; i < 5000; i += 1) run.advance(FRAME);
  assert.ok(!run.finished);
  assert.ok(run.x() >= X0 + DIST * (1 - 0.6 ** 4.2) - 0.01);
});

test('a hiccup of the browser does not make the reel jump ahead', () => {
  const { path } = play({ answerAt: 100, gap: (i) => (i === 30 ? 500 : FRAME) });
  const normal = path[30] - path[29];
  assert.ok((path[31] - path[30]) / normal < 3.1);
});
