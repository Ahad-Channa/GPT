#!/usr/bin/env node
/*
 * Staging test tool: sends a correctly signed ArcScale Media postback (signed JSON)
 * to THIS server's own backend, so crediting and chargebacks can be tested without
 * a real offer.
 *
 * Run it ON THE SERVER from the backend folder (it reads backend/.env):
 *
 *   node scripts/simulate-arcscale-postback.js --yes --user <userId> --cents 500 --conversion sim-001
 *   node scripts/simulate-arcscale-postback.js --yes --user <userId> --cents 500 --conversion sim-001 --status rejected
 *   node scripts/simulate-arcscale-postback.js --yes --user <userId> --cents 500 --conversion sim-002 --test
 *
 * 500 cents = $5 = 5,000 coins. --status is approved (default), rejected or pending.
 * --test sends test:true, which must never credit anything.
 *
 * The credit/chargeback is REAL for that user in the database this backend uses:
 * use a test user on staging, never on the live site.
 */
const path = require('path');
const crypto = require('crypto');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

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
const conversion = opt('conversion');
const cents = Number(opt('cents', '0'));
const status = opt('status', 'approved');

if (!flag('yes')) fail('add --yes to confirm (this credits/charges back a real user in this server\'s database).');
if (!/^[0-9a-fA-F]{24}$/.test(userId)) fail('--user must be the user\'s 24-character Mongo ID.');
if (!conversion) fail('--conversion is required (use the same value for the credit and its chargeback).');
if (!Number.isSafeInteger(cents) || cents < 1) fail('--cents must be a whole number >= 1.');
if (!['approved', 'rejected', 'pending'].includes(status)) fail('--status must be approved, rejected or pending.');

const secret = String(process.env.ARCSCALE_POSTBACK_SECRET || '').trim();
if (!secret) fail('ARCSCALE_POSTBACK_SECRET must be set in backend/.env.');

const body = JSON.stringify({
  type: 'completion',
  event_id: crypto.randomBytes(15).toString('hex'),
  conversion_id: conversion,
  sub_id: userId,
  offer_title: 'Simulated offer',
  status,
  payout_cents: cents,
  currency: 'USD',
  occurred_at: new Date().toISOString(),
  ...(flag('test') && { test: true }),
});
const timestamp = String(Math.floor(Date.now() / 1000));
const signature = crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
const port = process.env.PORT || 5000;

fetch(`http://127.0.0.1:${port}/api/offerwalls/postback/arcscale`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-ArcScale-Signature': signature,
    'X-ArcScale-Timestamp': timestamp,
    'X-ArcScale-Event': crypto.randomUUID(),
  },
  body,
})
  .then(async (res) => console.log(`HTTP ${res.status}: ${await res.text()}`))
  .catch((error) => fail(error.message));
