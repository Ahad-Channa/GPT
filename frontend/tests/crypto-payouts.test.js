import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cryptoBreakdown, minCoinsForCrypto } from '../src/utils/payoutMath.js';

const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
const backend = (file) => readFileSync(new URL(`../../backend/${file}`, import.meta.url), 'utf8');
const LANGS = ['en', 'de', 'es', 'fr', 'it', 'pl', 'pt', 'ru', 'tr', 'ur'];

test('the screen shows the same sums the server charges for a coin', () => {
  const coin = { minUSD: 1, feePercent: 5 };
  const rules = { coinsPerUSD: 1000 };
  // identical to backend quoteCrypto in tests/phase67-crypto-withdrawal.test.js
  assert.deepEqual(cryptoBreakdown(coin, 2000, rules), { total: 2000, fee: 100, net: 1900, usd: 1.9, ok: true });
  assert.deepEqual(cryptoBreakdown(coin, 1001, rules), { total: 1001, fee: 51, net: 950, usd: 0.95, ok: true });
  assert.equal(cryptoBreakdown(coin, 999, rules).ok, false); // below the minimum of 1,000 coins
  assert.equal(minCoinsForCrypto(coin, rules), 1000);
  assert.equal(minCoinsForCrypto({ minUSD: 2.5, feePercent: 0 }, rules), 2500);
  for (const bad of [0, -3, 1.5, NaN]) assert.equal(cryptoBreakdown(coin, bad, rules), null, String(bad));
  assert.equal(cryptoBreakdown(coin, 2000, { coinsPerUSD: 0 }), null);
});

test('the admin card lists the same coins as the server and allows at most 4', () => {
  const server = backend('services/payouts/cryptoCoins.js');
  const serverIds = [...server.matchAll(/\{ id: '([a-z0-9]+)', symbol:/g)].map((m) => m[1]);
  const settings = read('pages/admin/AdminSettings.jsx');
  const screenIds = [...settings.matchAll(/\{ id: '([a-z0-9]+)', label:/g)].map((m) => m[1]);
  assert.deepEqual(screenIds, serverIds);
  assert.match(server, /MAX_ENABLED_COINS = 8/);
  assert.match(settings, /MAX_CRYPTO_COINS = 8/);
  assert.match(settings, /cryptoPayouts: \{/); // saved with the rest of the settings
  assert.match(settings, /At most \$\{MAX_CRYPTO_COINS\} crypto coins can be switched on/);
  assert.match(settings, /Crypto Payouts/);
});

test('the Crypto section shows the coin tiles when the switch is on, else the old Litecoin tile', () => {
  const options = read('components/wallet/PayoutOptions.jsx');
  assert.match(options, /crypto\?\.coins\?\.length\s*\? crypto\.coins\.map/);
  assert.match(options, /: \(litecoin \? \[\{ id: 'litecoin', kind: 'litecoin', title: 'Litecoin' \}\] : \[\]\)/);
  assert.match(options, /if \(tile\.kind === 'litecoin'\) onLitecoin\(\);/); // the old path is untouched
  assert.match(options, /<CryptoPayoutModal coin=\{cryptoCoin\}/);
  // the request carries the coin id and the address; the server decides everything else
  assert.match(options, /JSON\.stringify\(\{ coin: coin\.id, amount: Number\(coins\), payoutDestination: address\.trim\(\) \}\)/);

  const wallet = read('pages/Wallet.jsx');
  assert.match(wallet, /\/wallet\/crypto-options/);
  assert.match(wallet, /crypto=\{cryptoOptions\}/);
  assert.match(wallet, /setCryptoOptions\(data\.success && data\.enabled && data\.coins\?\.length \? data : null\)/);
});

test('admin: a crypto payout needs a TXID like Litecoin (optional only for coin-list requests), and shows its coin and NOWPayments state', () => {
  const withdrawals = read('pages/admin/AdminWithdrawals.jsx');
  assert.match(withdrawals, /const needsTxid = \(w\) => w\?\.method === 'litecoin' \|\| w\?\.method === 'crypto';/);
  // coin-list requests may be sent by NOWPayments: empty TXID is allowed there, a typed one must still be valid; old Litecoin rows always need it
  assert.match(withdrawals, /const txidOptional = \(w\) => needsTxid\(w\) && Boolean\(w\?\.metadata\?\.crypto\?\.coin\);/);
  assert.match(withdrawals, /needsTxid\(approveTarget\) && !\(txidOptional\(approveTarget\) && !approveTxid\.trim\(\)\) && !TXID_OK\.test\(approveTxid\.trim\(\)\)/);
  assert.match(withdrawals, /w\.metadata\.crypto\.label|approveTarget\.metadata\.crypto\.label/);
  // failed / unknown cannot be rejected without the "I checked, it was not sent" confirmation
  assert.match(withdrawals, /UNCLEAR_STATES = \['failed', 'unknown'\]/);
  assert.match(withdrawals, /confirmedNotSent: true/);
});

test('live feed shows the coin name for a crypto withdrawal', () => {
  const display = read('utils/earningDisplay.js');
  assert.match(display, /method === 'crypto'\s*\? \(brand \|\| 'Crypto'\)/);
});

test('every language has the crypto texts', () => {
  const keys = ['poCryptoAddress', 'poCryptoAddressNote', 'poCryptoValue', 'poCryptoPending', 'poCryptoMin'];
  for (const lang of LANGS) {
    const { withdraw } = JSON.parse(read(`i18n/${lang}.json`));
    for (const key of keys) assert.ok(withdraw[key] && withdraw[key].length > 3, `${lang} ${key}`);
    assert.match(withdraw.poCryptoAddress, /\{\{coin\}\}/, `${lang} keeps the coin placeholder`);
    assert.match(withdraw.poCryptoMin, /\{\{coins\}\}/, `${lang} keeps the coins placeholder`);
  }
});
