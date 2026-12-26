// CSV export of successful payouts for the admin (German tax proof). Pure functions; the route does the query.
// Phase 1: content and structure. Only completed payouts, dated by the day the payout really happened.

const MAX_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EXPORT_TZ = 'Europe/Berlin';

// ---- time zone helpers (no library: Intl knows the daylight saving rules) ----
function zoneParts(ms, tz) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return { y: get('year'), m: get('month'), d: get('day'), h: get('hour'), min: get('minute'), s: get('second') };
}

// How far the wall clock of `tz` is ahead of UTC at the instant `ms`.
function offsetMs(ms, tz) {
  const p = zoneParts(ms, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(ms / 1000) * 1000;
}

// The instant at which the calendar day "YYYY-MM-DD" starts in `tz`.
function zonedDayStart(dateString, tz) {
  const [y, m, d] = dateString.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  const first = guess - offsetMs(guess, tz);
  return guess - offsetMs(first, tz);
}

// "YYYY-MM-DD" -> inclusive range [from 00:00:00.000, to 23:59:59.999] of the calendar days in the export time zone.
// Returns null when a date is missing, malformed, impossible, reversed or longer than MAX_DAYS.
function parseRange(from, to, tz = EXPORT_TZ) {
  if (typeof from !== 'string' || typeof to !== 'string') return null;
  if (!DATE_RE.test(from) || !DATE_RE.test(to)) return null;
  const fromDay = Date.parse(`${from}T00:00:00.000Z`);
  const toDay = Date.parse(`${to}T00:00:00.000Z`);
  if (Number.isNaN(fromDay) || Number.isNaN(toDay)) return null;
  // Date.parse accepts 2026-02-31 and rolls it over; reject that by comparing the round trip.
  if (new Date(fromDay).toISOString().slice(0, 10) !== from || new Date(toDay).toISOString().slice(0, 10) !== to) return null;
  if (toDay < fromDay) return null;
  if ((toDay - fromDay) / DAY_MS + 1 > MAX_DAYS) return null;
  const nextDay = new Date(toDay + DAY_MS).toISOString().slice(0, 10);
  return { start: new Date(zonedDayStart(from, tz)), end: new Date(zonedDayStart(nextDay, tz) - 1) };
}

// "2026-12-10 12:00" in the export time zone.
function localStamp(date, tz = EXPORT_TZ) {
  if (!date) return '';
  const time = new Date(date);
  if (Number.isNaN(time.getTime())) return '';
  const p = zoneParts(time.getTime(), tz);
  const two = (n) => String(n).padStart(2, '0');
  return `${p.y}-${two(p.m)}-${two(p.d)} ${two(p.h)}:${two(p.min)}`;
}

// ---- CSV cells ----
// Spreadsheet apps run a cell starting with = + - @ as a formula. Prefix those with an apostrophe.
function safeText(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

// German spreadsheet apps expect ";" as the separator and "," as the decimal sign.
const DELIMITER = ';';

function csvCell(value) {
  // A line break inside a cell breaks the row in many import dialogs: use a space instead.
  const text = safeText(value).replace(/\s*[\r\n]+\s*/g, ' ');
  return /[";]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// Money as German text: 2.1 -> "2,1". Empty stays empty.
const money = (value) => (value === '' || value === null || value === undefined ? '' : String(value).replace('.', ','));

// ---- which payouts, and what each row says ----
// The day the payout really happened: paidAt (saved since phase 2), else the admin's approval, else the last change (old rows).
function payoutDate(tx) {
  for (const stamp of [tx.metadata?.paidAt, tx.metadata?.approvedAt]) {
    const date = stamp ? new Date(stamp) : null;
    if (date && !Number.isNaN(date.getTime())) return date;
  }
  return tx.updatedAt ? new Date(tx.updatedAt) : (tx.createdAt ? new Date(tx.createdAt) : null);
}

// Only payouts that really went out: completed, and for Tremendous also confirmed as sent.
function isSuccessful(tx) {
  if (tx.status !== 'completed') return false;
  if (tx.metadata?.tremendous && tx.metadata?.payout?.state !== 'sent') return false;
  return true;
}

// Successful payouts inside the range (by payout day), oldest first.
function selectRows(transactions, range) {
  return transactions
    .filter(isSuccessful)
    .map((tx) => ({ tx, date: payoutDate(tx) }))
    .filter(({ date }) => date && (!range || (date >= range.start && date <= range.end)))
    .sort((a, b) => a.date - b.date)
    .map(({ tx }) => tx);
}

const METHOD_LABEL = { litecoin: 'Krypto', crypto: 'Krypto', paypal: 'PayPal', giftcard: 'Gutschein', visa: 'Gutschein', bank: 'Bank', book: 'Buch' };

const HEADER = [
  'Auszahlungsdatum (Berlin)', 'Auszahlungs-ID', 'Nutzer-ID', 'Nutzer-E-Mail', 'Art', 'Methode', 'Anbieter / Produkt',
  'Empfänger', 'Betrag', 'Währung', 'Betrag EUR', 'Kurs (Währung je EUR)', 'Kursdatum', 'Kursquelle', 'Coins', 'Gebühr (Coins)', 'Tremendous Order-ID', 'Blockchain-TxID', 'Freigegeben von', 'Sendungsnummer',
];

const bookTitleOf = (tx, order) => order?.bookTitle || String(tx.payoutDestination || tx.description || '').replace(/^Book Order:\s*/i, '');

function providerOf(tx, order) {
  const t = tx.metadata?.tremendous || {};
  switch (tx.method) {
    case 'book': return bookTitleOf(tx, order);
    case 'litecoin': return 'Litecoin (LTC)';
    case 'crypto': {
      const c = tx.metadata?.crypto || {};
      return c.label ? `${c.label}${c.symbol ? ` (${c.symbol})` : ''}` : 'Krypto';
    }
    case 'paypal': return 'PayPal';
    default: return t.productName || tx.metadata?.brand || '';
  }
}

// Value in the currency it was paid in: Tremendous says it exactly; everything else is coins / coins per USD.
function amountOf(tx, coinsPerUSD) {
  const t = tx.metadata?.tremendous || {};
  if (t.value !== undefined && t.value !== null && t.value !== '') return { value: t.value, currency: t.currency || 'USD' };
  const rate = Number(tx.metadata?.coinsPerUSD) > 0 ? Number(tx.metadata.coinsPerUSD) : Number(coinsPerUSD);
  const coins = Math.abs(Number(tx.amount) || 0);
  if (!(rate > 0)) return { value: '', currency: '' };
  return { value: Math.floor((coins * 100) / rate) / 100, currency: 'USD' };
}

// Berlin day of the payout, the day whose ECB rate counts.
const payoutDay = (tx) => localStamp(payoutDate(tx)).slice(0, 10);

const hasStoredValue = (tx) => {
  const v = tx.metadata?.tremendous?.value;
  return v !== undefined && v !== null && v !== '';
};

// Which ECB rates the rows need: unique "CURRENCY|day" keys (EUR needs none).
function ratesNeeded(transactions, coinsPerUSD) {
  const keys = new Set();
  for (const tx of transactions) {
    const { value, currency } = amountOf(tx, coinsPerUSD);
    if (value !== '' && currency && currency !== 'EUR') keys.add(`${currency}|${payoutDay(tx)}`);
  }
  return [...keys].map((key) => key.split('|'));
}

// Betrag EUR, Kurs, Kursdatum, Kursquelle. `rates` maps "CURRENCY|day" -> { rate, day } (ECB, units per 1 EUR).
const rateOf = (tx, currency, rates) => rates && rates.get(`${currency}|${payoutDay(tx)}`);

// The EUR value of a payout in whole cents, or null when there is none (no amount, or no ECB rate).
// Rows and the summary both use this, so they can never differ.
function eurCentsOf(tx, { coinsPerUSD, rates } = {}) {
  const { value, currency } = amountOf(tx, coinsPerUSD);
  if (value === '' || !currency) return null;
  if (currency === 'EUR') return Math.round(Number(value) * 100);
  const hit = rateOf(tx, currency, rates);
  if (!hit) return null;
  return Math.round((Number(value) / hit.rate + Number.EPSILON) * 100);
}

function eurCells(tx, value, currency, rates, cents) {
  if (value === '' || !currency) return ['', '', '', ''];
  if (currency === 'EUR') return [money(value), '', '', 'Tremendous (EUR)'];
  const hit = rateOf(tx, currency, rates);
  if (!hit || cents === null) return ['', '', '', `Kein EZB-Kurs für ${currency}`];
  return [money(cents / 100), money(hit.rate), hit.day, `EZB Referenzkurs${hasStoredValue(tx) ? '' : ' (Coin-Wert)'}`];
}

const eurText = (cents) => (cents / 100).toFixed(2).replace('.', ',');

// Totals in whole cents (no float drift). Books are a payout in kind: counted and valued on their own, never inside the money total.
// A row without a EUR value is in no total; it is counted so the totals are never silently incomplete.
function isCrypto(tx) {
  return tx.method === 'litecoin' || tx.method === 'crypto';
}

function summarize(transactions, { coinsPerUSD, rates } = {}) {
  const sum = { all: transactions.length, money: 0, moneyCents: 0, books: 0, booksCents: 0, withoutEur: 0, feeCoins: 0, feeCents: 0 };
  for (const tx of transactions) {
    const isBook = tx.method === 'book';
    const cents = eurCentsOf(tx, { coinsPerUSD, rates });
    if (isBook) sum.books += 1; else sum.money += 1;
    if (cents === null) { sum.withoutEur += 1; } else if (isBook) sum.booksCents += cents; else sum.moneyCents += cents;
    // Crypto fee: kept by TaskMint, converted to EUR with the same rate as the payout (fee / amount share).
    const fee = Number(tx.fee) || 0;
    const coins = Math.abs(Number(tx.amount) || 0);
    if (isCrypto(tx) && fee > 0) {
      sum.feeCoins += fee;
      if (cents !== null && coins > 0) sum.feeCents += Math.round((cents * fee) / coins);
    }
  }
  return sum;
}

// How many books of each title, sorted by title: [[title, count], ...]. One book order is one book.
function bookTitleCounts(transactions, bookOrders) {
  const counts = new Map();
  for (const tx of transactions) {
    if (tx.method !== 'book') continue;
    const order = bookOrders ? bookOrders.get(String(tx._id)) : undefined;
    const title = bookTitleOf(tx, order) || '(ohne Titel)';
    counts.set(title, (counts.get(title) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], 'de'));
}

function summaryLines(sum, range, bookTitles = []) {
  const lines = [
    ['Zusammenfassung', ''],
    ...(range ? [['Zeitraum (Berlin)', `${range.from} bis ${range.to}`]] : []),
    ['Anzahl Auszahlungen gesamt', sum.all],
    ['Anzahl Geldauszahlungen', sum.money],
    ['Summe Geldauszahlungen (EUR)', eurText(sum.moneyCents)],
    ['Anzahl Sachauszahlungen (Bücher)', sum.books],
    ['Wert Sachauszahlungen (Bücher, EUR; nicht in der Geldsumme)', eurText(sum.booksCents)],
    ...(bookTitles.length ? [['Bücher je Titel (Anzahl)', ''], ...bookTitles.map(([title, count]) => [title, count])] : []),
    ['Einbehaltene Gebühren Krypto (Coins)', sum.feeCoins],
    ['Einbehaltene Gebühren Krypto (EUR)', eurText(sum.feeCents)],
    ...(sum.withoutEur ? [['Zeilen ohne EUR-Betrag (in keiner Summe enthalten)', sum.withoutEur]] : []),
  ];
  // Same number of cells as a data row, so an import keeps a fixed column count.
  return lines.map((cells) => [...cells, ...Array(HEADER.length - cells.length).fill('')]);
}

// `order` is the BookOrder of a book payout (recipient and title), `coinsPerUSD` the current setting as fallback.
function rowOf(tx, { order, coinsPerUSD, rates } = {}) {
  const p = tx.metadata?.payout || {};
  const user = tx.userId && typeof tx.userId === 'object' ? tx.userId : {};
  const isBook = tx.method === 'book';
  const { value, currency } = amountOf(tx, coinsPerUSD);
  return [
    localStamp(payoutDate(tx)),
    String(tx._id),
    String(user._id || tx.userId || ''),
    user.email || '',
    isBook ? 'Sachauszahlung' : 'Geldauszahlung',
    METHOD_LABEL[tx.method] || tx.method || '',
    providerOf(tx, order),
    isBook ? (order?.fullName || '') : (tx.payoutDestination || ''),
    money(value),
    currency,
    ...eurCells(tx, value, currency, rates, eurCentsOf(tx, { coinsPerUSD, rates })),
    Math.abs(Number(tx.amount) || 0),
    // Only crypto fees are kept by TaskMint. PayPal/bank/gift card fees are paid by the user through Tremendous, so no fee is listed.
    isCrypto(tx) ? (Number(tx.fee) || 0) : '',
    p.orderId || '',
    isCrypto(tx) ? (tx.metadata?.txid || '') : '',
    tx.metadata?.approvedBy || '',
    // Books only: the tracking number the admin saved on the book order.
    isBook ? (order?.trackingNumber || '') : '',
  ];
}

// UTF-8 BOM first so Excel reads umlauts correctly; CRLF line ends; ";" between the cells.
// `transactions` is already filtered (see selectRows); `bookOrders` maps a transaction id to its BookOrder.
function toCsv(transactions, { bookOrders, coinsPerUSD, rates, range } = {}) {
  const lines = [HEADER.map(csvCell).join(DELIMITER)];
  for (const tx of transactions) {
    const order = bookOrders ? bookOrders.get(String(tx._id)) : undefined;
    lines.push(rowOf(tx, { order, coinsPerUSD, rates }).map(csvCell).join(DELIMITER));
  }
  lines.push(Array(HEADER.length).fill('').join(DELIMITER)); // empty line, then the totals
  for (const cells of summaryLines(summarize(transactions, { coinsPerUSD, rates }), range, bookTitleCounts(transactions, bookOrders))) lines.push(cells.map(csvCell).join(DELIMITER));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

module.exports = {
  parseRange, toCsv, csvCell, bookTitleCounts, DELIMITER, safeText, rowOf, selectRows, ratesNeeded, summarize, summaryLines, eurCentsOf, isSuccessful, payoutDate, localStamp, HEADER, MAX_DAYS, EXPORT_TZ,
};
