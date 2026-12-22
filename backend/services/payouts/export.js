// CSV export of withdrawals for the admin (German tax proof). Pure functions; the route does the query.

const MAX_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// "YYYY-MM-DD" -> inclusive UTC range [from 00:00:00.000, to 23:59:59.999].
// Returns null when a date is missing, malformed, impossible, reversed or longer than MAX_DAYS.
function parseRange(from, to) {
  if (typeof from !== 'string' || typeof to !== 'string') return null;
  if (!DATE_RE.test(from) || !DATE_RE.test(to)) return null;
  const start = Date.parse(`${from}T00:00:00.000Z`);
  const endDay = Date.parse(`${to}T00:00:00.000Z`);
  if (Number.isNaN(start) || Number.isNaN(endDay)) return null;
  // Date.parse accepts 2026-02-31 and rolls it over; reject that by comparing the round trip.
  if (new Date(start).toISOString().slice(0, 10) !== from || new Date(endDay).toISOString().slice(0, 10) !== to) return null;
  if (endDay < start) return null;
  const end = endDay + DAY_MS - 1;
  if ((end - start + 1) / DAY_MS > MAX_DAYS) return null;
  return { start: new Date(start), end: new Date(end) };
}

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

const HEADER = [
  'Datum (UTC)', 'Auszahlungs-ID', 'Tremendous Order-ID', 'Externe ID', 'User-ID', 'E-Mail',
  'Land', 'Methode', 'Produkt', 'Empfänger', 'Coins', 'Gebühr (Coins)', 'Betrag USD',
  'Betrag Landeswährung', 'Währung', 'Status', 'Payout-Status', 'Automatisch', 'Freigegeben von', 'Freigegeben am (UTC)',
  'Abgelehnt von', 'Abgelehnt am (UTC)', 'Grund / Notiz',
];

function rowOf(tx) {
  const t = tx.metadata?.tremendous || {};
  const p = tx.metadata?.payout || {};
  const user = tx.userId && typeof tx.userId === 'object' ? tx.userId : {};
  const iso = (d) => (d ? new Date(d).toISOString() : '');
  const coins = Math.abs(Number(tx.amount) || 0);
  return [
    iso(tx.createdAt), String(tx._id), p.orderId || '', p.externalId || '',
    String(user._id || tx.userId || ''), user.email || '',
    t.country || '', tx.method || '', t.productName || tx.description || '', tx.payoutDestination || '',
    coins, Number(tx.fee) || 0, money(t.usd ?? p.amountUSD ?? ''),
    money(t.value ?? ''), t.currency || 'USD', tx.status || '', p.state || '',
    t.auto === true ? 'ja' : (t.auto === false ? 'nein' : ''),
    tx.metadata?.approvedBy || '', iso(tx.metadata?.approvedAt),
    tx.metadata?.rejectedBy || '', iso(tx.metadata?.rejectedAt),
    tx.metadata?.reason || tx.metadata?.note || '',
  ];
}

// UTF-8 BOM first so Excel reads umlauts correctly; CRLF line ends; ";" between the cells.
function toCsv(transactions) {
  const lines = [HEADER.map(csvCell).join(DELIMITER)];
  for (const tx of transactions) lines.push(rowOf(tx).map(csvCell).join(DELIMITER));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

module.exports = { parseRange, toCsv, csvCell, DELIMITER, safeText, rowOf, HEADER, MAX_DAYS };
