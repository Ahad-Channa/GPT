const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { CARDS, cardAvatarUrl, cardIdFromAvatarUrl } = require('../utils/collection');

test('only real card pictures are accepted as profile picture', () => {
  const [card] = CARDS;
  assert.equal(cardIdFromAvatarUrl(cardAvatarUrl(card.id)), card.id);
  for (const url of ['/avatars/old.png', 'https://example.com/a.png', '/collection/img/440/unknown.webp',
    `/collection/img/440/${card.id}.webp?x=1`, '', null, undefined]) {
    assert.equal(cardIdFromAvatarUrl(url), null, String(url));
  }
});

test('the avatar shop is gone', () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  for (const file of ['routes/wallet.js', 'routes/admin.js', 'routes/auth.js', 'server.js']) {
    assert.doesNotMatch(read(file), /models\/Avatar|'\/avatars/, file);
  }
});
