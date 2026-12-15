import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createSpinSound, warmUpReel } from '../src/utils/spinReel.js';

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
