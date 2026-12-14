const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { holdDaysLeft, referralHoldFromOffer } = require('../utils/referralHold');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const NOW = new Date('2026-12-15T10:00:00Z');
const inDays = (days) => new Date(NOW.getTime() + days * 86400000);

test('a held offer gives a held referral earning with the very same end date', () => {
  const until = inDays(60);
  const hold = referralHoldFromOffer({ status: 'hold', holdUntil: until }, NOW);
  assert.equal(hold.status, 'hold');
  assert.equal(hold.holdUntil.getTime(), until.getTime());
});

test('an offer without a hold (completed, no date, past date, missing) gives an instant referral earning', () => {
  const instant = { status: 'completed', holdUntil: null };
  assert.deepEqual(referralHoldFromOffer({ status: 'completed', holdUntil: null }, NOW), instant);
  assert.deepEqual(referralHoldFromOffer({ status: 'hold', holdUntil: null }, NOW), instant);
  assert.deepEqual(referralHoldFromOffer({ status: 'hold', holdUntil: inDays(-1) }, NOW), instant);
  assert.deepEqual(referralHoldFromOffer({ status: 'completed', holdUntil: inDays(30) }, NOW), instant);
  assert.deepEqual(referralHoldFromOffer(null, NOW), instant);
});

test('days left are whole days, at least 1 while the hold runs', () => {
  assert.equal(holdDaysLeft(inDays(60), NOW), 60);
  assert.equal(holdDaysLeft(new Date(NOW.getTime() + 3600000), NOW), 1);
  assert.equal(holdDaysLeft(null, NOW), 0);
});

test('all four places that create a referral commission use the offer hold, not a global referral hold', () => {
  for (const file of ['routes/offerwalls.js', 'routes/admin.js', 'services/rewards/rewardService.js']) {
    const source = read(file);
    assert.doesNotMatch(source, /referralConfig\?\.holdDays/, `${file} must not read the global referral hold`);
    assert.match(source, /referralHoldFromOffer\(/, `${file} must use the offer hold`);
  }
  assert.equal((read('routes/admin.js').match(/referralHoldFromOffer\(/g) || []).length, 2);
});

test('the legacy offerwall postback credits the referrer at once when the offer has no hold', () => {
  const source = read('routes/offerwalls.js');
  assert.match(source, /referralHold\.status === 'completed'\s*\n?\s*\? \{ walletBalance: refAmount, referralEarnings: refAmount \}/);
  assert.match(source, /status: referralHold\.status,\s*\n\s*holdUntil: referralHold\.holdUntil/);
});
