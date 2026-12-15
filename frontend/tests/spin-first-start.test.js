import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createReadyCheck, createRun, createSpinSound, warmUpReel } from '../src/utils/spinReel.js';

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

test('the invisible warm-up row removes itself, at the end and when it is ended early', () => {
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
    warmUpReel(reel, '', 1000);
    assert.equal(children.size, 1);
    [0, 500, 999].forEach(tick);
    assert.equal(children.size, 1);
    tick(1000);
    assert.deepEqual([children.size, frames.size], [0, 0]);

    const stop = warmUpReel(reel, '', 1000);
    tick(0);
    stop();
    stop();
    assert.deepEqual([children.size, frames.size], [0, 0]);
    assert.doesNotThrow(() => warmUpReel(null, '')());
  } finally { delete globalThis.document; delete globalThis.requestAnimationFrame; delete globalThis.cancelAnimationFrame; }
});

test('the first spin runs the row that is on the page, and the click ends the warm-up first', () => {
  assert.match(page, /if \(!keepRow\) stripRef\.current\.innerHTML = buildStrip/);
  assert.match(page, /const start = keepRow \? position\.current : /);
  const open = page.slice(page.indexOf('const openCase'));
  assert.ok(open.indexOf('warmUpRef.current?.()') > -1);
  assert.ok(open.indexOf('warmUpRef.current?.()') < open.indexOf('beginSpin();'));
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

test('the first spin waits for a few even frames, but never longer than 0.3 s', () => {
  const start = (gaps) => { const ready = createReadyCheck(); let time = 0; for (const gap of gaps) { time += gap; if (ready(gap)) return time; } return null; };
  const frame = 1000 / 60;
  assert.ok(Math.abs(start([0, ...Array(50).fill(frame)]) - 3 * frame) < 0.01);
  // a busy browser: starts after the stop, when frames are even again
  assert.ok(Math.abs(start([0, 120, 60, ...Array(50).fill(frame)]) - (180 + 3 * frame)) < 0.01);
  // a computer that is always slow still starts
  assert.ok(start([0, ...Array(50).fill(60)]) <= 360);
  assert.match(page, /const first = !hasSpun\.current;/);
  assert.match(page, /softStart: first \? SOFT_START_MS : 0/);
});

test('the soft start gets faster evenly, then the spin is the usual one and ends on the won card', () => {
  const frame = 1000 / 60;
  for (const answerAt of [0, 100, 1100, 4000]) {
    for (const longer of [0, 1800]) {
      const run = createRun({ x0: 0, dist: -6600, ms: 6400, holdAt: 0.06, pitch: 138, softStart: 200 });
      let x = 0; let time = 0; let back = null; let last = 0; const speeds = [];
      while (!run.finished && time < 20000) {
        if (back === null && time >= answerAt) back = run.answer({ longer });
        const next = run.advance(frame);
        time += frame;
        assert.ok(next <= x + 1e-6, 'never goes back');
        speeds.push((x - next) / frame);
        x = next;
      }
      const top = speeds.indexOf(Math.max(...speeds));
      assert.ok(top * frame <= 220, `full speed after ${Math.round(top * frame)} ms`);
      for (let i = 1; i <= top; i += 1) { assert.ok(speeds[i] - last < 0.6, 'no jump in speed'); last = speeds[i]; }
      for (let i = top + 1; i < speeds.length; i += 1) assert.ok(speeds[i] <= speeds[i - 1] + 0.05, 'never faster again');
      assert.ok(Math.abs(x - (-6600 - back * 138)) < 0.5, `${x} ${back}`);
    }
  }
});

test('a page that changes its own state does not draw header, live feed, footer and chat again', () => {
  const layout = fs.readFileSync(new URL('../src/components/layout/DashboardLayout.jsx', import.meta.url), 'utf8');
  assert.match(layout, /const header = useMemo\(/);
  assert.match(layout, /const chat = useMemo\(/);
  const markup = layout.slice(layout.lastIndexOf('return ('));
  assert.doesNotMatch(markup, /<(Header|LiveEarningsBar|Footer|ChatSidebar)\b/);
});
