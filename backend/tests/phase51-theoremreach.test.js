const test = require('node:test');
const assert = require('node:assert/strict');

const offerwallsRouter = require('../routes/offerwalls');
const Settings = require('../models/Settings');
const { resolveEnabledAdapter, getDisabledResponse } = require('../services/offerwalls/adapters');
const {
  buildTheoremReachWallUrl,
  parseTheoremReachCallback,
  signTheoremReachUrl,
  verifyTheoremReachCallback,
} = require('../services/offerwalls/theoremReach');

const { handleLegacyOfferwallPostback } = offerwallsRouter.__testInternals;

const env = {
  THEOREMREACH_API_KEY: 'api-key',
  THEOREMREACH_SECRET_KEY: 'secret-key',
  THEOREMREACH_CALLBACK_URL: 'https://example.test/api/offerwalls/postback/theoremreach',
  OFFERWALL_ADAPTER_THEOREMREACH_ENABLED: 'true',
};
const USER_ID = 'aaaaaaaaaaaaaaaaaaaaaaaa';

const callback = (params, { secret = env.THEOREMREACH_SECRET_KEY } = {}) => {
  const rawQuery = new URLSearchParams(params).toString();
  const hash = signTheoremReachUrl(`${env.THEOREMREACH_CALLBACK_URL}?${rawQuery}`, secret);
  const full = `${rawQuery}&hash=${hash}`;
  return {
    method: 'GET',
    path: '/postback/theoremreach',
    originalUrl: `/api/offerwalls/postback/theoremreach?${full}`,
    query: Object.fromEntries(new URLSearchParams(full)),
    headers: {},
    body: {},
  };
};

test('signature matches the example published in the TheoremReach dashboard', () => {
  assert.equal(
    signTheoremReachUrl('https://www.abc.com/ex.aspx?abc=def&vid=123', 'ZZ6VkORqV25iSWOVb5cwZ03zpns'),
    'VNBMolYjJug6cDQqOX4oddfteDw'
  );
});

test('wall link is signed, carries the user id and never the secret', () => {
  const url = buildTheoremReachWallUrl(USER_ID, { env, now: 1000 });
  const [unsigned, hash] = url.split('&hash=');
  assert.equal(unsigned, `https://theoremreach.com/respondent_entry/direct?api_key=api-key&user_id=${USER_ID}&transaction_id=${USER_ID}-1000`);
  assert.equal(hash, signTheoremReachUrl(unsigned, 'secret-key'));
  assert.ok(!url.includes('secret-key'));
  assert.equal(buildTheoremReachWallUrl(USER_ID, { env: {} }), '');
  assert.equal(buildTheoremReachWallUrl(undefined, { env }), '');
});

test('adapter works only with all keys and the operator switch', () => {
  assert.ok(resolveEnabledAdapter('theoremreach', { env }));
  for (const key of Object.keys(env)) {
    assert.equal(resolveEnabledAdapter('theoremreach', { env: { ...env, [key]: '' } }), null, key);
  }
  // Not acknowledged while off, so TheoremReach sends it again later.
  assert.equal(getDisabledResponse('theoremreach').status, 503);
});

test('a changed amount, a wrong secret or a repeated parameter is refused', () => {
  const good = callback({ user_id: USER_ID, reward: '70', tx_id: 't1' });
  assert.equal(verifyTheoremReachCallback(good, { env }).passed, true);

  const tampered = { ...good, originalUrl: good.originalUrl.replace('reward=70', 'reward=70000') };
  assert.equal(verifyTheoremReachCallback(tampered, { env }).passed, false);
  assert.equal(verifyTheoremReachCallback(callback({ user_id: USER_ID, reward: '70', tx_id: 't1' }, { secret: 'x' }), { env }).passed, false);
  const repeated = { ...good, query: { ...good.query, reward: ['70', '70000'] } };
  assert.equal(verifyTheoremReachCallback(repeated, { env }).passed, false);
});

test('callback mapping: credit, reversal, debug, zero reward', () => {
  const parse = (params) => parseTheoremReachCallback(callback(params));
  const credit = parse({ user_id: USER_ID, reward: '70', tx_id: 't1' });
  assert.equal(credit.kind, 'credit');
  assert.equal(credit.platformCoins, 70);
  assert.equal(credit.offerTitle, 'Survey');
  assert.equal(parse({ user_id: USER_ID, reward: '70', tx_id: 't1', profiler: '1' }).offerTitle, 'Profile Survey');
  assert.equal(parse({ user_id: USER_ID, reward: '70', tx_id: 't1', offer: 'true', offer_name: 'Game X' }).offerTitle, 'Game X');
  assert.equal(parse({ user_id: USER_ID, reward: '-70', tx_id: 't1', reversal: 'true' }).kind, 'reversal');
  assert.equal(parse({ user_id: '12345', reward: '25', tx_id: 't9', debug: 'true' }).kind, 'ignore');
  assert.equal(parse({ user_id: USER_ID, reward: '0', tx_id: 't1' }).kind, 'ignore');
  assert.equal(parse({ user_id: USER_ID, reward: '-70', tx_id: 't1' }).ok, false);
});

test('end to end: one tx_id credits once, the reversal takes it back once', async (t) => {
  const user = { _id: USER_ID, firebaseUid: 'fb', walletBalance: 0, totalEarned: 0 };
  const txs = [];
  const identities = [];
  const logs = [];
  const find = (list, filter) => list.find((row) => Object.entries(filter).every(([key, cond]) => (
    cond && typeof cond === 'object' && '$ne' in cond ? row[key] !== cond.$ne : String(row[key]) === String(cond)
  ))) || null;
  const apply = (inc = {}) => { for (const [key, value] of Object.entries(inc)) user[key] += value; };
  const models = {
    User: {
      findOneAndUpdate: async (_filter, update) => { apply(update.$inc); return { ...user }; },
      findByIdAndUpdate: async (_id, update) => { apply(update.$inc); return { ...user }; },
    },
    Transaction: {
      findOne: async (filter) => find(txs, filter),
      find: async () => [],
      create: async (doc) => { const row = { _id: `tx${txs.length + 1}`, ...doc }; txs.push(row); return row; },
      findOneAndUpdate: async (filter, update) => {
        const row = find(txs, filter);
        if (!row) return null;
        const before = { ...row };
        Object.assign(row, update.$set);
        return before;
      },
    },
    OfferwallReplayAlert: { updateOne: async () => ({ upsertedCount: 1 }) },
    OfferwallRewardIdentity: {
      findOne: async (filter) => find(identities, filter),
      create: async (doc) => { identities.push({ ...doc }); return doc; },
      updateOne: async (filter, update) => {
        const row = find(identities, filter);
        if (row) Object.assign(row, update.$set);
        else identities.push({ ...filter, ...update.$set, ...update.$setOnInsert });
      },
    },
  };
  const settings = {
    offerwallProviders: [{ id: 'theoremreach', label: 'TheoremReach', enabled: true, conversionRatio: 100 }],
    earningHoldConfig: { enabled: false },
  };
  t.mock.method(Settings, 'getSingleton', async () => settings);
  const options = {
    adapterOptions: { env },
    models,
    runInTransaction: (operation) => operation(null),
    deps: {
      Settings,
      User: { findById: async () => ({ ...user }) },
      notify: async () => {},
      notifyAdmins: async () => {},
      emitWalletUpdate: () => {},
      processVipLevelUp: () => {},
      writePostbackLog: async (entry) => { logs.push(entry); },
    },
  };
  const send = async (req) => {
    const res = { statusCode: 0, body: '', status(code) { this.statusCode = code; return this; }, send(body) { this.body = body; return this; } };
    await handleLegacyOfferwallPostback('theoremreach', req, res, {}, options);
    return res;
  };

  const credit = callback({ user_id: USER_ID, reward: '700', currency: '1.00', tx_id: 'tr-1' });
  assert.equal((await send(credit)).statusCode, 200);
  assert.equal(user.walletBalance, 700);
  assert.equal(txs[0].metadata.providerName, 'TheoremReach');
  assert.equal(txs[0].metadata.offerTitle, 'Survey');
  await send(credit);
  assert.equal(user.walletBalance, 700, 'same tx_id again does not pay twice');

  const reversal = callback({ user_id: USER_ID, reward: '-700', currency: '-1.00', tx_id: 'tr-1', reversal: 'true' });
  assert.equal((await send(reversal)).statusCode, 200);
  await send(reversal);
  assert.equal(user.walletBalance, 0);
  assert.equal(user.totalEarned, 0);
  assert.equal((await send(credit)).statusCode, 200);
  assert.equal(user.walletBalance, 0, 'a reversed tx_id can not be credited again');

  const bad = callback({ user_id: USER_ID, reward: '999', tx_id: 'tr-2' }, { secret: 'wrong' });
  assert.equal((await send(bad)).statusCode, 400);
  const debug = callback({ user_id: USER_ID, reward: '999', tx_id: 'tr-3', debug: 'true' });
  assert.equal((await send(debug)).statusCode, 200);
  assert.equal(user.walletBalance, 0);
});

test('provider is registered switched off, in the Surveys category', () => {
  const defaults = Settings.schema.path('offerwallProviders').defaultValue;
  const list = typeof defaults === 'function' ? defaults() : defaults;
  const provider = list.find((p) => p.id === 'theoremreach');
  assert.equal(provider.enabled, false);
  assert.equal(provider.category, 'surveys');
});
