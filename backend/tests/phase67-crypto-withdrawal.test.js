const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  COIN_CATALOG, MAX_ENABLED_COINS, cryptoConfig, cryptoOptions, checkAddress, quoteCrypto, createCryptoWithdrawal,
} = require('../services/payouts/cryptoCoins');
const { WithdrawalError } = require('../services/payouts/withdrawal');
const { NowPaymentsError } = require('../services/payouts/nowpaymentsClient');
const { rowOf, HEADER } = require('../services/payouts/export');
const { sanitizePublicWithdrawal } = require('../utils/earningFeed');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const ADDRESS = {
  ltcLegacy: 'LbTjMGN7gELw4KbeyQf6cTCq859hD18guE',
  btc: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq',
  eth: '0x52908400098527886E0F7030069857D2E4169EE7',
  usdttrc20: 'TEmGwPeRTPiLFLVfBxXkSP91yc5GMNQhfS',
  doge: 'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L',
};

// settings as the Settings model would hand them over
const settingsWith = (crypto, extra = {}) => ({ coinsPerUSD: 1000, cryptoPayouts: crypto, ...extra });
const on = (...ids) => settingsWith({
  enabled: true,
  autoLimitUSD: 0, // these tests are about the request; the automatic payout is tested in phase68
  coins: ids.map((id) => ({ id, enabled: true, minUSD: 1, feePercent: 5 })),
});

// Fake database pieces, the same shape the Tremendous tests use.
function fakeDeps({ balance = 100000, client } = {}) {
  const calls = { users: [], created: [] };
  const User = {
    async findOneAndUpdate(filter, update) {
      calls.users.push({ filter, update });
      if (balance < filter.walletBalance.$gte) return null;
      balance += update.$inc.walletBalance;
      return { _id: filter._id, walletBalance: balance };
    },
  };
  const Transaction = {
    async create(docs) { calls.created.push(...docs); return docs.map((d, i) => ({ ...d, _id: `tx${calls.created.length - docs.length + i + 1}` })); },
  };
  const session = { async withTransaction(fn) { await fn(); }, async endSession() {} };
  return { calls, deps: { User, Transaction, startSession: async () => session, env: {}, ...(client && { client }) } };
}
const user = (walletBalance = 100000) => ({ _id: 'u1', walletBalance });

test('defaults: switch off, only Litecoin, never more than the maximum', () => {
  const none = cryptoConfig({});
  assert.equal(none.enabled, false);
  assert.deepEqual(none.enabledCoins.map((c) => c.id), ['ltc']);
  assert.equal(none.coins.length, COIN_CATALOG.length); // the admin card lists all known coins
  assert.deepEqual(cryptoOptions({ coinsPerUSD: 1000 }), { enabled: false });

  const six = cryptoConfig(on(...COIN_CATALOG.map((c) => c.id)));
  assert.equal(MAX_ENABLED_COINS, 8);
  assert.equal(six.enabledCoins.length, Math.min(COIN_CATALOG.length, MAX_ENABLED_COINS)); // catalog order, Solana included
  assert.ok(six.enabledCoins.some((c) => c.id === 'sol'));
  // unknown ids are dropped, bad numbers fall back to the defaults
  const odd = cryptoConfig(settingsWith({ enabled: true, coins: [{ id: 'shib', enabled: true }, { id: 'btc', enabled: true, minUSD: 'x', feePercent: 99 }] }));
  assert.deepEqual(odd.enabledCoins.map((c) => c.id), ['btc']);
  assert.equal(odd.enabledCoins[0].minUSD, 1);
  assert.equal(odd.enabledCoins[0].feePercent, 5);
  assert.equal(odd.autoLimitUSD, 5);
  assert.equal(odd.autoDailyUSD, 10);
});

test('what users see: enabled coins with minimum and fee, nothing else', () => {
  const options = cryptoOptions(on('ltc', 'eth'));
  assert.equal(options.enabled, true);
  assert.equal(options.coinsPerUSD, 1000);
  assert.deepEqual(options.coins.map((c) => Object.keys(c).sort()), [
    ['feePercent', 'id', 'label', 'minUSD', 'network', 'symbol'],
    ['feePercent', 'id', 'label', 'minUSD', 'network', 'symbol'],
  ]);
  assert.equal(cryptoOptions(settingsWith({ enabled: false, coins: [] })).enabled, false);
});

test('address format per coin', () => {
  assert.equal(checkAddress('ltc', ADDRESS.ltcLegacy), true);
  assert.equal(checkAddress('ltc', ADDRESS.btc), false); // a Bitcoin address is no Litecoin address
  assert.equal(checkAddress('btc', ADDRESS.btc), true);
  assert.equal(checkAddress('eth', ADDRESS.eth), true);
  assert.equal(checkAddress('eth', ADDRESS.eth.slice(0, -1)), false);
  assert.equal(checkAddress('usdttrc20', ADDRESS.usdttrc20), true);
  assert.equal(checkAddress('trx', ADDRESS.usdttrc20), true);
  assert.equal(checkAddress('doge', ADDRESS.doge), true);
  assert.equal(checkAddress('doge', ADDRESS.eth), false);
  for (const bad of ['', '   ', null, undefined, 123, 'x'.repeat(200)]) assert.equal(checkAddress('btc', bad), false, String(bad));
  assert.equal(checkAddress('shib', ADDRESS.btc), false);
  assert.equal(checkAddress('BTC', `  ${ADDRESS.btc}  `), true); // case of the id and spaces around the address do not matter
});

test('quote: minimum on the requested coins, fee taken out of them', () => {
  const coin = { label: 'Litecoin', minUSD: 1, feePercent: 5 };
  assert.deepEqual(quoteCrypto(coin, 2000, { coinsPerUSD: 1000 }), { total: 2000, net: 1900, fee: 100, usd: 1.9 });
  assert.deepEqual(quoteCrypto(coin, 1001, { coinsPerUSD: 1000 }), { total: 1001, net: 950, fee: 51, usd: 0.95 }); // fee rounds up
  assert.throws(() => quoteCrypto(coin, 999, { coinsPerUSD: 1000 }), /Minimum withdrawal for Litecoin is 1,000 Coins/);
  for (const bad of [0, -5, 1.5, 'abc', null, undefined]) assert.throws(() => quoteCrypto(coin, bad, { coinsPerUSD: 1000 }), WithdrawalError, String(bad));
  assert.throws(() => quoteCrypto(coin, 5000, { coinsPerUSD: 0 }), WithdrawalError);
});

test('a request is saved as pending, the coins leave the wallet, nothing is sent', async () => {
  const { calls, deps } = fakeDeps();
  const out = await createCryptoWithdrawal({ settings: on('ltc', 'eth'), user: user(), body: { coin: 'ltc', amount: 5000, payoutDestination: ` ${ADDRESS.ltcLegacy} ` } }, deps);
  assert.equal(calls.users.length, 1);
  assert.deepEqual(calls.users[0].update, { $inc: { walletBalance: -5000 } });
  const tx = calls.created[0];
  assert.equal(tx.status, 'pending');
  assert.equal(tx.transactionType, 'withdrawal');
  assert.equal(tx.method, 'litecoin'); // Litecoin stays in its old family
  assert.equal(tx.amount, -4750);
  assert.equal(tx.fee, 250);
  assert.equal(tx.payoutDestination, ADDRESS.ltcLegacy);
  // usd and auto are saved for the automatic payout (Phase 3); no NOWPayments values in .env = never automatic
  assert.equal(tx.metadata.crypto.auto, false);
  assert.ok(tx.metadata.crypto.usd > 0);
  const { usd, auto, ...shape } = tx.metadata.crypto;
  assert.deepEqual(shape, { coin: 'ltc', symbol: 'LTC', label: 'Litecoin', network: 'Litecoin', address: ADDRESS.ltcLegacy });
  assert.equal(tx.metadata.coinsPerUSD, 1000);
  assert.equal(tx.metadata.feePercent, 5);
  assert.equal(tx.metadata.payout, undefined); // Phase 3 writes that, not now
  assert.equal(out.user.walletBalance, 95000);
  assert.equal(out.quote.net, 4750);

  const eth = fakeDeps();
  await createCryptoWithdrawal({ settings: on('ltc', 'eth'), user: user(), body: { coin: 'ETH', amount: 3000, payoutDestination: ADDRESS.eth } }, eth.deps);
  assert.equal(eth.calls.created[0].method, 'crypto');
  assert.equal(eth.calls.created[0].metadata.crypto.coin, 'eth');
  assert.match(eth.calls.created[0].description, /Ethereum/);
});

test('refused requests change nothing', async () => {
  const attempt = async (settings, body, { balance, client } = {}) => {
    const fake = fakeDeps({ balance, client });
    let error;
    try { await createCryptoWithdrawal({ settings, user: user(balance), body }, fake.deps); } catch (err) { error = err; }
    assert.ok(error instanceof WithdrawalError, `expected a WithdrawalError, got ${error}`);
    assert.equal(fake.calls.created.length, 0, 'no transaction written');
    assert.equal(fake.calls.users.length, 0, 'no coins taken');
    return error;
  };
  const good = { coin: 'ltc', amount: 5000, payoutDestination: ADDRESS.ltcLegacy };

  await attempt(settingsWith({ enabled: false, coins: [{ id: 'ltc', enabled: true }] }), good); // switch off
  await attempt(on('ltc'), { ...good, coin: 'btc', payoutDestination: ADDRESS.btc }); // coin not switched on
  await attempt(on('ltc'), { ...good, coin: 'shib' });
  await attempt(on('ltc'), { ...good, coin: undefined });
  await attempt(on('ltc'), { ...good, payoutDestination: ADDRESS.btc }); // wrong address for this coin
  await attempt(on('ltc'), { ...good, payoutDestination: '' });
  await attempt(on('ltc'), { ...good, amount: 500 }); // below the minimum
  await attempt(on('ltc'), { ...good, amount: 12.5 });
  await attempt(on('ltc'), { ...good, amount: 5000 }, { balance: 4999 }); // not enough balance

  // a coin that is not switched on never gets through
  await attempt(on('ltc', 'btc', 'eth', 'usdttrc20'), { coin: 'doge', amount: 5000, payoutDestination: ADDRESS.doge });
});

test('the provider checks the address before any coin leaves the wallet', async () => {
  const good = { coin: 'ltc', amount: 5000, payoutDestination: ADDRESS.ltcLegacy };
  const asked = [];

  // valid: goes through, and the provider was asked with the coin id
  const valid = fakeDeps({ client: { async validateAddress(args) { asked.push(args); return true; } } });
  await createCryptoWithdrawal({ settings: on('ltc'), user: user(), body: good }, valid.deps);
  assert.deepEqual(asked, [{ address: ADDRESS.ltcLegacy, currency: 'ltc' }]);
  assert.equal(valid.calls.created.length, 1);

  // invalid: refused, nothing taken
  const invalid = fakeDeps({ client: { async validateAddress() { return false; } } });
  await assert.rejects(() => createCryptoWithdrawal({ settings: on('ltc'), user: user(), body: good }, invalid.deps),
    (err) => err instanceof WithdrawalError && /valid Litecoin address/.test(err.message));
  assert.equal(invalid.calls.users.length, 0);
  assert.equal(invalid.calls.created.length, 0);

  // unreachable: refused with 503, never guessed
  const down = fakeDeps({ client: { async validateAddress() { throw new NowPaymentsError('No answer from NOWPayments (TimeoutError)'); } } });
  await assert.rejects(() => createCryptoWithdrawal({ settings: on('ltc'), user: user(), body: good }, down.deps),
    (err) => err instanceof WithdrawalError && err.status === 503);
  assert.equal(down.calls.users.length, 0);

  // an error that is not the provider's is not hidden
  const broken = fakeDeps({ client: { async validateAddress() { throw new TypeError('bug'); } } });
  await assert.rejects(() => createCryptoWithdrawal({ settings: on('ltc'), user: user(), body: good }, broken.deps), TypeError);

  // not configured (no env values): the local check is all there is
  const local = fakeDeps();
  await createCryptoWithdrawal({ settings: on('ltc'), user: user(), body: good }, local.deps);
  assert.equal(local.calls.created.length, 1);
});

test('a concurrent balance change cancels the request', async () => {
  const fake = fakeDeps({ balance: 100000 });
  const racing = { ...fake.deps, User: { async findOneAndUpdate() { return null; } } };
  await assert.rejects(() => createCryptoWithdrawal({ settings: on('ltc'), user: user(), body: { coin: 'ltc', amount: 5000, payoutDestination: ADDRESS.ltcLegacy } }, racing),
    (err) => err instanceof WithdrawalError && err.status === 409);
  assert.equal(fake.calls.created.length, 0);
});

test('export: a crypto row shows the coin, the address and the TXID in a row of the right length', () => {
  const tx = {
    _id: 'tx9', method: 'crypto', amount: -4750, fee: 250, status: 'completed', payoutDestination: ADDRESS.eth,
    userId: { _id: 'u1', email: 'u@test.local' },
    metadata: { coinsPerUSD: 1000, paidAt: '2026-12-20T10:00:00.000Z', txid: 'abc123def456abc123def456', crypto: { coin: 'eth', symbol: 'ETH', label: 'Ethereum', address: ADDRESS.eth } },
  };
  const cells = rowOf(tx, { coinsPerUSD: 1000, rates: new Map() });
  assert.equal(cells.length, HEADER.length);
  assert.equal(cells[4], 'Geldauszahlung');
  assert.equal(cells[5], 'Krypto');
  assert.equal(cells[6], 'Ethereum (ETH)');
  assert.equal(cells[7], ADDRESS.eth);
  assert.equal(cells[HEADER.indexOf('Blockchain-TxID')], 'abc123def456abc123def456');
  assert.equal(cells[HEADER.indexOf('Gebühr (Coins)')], 250); // crypto fees are kept by TaskMint
  // the old Litecoin row is unchanged
  const ltc = rowOf({ ...tx, method: 'litecoin', metadata: { ...tx.metadata, crypto: undefined } }, { coinsPerUSD: 1000, rates: new Map() });
  assert.equal(ltc[6], 'Litecoin (LTC)');
  assert.equal(ltc[HEADER.indexOf('Blockchain-TxID')], 'abc123def456abc123def456');
});

test('live feed: the coin name is public, the wallet address never', () => {
  const doc = {
    _id: 'tx9', transactionType: 'withdrawal', method: 'crypto', amount: -4750, payoutDestination: ADDRESS.eth, fee: 250,
    description: `Withdrawal via Ethereum — ${ADDRESS.eth}`,
    metadata: { crypto: { coin: 'eth', label: 'Ethereum', address: ADDRESS.eth }, coinsPerUSD: 1000 },
  };
  const out = sanitizePublicWithdrawal(doc);
  assert.equal(out.metadata.brand, 'Ethereum');
  assert.equal(out.payoutDestination, undefined);
  assert.ok(!JSON.stringify(out).includes(ADDRESS.eth));
  assert.equal(sanitizePublicWithdrawal({ ...doc, method: 'giftcard', metadata: { brand: 'Amazon' } }).metadata.brand, 'Amazon');
});

test('wiring: model, wallet route, settings route and approve rule', () => {
  assert.match(read('models/Transaction.js'), /'litecoin', 'crypto', 'paypal'/);
  const settings = read('models/Settings.js');
  assert.match(settings, /cryptoPayouts: \{\s*enabled: \{ type: Boolean, default: false \}/); // switch off by default

  const wallet = read('routes/wallet.js');
  assert.match(wallet, /router\.get\('\/crypto-options', verifyToken/);
  const coinBranch = wallet.indexOf('if (req.body.coin)');
  assert.ok(coinBranch > 0);
  assert.ok(coinBranch < wallet.indexOf('if (req.body.productId)'), 'the coin branch comes before the Tremendous branch');
  assert.ok(coinBranch < wallet.indexOf("if (!method || !amount || !payoutDestination)"), 'and before the old Litecoin path, which stays as it was');
  assert.match(wallet, /const methodConfig = settings\.withdrawalMethods\.find/); // old path still there

  const admin = read('routes/admin.js');
  assert.match(admin, /At most \$\{MAX_ENABLED_COINS\} coins can be switched on/);
  assert.ok(admin.indexOf('MAX_ENABLED_COINS) {') < admin.indexOf("settings.set('tremendousPayouts'"), 'the 4-coin check runs before any setting changes');
  assert.match(admin, /const isCryptoPayout = tx\.method === 'litecoin' \|\| tx\.method === 'crypto';/);
  assert.ok(admin.indexOf('isCryptoPayout && !viaProvider && !txidValid') < admin.indexOf("claimAdminAction(tx._id, 'approve'"), 'TXID is checked before the claim');
  assert.match(admin, /\.\.\.\(isCryptoPayout && \{ txid \}\)/);

  // nothing sends a payout in this phase
  assert.ok(!/createPayout|verifyPayout/.test(read('services/payouts/cryptoCoins.js')));
});

test('the 8th coin: USDC on Solana is in the catalog, uses the Solana address format and the NOWPayments code usdcsol', () => {
  assert.equal(COIN_CATALOG.length, 8);
  const sol = '7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV';
  assert.equal(checkAddress('usdcsol', sol), true);
  assert.equal(checkAddress('usdcsol', 'not-an-address'), false);
  assert.equal(checkAddress('usdcsol', ADDRESS.eth), false);
  assert.equal(MAX_ENABLED_COINS >= COIN_CATALOG.length, true); // all 8 can be on at once
});
