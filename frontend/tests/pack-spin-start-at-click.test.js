import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('the pack animation starts at the click, before the server answers', () => {
  const source = read('src/pages/CollectionPack.jsx');
  assert.match(source, /const START_BEFORE_ANSWER = true;/);
  const early = source.slice(source.indexOf('const openWithRiveEarly'), source.indexOf('const openPack = useCallback'));
  assert.ok(early.indexOf("vm.trigger('open').trigger()") > -1);
  assert.ok(early.indexOf("vm.trigger('open').trigger()") < early.indexOf("collectionRequest(currentUser, '/open'"));
  // the old order stays available behind the constant
  assert.match(source, /if \(START_BEFORE_ANSWER && riv\.current\.ready && riv\.current\.vm\)/);
  assert.match(source, /await riv\.current\.init; \/\/ wait for Rive/);
});

test('the cards shown always come from the server answer, and a failed answer resets the stage', () => {
  const source = read('src/pages/CollectionPack.jsx');
  const early = source.slice(source.indexOf('const openWithRiveEarly'), source.indexOf('const openPack = useCallback'));
  assert.match(early, /cardsRef\.current = data\.cards;/);
  assert.match(early, /data\.cards\.forEach\(\(card, i\) =>/);
  assert.match(early, /resetRef\.current\(\);/);
  assert.match(early, /await openWithHtml\(\)/);
  assert.doesNotMatch(early, /Math\.random|randomInt/);
});

test('the Cash Spin reel moves at the click and the won card is swapped in when the answer arrives', () => {
  const source = read('src/pages/CashSpin.jsx');
  const open = source.slice(source.indexOf('const openCase'));
  assert.ok(open.indexOf('beginSpin();') > -1);
  assert.ok(open.indexOf('beginSpin();') < open.indexOf('fetch(`${API}/spin`'));
  assert.ok(open.indexOf('deliver(data);') > open.indexOf('fetch(`${API}/spin`'));
  assert.match(source, /const HOLD_AT = 0\.38;/);
  assert.match(source, /ctl\.result = result;/);
  // the amount only ever comes from the server answer
  assert.doesNotMatch(source, /Math\.random\(\) \* rewards/);
});
