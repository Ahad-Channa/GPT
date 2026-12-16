import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(`../src/${rel}`, import.meta.url), 'utf8');

test('the dashboard menu gets a compact layout only on small desktop screens', () => {
  const header = read('components/layout/Header.jsx');
  for (const name of ['tm-desk-row', 'tm-desk-logo', 'tm-desk-links', 'tm-desk-actions']) assert.ok(header.includes(name), name);
  assert.match(read('index.css'), /@media \(min-width: 1024px\) and \(max-width: 1199\.98px\) \{\s*\.tm-desk-row/);
});

test('the landing logo has a whole-pixel height', () => {
  assert.match(read('pages/Landing.jsx'), /style=\{\{ display: 'block', width: 'auto', height: 26 \}\}/);
});

test('leaving the landing page does not touch a removed polling timer', () => {
  const landing = read('pages/Landing.jsx');
  assert.doesNotMatch(landing, /pollId/);
  assert.match(landing, /removeEventListener\('visibilitychange', onVisible\)/);
});
