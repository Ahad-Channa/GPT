import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRun, createSpinSound, warmUpReel } from '../src/utils/spinReel.js';

const page = fs.readFileSync(new URL('../src/pages/CashSpin.jsx', import.meta.url), 'utf8');

test('the sound system is made once, before the click, and only started by the click', () => {
  let made = 0;
  let resumed = 0;
  globalThis.window = { AudioContext: class { constructor() { made += 1; this.state = 'suspended'; } resume() { resumed += 1; this.state = 'running'; } } };
  try {
    const sound = createSpinSound();
    assert.equal(made, 0);
    sound.prepare();
    sound.prepare();
    assert.deepEqual([made, resumed], [1, 0]);
    sound.unlock();
    sound.unlock();
    assert.deepEqual([made, resumed], [1, 1]);
    // without prepare the click still makes it
    createSpinSound().unlock();
    assert.deepEqual([made, resumed], [2, 2]);
    // no audio in this browser: no crash
    globalThis.window = {};
    createSpinSound().unlock();
  } finally { delete globalThis.window; }
});

test('the invisible warm-up row signals readiness only after it completes', () => {
  const children = new Set();
  const element = () => ({ style: {}, scrollWidth: 8000, setAttribute() {}, appendChild() {}, remove() { children.delete(this); } });
  let frames = new Map();
  let next = 0;
  globalThis.document = { createElement: element };
  globalThis.requestAnimationFrame = (fn) => { next += 1; frames.set(next, fn); return next; };
  globalThis.cancelAnimationFrame = (id) => frames.delete(id);
  const tick = (now) => { const due = [...frames.values()]; frames = new Map(); due.forEach((fn) => fn(now)); };
  const reel = { clientWidth: 1000, appendChild: (node) => children.add(node) };
  try {
    let completed = 0;
    warmUpReel(reel, '', 1000, () => { completed += 1; });
    assert.equal(children.size, 1);
    [0, 500, 999].forEach(tick);
    assert.deepEqual([children.size, completed], [1, 0]);
    tick(1000);
    assert.deepEqual([children.size, frames.size, completed], [0, 0, 1]);

    const stop = warmUpReel(reel, '', 1000, () => { completed += 1; });
    tick(0);
    stop();
    stop();
    assert.deepEqual([children.size, frames.size, completed], [0, 0, 1]);
    let missingReelCompleted = 0;
    warmUpReel(null, '', 1000, () => { missingReelCompleted += 1; })();
    assert.equal(missingReelCompleted, 1);
  } finally { delete globalThis.document; delete globalThis.requestAnimationFrame; delete globalThis.cancelAnimationFrame; }
});

test('the first spin button waits for warm-up; the click does not cancel it or alter the demo curve', () => {
  assert.match(page, /if \(!keepRow\) stripRef\.current\.innerHTML = buildStrip/);
  assert.match(page, /const start = keepRow \? position\.current : /);
  assert.match(page, /const \[reelReady, setReelReady\] = useState\(false\)/);
  assert.match(page, /1500,[\s\S]*?setReelReady\(true\)/);
  assert.match(page, /spins < 1 \|\| !reelReady/);
  const open = page.slice(page.indexOf('const openCase'));
  assert.doesNotMatch(open, /warmUpRef\.current\?\.\(\)/);
  assert.ok(open.indexOf('beginSpin();') < open.indexOf("method: 'POST'"));
  assert.doesNotMatch(page, /createReadyCheck|SOFT_START_MS|softStart:/);
});

test('nothing draws the page again between the answer and the stop of the reel', () => {
  const open = page.slice(page.indexOf('const openCase'), page.indexOf('} catch (err)', page.indexOf('const openCase')));
  const afterRequest = open.slice(open.indexOf("method: 'POST'"));
  assert.match(afterRequest, /deliver\(data\);/);
  assert.doesNotMatch(afterRequest, /\bset[A-Z]\w*\(/);
  const deliver = page.slice(page.indexOf('const deliver'), page.indexOf('const openCase'));
  assert.doesNotMatch(deliver, /\bset(Status|Phase|Collected|Error|Prize)\(/);
  const finish = page.slice(page.indexOf('const finish'), page.indexOf('const snap'));
  assert.match(finish, /setStatus\(/);
});

test('the spin begins with the designer curve and ends on the won card', () => {
  const frame = 1000 / 60;
  for (const answerAt of [0, 100, 1100, 4000]) {
    for (const longer of [0, 1800]) {
      const run = createRun({ x0: 0, dist: -6600, ms: 6400, holdAt: 0.06, pitch: 138 });
      let x = 0; let time = 0; let back = null;
      while (!run.finished && time < 20000) {
        if (back === null && time >= answerAt) back = run.answer({ longer });
        const next = run.advance(frame);
        time += frame;
        assert.ok(next <= x + 1e-6, 'never goes back');
        x = next;
      }
      assert.ok(Math.abs(x - (-6600 - back * 138)) < 0.5, `${x} ${back}`);
    }
  }
});

test('the reel loop does not force layout to tick the marker and records first-spin timing', () => {
  const loop = page.slice(page.indexOf('const run = (now)'), page.indexOf('if (!ctl.run.finished)'));
  assert.match(page, /let lastIndex = initialIndex/);
  assert.doesNotMatch(loop, /\boffsetWidth\b/);
  assert.match(loop, /firstElementChild\?\.animate\?\./);
  assert.match(page, /first-frame=\$\{Math\.round\(firstFrameDelay/);
  assert.match(page, /first-move=\$\{Math\.round\(firstMoveDelay/);
});

test('a page that changes its own state does not draw header, live feed, footer and chat again', () => {
  const layout = fs.readFileSync(new URL('../src/components/layout/DashboardLayout.jsx', import.meta.url), 'utf8');
  assert.match(layout, /const header = useMemo\(/);
  assert.match(layout, /const chat = useMemo\(/);
  const markup = layout.slice(layout.lastIndexOf('return ('));
  assert.doesNotMatch(markup, /<(Header|LiveEarningsBar|Footer|ChatSidebar)\b/);
});
