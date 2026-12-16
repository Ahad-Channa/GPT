import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel) => fs.readFileSync(new URL(`../src/${rel}`, import.meta.url), 'utf8');

test('notifications are pushed, there is no polling', () => {
  const src = read('contexts/NotificationContext.jsx');
  assert.doesNotMatch(src, /setInterval/);
  assert.match(src, /sock\.on\('notificationsChanged', changed\)/);
  assert.match(src, /emit\('identify', \{ firebaseUid: currentUser\.uid \}\)/);
});

test('spin, pack and album pages reload on a push instead of a timer', () => {
  for (const page of ['CashSpin', 'CollectionPack', 'CollectionAlbum']) {
    const src = read(`pages/${page}.jsx`);
    assert.match(src, /onUserDataChanged\(refresh\)/, page);
    assert.doesNotMatch(src, /setInterval\(refresh/, page);
  }
  assert.doesNotMatch(read('pages/Landing.jsx'), /setInterval\(fetchFeed/);
  assert.match(read('contexts/AuthContext.jsx'), /on\('connect', \(\) => \{\s*socketRef\.current\?\.emit\('identify'/);
});

test('a card picture is fetched in one place, and hidden pictures are not rendered', () => {
  const src = read('pages/CollectionPack.jsx');
  assert.equal(src.split('fetch(cardImage(').length - 1, 1);
  assert.match(src, /stageMode === 'fallback' && cards\.map/);
  assert.match(src, /\{done && cards\.map\(\(card, i\) => \(\s*<li/);
});
