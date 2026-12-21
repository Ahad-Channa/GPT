const test = require('node:test');
const assert = require('node:assert/strict');
const { applyAdminLimits } = require('../services/payouts/withdrawal');

const range = { id: 'p', kind: 'paypal', currency: 'EUR', rate: 0.5, range: { min: 1, max: 900 } };
const fixed = { id: 'g', kind: 'giftcard', currency: 'USD', rate: 1, fixed: [5, 10, 25, 50, 100] };

test('no admin limit leaves the option as Tremendous states it', () => {
  assert.equal(applyAdminLimits(range, { minUSD: 0, maxUSD: 0 }), range);
  assert.equal(applyAdminLimits(range, undefined), range);
});

test('admin max narrows the range, converted to the option currency', () => {
  const out = applyAdminLimits(range, { minUSD: 0, maxUSD: 100 });
  assert.deepEqual(out.range, { min: 1, max: 50 }); // 100 USD x 0.5 EUR per USD
});

test('admin min raises the range, and a range that becomes empty is dropped', () => {
  assert.deepEqual(applyAdminLimits(range, { minUSD: 20, maxUSD: 0 }).range, { min: 10, max: 900 });
  assert.equal(applyAdminLimits(range, { minUSD: 2000, maxUSD: 0 }), null);
});

test('fixed amounts are filtered; nothing left means the option is hidden', () => {
  assert.deepEqual(applyAdminLimits(fixed, { minUSD: 10, maxUSD: 50 }).fixed, [10, 25, 50]);
  assert.equal(applyAdminLimits(fixed, { minUSD: 500, maxUSD: 0 }), null);
});

test('the original option object is not changed', () => {
  applyAdminLimits(fixed, { minUSD: 25, maxUSD: 0 });
  assert.deepEqual(fixed.fixed, [5, 10, 25, 50, 100]);
});
