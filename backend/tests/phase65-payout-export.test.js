const test = require('node:test');
const assert = require('node:assert/strict');
const { parseRange, toCsv, csvCell, rowOf, selectRows, ratesNeeded, localStamp, HEADER, MAX_DAYS } = require('../services/payouts/export');

test('date range: inclusive Berlin days (winter and summer time), rejects bad input', () => {
  const r = parseRange('2026-12-01', '2026-12-31');
  assert.equal(r.start.toISOString(), '2026-11-30T23:00:00.000Z', 'Berlin winter = UTC+1');
  assert.equal(r.end.toISOString(), '2026-12-31T22:59:59.999Z');
  assert.equal(parseRange('2026-07-05', '2026-07-05').start.toISOString(), '2026-07-04T22:00:00.000Z', 'summer = UTC+2');
  assert.equal(parseRange('2026-07-05', '2026-07-05').end.toISOString(), '2026-07-05T21:59:59.999Z');
  assert.equal(parseRange('2026-03-29', '2026-03-29').end.toISOString(), '2026-03-29T21:59:59.999Z', 'day the clocks change (23 hours)');
  assert.equal(parseRange('2026-02-31', '2026-03-01'), null, 'impossible date');
  assert.equal(parseRange('2026-12-05', '2026-12-01'), null, 'reversed');
  assert.equal(parseRange('2026-1-1', '2026-12-01'), null, 'format');
  assert.equal(parseRange(undefined, '2026-12-01'), null, 'missing');
  assert.equal(parseRange(['2026-12-01'], '2026-12-02'), null, 'array query');
  assert.equal(parseRange('2025-01-01', '2026-06-01'), null, 'longer than a year');
  assert.ok(parseRange('2025-06-01', '2025-06-01'), 'one day ok');
  assert.ok(MAX_DAYS >= 366);
  assert.equal(localStamp(new Date('2026-12-10T23:30:00Z')), '2026-12-11 00:30');
  assert.equal(localStamp(new Date('2026-07-10T23:30:00Z')), '2026-07-11 01:30');
});

test('csv: semicolon cells, quotes, no line breaks inside a cell, blocks spreadsheet formulas', () => {
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell('a;b'), '"a;b"');
  assert.equal(csvCell('a,b'), 'a,b', 'a comma is no separator any more');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('line\nbreak'), 'line break');
  assert.equal(csvCell('Order:\r\nSo viel\nStrasse 1'), 'Order: So viel Strasse 1');
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('+1'), "'+1");
  assert.equal(csvCell('-5'), "'-5");
  assert.equal(csvCell('@sum'), "'@sum");
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(0), '0');
});

const tremendousTx = {
  _id: 't1', createdAt: new Date('2026-12-10T10:00:00Z'), updatedAt: new Date('2026-12-10T10:00:05Z'), amount: -2000, fee: 100, status: 'completed',
  method: 'giftcard', payoutDestination: 'a@b.de', description: 'Withdrawal via Gift Card — a@b.de', userId: { _id: 'u1', email: 'a@b.de' },
  metadata: {
    tremendous: { productName: 'Amazon.de', country: 'DE', usd: 2.1, value: 2, currency: 'EUR', auto: true },
    payout: { orderId: 'o1', externalId: 't1', state: 'sent' },
    approvedBy: 'admin@x', approvedAt: '2026-12-10T11:00:00.000Z',
  },
};

test('csv: BOM, clean header, a Tremendous payout is one row of single values', () => {
  const csv = toCsv([tremendousTx]);
  assert.equal(csv.charCodeAt(0), 0xfeff, 'BOM so Excel reads umlauts');
  const [head, row] = csv.slice(1).split('\r\n');
  assert.equal(head, HEADER.join(';'));
  assert.equal(row, '2026-12-10 12:00;t1;u1;a@b.de;Geldauszahlung;Gutschein;Amazon.de;a@b.de;2;EUR;2;;;Tremendous (EUR);2000;;o1;;admin@x;');
  assert.ok(!HEADER.some((h) => /IP|Adresse|Gerät/i.test(h)), 'no IP, address or device column');
});

test('rows: only successful payouts, by payout day, oldest first', () => {
  const range = parseRange('2026-12-10', '2026-12-10');
  const mk = (id, extra) => ({ ...tremendousTx, _id: id, ...extra });
  const pick = (list) => selectRows(list, range).map((t) => t._id);
  assert.deepEqual(pick([tremendousTx]), ['t1']);
  for (const status of ['pending', 'rejected', 'failed', 'hold', 'reversed']) assert.deepEqual(pick([mk('x', { status })]), [], status);
  assert.deepEqual(pick([mk('x', { metadata: { ...tremendousTx.metadata, payout: { state: 'failed' } } })]), [], 'Tremendous not sent');
  assert.deepEqual(pick([mk('x', { metadata: { ...tremendousTx.metadata, payout: { state: 'sending' } } })]), [], 'Tremendous still sending');
  // Requested on the 9th, paid out on the 10th: counts on the 10th.
  assert.deepEqual(pick([mk('late', { createdAt: new Date('2026-12-09T10:00:00Z') })]), ['late']);
  // Requested on the 10th, paid out on the 11th: not in this range.
  assert.deepEqual(pick([mk('next', { metadata: { ...tremendousTx.metadata, approvedAt: '2026-12-11T09:00:00.000Z' } })]), []);
  // No approvedAt (old or automatic row): last change decides.
  assert.deepEqual(pick([mk('auto', { metadata: { tremendous: tremendousTx.metadata.tremendous, payout: { state: 'sent' } } })]), ['auto']);
  // Berlin midnight: 23:30 UTC on the 10th is already the 11th in Berlin.
  assert.deepEqual(pick([mk('edge', { metadata: { ...tremendousTx.metadata, approvedAt: '2026-12-10T23:30:00.000Z' } })]), []);
  const order = selectRows([mk('b', { metadata: { ...tremendousTx.metadata, approvedAt: '2026-12-10T15:00:00.000Z' } }), mk('a')], range).map((t) => t._id);
  assert.deepEqual(order, ['a', 'b']);
});

test('csv: manual payouts (PayPal, Litecoin) use coins / rate in USD and the right recipient', () => {
  const base = { createdAt: new Date('2026-12-10T10:00:00Z'), status: 'completed', userId: { _id: 'u2', email: 'p@x.de' }, metadata: { approvedBy: 'adm', approvedAt: '2026-12-10T12:00:00.000Z', coinsPerUSD: 1000 } };
  const rates = new Map([['USD|2026-12-10', { rate: 1.25, day: '2026-12-10' }]]);
  const pp = rowOf({ ...base, _id: 'p1', amount: -5000, fee: 250, method: 'paypal', payoutDestination: 'pay@x.de', description: 'Withdrawal via PayPal — pay@x.de' }, { rates });
  assert.deepEqual(pp, ['2026-12-10 13:00', 'p1', 'u2', 'p@x.de', 'Geldauszahlung', 'PayPal', 'PayPal', 'pay@x.de', '5', 'USD', '4', '1,25', '2026-12-10', 'EZB Referenzkurs (Coin-Wert)', 5000, '', '', '', 'adm', '']);
  const ltc = rowOf({ ...base, _id: 'l1', amount: -10000, fee: 0, method: 'litecoin', payoutDestination: 'ltc1qabc' });
  assert.deepEqual(ltc.slice(4, 10), ['Geldauszahlung', 'Krypto', 'Litecoin (LTC)', 'ltc1qabc', '10', 'USD']);
  assert.equal(csvCell(ltc[8]), '10');
});

test('csv: a book is a payout in kind with the recipient name, no address, empty money fields never invented', () => {
  const tx = { _id: 'b1', createdAt: new Date('2026-12-10T10:00:00Z'), status: 'completed', method: 'book', amount: -3000, fee: 0, payoutDestination: 'Mein Buch', description: 'Book Order: Mein Buch', userId: { _id: 'u3', email: 'r@x.de' }, metadata: { approvedAt: '2026-12-10T12:00:00.000Z' } };
  const order = { fullName: 'Max Muster', bookTitle: 'Mein Buch', address: 'Strasse 1', city: 'Berlin', zipcode: '10115' };
  const row = rowOf(tx, { order, coinsPerUSD: 1000 });
  assert.deepEqual(row.slice(4, 10), ['Sachauszahlung', 'Buch', 'Mein Buch', 'Max Muster', '3', 'USD']);
  assert.ok(!row.join(' ').includes('Strasse'), 'no home address');
  const noOrder = rowOf(tx, { coinsPerUSD: 0 });
  assert.equal(noOrder[7], '', 'recipient missing stays empty');
  assert.equal(noOrder[8], '', 'no rate, no value');
});

// Splits one CSV line at ';' outside quotes.
const cellsOf = (line) => { const cells = ['']; let quoted = false; for (const ch of line) { if (ch === '"') quoted = !quoted; if (ch === ';' && !quoted) cells.push(''); else cells[cells.length - 1] += ch; } return cells; };

test('csv: every row has as many cells as the header, no line break in a cell', () => {
  const csv = toCsv([tremendousTx, { ...tremendousTx, _id: 't9', payoutDestination: 'Line\nbreak;x', metadata: { ...tremendousTx.metadata, approvedBy: '=cmd' } }]);
  const lines = csv.slice(1).trimEnd().split('\r\n');
  for (const line of lines) assert.equal(cellsOf(line).length, HEADER.length, 'data, empty and summary lines all have the same cell count');
  assert.ok(lines[2].includes('"Line break;x"'));
  assert.ok(lines[2].includes("'=cmd"));
});

test('feed label: country is never printed twice (Amazon.de DE was shown as "de DE")', () => {
  const { brandLabel } = require('../services/payouts/withdrawal');
  assert.equal(brandLabel('Amazon.de', 'DE'), 'Amazon.de');
  assert.equal(brandLabel('Amazon.co.uk', 'GB'), 'Amazon.co.uk');
  assert.equal(brandLabel('Amazon.com.au', 'AU'), 'Amazon.com.au');
  assert.equal(brandLabel('Steam TR', 'TR'), 'Steam TR');
  assert.equal(brandLabel('Google Play', 'US'), 'Google Play US');
  assert.equal(brandLabel('', 'US'), '');
});

test('phase 2: paidAt is the payout day, before approvedAt and updatedAt', () => {
  const range = parseRange('2026-12-12', '2026-12-12');
  const tx = { ...tremendousTx, metadata: { ...tremendousTx.metadata, paidAt: '2026-12-12T09:00:00.000Z' } };
  assert.deepEqual(selectRows([tx], range).map((t) => t._id), ['t1'], 'paidAt (12th) beats approvedAt (10th)');
  assert.deepEqual(selectRows([tx], parseRange('2026-12-10', '2026-12-10')), []);
  assert.equal(rowOf(tx)[0], '2026-12-12 10:00');
});

test('phase 2: the TXID column is filled for Litecoin only', () => {
  const txid = 'a'.repeat(64);
  const ltc = { _id: 'l1', status: 'completed', method: 'litecoin', amount: -10000, fee: 0, payoutDestination: 'ltc1qabc', userId: 'u2', createdAt: new Date('2026-12-10T10:00:00Z'), metadata: { paidAt: '2026-12-10T12:00:00.000Z', txid, coinsPerUSD: 1000 } };
  const at = HEADER.indexOf('Blockchain-TxID');
  assert.equal(at, HEADER.indexOf('Tremendous Order-ID') + 1);
  assert.equal(rowOf(ltc)[at], txid);
  assert.equal(rowOf({ ...ltc, method: 'paypal' })[at], '');
  assert.equal(rowOf(tremendousTx)[at], '');
  assert.equal(HEADER.length, 20);
  assert.equal(rowOf(ltc).length, 20);
});

// ---- phase 3: EUR ----
const { parseEcbXml, createRateSource, EcbRateError } = require('../services/payouts/eurRate');
// Like the real ECB files, newest first; Sat 2026-12-12 and Sun 2026-12-13 are not published.
const xmlOf = (days) => '<?xml version="1.0" encoding="UTF-8"?><gesmes:Envelope><Cube>'
  + days.map(([day, cubes]) => `<Cube time="${day}">${Object.entries(cubes).map(([c, r]) => `<Cube currency="${c}" rate="${r}"/>`).join('')}</Cube>`).join('')
  + '</Cube></gesmes:Envelope>';
const RECENT = xmlOf([['2026-12-14', { USD: '1.1000', JPY: '170.00', GBP: '0.8500' }], ['2026-12-11', { USD: '1.2500', JPY: '171.00' }], ['2026-12-10', { USD: '1.2000', JPY: '172.00', GBP: '0.8400' }], ['2026-12-09', { USD: 'N/A', JPY: '173.00' }], ['2026-09-25', { USD: '1.1000' }]]);
const FULL = xmlOf([['2026-12-14', { USD: '1.1000' }], ['2026-12-10', { USD: '1.2000' }], ['2026-03-02', { USD: '1.0500' }], ['2026-02-27', { USD: '1.0400' }]]);
// One fake ECB: the 90 day file and the full file are told apart by the address.
const fakeEcb = (counter = { recent: 0, full: 0 }, files = { recent: RECENT, full: FULL }) => async (url) => {
  const which = String(url).includes('90d') ? 'recent' : 'full';
  counter[which] += 1;
  return { ok: true, status: 200, text: async () => files[which] };
};

test('ecb file: parsed per currency, N/A skipped, single and double quotes, bad files refused', () => {
  const r = parseEcbXml(RECENT);
  assert.equal(r.rates.get('USD').get('2026-12-11'), 1.25);
  assert.equal(r.rates.get('USD').has('2026-12-09'), false, 'N/A is no rate');
  assert.equal(r.rates.get('GBP').get('2026-12-10'), 0.84);
  assert.equal(r.oldest, '2026-09-25');
  assert.equal(r.newest, '2026-12-14');
  const daily = "<Cube><Cube time='2026-12-23'><Cube currency='USD' rate='1.0678'/><Cube currency='JPY' rate='172.73'/></Cube></Cube>";
  assert.equal(parseEcbXml(daily).rates.get('USD').get('2026-12-23'), 1.0678);
  assert.throws(() => parseEcbXml(''), EcbRateError);
  assert.throws(() => parseEcbXml('<html>nope</html>'), EcbRateError);
  assert.throws(() => parseEcbXml(xmlOf([['2026-12-10', { JPY: '170' }]])), EcbRateError, 'no USD at all');
});

test('ecb rate: the payout day, else the last published day before it (weekend)', async () => {
  const source = createRateSource({ fetchImpl: fakeEcb() });
  assert.deepEqual(await source.rateFor('USD', '2026-12-10'), { rate: 1.2, day: '2026-12-10' });
  assert.deepEqual(await source.rateFor('USD', '2026-12-12'), { rate: 1.25, day: '2026-12-11' }, 'Saturday uses Friday');
  assert.deepEqual(await source.rateFor('USD', '2026-12-13'), { rate: 1.25, day: '2026-12-11' }, 'Sunday uses Friday');
  assert.equal(await source.rateFor('AED', '2026-12-10'), null, 'currency the ECB does not publish');
});

test('ecb rate: an old payout day loads the full history file, once; recent days never do', async () => {
  const counter = { recent: 0, full: 0 };
  const source = createRateSource({ fetchImpl: fakeEcb(counter) });
  await source.rateFor('USD', '2026-12-10');
  assert.equal(counter.full, 0, 'the 90 day file is enough for a recent day');
  assert.deepEqual(await source.rateFor('USD', '2026-03-02'), { rate: 1.05, day: '2026-03-02' });
  assert.deepEqual(await source.rateFor('USD', '2026-03-01'), { rate: 1.04, day: '2026-02-27' }, 'Sunday before Monday 3/2 uses Friday');
  assert.equal(await source.rateFor('USD', '2025-01-05'), null, 'nothing within 10 days: no rate, nothing guessed');
  assert.equal(counter.full, 1);
});

test('ecb rate: one download is shared and cached; a failed download is an error, not a guess', async () => {
  const counter = { recent: 0, full: 0 };
  const source = createRateSource({ fetchImpl: fakeEcb(counter) });
  await Promise.all([source.rateFor('USD', '2026-12-10'), source.rateFor('GBP', '2026-12-10'), source.rateFor('USD', '2026-12-11')]);
  await source.rateFor('USD', '2026-12-14');
  assert.equal(counter.recent, 1);
  const down = createRateSource({ fetchImpl: async () => { throw new Error('offline'); } });
  await assert.rejects(down.rateFor('USD', '2026-12-10'), EcbRateError);
  const http = createRateSource({ fetchImpl: async () => ({ ok: false, status: 503, text: async () => '' }) });
  await assert.rejects(http.rateFor('USD', '2026-12-10'), EcbRateError);
});

test('ecb rate: a day newer than the cached file loads the new file (after the 30 minute wait)', async () => {
  let clock = 1000;
  const files = { recent: RECENT, full: FULL };
  const source = createRateSource({ fetchImpl: fakeEcb({ recent: 0, full: 0 }, files), now: () => clock });
  assert.equal((await source.rateFor('USD', '2026-12-15')).day, '2026-12-14');
  files.recent = xmlOf([['2026-12-15', { USD: '1.3000' }], ['2026-12-14', { USD: '1.1000' }], ['2026-12-10', { USD: '1.2000' }], ['2026-12-09', { USD: '1.2000' }], ['2026-09-25', { USD: '1.1000' }]]);
  clock += 5 * 60 * 1000;
  assert.equal((await source.rateFor('USD', '2026-12-15')).day, '2026-12-14', 'too soon to ask again');
  clock += 30 * 60 * 1000;
  assert.deepEqual(await source.rateFor('USD', '2026-12-15'), { rate: 1.3, day: '2026-12-15' });
});

test('EUR column: EUR as paid, USD by the ECB rate to the cent, half up, empty when unknown', () => {
  const mk = (extra) => ({ _id: 'x', status: 'completed', method: 'paypal', amount: -1000, fee: 0, userId: 'u', createdAt: new Date('2026-12-10T10:00:00Z'), metadata: { approvedAt: '2026-12-10T12:00:00.000Z', coinsPerUSD: 1000, ...extra } });
  const rates = new Map([['USD|2026-12-10', { rate: 1.2, day: '2026-12-10' }], ['GBP|2026-12-10', { rate: 0.84, day: '2026-12-10' }]]);
  const at = HEADER.indexOf('Betrag EUR');
  assert.deepEqual(HEADER.slice(at, at + 4), ['Betrag EUR', 'Kurs (Währung je EUR)', 'Kursdatum', 'Kursquelle']);
  assert.deepEqual(rowOf(tremendousTx).slice(at, at + 4), ['2', '', '', 'Tremendous (EUR)']);
  // 1 USD / 1.2 = 0.8333 -> 0,83
  assert.deepEqual(rowOf(mk({}), { rates }).slice(at - 2, at + 4), ['1', 'USD', '0,83', '1,2', '2026-12-10', 'EZB Referenzkurs (Coin-Wert)']);
  // Tremendous USD value (not a coin value) 2.50 / 1.2 = 2.0833 -> 2,08 ; source without Coin-Wert
  const tUsd = mk({ tremendous: { productName: 'Steam', value: 2.5, currency: 'USD' }, payout: { state: 'sent' } });
  assert.deepEqual(rowOf({ ...tUsd, method: 'giftcard' }, { rates }).slice(at, at + 4), ['2,08', '1,2', '2026-12-10', 'EZB Referenzkurs']);
  // half up: 0.84 GBP value 1.05 / 0.84 = 1.25 exactly -> 1,25 ; 0.5 / 1.2 = 0.41666 -> 0,42
  const tGbp = mk({ tremendous: { productName: 'Boots', value: 1.05, currency: 'GBP' }, payout: { state: 'sent' } });
  assert.equal(rowOf({ ...tGbp, method: 'giftcard' }, { rates })[at], '1,25');
  assert.equal(rowOf({ ...tUsd, metadata: { ...tUsd.metadata, tremendous: { value: 0.5, currency: 'USD' } }, method: 'giftcard' }, { rates })[at], '0,42');
  // no rate for the currency: empty and says why, never guessed
  const tAed = mk({ tremendous: { value: 10, currency: 'AED' }, payout: { state: 'sent' } });
  assert.deepEqual(rowOf({ ...tAed, method: 'giftcard' }, { rates }).slice(at, at + 4), ['', '', '', 'Kein EZB-Kurs für AED']);
  // no amount at all
  assert.deepEqual(rowOf(mk({ coinsPerUSD: 0 }), { coinsPerUSD: 0, rates }).slice(at - 2, at + 4), ['', '', '', '', '', '']);
});

test('which rates a range needs: one per currency and Berlin day, none for EUR', () => {
  const mk = (id, approvedAt, extra = {}) => ({ _id: id, status: 'completed', method: 'paypal', amount: -1000, userId: 'u', createdAt: new Date(approvedAt), metadata: { approvedAt, coinsPerUSD: 1000, ...extra } });
  const needed = ratesNeeded([
    mk('a', '2026-12-10T12:00:00.000Z'), mk('b', '2026-12-10T13:00:00.000Z'),
    mk('c', '2026-12-10T23:30:00.000Z'), // already the 11th in Berlin
    tremendousTx,
  ], 1000);
  assert.deepEqual(needed, [['USD', '2026-12-10'], ['USD', '2026-12-11']]);
});

test('route: the export answers 502 when the ECB is down and builds the rate source only when needed', () => {
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '../routes/admin.js'), 'utf8');
  const route = source.slice(source.indexOf("router.get('/withdrawals/export'"), source.indexOf("router.get('/withdrawals', requirePermission"));
  assert.match(route, /EcbRateError\) return res\.status\(502\)/);
  assert.match(route, /if \(needed\.length\)/);
  assert.ok(route.indexOf('rateFor') < route.indexOf('res.send('), 'rates are read before anything is sent');
});

// ---- phase 4: summary ----
const { summarize, summaryLines, eurCentsOf } = require('../services/payouts/export');
const pay = (id, extra = {}) => ({ _id: id, status: 'completed', method: 'paypal', amount: -1000, fee: 0, userId: 'u', createdAt: new Date('2026-12-10T10:00:00Z'), metadata: { approvedAt: '2026-12-10T12:00:00.000Z', coinsPerUSD: 1000, ...extra } });
const usdRates = (rate) => new Map([['USD|2026-12-10', { rate, day: '2026-12-10' }]]);

test('summary: counts, money total and book value apart, exact cents', () => {
  const rates = usdRates(1.2);
  const rows = [
    tremendousTx, // 2 EUR as paid
    pay('p1', {}), // 1 USD / 1.2 = 0.83
    pay('p2', {}), // 0.83
    pay('p3', {}), // 0.83  -> money total 2 + 3 x 0.83 = 4.49
    { ...pay('b1', {}), method: 'book', amount: -6000 }, // 6 USD / 1.2 = 5.00, a payout in kind
  ];
  const sum = summarize(rows, { coinsPerUSD: 1000, rates });
  assert.deepEqual(sum, { all: 5, money: 4, moneyCents: 449, books: 1, booksCents: 500, withoutEur: 0, feeCoins: 0, feeCents: 0 });
  const text = summaryLines(sum, { from: '2026-12-01', to: '2026-12-31' }).map((l) => l.slice(0, 2).join('='));
  assert.deepEqual(text, [
    'Zusammenfassung=', 'Zeitraum (Berlin)=2026-12-01 bis 2026-12-31', 'Anzahl Auszahlungen gesamt=5', 'Anzahl Geldauszahlungen=4',
    'Summe Geldauszahlungen (EUR)=4,49', 'Anzahl Sachauszahlungen (Bücher)=1', 'Wert Sachauszahlungen (Bücher, EUR; nicht in der Geldsumme)=5,00', 'Einbehaltene Gebühren Krypto (Coins)=0', 'Einbehaltene Gebühren Krypto (EUR)=0,00',
  ]);
});

test('summary: the total is the sum of the EUR shown in the rows', () => {
  const rates = usdRates(1.0678);
  const rows = [pay('a', { }), { ...pay('b', {}), amount: -2850 }, { ...pay('c', {}), amount: -333 }];
  const at = HEADER.indexOf('Betrag EUR');
  const shown = rows.map((tx) => Number(rowOf(tx, { rates, coinsPerUSD: 1000 })[at].replace(',', '.')));
  const cents = rows.reduce((n, tx) => n + eurCentsOf(tx, { rates, coinsPerUSD: 1000 }), 0);
  assert.equal(cents, Math.round(shown.reduce((a, b) => a + b, 0) * 100));
  assert.equal(summarize(rows, { rates, coinsPerUSD: 1000 }).moneyCents, cents);
});

test('summary: a row without EUR is in no total and is counted; the line is absent when all rows have EUR', () => {
  const rows = [pay('a', {}), pay('b', {})];
  const missing = summarize(rows, { coinsPerUSD: 1000, rates: new Map() });
  assert.equal(missing.moneyCents, 0);
  assert.equal(missing.withoutEur, 2);
  assert.ok(summaryLines(missing).some((l) => l[0].startsWith('Zeilen ohne EUR-Betrag') && l[1] === 2));
  assert.ok(!summaryLines(summarize(rows, { coinsPerUSD: 1000, rates: usdRates(1.2) })).some((l) => l[0].startsWith('Zeilen ohne')));
});

test('summary: empty range gives zeros; the file ends with the block after one empty line', () => {
  const csv = toCsv([], { range: { from: '2026-12-01', to: '2026-12-02' } });
  const lines = csv.slice(1).trimEnd().split('\r\n');
  assert.equal(lines[0], HEADER.join(';'));
  assert.equal(lines[1], ';'.repeat(HEADER.length - 1), 'empty line');
  assert.ok(lines[2].startsWith('Zusammenfassung;'));
  assert.ok(lines.includes('Anzahl Auszahlungen gesamt;0' + ';'.repeat(HEADER.length - 2)));
  assert.ok(lines.includes('Summe Geldauszahlungen (EUR);0,00' + ';'.repeat(HEADER.length - 2)));
  for (const line of lines) assert.equal(cellsOf(line).length, HEADER.length);
});

test('summary: 0.1 + 0.2 style sums are exact (cents, no float drift)', () => {
  const rows = [10, 20].map((c, i) => ({ ...pay('x' + i, {}), amount: -c })); // 10 and 20 coins at 1000/USD with rate 1 -> 0,01 and 0,02
  const sum = summarize(rows, { coinsPerUSD: 1000, rates: usdRates(1) });
  assert.equal(sum.moneyCents, 3);
  assert.equal(summaryLines(sum)[3][1], '0,03');
});

test('fees: only crypto fees are listed and summed (EUR); PayPal/bank fees are paid by the user and not listed', () => {
  const { summarize: sumFees, summaryLines: linesFees } = require('../services/payouts/export');
  const rates = new Map([['USD|2026-12-10', { rate: 1, day: '2026-12-10' }]]);
  const ltc = { _id: 'f1', status: 'completed', method: 'litecoin', amount: -10000, fee: 300, userId: 'u', createdAt: new Date('2026-12-10T10:00:00Z'), metadata: { approvedAt: '2026-12-10T12:00:00.000Z', coinsPerUSD: 1000 } };
  const pp = { ...ltc, _id: 'f2', method: 'paypal', fee: 250 };
  const row = rowOf(ltc, { rates });
  assert.equal(row[HEADER.indexOf('Gebühr (Coins)')], 300);
  assert.equal(rowOf(pp, { rates })[HEADER.indexOf('Gebühr (Coins)')], '');
  const sum = sumFees([ltc, pp], { coinsPerUSD: 1000, rates });
  assert.equal(sum.feeCoins, 300);
  // 10 coins = $10 = EUR 10 at rate 1; fee 300 of 10000 coins = 3 EUR
  assert.equal(sum.feeCents, 30);
  const text = linesFees(sum).map((l) => l.slice(0, 2).join('='));
  assert.ok(text.includes('Einbehaltene Gebühren Krypto (EUR)=0,30'));
});

test('books: tracking number from the book order, and the number of books per title in the summary', () => {
  const { bookTitleCounts, summaryLines: linesBooks, summarize: sumBooks, toCsv: csvBooks, HEADER: head } = require('../services/payouts/export');
  const mk = (id, title) => ({ _id: id, status: 'completed', method: 'book', amount: -3000, fee: 0, payoutDestination: title, description: `Book Order: ${title}`, userId: { _id: 'u1', email: 'a@b.de' }, createdAt: new Date('2026-12-10T10:00:00Z'), metadata: { approvedAt: '2026-12-10T12:00:00.000Z', coinsPerUSD: 1000 } });
  const txs = [mk('b1', 'Alpha'), mk('b2', 'Beta'), mk('b3', 'Alpha')];
  const orders = new Map([
    ['b1', { bookTitle: 'Alpha', fullName: 'Max', trackingNumber: '00340434' }],
    ['b2', { bookTitle: 'Beta', fullName: 'Eva', trackingNumber: '' }],
    ['b3', { bookTitle: 'Alpha', fullName: 'Tom', trackingNumber: '00340999' }],
  ]);
  assert.deepEqual(bookTitleCounts(txs, orders), [['Alpha', 2], ['Beta', 1]]);
  const rates = new Map([['USD|2026-12-10', { rate: 1, day: '2026-12-10' }]]);
  const row = rowOf(txs[0], { order: orders.get('b1'), coinsPerUSD: 1000, rates });
  assert.equal(row[head.indexOf('Sendungsnummer')], '00340434');
  assert.equal(rowOf(txs[1], { order: orders.get('b2'), coinsPerUSD: 1000, rates })[head.indexOf('Sendungsnummer')], '');
  const text = linesBooks(sumBooks(txs, { coinsPerUSD: 1000, rates }), undefined, bookTitleCounts(txs, orders)).map((l) => l.slice(0, 2).join('='));
  assert.ok(text.includes('Anzahl Sachauszahlungen (Bücher)=3'));
  assert.ok(text.includes('Alpha=2') && text.includes('Beta=1'));
  // the whole CSV has the column and the per title lines
  const csv = csvBooks(txs, { bookOrders: orders, coinsPerUSD: 1000, rates });
  assert.ok(csv.split('\r\n')[0].endsWith('Sendungsnummer'));
  assert.ok(csv.includes('\r\nAlpha;2;'));
});
