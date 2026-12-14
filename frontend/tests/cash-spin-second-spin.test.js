import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('cards do not fade while a spin runs, so "Open again" has no transition storm', () => {
  const css = read('src/pages/CashSpin.css');
  assert.match(css, /\.case\[data-state="spinning"\] \.card\{transition:none\}/);
});

test('the next spin first puts the visible cards back to the start without a visible change', () => {
  const source = read('src/pages/CashSpin.jsx');
  assert.match(source, /const resetToStart = \(\) =>/);
  assert.match(source, /cloneNode\(true\)/);
  const open = source.slice(source.indexOf('const openCase'));
  assert.ok(open.indexOf("if (phase === 'done') resetToStart();") > -1);
  assert.ok(open.indexOf('resetToStart();') < open.indexOf("setPhase('spinning')"));
});

test('the reward still only comes from the server', () => {
  const source = read('src/pages/CashSpin.jsx');
  assert.match(source, /fetch\(`\$\{API\}\/spin`, \{ method: 'POST'/);
  assert.doesNotMatch(source, /Math\.random\(\) \* rewards/);
});
