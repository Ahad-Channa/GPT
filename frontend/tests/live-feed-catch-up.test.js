import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mergeFeedRows } from '../src/utils/feedMerge.js';

const row = (id, second, extra = {}) => ({
  _id: id, amount: 100, status: 'completed', createdAt: new Date(2026, 11, 16, 12, 0, second).toISOString(),
  userId: { displayName: id, avatarUrl: '' }, ...extra,
});

test('missed earnings are added, newest first, without duplicates', () => {
  const prev = [row('c', 30), row('a', 10)];
  const out = mergeFeedRows(prev, [row('d', 40), row('c', 30), row('b', 20)]);
  assert.deepEqual(out.map((r) => r._id), ['d', 'c', 'b', 'a']);
});

test('nothing new: the same array comes back, so the feed is not drawn again', () => {
  const prev = [row('b', 20), row('a', 10)];
  assert.equal(mergeFeedRows(prev, [row('b', 20), row('a', 10)]), prev);
  assert.equal(mergeFeedRows(prev, []), prev);
});

test('a changed picture of another user replaces the row, older loaded rows stay', () => {
  const prev = [row('b', 20), row('a', 10)];
  const out = mergeFeedRows(prev, [row('b', 20, { userId: { displayName: 'b', avatarUrl: '/new.webp' } })]);
  assert.equal(out.length, 2);
  assert.equal(out[0].userId.avatarUrl, '/new.webp');
  assert.equal(out[1], prev[1]);
});

test('the feed asks again on mount, on every connect and when the tab comes back, the rest is pushed', () => {
  const src = fs.readFileSync(new URL('../src/components/LiveEarningsBar.jsx', import.meta.url), 'utf8');
  assert.match(src, /\.on\('connect', refresh\)/);
  assert.match(src, /addEventListener\('visibilitychange', refresh\)/);
  assert.match(src, /\.on\('feedRows'/);
  assert.doesNotMatch(src, /setInterval/);
  assert.doesNotMatch(src, /if \(cachedEarningsGlobal\.length === 0\) \{\s*fetchInitial/);
});
