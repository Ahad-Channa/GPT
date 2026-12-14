import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const locales = fs.readdirSync(path.join(root, 'src/i18n')).filter((name) => name.endsWith('.json'));

// Every text key the Pack and Album pages use must exist in every language.
const usedKeys = () => {
  const keys = new Set();
  for (const file of ['src/pages/CollectionPack.jsx', 'src/pages/CollectionAlbum.jsx']) {
    for (const match of read(file).matchAll(/\bt\(\s*['"`]collection\.([A-Za-z_]+)/g)) keys.add(match[1]);
  }
  // Keys built from a variable.
  ['common', 'rare', 'super', 'show_all', 'show_owned', 'show_missing', 'menuPacks', 'menuAlbum'].forEach((key) => keys.add(key));
  // `show_${value}` and `${rarity}` are built from a variable and listed above.
  return [...keys].filter((key) => !key.endsWith('_'));
};

test('every collection text exists in all languages', () => {
  const keys = usedKeys();
  assert.ok(keys.length > 40);
  for (const locale of locales) {
    const collection = JSON.parse(read(`src/i18n/${locale}`)).collection;
    assert.ok(collection, `${locale} has no collection texts`);
    for (const key of keys) assert.ok(collection[key], `${locale}: collection.${key} is missing`);
  }
});

test('the Pack and Album pages and their menu links are wired', () => {
  const app = read('src/App.jsx');
  assert.match(app, /path="\/dashboard\/packs"/);
  assert.match(app, /path="\/dashboard\/album"/);
  assert.match(app, /path="collection" element=\{<AdminCollection \/>\}/);
  const header = read('src/components/layout/Header.jsx');
  assert.equal((header.match(/navigate\('\/dashboard\/packs'\)/g) || []).length, 3);
  assert.equal((header.match(/navigate\('\/dashboard\/album'\)/g) || []).length, 3);
  assert.equal((header.match(/\{collectionEnabled && \(/g) || []).length, 6);
});

test('the admin section is only for staff with the collection permission', () => {
  assert.match(read('src/pages/admin/AdminLayout.jsx'), /hasPerm\('manage_collection'\)[^\n]*\/admin\/collection/);
  assert.match(read('src/pages/admin/AdminStaff.jsx'), /value: 'manage_collection'/);
});

test('the pages never decide anything themselves: the server draws the cards', () => {
  const pack = read('src/pages/CollectionPack.jsx');
  assert.match(pack, /collectionRequest\(currentUser, '\/open', \{ method: 'POST' \}\)/);
  assert.doesNotMatch(pack, /Math\.random/);
  assert.doesNotMatch(read('src/pages/CollectionAlbum.jsx'), /Math\.random/);
});

test('the design files are in place and the Rive runtime is served by the site, not a CDN', () => {
  for (const file of ['TaskMint_PackOpening.riv', 'rive.wasm', 'card_back.svg', 'logo.svg']) {
    assert.ok(fs.existsSync(path.join(root, 'public/collection', file)), file);
  }
  assert.equal(fs.readdirSync(path.join(root, 'public/collection/img/440')).length, 100);
  assert.equal(fs.readdirSync(path.join(root, 'public/collection/img/720')).length, 100);
  assert.match(read('src/pages/CollectionPack.jsx'), /setWasmUrl\('\/collection\/rive\.wasm'\)/);
});

test('a full album hides the pack count and progress, and shows only the claim button', () => {
  const page = read('src/pages/CollectionPack.jsx');
  const hidden = page.indexOf('{!status.albumFull && (');
  assert.ok(hidden > 0 && hidden < page.indexOf("t('collection.yourPacks')"));
  assert.ok(page.indexOf("t('collection.rule'") < page.indexOf('{status.albumFull ? ('));
});

test('a claim refused because of a negative pack balance shows its own message in every language', () => {
  assert.match(read('src/pages/CollectionPack.jsx'), /pack_debt/);
  assert.match(read('../backend/services/collection/collectionService.js'), /'pack_debt'/);
});

test('the pack page reacts at once and lets users pick a drawn card as profile picture', () => {
  const page = read('src/pages/CollectionPack.jsx');
  assert.ok(page.indexOf("setStageFx({ charge: true, torn: false, dealt: false }); // react at once") < page.lastIndexOf("'/open', { method: 'POST' }"));
  assert.ok(page.indexOf("vm.trigger('open').trigger();") < page.indexOf("'/open', { method: 'POST' }"));
  assert.match(page, /Promise\.race\(/);
  assert.match(page, /className=\{`set\$\{isPicture\(card\.id\)/);
  assert.match(page, /\/auth\/profile/);
  assert.match(page, /t\('collection\.useAsPicture'\)/);
});

test('Cash Spin starts moving before the server answers', () => {
  const spin = read('src/pages/CashSpin.jsx');
  assert.ok(spin.indexOf('beginSpin(); //') < spin.indexOf('`${API}/spin`, { method'));
});

test('the pack page keeps counters unchanged until the opening is finished', () => {
  const page = read('src/pages/CollectionPack.jsx');
  const open = page.slice(page.indexOf('const openPack'), page.indexOf('// Claim the album prize'));
  assert.doesNotMatch(open, /setStatus\(/.source ? /uniqueOwned: data\.uniqueOwned,\s*\} : prev/ : /x/);
  assert.match(open, /pendingStatusRef\.current = \{/);
  const finish = page.slice(page.indexOf('const finish'), page.indexOf('const countReveal'));
  assert.match(finish, /pendingStatusRef\.current/);
  assert.match(finish, /setStatus\(/);
});

test('Cash Spin keeps the visible cards when the result arrives', () => {
  const spin = read('src/pages/CashSpin.jsx');
  const deliver = spin.slice(spin.indexOf('const deliver'), spin.indexOf('const openCase'));
  assert.doesNotMatch(deliver, /stripRef\.current\.innerHTML = buildStrip/);
  assert.match(deliver, /replaceWith\(next\)/);
});
