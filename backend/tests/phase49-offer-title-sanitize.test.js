// Offer/step titles from offerwall callbacks: trailing whitespace is trimmed,
// control characters inside the text are still refused.
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'your-project-id';
const router = require('../routes/offerwalls');
const { sanitizeOfferTitle, readOfferTitle } = router.__testInternals;

test('trailing tab / newline / spaces are trimmed instead of dropping the title', () => {
  assert.equal(sanitizeOfferTitle('Test Offer\t'), 'Test Offer');
  assert.equal(sanitizeOfferTitle('  Bingo Lucky \r\n'), 'Bingo Lucky');
});

test('control characters inside the title, empty values and overlong values are refused', () => {
  assert.equal(sanitizeOfferTitle('Bad\u0000Title'), '');
  assert.equal(sanitizeOfferTitle('Two\nLines'), '');
  assert.equal(sanitizeOfferTitle('\t \n'), '');
  assert.equal(sanitizeOfferTitle(''), '');
  assert.equal(sanitizeOfferTitle(undefined), '');
  assert.equal(sanitizeOfferTitle({ toString: () => 'x' }), '');
  assert.equal(sanitizeOfferTitle('x'.repeat(161)), '');
  assert.equal(sanitizeOfferTitle('x'.repeat(160)), 'x'.repeat(160));
});

test('readOfferTitle finds Lootably\'s offerName even with a trailing tab', () => {
  assert.equal(readOfferTitle({}, { offerName: 'Test Offer\t' }, {}), 'Test Offer');
});
