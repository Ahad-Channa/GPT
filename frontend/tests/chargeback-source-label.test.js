import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTransactionText } from '../src/utils/earningDisplay.js';

const here = path.dirname(fileURLToPath(import.meta.url));

test('a charged-back offerwall / Goodpicks row shows its source, like every other list', () => {
  assert.equal(
    getTransactionText({ transactionType: 'offer_reward', status: 'reversed', metadata: { providerName: 'Lootably', offerTitle: 'Test Offer' } }),
    'Lootably · Test Offer',
  );
  assert.equal(
    getTransactionText({ transactionType: 'direct_offer_reward', status: 'reversed', metadata: { offerTitle: 'multi step offer testing', goalKey: 'play_5_minutes', enabledGoalCount: 2, stepLabel: 'play_5_minutes' } }),
    'Goodpicks · multi step offer testing - Play 5 Minutes',
  );
});

test('the Profile Chargebacks tab uses the shared text helper (with the description as fallback)', () => {
  const profile = fs.readFileSync(path.join(here, '../src/pages/Profile.jsx'), 'utf8');
  const tab = profile.slice(profile.indexOf('chargebacks.dataList.map'));
  assert.match(tab.slice(0, 2500), /getTransactionText\(tx\) \|\| tx\.description/);
});
