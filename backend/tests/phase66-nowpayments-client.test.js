const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  createNowPaymentsClient, NowPaymentsError, isConfigured, totp, describeStatus, REQUIRED_ENV,
} = require('../services/payouts/nowpaymentsClient');

// RFC 6238 test secret "12345678901234567890" in base32.
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const env = {
  NOWPAYMENTS_API_KEY: 'TEST_api_key',
  NOWPAYMENTS_EMAIL: 'owner@test.local',
  NOWPAYMENTS_PASSWORD: 'TEST_password_value',
  NOWPAYMENTS_2FA_SECRET: RFC_SECRET,
};
const json = (data, status = 200) => new Response(JSON.stringify(data), { status });

// A fake fetch that records every call and answers by "METHOD /path".
function fakeFetch(routes) {
  const calls = [];
  const impl = async (url, options) => {
    const route = `${options.method} ${new URL(url).pathname}`;
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ route, headers: options.headers, body, url });
    const answer = routes[route];
    if (!answer) return json({ message: 'no route' }, 404);
    if (typeof answer === 'function') return answer(calls.filter((c) => c.route === route).length, body);
    return answer.clone();
  };
  return { impl, calls };
}

const created = (status = 'CREATING') => json({
  id: '5000000713',
  withdrawals: [{ id: '5000000000', batch_withdrawal_id: '5000000713', address: 'LTCADDRESS', currency: 'ltc', amount: '0.03', status, hash: null, error: null, fee: null }],
});

test('the 2FA code matches the RFC 6238 test vectors', () => {
  const at = (seconds, digits = 8) => totp(RFC_SECRET, { now: seconds * 1000, digits });
  assert.equal(at(59), '94287082');
  assert.equal(at(1111111109), '07081804');
  assert.equal(at(1111111111), '14050471');
  assert.equal(at(1234567890), '89005924');
  assert.equal(at(2000000000), '69279037');
  assert.equal(totp(RFC_SECRET, { now: 59 * 1000 }), '287082'); // the usual 6 digits
  // lower case, spaces and padding in the secret are fine, garbage is refused
  assert.equal(totp('gezd gnbv gy3t qojq gezd gnbv gy3t qojq====', { now: 59 * 1000 }), '287082');
  assert.throws(() => totp('not*base32!', { now: 0 }), NowPaymentsError);
  assert.throws(() => totp('', { now: 0 }), NowPaymentsError);
});

test('crypto is only configured when all four values exist', () => {
  assert.equal(isConfigured(env), true);
  assert.equal(isConfigured({}), false);
  for (const key of REQUIRED_ENV) {
    assert.equal(isConfigured({ ...env, [key]: '' }), false, key);
    assert.equal(isConfigured({ ...env, [key]: '   ' }), false, key);
    const without = { ...env };
    delete without[key];
    assert.equal(isConfigured(without), false, key);
    assert.throws(() => createNowPaymentsClient({ env: without, fetchImpl: async () => json({}) }), NowPaymentsError);
  }
  assert.throws(() => createNowPaymentsClient({ env: { ...env, NOWPAYMENTS_BASE_URL: 'not a url' }, fetchImpl: async () => json({}) }), NowPaymentsError);
});

test('every status is mapped, and only FINISHED is paid', () => {
  assert.deepEqual(describeStatus('FINISHED'), { status: 'FINISHED', state: 'paid', final: true, safeToResend: false });
  assert.deepEqual(describeStatus('REJECTED'), { status: 'REJECTED', state: 'refused', final: true, safeToResend: true });
  for (const name of ['CREATING', 'WAITING', 'PROCESSING', 'SENDING']) {
    const d = describeStatus(name);
    assert.equal(d.state, 'in_progress', name);
    assert.equal(d.final, false, name);
    assert.equal(d.safeToResend, false, name);
  }
  // FAILED may still be processed later, anything unknown is treated the same: never a second payout.
  for (const name of ['FAILED', 'failed', 'SOMETHING_NEW', '', null, undefined]) {
    const d = describeStatus(name);
    assert.equal(d.safeToResend, false, String(name));
    assert.equal(d.final, false, String(name));
    assert.notEqual(d.state, 'paid', String(name));
  }
  assert.equal(describeStatus('finished').state, 'paid'); // case does not matter
  assert.equal(describeStatus('FAILED').state, 'failed');
  assert.equal(describeStatus('SOMETHING_NEW').state, 'unknown');
});

test('login sends e-mail and password, the token is reused, and a refused token logs in once more', async () => {
  let tokens = 0;
  const { impl, calls } = fakeFetch({
    'POST /v1/auth': () => json({ token: `JWT${++tokens}` }),
    'GET /v1/payout-withdrawal/min-amount/ltc': json({ success: true, result: 0.001 }),
    'POST /v1/payout': () => created(),
    'POST /v1/payout/5000000713/verify': new Response('OK', { status: 200 }),
  });
  let clock = 1_000_000;
  const client = createNowPaymentsClient({ env, fetchImpl: impl, now: () => clock });
  const pay = { externalId: 'tx1', address: 'LTCADDRESS', currency: 'LTC', usd: 3 };

  await client.createPayout(pay);
  assert.equal(calls.filter((c) => c.route === 'POST /v1/auth').length, 1);
  assert.deepEqual(calls[0].body, { email: 'owner@test.local', password: 'TEST_password_value' });
  assert.equal(calls[1].headers.Authorization, 'Bearer JWT1');

  clock += 60_000; // still fresh: no new login
  await client.verifyPayout('5000000713', { code: '123456' });
  assert.equal(calls.filter((c) => c.route === 'POST /v1/auth').length, 1);

  // The next payout call is refused with 401: one fresh login, one retry, then it works.
  const { impl: impl2, calls: calls2 } = fakeFetch({
    'POST /v1/auth': () => json({ token: `JWT${++tokens}` }),
    'POST /v1/payout': (n) => (n === 1 ? json({ message: 'expired' }, 401) : created()),
  });
  const client2 = createNowPaymentsClient({ env, fetchImpl: impl2, now: () => clock });
  const result = await client2.createPayout(pay);
  assert.equal(result.payoutId, '5000000000');
  assert.equal(calls2.filter((c) => c.route === 'POST /v1/auth').length, 2);
  assert.equal(calls2.filter((c) => c.route === 'POST /v1/payout').length, 2);

  // After 4 minutes the token is renewed before the call.
  clock += 5 * 60_000;
  await client.createPayout(pay);
  assert.equal(calls.filter((c) => c.route === 'POST /v1/auth').length, 2);
});

test('a failed login throws without the password or key in the message', async () => {
  const { impl } = fakeFetch({ 'POST /v1/auth': json({ message: 'Invalid credentials' }, 401) });
  const client = createNowPaymentsClient({ env, fetchImpl: impl });
  await assert.rejects(
    () => client.createPayout({ externalId: 'tx1', address: 'A', currency: 'ltc', usd: 1 }),
    (err) => {
      assert.ok(err instanceof NowPaymentsError);
      assert.equal(err.status, 401);
      for (const secret of ['TEST_password_value', 'TEST_api_key', RFC_SECRET]) assert.ok(!String(err.message).includes(secret));
      return true;
    }
  );
  const noToken = createNowPaymentsClient({ env, fetchImpl: fakeFetch({ 'POST /v1/auth': json({}) }).impl });
  await assert.rejects(() => noToken.createPayout({ externalId: 'tx1', address: 'A', currency: 'ltc', usd: 1 }), NowPaymentsError);
});

test('create payout: USD amount, unique id, both headers, ids and status come back', async () => {
  const { impl, calls } = fakeFetch({
    'POST /v1/auth': json({ token: 'JWT' }),
    'POST /v1/payout': created('CREATING'),
  });
  const client = createNowPaymentsClient({ env, fetchImpl: impl });
  const out = await client.createPayout({ externalId: 'tx1', address: 'LTCADDRESS', currency: 'LTC', usd: 2.855, description: 'TaskMint payout' });
  const call = calls.find((c) => c.route === 'POST /v1/payout');
  assert.equal(call.headers['x-api-key'], 'TEST_api_key');
  assert.equal(call.headers.Authorization, 'Bearer JWT');
  assert.deepEqual(call.body, {
    withdrawals: [{
      address: 'LTCADDRESS', currency: 'ltc', fiat_amount: 2.86, fiat_currency: 'usd',
      unique_external_id: 'tx1', payout_description: 'TaskMint payout',
    }],
  });
  assert.equal(out.payoutId, '5000000000');
  assert.equal(out.batchId, '5000000713');
  assert.equal(out.state, 'in_progress');
  assert.equal(out.txid, null);

  // a coin with a memo / tag passes it on
  await client.createPayout({ externalId: 'tx2', address: 'A', currency: 'xrp', usd: 5, extraId: 123456 });
  const memo = calls.filter((c) => c.route === 'POST /v1/payout')[1];
  assert.equal(memo.body.withdrawals[0].extra_id, '123456');

  // bad input is refused before any call
  const before = calls.length;
  for (const bad of [{ externalId: '', address: 'A', currency: 'ltc', usd: 1 }, { externalId: 't', address: '', currency: 'ltc', usd: 1 },
    { externalId: 't', address: 'A', currency: '', usd: 1 }, { externalId: 't', address: 'A', currency: 'ltc', usd: 0 },
    { externalId: 't', address: 'A', currency: 'ltc', usd: -2 }, { externalId: 't', address: 'A', currency: 'ltc', usd: 'abc' }]) {
    await assert.rejects(() => client.createPayout(bad), NowPaymentsError);
  }
  assert.equal(calls.length, before);
});

test('a timeout or network error has no status: the payout may exist', async () => {
  const client = createNowPaymentsClient({
    env,
    fetchImpl: async (url) => {
      if (url.endsWith('/auth')) return json({ token: 'JWT' });
      throw Object.assign(new Error('boom'), { name: 'TimeoutError' });
    },
  });
  await assert.rejects(
    () => client.createPayout({ externalId: 'tx1', address: 'A', currency: 'ltc', usd: 1 }),
    (err) => err instanceof NowPaymentsError && err.status === null && /TimeoutError/.test(err.message)
  );
  // an answer that is not a payout is an error, not a success
  const odd = createNowPaymentsClient({ env, fetchImpl: fakeFetch({ 'POST /v1/auth': json({ token: 'J' }), 'POST /v1/payout': json({ ok: true }) }).impl });
  await assert.rejects(() => odd.createPayout({ externalId: 'tx1', address: 'A', currency: 'ltc', usd: 1 }), NowPaymentsError);
});

test('verify uses the batch id and a fresh 2FA code (or the code it is given)', async () => {
  const { impl, calls } = fakeFetch({
    'POST /v1/auth': json({ token: 'JWT' }),
    'POST /v1/payout/5000000713/verify': new Response('OK', { status: 200 }),
  });
  const client = createNowPaymentsClient({ env, fetchImpl: impl, now: () => 59 * 1000 });
  assert.equal(await client.verifyPayout('5000000713'), true);
  const call = calls.find((c) => c.route === 'POST /v1/payout/5000000713/verify');
  assert.deepEqual(call.body, { verification_code: '287082' });
  assert.equal(call.headers.Authorization, 'Bearer JWT');
  await client.verifyPayout('5000000713', { code: '654321' });
  assert.deepEqual(calls.filter((c) => c.route.endsWith('/verify'))[1].body, { verification_code: '654321' });
  await assert.rejects(() => client.verifyPayout(''), NowPaymentsError);

  const wrong = createNowPaymentsClient({
    env, now: () => 59 * 1000,
    fetchImpl: fakeFetch({ 'POST /v1/auth': json({ token: 'J' }), 'POST /v1/payout/9/verify': json({ message: 'Invalid code' }, 400) }).impl,
  });
  await assert.rejects(() => wrong.verifyPayout('9'), (err) => err.status === 400 && /Invalid code/.test(err.message));
});

test('payout status: finished gives the TXID, others map to a state', async () => {
  const answer = (status, extra = {}) => json({
    id: '5000000713',
    withdrawals: [{ id: '5000000000', batch_withdrawal_id: '5000000713', address: 'LTCADDRESS', currency: 'ltc', amount: '0.03', status, hash: null, error: null, fee: null, ...extra }],
  });
  const make = (response) => createNowPaymentsClient({ env, fetchImpl: fakeFetch({ 'GET /v1/payout/5000000000': response }).impl });

  const done = await make(answer('FINISHED', { hash: 'abc123txid', fee: '0.0001' })).getPayout('5000000000');
  assert.equal(done.state, 'paid');
  assert.equal(done.txid, 'abc123txid');
  assert.equal(done.fee, '0.0001');
  assert.equal(done.batchId, '5000000713');

  const rejected = await make(answer('REJECTED', { error: 'blacklisted address' })).getPayout('5000000000');
  assert.equal(rejected.state, 'refused');
  assert.equal(rejected.error, 'blacklisted address');
  assert.equal(rejected.safeToResend, true);

  const failed = await make(answer('FAILED')).getPayout('5000000000');
  assert.equal(failed.state, 'failed');
  assert.equal(failed.safeToResend, false);

  assert.equal((await make(answer('SENDING')).getPayout('5000000000')).state, 'in_progress');
  await assert.rejects(() => make(json({ message: 'Not found' }, 404)).getPayout('5000000000'), (err) => err.status === 404);
  await assert.rejects(() => make(answer('FINISHED')).getPayout(''), NowPaymentsError);

  // the status call needs the key only, no login
  const { impl, calls } = fakeFetch({ 'GET /v1/payout/5000000000': answer('WAITING') });
  await createNowPaymentsClient({ env, fetchImpl: impl }).getPayout('5000000000');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers['x-api-key'], 'TEST_api_key');
  assert.equal(calls[0].headers.Authorization, undefined);
});

test('address check: valid, invalid, and an unclear answer throws', async () => {
  const bodies = [];
  const client = (response) => createNowPaymentsClient({
    env,
    fetchImpl: async (url, options) => { bodies.push(JSON.parse(options.body)); return response; },
  });
  assert.equal(await client(new Response('OK', { status: 200 })).validateAddress({ address: 'LTCADDRESS', currency: 'LTC' }), true);
  assert.deepEqual(bodies[0], { address: 'LTCADDRESS', currency: 'ltc', extra_id: null });
  assert.equal(await client(json({ status: false, statusCode: 400, code: 'BAD_CREATE_WITHDRAWAL_REQUEST', message: 'Invalid payout_address' }, 400))
    .validateAddress({ address: 'bad', currency: 'ltc' }), false);
  await assert.rejects(() => client(json({ message: 'down' }, 500)).validateAddress({ address: 'A', currency: 'ltc' }), (err) => err.status === 500);
  await assert.rejects(() => createNowPaymentsClient({ env, fetchImpl: async () => { throw new Error('offline'); } }).validateAddress({ address: 'A', currency: 'ltc' }), (err) => err.status === null);
});

test('minimum amount per coin', async () => {
  const make = (response) => createNowPaymentsClient({ env, fetchImpl: fakeFetch({ 'GET /v1/payout-withdrawal/min-amount/ltc': response }).impl });
  assert.equal(await make(json({ success: true, result: 0.00002496 })).getMinAmount('LTC'), 0.00002496);
  await assert.rejects(() => make(json({ success: true })).getMinAmount('ltc'), NowPaymentsError);
  await assert.rejects(() => make(json({ success: true, result: 'x' })).getMinAmount('ltc'), NowPaymentsError);
});

test('only the coin service uses the client (address check), and no secret is written into the source', () => {
  const root = path.join(__dirname, '..');
  const source = fs.readFileSync(path.join(root, 'services/payouts/nowpaymentsClient.js'), 'utf8');
  assert.ok(!/console\.(log|error|warn)/.test(source), 'the client never logs');
  const users = [];
  (function scan(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'tests') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) scan(full);
      else if (entry.name.endsWith('.js') && full !== path.join(root, 'services/payouts/nowpaymentsClient.js')
        && fs.readFileSync(full, 'utf8').includes('nowpaymentsClient')) users.push(full);
    }
  }(root));
  // Phase 2: address check (cryptoCoins.js). Phase 3: sending (cryptoPayout.js), the job that asks again, and the admin approve (only reads isConfigured).
  const found = users.map((file) => path.relative(root, file).split(path.sep).join('/')).sort();
  assert.deepEqual(found, ['routes/admin.js', 'services/payouts/cryptoCoins.js', 'services/payouts/cryptoPayout.js', 'utils/cryptoPayoutJob.js']);
});
