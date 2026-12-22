const test = require('node:test');
const assert = require('node:assert/strict');
const { parseRange, toCsv, csvCell, DELIMITER, HEADER, MAX_DAYS } = require('../services/payouts/export');

test('date range: inclusive UTC days, rejects bad input', () => {
  const r = parseRange('2026-12-01', '2026-12-31');
  assert.equal(r.start.toISOString(), '2026-12-01T00:00:00.000Z');
  assert.equal(r.end.toISOString(), '2026-12-31T23:59:59.999Z');
  assert.equal(parseRange('2026-12-05', '2026-12-05').end.toISOString(), '2026-12-05T23:59:59.999Z');
  assert.equal(parseRange('2026-02-31', '2026-03-01'), null, 'impossible date');
  assert.equal(parseRange('2026-12-05', '2026-12-01'), null, 'reversed');
  assert.equal(parseRange('2026-1-1', '2026-12-01'), null, 'format');
  assert.equal(parseRange(undefined, '2026-12-01'), null, 'missing');
  assert.equal(parseRange(['2026-12-01'], '2026-12-02'), null, 'array query');
  assert.equal(parseRange('2025-01-01', '2026-06-01'), null, 'longer than a year');
  assert.ok(parseRange('2025-06-01', '2025-06-01'), 'one day ok');
  assert.ok(MAX_DAYS >= 366);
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

test('csv: BOM, header, one row per payout with the fields the tax office needs', () => {
  const csv = toCsv([{
    _id: 't1', createdAt: new Date('2026-12-10T10:00:00Z'), amount: -2000, fee: 100, status: 'completed',
    method: 'giftcard', payoutDestination: 'a@b.de', description: 'Gift', userId: { _id: 'u1', email: 'a@b.de' },
    metadata: {
      tremendous: { productName: 'Amazon.de', country: 'DE', usd: 2.1, value: 2, currency: 'EUR', auto: true },
      payout: { orderId: 'o1', externalId: 't1', state: 'sent' },
      approvedBy: 'admin@x', approvedAt: '2026-12-10T11:00:00.000Z',
    },
  }]);
  assert.equal(csv.charCodeAt(0), 0xfeff, 'BOM so Excel reads umlauts');
  const [head, row] = csv.slice(1).split('\r\n');
  assert.equal(head, HEADER.join(';'));
  assert.equal(row, '2026-12-10T10:00:00.000Z;t1;o1;t1;u1;a@b.de;DE;giftcard;Amazon.de;a@b.de;2000;100;2,1;2;EUR;completed;sent;ja;admin@x;2026-12-10T11:00:00.000Z;;;');
});

test('csv: a payout that was never sent still gets a row, with empty order fields', () => {
  const csv = toCsv([{ _id: 't2', createdAt: new Date('2026-12-11T08:00:00Z'), amount: -1000, fee: 0, status: 'pending', method: 'paypal', payoutDestination: 'p@x.de', userId: 'u2', metadata: {} }]);
  const row = csv.slice(1).split('\r\n')[1];
  assert.equal(row.split(DELIMITER).length, HEADER.length);
  assert.match(row, /^2026-12-11T08:00:00\.000Z;t2;;;u2;;;paypal;/);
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
