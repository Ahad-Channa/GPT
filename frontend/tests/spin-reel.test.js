import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SPIN_MS, WIN_AT, buildStrip, reelX, showsWin, wonCards } from '../src/utils/spinReel.js';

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

test('the reel starts only once the answer is there: the row is built from it, the first spin only swaps the won card and its neighbour', () => {
  const page = fs.readFileSync(new URL('../src/pages/CashSpin.jsx', import.meta.url), 'utf8');
  const start = page.slice(page.indexOf('const startReel'), page.indexOf('const openCase'));
  assert.match(start, /wonCards\(\{ \.\.\.look, win: result\.amount \}\)/);
  assert.match(start, /children\[WIN_AT \+ i\]\.outerHTML = html/);
  assert.match(start, /buildStrip\(\{ \.\.\.look, win: result\.amount \}\)/);
});

test('nothing in the row is added, replaced or rebuilt while the reel runs (the designer\'s run)', () => {
  const page = fs.readFileSync(new URL('../src/pages/CashSpin.jsx', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const loop = page.slice(page.indexOf('const run = (now)'), page.indexOf('frame.current = requestAnimationFrame(run);\n  };'));
  assert.ok(loop.length > 200);
  assert.doesNotMatch(loop, /insertAdjacentHTML|outerHTML|innerHTML|moreCards|buildStrip|wonCards|setStatus|setPhase|setPrize/);
});

const X0 = -250;
const PITCH = 138;
const DIST = -48 * PITCH + 20; // stops 20 px beside the middle of the won card
const FRAME = 1000 / 60;

test('the run is exactly the designer\'s ease and ends on the end point', () => {
  const frames = Math.ceil(SPIN_MS / FRAME) + 1;
  let last = X0;
  for (let i = 0; i <= frames; i += 1) {
    const k = Math.min(1, (i * FRAME) / SPIN_MS);
    const x = reelX(X0, X0 + DIST, k);
    assert.ok(Math.abs(x - (X0 + DIST * (1 - (1 - k) ** 4.2))) < 1e-9);
    assert.ok(x <= last + 1e-9, 'never goes back');
    last = x;
  }
  assert.equal(reelX(X0, X0 + DIST, 1), X0 + DIST);
  assert.equal(reelX(X0, X0 + DIST, 5), X0 + DIST);
  assert.equal(reelX(X0, X0 + DIST, -1), X0);
});

test('the jackpot uses the slower exponent and is behind the normal run until the end', () => {
  for (let k = 0.05; k < 1; k += 0.05) {
    assert.ok(reelX(0, -1000, k, 5.6) < reelX(0, -1000, k, 4.2) + 1e-9);
  }
  assert.equal(reelX(0, -1000, 1, 5.6), -1000);
});

test('the last check before the stop replaces a wrong or missing card by the won one', () => {
  const page = fs.readFileSync(new URL('../src/pages/CashSpin.jsx', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const code = page.slice(page.indexOf('const checkWonCard'), page.indexOf("// The designer's run, unchanged"));
  assert.ok(page.indexOf('checkWonCard(result);') < page.indexOf('snap(xFor(WIN_AT), result);'));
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
