const test = require('node:test');
const assert = require('node:assert/strict');
const { getOfferImages, offerIdsOf } = require('../utils/offerImages');

const A = '64b000000000000000000001';
const B = '64b000000000000000000002';
const model = (offers) => ({
  find: () => ({ select: () => ({ lean: async () => offers }) }),
});

test('only offer rows with an offer id are looked up, each offer once', () => {
  assert.deepEqual(offerIdsOf([
    { transactionType: 'direct_offer_reward', sourceId: A },
    { transactionType: 'direct_offer_reward', sourceId: A },
    { transactionType: 'custom_offer_reward', sourceId: B },
    { transactionType: 'referral_reward', sourceId: B },
    { transactionType: 'offer_reward' },
    { transactionType: 'offer_reward', sourceId: 'not-an-id' },
  ]), [A, B]);
});

test('cover image wins over icon, emoji icons are not pictures', async () => {
  const images = await getOfferImages(
    [{ transactionType: 'direct_offer_reward', sourceId: A }, { transactionType: 'custom_offer_reward', sourceId: B }],
    [model([{ _id: A, coverImage: 'data:image/png;base64,AAA', icon: 'https://x/i.png' }]), model([{ _id: B, icon: '🎮' }])],
  );
  assert.deepEqual(images, { [A]: 'data:image/png;base64,AAA' });
});

test('a lookup error leaves the list without pictures instead of failing it', async () => {
  const broken = { find: () => { throw new Error('db down'); } };
  assert.deepEqual(await getOfferImages([{ transactionType: 'offer_reward', sourceId: A }], [broken]), {});
});
