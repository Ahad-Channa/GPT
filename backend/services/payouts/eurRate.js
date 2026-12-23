// ECB euro foreign exchange reference rates, for the tax export. Read-only and used only at export time:
// the payout path never calls this, so a rates outage can never block a payout.
// Source: eurofxref-hist.csv ("Date,USD,JPY,..." newest first, units of currency per 1 EUR, "N/A" = not published).

const ECB_HIST_URL = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.csv';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

class EcbRateError extends Error {}

// -> Map currency -> Map day -> rate (a positive number; "N/A" and garbage are skipped).
function parseHistCsv(text) {
  const lines = String(text || '').split(/\r?\n/).filter((line) => line.trim() !== '');
  if (lines.length < 2) throw new EcbRateError('ECB file is empty');
  const header = lines[0].split(',').map((h) => h.trim());
  if (header[0] !== 'Date' || header.length < 3) throw new EcbRateError('ECB file has an unexpected format');
  const rates = new Map();
  for (const currency of header.slice(1)) if (currency) rates.set(currency, new Map());
  for (const line of lines.slice(1)) {
    const cells = line.split(',');
    const day = (cells[0] || '').trim();
    if (!DAY_RE.test(day)) continue;
    for (let i = 1; i < header.length; i += 1) {
      const rate = Number(cells[i]);
      if (header[i] && Number.isFinite(rate) && rate > 0) rates.get(header[i]).set(day, rate);
    }
  }
  if (!rates.size || !rates.get('USD') || rates.get('USD').size === 0) throw new EcbRateError('ECB file has no USD rates');
  return rates;
}

const previousDay = (day, back) => new Date(Date.parse(`${day}T00:00:00.000Z`) - back * DAY_MS).toISOString().slice(0, 10);

function createRateSource({
  fetchImpl = fetch, now = () => Date.now(), url = ECB_HIST_URL, ttlMs = 6 * 60 * 60 * 1000,
  newDayRetryMs = 30 * 60 * 1000, maxGapDays = 10, timeoutMs = 15000,
} = {}) {
  let cache = null; // { rates, newest, at }
  let loading = null;

  async function download() {
    let response;
    try {
      response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      throw new EcbRateError(`ECB rates could not be loaded (${err.message})`);
    }
    if (!response.ok) throw new EcbRateError(`ECB rates could not be loaded (HTTP ${response.status})`);
    const rates = parseHistCsv(await response.text());
    const days = [...rates.get('USD').keys()].sort();
    cache = { rates, newest: days[days.length - 1], at: now() };
  }

  async function ensure(wantedDay) {
    const age = cache ? now() - cache.at : Infinity;
    const stale = !cache || age > ttlMs || (wantedDay > cache.newest && age > newDayRetryMs);
    if (!stale) return;
    if (!loading) loading = download().finally(() => { loading = null; });
    try {
      await loading;
    } catch (err) {
      // An older copy still answers every day it knows; only a day newer than that copy needs the fresh file.
      if (!cache || wantedDay > cache.newest) throw err;
    }
  }

  // The rate of the latest ECB day on or before `day`, or null when the currency / the day is not published.
  async function rateFor(currency, day) {
    if (!DAY_RE.test(day)) throw new EcbRateError(`Bad day ${day}`);
    await ensure(day);
    const byDay = cache.rates.get(currency);
    if (!byDay) return null;
    for (let back = 0; back <= maxGapDays; back += 1) {
      const candidate = previousDay(day, back);
      if (byDay.has(candidate)) return { rate: byDay.get(candidate), day: candidate };
    }
    return null;
  }

  return { rateFor };
}

module.exports = { parseHistCsv, createRateSource, EcbRateError, ECB_HIST_URL };
