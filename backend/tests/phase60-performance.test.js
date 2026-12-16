const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { getSpinStatus } = require('../services/spin/spinService');
const { getCollectionStatus } = require('../services/collection/collectionService');

// A database that answers only after both reads have been asked for.
const gate = (accountModel) => {
  const asked = [];
  let release;
  const both = new Promise((resolve) => { release = resolve; });
  const answer = async (name, value) => {
    asked.push(name);
    if (asked.length === 2) release();
    await Promise.race([both, new Promise((_, no) => setTimeout(() => no(new Error(`${name} waited alone: the reads are not parallel`)), 500))]);
    return value;
  };
  return {
    asked,
    models: {
      [accountModel]: {
        findOne: () => answer('account', { counted: [], lots: [], debt: 0, version: 0, cards: [] }),
        updateOne: async () => ({ modifiedCount: 1 }),
      },
      Transaction: { find: () => ({ select: () => answer('earnings', []) }) },
    },
  };
};

test('spin status reads the account and the earnings at the same time', async () => {
  const db = gate('SpinAccount');
  await getSpinStatus({ userId: 'u1', startAt: new Date(0), overrides: db.models });
  assert.deepEqual(db.asked.sort(), ['account', 'earnings']);
});

test('pack status reads the account and the earnings at the same time', async () => {
  const db = gate('CollectionAccount');
  await getCollectionStatus({ userId: 'u1', startAt: new Date(0), overrides: db.models });
  assert.deepEqual(db.asked.sort(), ['account', 'earnings']);
});

test('spin and pack routes read the settings during the login check and reuse the user it loaded', () => {
  for (const file of ['spin.js', 'collection.js']) {
    const src = fs.readFileSync(path.join(__dirname, '../routes', file), 'utf8');
    assert.match(src, /router\.get\('\/status', withSettings, verifyToken/);
    assert.match(src, /withSettings, verifyToken, async \(req, res\) => \{\s*try \{\s*const authMs/);
    assert.match(src, /req\.userRecord \|\|/);
  }
  const auth = fs.readFileSync(path.join(__dirname, '../middlewares/authMiddleware.js'), 'utf8');
  assert.match(auth, /req\.userRecord = userRecord \|\| null;/);
});

test('a new notification is announced only to the sockets of its user, without content', async (t) => {
  const mongoose = require('mongoose');
  require('../models/User');
  const Notification = require('../models/Notification');
  const { registerSocket } = require('../utils/walletEvents');
  const socket = () => ({ got: [], on() {}, emit(event, payload) { this.got.push([event, payload]); } });
  const mine = socket();
  const other = socket();
  registerSocket('uid-mine', mine);
  registerSocket('uid-other', other);
  let query = null;
  t.mock.method(mongoose.model('User'), 'find', (q) => {
    query = q;
    return { select: () => ({ lean: async () => [{ firebaseUid: 'uid-mine' }] }) };
  });
  await Notification.announce(['id1', 'id1', null]);
  assert.deepEqual(query, { _id: { $in: ['id1'] } });
  assert.deepEqual(mine.got, [['notificationsChanged', {}]]);
  assert.deepEqual(other.got, []);
});
