import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { patchOwnFeedRows } from '../src/utils/feedUser.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const rows = [
  { _id: 't1', userId: { _id: 'me', displayName: 'Ahad', avatarUrl: 'old.webp' } },
  { _id: 't2', userId: { _id: 'other', displayName: 'Bea', avatarUrl: 'b.webp' } },
  { _id: 't3', userId: { _id: 'me', displayName: 'Ahad', avatarUrl: 'old.webp' } },
];

test('a new picture is patched into every feed row of the logged-in user only', () => {
  const next = patchOwnFeedRows(rows, { _id: 'me', displayName: 'Ahad', avatarUrl: 'new.webp' });
  assert.equal(next[0].userId.avatarUrl, 'new.webp');
  assert.equal(next[2].userId.avatarUrl, 'new.webp');
  assert.equal(next[1], rows[1]);
  assert.equal(rows[0].userId.avatarUrl, 'old.webp');
});

test('a new name is patched too, and an unchanged user returns the same array', () => {
  assert.equal(patchOwnFeedRows(rows, { _id: 'me', displayName: 'Neo', avatarUrl: 'old.webp' })[0].userId.displayName, 'Neo');
  assert.equal(patchOwnFeedRows(rows, { _id: 'me', displayName: 'Ahad', avatarUrl: 'old.webp' }), rows);
  assert.equal(patchOwnFeedRows(rows, null), rows);
  assert.equal(patchOwnFeedRows(rows, { displayName: 'x' }), rows);
});

test('the feed bar uses the patch and the avatar retries when the picture changes', () => {
  const bar = read('src/components/LiveEarningsBar.jsx');
  assert.match(bar, /patchOwnFeedRows\(prev, mongoUser\)/);
  assert.match(bar, /updateEarnings\(\(prev\) => patchOwnFeedRows/);
  assert.match(read('src/components/UserAvatar.jsx'), /setImgError\(false\); \}, \[rawUrl\]/);
});
