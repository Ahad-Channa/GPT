import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EARNINGS_CHANGED_EVENT, EARNINGS_CHANGE_NOTIFICATION_TYPES, emitEarningsChanged } from '../src/utils/earningsEvents.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => fs.readFileSync(path.join(here, rel), 'utf8');

test('rewards and chargebacks count as earnings changes; bonuses/chat do not', () => {
  for (const type of ['offer_reward', 'direct_offer_reward', 'custom_offer_approved', 'chargeback']) {
    assert.ok(EARNINGS_CHANGE_NOTIFICATION_TYPES.has(type), type);
  }
  for (const type of ['chat', 'daily_bonus', 'vip_level_up']) {
    assert.equal(EARNINGS_CHANGE_NOTIFICATION_TYPES.has(type), false, type);
  }
});

test('emitEarningsChanged dispatches the window event (no crash without a window)', () => {
  assert.doesNotThrow(() => emitEarningsChanged());
  const seen = [];
  const original = globalThis.window;
  globalThis.window = { dispatchEvent: (e) => seen.push(e.type) };
  try {
    emitEarningsChanged();
  } finally {
    if (original === undefined) delete globalThis.window; else globalThis.window = original;
  }
  assert.deepEqual(seen, [EARNINGS_CHANGED_EVENT]);
});

test('the notification poller fires the event and the Daily Bonus context refetches on it (debounced)', () => {
  const notifications = read('../src/contexts/NotificationContext.jsx');
  assert.match(notifications, /EARNINGS_CHANGE_NOTIFICATION_TYPES\.has\(n\.type\)/);
  assert.match(notifications, /emitEarningsChanged\(\)/);
  const daily = read('../src/contexts/DailyBonusContext.jsx');
  assert.match(daily, /addEventListener\(EARNINGS_CHANGED_EVENT/);
  assert.match(daily, /setTimeout\(fetchStatus, 600\)/);
  assert.match(daily, /removeEventListener\(EARNINGS_CHANGED_EVENT/);
});
