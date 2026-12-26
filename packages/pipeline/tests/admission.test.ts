import test from 'node:test';
import assert from 'node:assert/strict';
import { networkIdentity, uploadsLeft } from '../src/admission.js';
import { configFromEnv } from '../src/server.js';

const secret = 'private-network-hmac-test-secret-32-characters';
test('equivalent addresses and IPv6 host changes share a private network quota', () => {
  const identity = networkIdentity('2001:db8:1234:abcd::1', secret);
  assert.equal(identity, networkIdentity('2001:0db8:1234:abcd:0000:0000:0000:0001', secret));
  assert.equal(identity, networkIdentity('2001:db8:1234:abcd:ffff:ffff:ffff:ffff', secret));
  assert.equal(identity, networkIdentity('2001:db8:1234:ab01::1', secret), 'one home can hold 256 of the smaller networks');
  assert.notEqual(identity, networkIdentity('2001:db8:1234:aacd::1', secret));
  assert.equal(networkIdentity('192.0.2.123', secret), networkIdentity('::ffff:192.0.2.123', secret));
  assert.equal(networkIdentity('192.0.2.123', secret), networkIdentity('0:0:0:0:0:ffff:c000:027b', secret));
  assert.equal(networkIdentity('2001:db8::192.0.2.123', secret), networkIdentity('2001:db8::c000:27b', secret));
  assert.match(identity, /^[a-f0-9]{64}$/u);
  assert.notEqual(identity, networkIdentity('2001:db8:1234:abcd::1', secret + '-another'));
});

test('missing, forwarded, malformed or scoped addresses cannot become quota identities', () => {
  for (const address of [null, '', 'garbage', '192.0.2.1, 192.0.2.2', '[::1]', '127.0.0.1:1234', 'fe80::1%eth0'])
    assert.throws(() => networkIdentity(address, secret));
  assert.throws(() => networkIdentity('192.0.2.1', 'short'));
});

const env = {
  PIPELINE_STORAGE: 'r2', PIPELINE_PUBLIC_ORIGIN: 'https://uploads.example.com',
  PIPELINE_WORK_ROOT: 'unused', REDIS_URL: 'redis://localhost:6380',
  PIPELINE_ACCESS_KEY: 'a'.repeat(64), R2_ACCOUNT_ID: 'b'.repeat(32),
  R2_ACCESS_KEY_ID: 'test', R2_SECRET_ACCESS_KEY: 'test-not-a-secret', R2_BUCKET: 'test',
};
test('visitor limiting is opt-in and refuses incomplete proxy/secret configuration', () => {
  assert.equal(configFromEnv(env).visitorSecret, undefined);
  assert.throws(() => configFromEnv({ ...env, PIPELINE_VISITOR_LIMITS: 'true' }));
  assert.throws(() => configFromEnv({ ...env, PIPELINE_VISITOR_LIMITS: '1' }));
  assert.throws(() => configFromEnv({ ...env, PIPELINE_VISITOR_LIMITS: '1', PIPELINE_VISITOR_SECRET: secret }));
  assert.throws(() => configFromEnv({ ...env, PIPELINE_VISITOR_LIMITS: '1', PIPELINE_VISITOR_SECRET: 'short', PIPELINE_TRUST_PROXY: '1' }));
  const config = configFromEnv({ ...env, PIPELINE_VISITOR_LIMITS: '1', PIPELINE_VISITOR_SECRET: secret, PIPELINE_TRUST_PROXY: '1' });
  assert.equal(config.visitorSecret, secret);
});

test('public disk mode retains local-loopback protection and requires private hosted configuration', () => {
  const local = { ...env, PIPELINE_STORAGE: 'local', PIPELINE_DATA_ROOT: 'private-objects', PIPELINE_UPLOAD_SECRET: 's'.repeat(64) };
  assert.throws(() => configFromEnv(local), /loopback/u);
  const hosted = { ...local, PIPELINE_HOSTED_LOCAL: '1', PIPELINE_PUBLIC_UPLOADS: '1',
    PIPELINE_VISITOR_LIMITS: '1', PIPELINE_VISITOR_SECRET: secret, PIPELINE_TRUST_PROXY: '1' };
  const publicConfig = configFromEnv(hosted);
  assert.equal(publicConfig.publicUploads, true);
  assert.equal(publicConfig.hostedLocal, true);
  assert.equal(publicConfig.publicChallenge, undefined, 'first release does not require widget keys');
  assert.throws(() => configFromEnv({ ...env, PIPELINE_PUBLIC_UPLOADS: '1' }), /bounded/u);
  assert.throws(() => configFromEnv({ ...hosted, PIPELINE_VISITOR_LIMITS: '0' }), /quotas/u);
  assert.throws(() => configFromEnv({ ...hosted, PIPELINE_PUBLIC_ORIGIN: 'http://uploads.example.com' }), /HTTPS/u);
  assert.throws(() => configFromEnv({ ...hosted, PIPELINE_ACCESS_KEY: '' }));
  assert.throws(() => configFromEnv({ ...hosted, PIPELINE_TURNSTILE: '1' }));
  assert.throws(() => configFromEnv({ ...hosted, PIPELINE_TURNSTILE: '1', TURNSTILE_SITE_KEY: '1x00000000000000000000AA', TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA' }), /production/u);
});

test('what a network may still upload is the tightest of the four counters, and asking changes none of them', async () => {
  const left = (used: (string | null)[], hosted: boolean) => {
    const asked: string[][] = [];
    // Only reading is possible with this stand-in: any other command would throw.
    const redis = { mget: async (keys: string[]) => { asked.push(keys); return used; } };
    return uploadsLeft(redis as never, 'test', 'a'.repeat(64), hosted).then((n) => { assert.equal(asked[0]!.length, 4); return n; });
  };
  assert.deepEqual(await left([null, null, null, null], true), { left: 3, by: 'network' });
  assert.deepEqual(await left(['1', '1', '1', '1'], true), { left: 2, by: 'network' });
  assert.deepEqual(await left(['3', '3', '3', '3'], true), { left: 0, by: 'network' });
  assert.deepEqual(await left(['0', '0', '24', '100'], true), { left: 1, by: 'site' }, 'the whole site has one left today');
  assert.deepEqual(await left(['0', '0', '0', '500'], true), { left: 0, by: 'month' }, 'the month is used up');
  assert.deepEqual(await left(['5', '3', '25', '500'], true), { left: 0, by: 'month' }, 'waiting a day would not help');
  assert.deepEqual(await left(['5', '0', '0', '0'], true), { left: 0, by: 'hour' });
  assert.deepEqual(await left(['9', '9', '9', '9'], true), { left: 0, by: 'network' }, 'never negative');
  assert.deepEqual(await left([null, null, null, null], false), { left: 5, by: 'hour' });
});
