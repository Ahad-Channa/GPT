import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { payoutBreakdown, minCoinsFor } from '../src/utils/payoutMath.js';

const rules = { coinsPerUSD: 1000, feePercent: 5, minUSD: 1 };
const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');

test('the screen shows the same sums the server charges', () => {
  const fixed = { fixed: [10], rate: 0.8, currency: 'EUR' };
  assert.deepEqual(payoutBreakdown(fixed, { value: 10 }, rules), { total: 13158, fee: 658, value: 10, ok: true });
  const range = { range: { min: 0.01, max: 100 }, rate: 1, currency: 'USD' };
  assert.deepEqual(payoutBreakdown(range, { coins: 2000 }, rules), { total: 2000, fee: 100, value: 1.9, ok: true });
  assert.equal(payoutBreakdown(range, { coins: 1000 }, rules).ok, false);
  assert.equal(payoutBreakdown(range, { coins: minCoinsFor(range, rules) }, rules).ok, true);
});

test('all options sit on the withdraw page; the old cards stay while the switch is off', () => {
  const wallet = read('pages/Wallet.jsx');
  assert.match(wallet, /\{payout && \(/);
  assert.match(wallet, /\{payout === false && \(\s+<motion\.div/);
  assert.match(wallet, /books=\{booksVisible \? books : \[\]\}/);
  assert.match(wallet, /data\.success && data\.enabled \? data : false/);
  assert.doesNotMatch(read('components/wallet/PayoutOptions.jsx'), /selectYourCountry/);
});

test('every language has the new texts', () => {
  const keys = ['poLimits', 'poFee', 'poEmailNote', 'poBack', 'poClose', 'poSent', 'poPending', 'poFailed', 'poNone'];
  for (const lang of ['en', 'de', 'es', 'fr', 'it', 'pl', 'pt', 'ru', 'tr', 'ur']) {
    const { withdraw } = JSON.parse(read(`i18n/${lang}.json`));
    for (const key of keys) assert.ok(withdraw[key], `${lang} ${key}`);
  }
});
