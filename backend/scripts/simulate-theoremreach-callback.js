#!/usr/bin/env node
/*
 * Staging test tool: sends a signed TheoremReach reward callback to THIS server's
 * own backend, so crediting and chargebacks can be tested without a real survey.
 * (The dashboard's "Test Callback" is marked debug=true and never credits.)
 *
 * Run it ON THE SERVER from the backend folder (it reads backend/.env):
 *
 *   node scripts/simulate-theoremreach-callback.js --yes --user <userId> --coins 700 --txn sim-001
 *   node scripts/simulate-theoremreach-callback.js --yes --user <userId> --coins 700 --txn sim-001 --reversal
 *
 * The credit/chargeback is REAL for that user in the database this backend uses:
 * use a test user on staging, never on the live site.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { signTheoremReachUrl } = require('../services/offerwalls/theoremReach');

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name, fallback = '') => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] !== undefined ? args[index + 1] : fallback;
};
const fail = (message) => {
  console.error(`Error: ${message}`);
  process.exit(1);
};

const userId = opt('user');
const txn = opt('txn');
const coins = Number(opt('coins', '0'));
const reversal = flag('reversal');

if (!flag('yes')) fail('add --yes to confirm (this credits/charges back a real user in this server\'s database).');
if (!/^[0-9a-fA-F]{24}$/.test(userId)) fail('--user must be the user\'s 24-character Mongo ID.');
if (!txn) fail('--txn is required (use the same value for the credit and its chargeback).');
if (!Number.isSafeInteger(coins) || coins < 1) fail('--coins must be a whole number >= 1.');

const secret = String(process.env.THEOREMREACH_SECRET_KEY || '').trim();
const callbackUrl = String(process.env.THEOREMREACH_CALLBACK_URL || '').trim();
if (!secret || !callbackUrl) fail('THEOREMREACH_SECRET_KEY and THEOREMREACH_CALLBACK_URL must be set in backend/.env.');

const amount = reversal ? -coins : coins;
const query = new URLSearchParams({
  user_id: userId,
  reward: String(amount),
  currency: (amount / 700).toFixed(2),
  tx_id: txn,
  ...(reversal && { reversal: 'true' }),
}).toString();
const hash = signTheoremReachUrl(`${callbackUrl.split('?')[0]}?${query}`, secret);
const port = process.env.PORT || 5000;

fetch(`http://127.0.0.1:${port}/api/offerwalls/postback/theoremreach?${query}&hash=${hash}`)
  .then(async (res) => console.log(`HTTP ${res.status}: ${await res.text()}`))
  .catch((error) => fail(error.message));
