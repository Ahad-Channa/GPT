const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SPIN_FEED_DELAY_MS } = require('../utils/cashSpin');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

// The open pages ask for the feed again and again: a win must not be in the answer
// before the reel has stopped.
test('the feed endpoint holds a spin win back as long as the socket event does', () => {
  assert.equal(SPIN_FEED_DELAY_MS, 9000);
  assert.match(read('routes/spin.js'), /SPIN_FEED_DELAY_MS/);
});

// Runs the real route, with the database query captured.
test('GET /recent-earnings asks only for spin wins that are older than the delay', async (t) => {
  const Transaction = require('../models/Transaction');
  let query = null;
  const chain = { sort: () => chain, skip: () => chain, limit: () => chain, populate: () => chain, lean: async () => [] };
  t.mock.method(Transaction, 'find', (q) => { query = q; return chain; });
  const router = require('../routes/public');
  const layer = router.stack.find((l) => l.route?.path === '/recent-earnings');
  const res = { code: 0, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  const before = Date.now();
  await layer.route.stack.at(-1).handle({ query: {} }, res);
  assert.equal(res.code, 200);
  const spin = query.$or.find((part) => part.transactionType === 'spin_reward');
  const limit = spin.createdAt.$lte.getTime();
  assert.ok(limit >= before - 9000 && limit <= Date.now() - 9000);
});
