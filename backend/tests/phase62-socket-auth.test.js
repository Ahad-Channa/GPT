const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createSocketAuth } = require('../utils/socketAuth');
const { signTwoFactorToken } = require('../utils/twoFactorUtils');

const OWN = 'a'.repeat(24);
const OTHER = 'b'.repeat(24);
const users = {
  alice: { _id: 'alice-id', role: 'user' },
  banned: { _id: 'banned-id', role: 'user', isBanned: true },
  blocked: { _id: 'blocked-id', role: 'user', fraudStatus: 'blocked' },
  twofa: { _id: 'twofa-id', role: 'user', twoFactorEnabled: true },
  support: { _id: 'support-id', role: 'support_agent' },
  mod: { _id: 'mod-id', role: 'chat_mod' },
  boss: { _id: 'boss-id', role: 'user' },
};
const auth = createSocketAuth({
  verifyIdToken: async (token) => {
    if (!users[token]) throw new Error('invalid token');
    return { uid: token, email: token === 'boss' ? 'boss@test.local' : `${token}@test.local` };
  },
  User: { findOne: async ({ firebaseUid }) => users[firebaseUid] || null },
  SupportTicket: { exists: async ({ _id, userId }) => (_id === OWN && userId === 'alice-id' ? { _id } : null) },
  primaryEmail: () => 'boss@test.local',
});

test('without a valid token nobody is authenticated, whatever id the browser sends', async () => {
  for (const payload of [undefined, null, {}, { userId: 'alice-id' }, { firebaseUid: 'alice' }, { token: 'forged' }, { token: { $ne: null } }]) {
    assert.equal(await auth.authenticate(payload), null);
  }
  assert.equal((await auth.authenticate({ token: 'alice', userId: 'boss-id' })).user._id, 'alice-id');
});

test('banned and blocked users are refused', async () => {
  assert.equal(await auth.authenticate({ token: 'banned' }), null);
  assert.equal(await auth.authenticate({ token: 'blocked' }), null);
});

test('a user with 2FA needs their own valid 2FA token', async () => {
  assert.equal(await auth.authenticate({ token: 'twofa' }), null);
  assert.equal(await auth.authenticate({ token: 'twofa', twoFactorToken: signTwoFactorToken('alice') }), null);
  assert.ok(await auth.authenticate({ token: 'twofa', twoFactorToken: signTwoFactorToken('twofa') }));
});

test('a support ticket is open to its owner and support staff only', async () => {
  assert.equal(await auth.canJoinTicket({ ticketId: OWN }), null);
  assert.equal(await auth.canJoinTicket({ ticketId: OWN, token: 'alice' }), OWN);
  assert.equal(await auth.canJoinTicket({ ticketId: OTHER, token: 'alice' }), null);
  assert.equal(await auth.canJoinTicket({ ticketId: OTHER, token: 'mod' }), null);
  assert.equal(await auth.canJoinTicket({ ticketId: OTHER, token: 'support' }), OTHER);
  assert.equal(await auth.canJoinTicket({ ticketId: OTHER, token: 'boss' }), OTHER);
  assert.equal(await auth.canJoinTicket({ ticketId: { $ne: null }, token: 'alice' }), null);
});

test('the admin rooms are for staff only', async () => {
  assert.equal(await auth.canJoinAdminSupport({ token: 'alice' }), false);
  assert.equal(await auth.canJoinAdminSupport({ token: 'mod' }), false);
  assert.equal(await auth.canJoinAdminSupport({ token: 'support' }), true);
  assert.equal(await auth.canJoinAdminChat(undefined), false);
  assert.equal(await auth.canJoinAdminChat({ token: 'alice' }), false);
  assert.equal(await auth.canJoinAdminChat({ token: 'mod' }), true);
});

test('server and routes use the checks', () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const server = read('server.js');
  assert.doesNotMatch(server, /findById\(data\.userId\)/);
  assert.doesNotMatch(server, /registerSocket\(firebaseUid/);
  for (const check of ['authenticate(data)', 'canJoinTicket(payload)', 'canJoinAdminSupport(payload)', 'canJoinAdminChat(payload)']) {
    assert.ok(server.includes(`socketAuth.${check}`), check);
  }
  const support = read('routes/support.js');
  assert.doesNotMatch(support, /io\.emit\(/);
  const chat = read('routes/chat.js');
  const history = chat.slice(chat.indexOf("router.get('/history'"), chat.indexOf("router.get('/all'"));
  assert.doesNotMatch(history, /email/);
});
