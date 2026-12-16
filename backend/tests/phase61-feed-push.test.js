const test = require('node:test');
const assert = require('node:assert/strict');
const { createFeedPush } = require('../utils/feedPush');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const setup = () => {
  const sent = [];
  let rows = [{ _id: 'a' }];
  let loads = 0;
  const changed = createFeedPush({
    load: async () => { loads += 1; return rows; },
    getIo: () => ({ emit: (event, payload) => sent.push([event, payload]) }),
    waitMs: 20,
    spinMs: 150,
  });
  // the timers are unref'd in production; keep the test process alive while waiting
  return { sent, changed, loads: () => loads, set: (value) => { rows = value; } };
};

test('many changes at once are one query and one push', async () => {
  const s = setup();
  for (let i = 0; i < 25; i++) s.changed();
  await sleep(100);
  assert.equal(s.loads(), 1);
  assert.deepEqual(s.sent, [['feedRows', [{ _id: 'a' }]]]);
});

test('nothing is sent when the feed looks the same, and nothing runs without a change', async () => {
  const s = setup();
  s.changed();
  await sleep(100);
  s.changed();
  await sleep(100);
  assert.equal(s.sent.length, 1);
  await sleep(200);
  assert.equal(s.loads(), 2);
});

test('a spin win is looked at again after the reel delay', async () => {
  const s = setup();
  s.changed({ spin: true });
  await sleep(90);
  assert.equal(s.sent.length, 1);
  s.set([{ _id: 'win' }, { _id: 'a' }]);
  await sleep(250);
  assert.equal(s.sent.length, 2);
  assert.equal(s.sent[1][1][0]._id, 'win');
});
