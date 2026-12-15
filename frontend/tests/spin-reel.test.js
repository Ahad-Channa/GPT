import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SPIN_MS, WIN_AT, buildStrip, createRun, showsWin, wonCards } from '../src/utils/spinReel.js';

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
  assert.match(deliver, /children\[winAt\.current \+ i\]\.outerHTML = html/);
  assert.doesNotMatch(deliver, /innerHTML|buildStrip/);
});

const X0 = -250;
const PITCH = 138;
const DIST = -48 * PITCH + 20; // stops 20 px beside the middle of the won card
const FRAME = 1000 / 60;
const holdFor = (reel) => 1 - Math.min(1, (reel / 2 + PITCH * 1.5) / -DIST) ** (1 / 4.2);
// Plays a run frame by frame; the server answers after `answerAt` ms.
const play = ({ answerAt, longer = 0, reel = 1100, gap = () => FRAME }) => {
  const run = createRun({ x0: X0, dist: DIST, ms: SPIN_MS, holdAt: holdFor(reel), pitch: PITCH });
  const path = [X0];
  let time = 0;
  let back = null;
  let leftAtAnswer = null;
  for (let i = 0; i < 5000 && !run.finished; i += 1) {
    if (back === null && time >= answerAt) {
      back = run.answer({ longer });
      leftAtAnswer = run.x() - (X0 + DIST - back * PITCH); // px until the reel stops
    }
    const step = gap(i);
    time += step;
    path.push(run.advance(step));
  }
  return { path, time, back, leftAtAnswer, finished: run.finished };
};

test('with a normal answer time the run is exactly the one of the designer', () => {
  for (const answerAt of [300, 1100, 2000]) {
    const { path, back } = play({ answerAt });
    assert.equal(back, 0);
    path.forEach((x, i) => {
      const k = Math.min(1, (i * FRAME) / SPIN_MS);
      assert.ok(Math.abs(x - (X0 + DIST * (1 - (1 - k) ** 4.2))) < 0.01, `frame ${i}`);
    });
  }
});

// Harun, 2026-12-15: "sometimes the wheel glitches forward". The reel slowed down for a
// late answer and then got faster again.
test('whenever the server answers, the reel never gets faster, never goes back and ends on the won card', () => {
  for (const reel of [340, 1100, 1700, 2400]) {
    for (let answerAt = 0; answerAt <= 12000; answerAt += 130) {
      for (const longer of [0, 1800]) {
        const name = `reel ${reel}, answer ${answerAt}, longer ${longer}`;
        const { path, finished, back, leftAtAnswer } = play({ answerAt, longer, reel });
        const speeds = path.slice(1).map((x, i) => path[i] - x);
        assert.ok(finished, name);
        assert.ok(speeds[0] > 50, `${name}: moves in the first frame`);
        speeds.forEach((v, i) => {
          assert.ok(v >= -1e-6, `${name}: goes back in frame ${i}`);
          if (i) assert.ok(v <= speeds[i - 1] + 0.05, `${name}: faster in frame ${i} (${speeds[i - 1].toFixed(2)} -> ${v.toFixed(2)})`);
          if (i) assert.ok(speeds[i - 1] - v < 3, `${name}: brakes hard in frame ${i}`);
        });
        assert.ok(Math.abs(path.at(-1) - (X0 + DIST - back * PITCH)) < 0.01, `${name}: stops on the won card`);
        // Left edge of the won card (at most half a card beside the marker) is outside the reel.
        assert.ok(leftAtAnswer > reel / 2 + PITCH / 2, `${name}: won card is put in off screen`);
      }
    }
  }
});

test('without an answer the reel keeps rolling at one speed', () => {
  const run = createRun({ x0: X0, dist: DIST, ms: SPIN_MS, holdAt: holdFor(1100), pitch: PITCH });
  const xs = Array.from({ length: 3000 }, () => run.advance(FRAME));
  assert.ok(!run.finished);
  assert.ok(Math.abs((xs[2998] - xs[2999]) - (xs[998] - xs[999])) < 1e-6);
  assert.ok(run.rolledCards > 100);
});

test('a hiccup of the browser does not make the reel jump ahead', () => {
  const { path } = play({ answerAt: 100, gap: (i) => (i === 30 ? 500 : FRAME) });
  const normal = path[30] - path[29];
  assert.ok((path[31] - path[30]) / normal < 3.1);
});

test('the last check before the stop replaces a wrong or missing card by the won one', () => {
  const page = fs.readFileSync(new URL('../src/pages/CashSpin.jsx', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const code = page.slice(page.indexOf('const checkWonCard'), page.indexOf('// Starts the spin at the click, like'));
  assert.ok(page.indexOf('checkWonCard(ctl.result);') < page.indexOf('snap(xFor(winAt.current), ctl.result);'));
  const coinsOf = (html) => [...html.matchAll(/data-coins="(\d+)"/g)].map((m) => m[1]);
  for (const win of rewards) {
    for (const shown of [[win], [win === 10 ? 20 : 10], []]) {
      const children = [];
      const card = (coins) => ({ dataset: { coins }, set outerHTML(html) { children[children.indexOf(this)] = card(coinsOf(html)[0]); } });
      const strip = { children, insertAdjacentHTML: (_, html) => children.push(...coinsOf(html).map(card)) };
      children.push(...shown.map((coins) => card(String(coins))));
      const errors = [];
      const check = new Function('stripRef', 'winAt', 'showsWin', 'wonCards', 'rewards', 'money', 'tierName', 'console', 'moreCards', `${code} return checkWonCard;`)(
        { current: strip }, { current: 0 }, showsWin, wonCards, rewards, look.money, look.tierName, { error: (text) => errors.push(text) }, (l, n) => buildStrip({ ...l, win: 10 }).split('<div class="card').slice(1, n + 1).map((c) => `<div class="card${c}`).join('')
      );
      check({ amount: win });
      assert.equal(children[0].dataset.coins, String(win));
      assert.equal(errors.length, shown[0] === win ? 0 : 1);
    }
  }
});
