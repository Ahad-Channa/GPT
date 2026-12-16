import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(`../src/${rel}`, import.meta.url), 'utf8');

test('notifications are pushed; polling is only a backup once a minute', () => {
  const src = read('contexts/NotificationContext.jsx');
  assert.match(src, /const BACKUP_POLL_MS = 60000;/);
  assert.match(src, /setInterval\(poll, BACKUP_POLL_MS\)/);
  assert.doesNotMatch(src, /setInterval\(fetchNotifications, 5000\)/);
  assert.match(src, /sock\.on\('notificationsChanged', soon\)/);
  assert.match(src, /emit\('identify', \{ firebaseUid: currentUser\.uid \}\)/);
});

test('a card picture is fetched in one place, and hidden pictures are not rendered', () => {
  const src = read('pages/CollectionPack.jsx');
  assert.equal(src.split('fetch(cardImage(').length - 1, 1);
  assert.match(src, /stageMode === 'fallback' && cards\.map/);
  assert.match(src, /\{done && cards\.map\(\(card, i\) => \(\s*<li/);
});
