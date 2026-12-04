import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTransactionText } from '../src/utils/earningDisplay.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ui = fs.readFileSync(path.join(here, '../src/pages/admin/AdminUsers.jsx'), 'utf8');

test('admin user Activity shows the source for offer rows and keeps the description for everything else', () => {
  assert.equal(
    getTransactionText({ transactionType: 'offer_reward', status: 'hold', metadata: { providerName: 'Lootably', offerTitle: 'test higher amount' } }),
    'Lootably · test higher amount',
  );
  assert.equal(getTransactionText({ transactionType: 'leaderboard_reward', description: 'Daily Leaderboard Reward — Rank #1' }), null);
  assert.match(ui, /getTransactionText\(tx\) \|\| tx\.description \|\| tx\.transactionType/);
});

test('only held, non-referral rows get a "Release now" button that calls the single-release endpoint', () => {
  assert.match(ui, /tx\.status === 'hold' && tx\.transactionType !== 'referral_reward'/);
  assert.match(ui, /\/admin\/transactions\/\$\{tx\._id\}\/release-hold/);
  assert.match(ui, /window\.confirm\(/);
  assert.match(ui, /await fetchTransactions\(\)/);
});
