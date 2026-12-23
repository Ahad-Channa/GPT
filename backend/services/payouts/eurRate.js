// ECB euro foreign exchange reference rates, for the tax export. Read-only and used only at export time:
// the payout path never calls this, so a rates outage can never block a payout.
// Source: ECB XML files, units of a currency per 1 EUR.
//   eurofxref-hist-90d.xml  last ~90 days, ~70 KB (used first)
//   eurofxref-hist.xml      everything since 1999, ~8 MB (only loaded for a payout day older than the 90 day file)
// (The CSV copy of the history was seen with data only up to 2010, so it is not used.)

const BASE = 'https://www.ecb.europa.eu/stats/eurofxref/';
const RECENT_URL = `${BASE}eurofxref-hist-90d.xml`;
const FULL_URL = `${BASE}eurofxref-hist.xml`;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

class EcbRateError extends Error {}

// -> { rates: Map currency -> Map day -> rate, oldest, newest }. "N/A" and garbage are skipped.
function parseEcbXml(text) {
  const xml = String(text || '');
  const rates = new Map();
  let oldest = null;
  let newest = null;
  const dayBlocks = xml.split(/<Cube\s+time\s*=\s*["']/).slice(1);
  for (const block of dayBlocks) {
    const day = block.slice(0, 10);
    if (!DAY_RE.test(day)) continue;
    // The block runs to the next day; only the currency cubes before the closing </Cube> of this day count.
    const body = block.slice(10).split('</Cube>')[0];
    let any = false;
    for (const m of body.matchAll(/<Cube\s+currency\s*=\s*["']([A-Z]{3})["']\s+rate\s*=\s*["']([^"']+)["']/g)) {
      const rate = Number(m[2]);
      if (!(Number.isFinite(rate) && rate > 0)) continue;
      if (!rates.has(m[1])) rates.set(m[1], new Map());
      rates.get(m[1]).set(day, rate);
      any = true;
    }
    if (any) {
      if (!oldest || day < oldest) oldest = day;
      if (!newest || day > newest) newest = day;
    }
  }
  if (!rates.has('USD')) throw new EcbRateError('ECB file has no USD rates (unexpected format)');
  return { rates, oldest, newest };
}

const shiftDay = (day, back) => new Date(Date.parse(`${day}T00:00:00.000Z`) - back * DAY_MS).toISOString().slice(0, 10);

function createRateSource({
  fetchImpl = fetch, now = () => Date.now(), recentUrl = RECENT_URL, fullUrl = FULL_URL,
  ttlMs = 6 * 60 * 60 * 1000, newDayRetryMs = 30 * 60 * 1000, maxGapDays = 10, timeoutMs = 20000,
} = {}) {
  const sets = {
    recent: { url: recentUrl, data: null, at: 0, loading: null },
    full: { url: fullUrl, data: null, at: 0, loading: null },
  };

  async function download(set) {
    let response;
    try {
      response = await fetchImpl(set.url, { signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      throw new EcbRateError(`ECB rates could not be loaded (${err.message})`);
    }
    if (!response.ok) throw new EcbRateError(`ECB rates could not be loaded (HTTP ${response.status})`);
    set.data = parseEcbXml(await response.text());
    set.at = now();
  }

  async function ensure(set, wantedDay) {
    const age = set.data ? now() - set.at : Infinity;
    const stale = !set.data || age > ttlMs || (wantedDay > set.data.newest && age > newDayRetryMs);
    if (!stale) return;
    if (!set.loading) set.loading = download(set).finally(() => { set.loading = null; });
    try {
      await set.loading;
    } catch (err) {
      // An older copy still answers every day it knows; only a day newer than that copy needs the fresh file.
      if (!set.data || wantedDay > set.data.newest) throw err;
    }
  }

  function lookup(data, currency, day) {
    const byDay = data.rates.get(currency);
    if (!byDay) return null;
    for (let back = 0; back <= maxGapDays; back += 1) {
      const candidate = shiftDay(day, back);
      if (byDay.has(candidate)) return { rate: byDay.get(candidate), day: candidate };
    }
    return null;
  }

  // The rate of the latest ECB day on or before `day`, or null when the currency / the day is not published.
  async function rateFor(currency, day) {
    if (!DAY_RE.test(day)) throw new EcbRateError(`Bad day ${day}`);
    await ensure(sets.recent, day);
    // The 90 day file answers when it reaches back far enough to cover the weekend gap before `day`.
    if (day >= shiftDay(sets.recent.data.oldest, -maxGapDays)) return lookup(sets.recent.data, currency, day);
    await ensure(sets.full, day);
    return lookup(sets.full.data, currency, day);
  }

  return { rateFor };
}

module.exports = { parseEcbXml, createRateSource, EcbRateError, RECENT_URL, FULL_URL };
