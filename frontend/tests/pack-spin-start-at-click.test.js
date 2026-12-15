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
  assert.match(source, /ctl\.result = result;/);
  // the amount only ever comes from the server answer
  assert.doesNotMatch(source, /Math\.random\(\) \* rewards/);
});

test('the pack is drawn at the resolution of the screen, with a limit for sharp screens', () => {
  const source = read('src/pages/CollectionPack.jsx');
  const code = source.match(/const MAX_PIXELS = \d+;\r?\nconst drawScale = [^;]+;/)[0];
  const drawScale = new Function(`${code} return drawScale;`)();
  assert.equal(drawScale(678, 848, 1), 1);
  assert.equal(drawScale(678, 848, undefined), 1);
  assert.equal(drawScale(340, 425, 2), 2);
  const sharp = drawScale(678, 848, 2);
  assert.ok(sharp > 1 && sharp * 678 * sharp * 848 < 900001);
  assert.match(source, /resizeDrawingSurfaceToCanvas\(drawScale\(/);
});

test('the invisible warm-up ends at the click and when the page closes', () => {
  const source = read('src/pages/CollectionPack.jsx');
  assert.equal(source.split('stopWarmUp?.()').length - 1, 2);
  const open = source.slice(source.indexOf('const openPack = useCallback'));
  assert.ok(open.indexOf('stopWarmUp?.()') < open.indexOf('openWithRiveEarly()'));
});

test('cards turn from left to right wherever the click is, and an early click is remembered', () => {
  const source = read('src/pages/CollectionPack.jsx');
  const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
  const code = `${cut('const nextCard =', '\n')}\n${cut('const onCanvasClick =', 'const packs =')}`;
  const riv = { current: { ready: true, dealt: false, early: false, done: [] } };
  const busyRef = { current: false };
  const turned = [];
  const revealRive = (i) => { riv.current.done[i] = 1; turned.push(i); };
  const click = new Function('riv', 'busyRef', 'revealRive', `${code}; return onCanvasClick;`)(riv, busyRef, revealRive);

  click(); // no pack is being opened
  assert.equal(riv.current.early, false);
  busyRef.current = true;
  click(); // the answer is not here yet
  assert.equal(riv.current.early, true);
  assert.deepEqual(turned, []);
  riv.current.dealt = true;
  for (let i = 0; i < 5; i += 1) click();
  assert.deepEqual(turned, [0, 1, 2]);
});

test('a late answer is not followed by another pause, and each card counts once', () => {
  const source = read('src/pages/CollectionPack.jsx');
  const early = source.slice(source.indexOf('const openWithRiveEarly'), source.indexOf('const openPack = useCallback'));
  assert.match(early, /if \(!state\.early\) await wait\(Math\.max\(0, FIRST_CARD_MS - \(performance\.now\(\) - started\)\)\)/);
  assert.match(early, /state\.early = false;/);
  const html = source.slice(source.indexOf('const revealHtml'), source.indexOf('const revealRive'));
  assert.match(html, /riv\.current\.done\[index\]\) return;/);
});
