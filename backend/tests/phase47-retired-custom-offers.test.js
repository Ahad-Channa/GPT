const test = require('node:test');
const assert = require('node:assert/strict');

const CustomOffer = require('../models/CustomOffer');
const CustomOfferSubmission = require('../models/CustomOfferSubmission');
const User = require('../models/User');
const router = require('../routes/customOffers');

// Last handler of a route, i.e. what runs after the auth middleware.
const handlerFor = (method, path) => router.stack
  .find((layer) => layer.route?.path === path && layer.route.methods[method])
  .route.stack.at(-1).handle;

const call = async (handler, req) => {
  const res = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await handler(req, res);
  return res;
};

const query = (value) => ({ select() { return this; }, lean: async () => value });

test('retired custom offers: users only get the ones they already had approved', async (t) => {
  t.mock.method(User, 'findOne', () => query({ _id: 'user1' }));
  const submissions = t.mock.method(CustomOfferSubmission, 'find', () => query([
    { offerId: 'offerA', status: 'approved', adminNote: '' },
  ]));
  const offers = t.mock.method(CustomOffer, 'find', () => query([{ _id: 'offerA', title: 'Old offer' }]));

  const res = await call(handlerFor('get', '/'), { user: { uid: 'u' } });

  assert.deepEqual(submissions.mock.calls[0].arguments[0], { userId: 'user1', status: 'approved' });
  assert.deepEqual(offers.mock.calls[0].arguments[0], { _id: { $in: ['offerA'] } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.offers.length, 1);
  assert.equal(res.body.offers[0].submissionStatus, 'approved');
});

test('retired custom offers: nothing is listed without an approved submission', async (t) => {
  t.mock.method(User, 'findOne', () => query({ _id: 'user1' }));
  t.mock.method(CustomOfferSubmission, 'find', () => query([]));
  const offers = t.mock.method(CustomOffer, 'find', () => query([{ _id: 'offerA' }]));

  const res = await call(handlerFor('get', '/'), { user: { uid: 'u' } });

  assert.deepEqual(res.body.offers, []);
  assert.equal(offers.mock.callCount(), 0);
});

test('retired custom offers: start and submit are refused', async () => {
  for (const path of ['/:id/start', '/:id/submit']) {
    const res = await call(handlerFor('post', path), { params: { id: 'offerA' }, body: {} });
    assert.equal(res.statusCode, 410, path);
    assert.equal(res.body.success, false);
  }
});
