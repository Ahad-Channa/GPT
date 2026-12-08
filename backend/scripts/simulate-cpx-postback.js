#!/usr/bin/env node
/*
 * Staging test tool: sends a signed CPX Research postback to THIS server's own
 * backend, so crediting and chargebacks can be tested without a real survey.
 *
 * Run it ON THE SERVER from the backend folder (it reads backend/.env):
 *
 *   node scripts/simulate-cpx-postback.js --yes --user <userId> --coins 700 --txn sim-001
 *   node scripts/simulate-cpx-postback.js --yes --user <userId> --coins 700 --txn sim-001 --reversal
 *
 * It talks to the backend directly (not through Nginx) and names a CPX server in
 * X-Forwarded-For, which only works from the server itself.
 *
 * The credit/chargeback is REAL for that user in the database this backend uses:
 * use a test user on staging, never on the live site.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { cpxSecureHash, readCpxAllowedIps } = require('../services/offerwalls/cpx');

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

if (!flag('yes')) fail('add --yes to confirm (this credits/charges back a real user in this server\'s database).');
if (!/^[0-9a-fA-F]{24}$/.test(userId)) fail('--user must be the user\'s 24-character Mongo ID.');
if (!txn) fail('--txn is required (use the same value for the credit and its chargeback).');
if (!Number.isSafeInteger(coins) || coins < 1) fail('--coins must be a whole number >= 1.');

const secret = String(process.env.CPX_HASH_KEY || '').trim();
const [sourceIp] = readCpxAllowedIps(process.env);
if (!secret || !sourceIp) fail('CPX_HASH_KEY must be set in backend/.env (and CPX_POSTBACK_ALLOWED_IPS, if used, must be valid).');

const query = new URLSearchParams({
  status: flag('reversal') ? '2' : '1',
  trans_id: txn,
  user_id: userId,
  amount_local: String(coins),
  amount_usd: (coins / 700).toFixed(2),
  type: 'complete',
  hash: cpxSecureHash(txn, secret),
}).toString();
const port = process.env.PORT || 5000;

fetch(`http://127.0.0.1:${port}/api/offerwalls/postback/cpx?${query}`, { headers: { 'X-Forwarded-For': sourceIp } })
  .then(async (res) => console.log(`HTTP ${res.status}: ${await res.text()}`))
  .catch((error) => fail(error.message));
