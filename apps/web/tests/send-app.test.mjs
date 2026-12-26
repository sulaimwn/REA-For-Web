// Sending an app when the connection doesn't cooperate. Nothing may use up a second upload by accident.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { afterEach, describe, it } from 'node:test';
import { sendApp, startAnalysis } from '../lib/send-app.ts';
import { UploadError } from '../lib/upload-error.ts';

const ID = '11111111-1111-4111-8111-111111111111';
const TICKET = { jobId: ID, jobToken: 't'.repeat(64), uploadUrl: 'https://uploads.example/file?x=1', headers: { 'Content-Type': 'application/octet-stream' }, expiresAt: '' };
const app = new File(['the whole app'], 'app.asar');
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

/** Answers requests in order. A function is called; an Error means no answer came back. */
function server(...answers) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), ...init });
    const next = answers.shift();
    assert.ok(next, `unexpected request to ${url}`);
    if (next instanceof Error) throw next;
    return typeof next === 'function' ? next() : next;
  };
  return calls;
}
const json = (status, body = {}) => Response.json(body, { status });
const lost = () => new TypeError('Failed to fetch');
function send(over = {}) {
  const stages = [];
  const tickets = [];
  const puts = [];
  const promise = sendApp({
    file: app, signal: new AbortController().signal, onStage: (stage) => { if (stages.at(-1) !== stage) stages.push(stage); }, onTicket: (t) => tickets.push(t),
    put: async (...args) => { puts.push(args); }, wait: async () => {}, ...over,
  });
  return { promise, stages, tickets, puts };
}

describe('sending an app', () => {
  it('fingerprints it, asks for a place, sends it and starts the analysis', async () => {
    const calls = server(json(201, TICKET), json(202));
    const { promise, stages, tickets, puts } = send({ api: 'https://uploads.example' });
    assert.equal(await promise, ID);
    assert.deepEqual(stages, ['check', 'send', 'start']);
    assert.deepEqual(calls.map((c) => c.url), ['https://uploads.example/api/uploads', `https://uploads.example/api/uploads/${ID}/complete`]);
    assert.deepEqual(JSON.parse(calls[0].body), { name: 'app.asar', bytes: app.size, sha256: createHash('sha256').update('the whole app').digest('hex') });
    assert.equal(calls[1].headers.Authorization, `Bearer ${TICKET.jobToken}`);
    assert.deepEqual(tickets, [TICKET]);
    assert.equal(puts[0][0], TICKET.uploadUrl);
  });

  it('keeps a long name’s ending, which says what kind of file it is', async () => {
    const calls = server(json(201, TICKET), json(202));
    await send({ file: new File(['x'], `${'long '.repeat(60)}.asar`) }).promise;
    const { name } = JSON.parse(calls[0].body);
    assert.ok(name.length <= 200 && name.endsWith('.asar'));
  });

  it('passes on the security check’s token', async () => {
    const calls = server(json(201, TICKET), json(202));
    await send({ challenge: async () => 'token' }).promise;
    assert.equal(calls[0].headers['X-REA-Turnstile-Token'], 'token');
  });
});

describe('when the connection drops', () => {
  const dropping = (times) => { let n = 0; return async () => { if (n++ < times) throw new UploadError('gone', null); }; };

  it('asks whether the file arrived before sending it again', async () => {
    const calls = server(json(201, TICKET), json(202));
    assert.equal(await send({ put: dropping(1) }).promise, ID);
    assert.equal(calls.length, 2, 'the second request already started it');
  });

  it('sends it once more with the same ticket when it didn’t arrive', async () => {
    const calls = server(json(201, TICKET), json(409, { error: 'Upload has not finished.' }), json(202));
    assert.equal(await send({ put: dropping(1) }).promise, ID);
    assert.equal(calls.filter((c) => c.url.endsWith('/api/uploads')).length, 1, 'one ticket');
  });

  it('gives up after the second try', async () => {
    server(json(201, TICKET), json(409, { error: 'Upload has not finished.' }), json(409, { error: 'Upload has not finished.' }));
    await assert.rejects(send({ put: dropping(9) }).promise, /gone/u);
  });

  it('keeps asking to start, and carries on if it never hears back', async () => {
    const calls = server(json(201, TICKET), lost(), json(502), lost(), json(202));
    assert.equal(await send().promise, ID);
    assert.equal(calls.length, 5);
    server(json(201, TICKET), ...Array.from({ length: 5 }, lost));
    assert.equal(await send().promise, ID, 'it may well have started, and the job page can tell');
  });

  it('says so when the file is incomplete', async () => {
    server(json(201, TICKET), json(409, { error: 'Upload has not finished.' }));
    await assert.rejects(send().promise, /didn’t arrive in full/u);
  });
});

describe('when it’s refused', () => {
  const said = async (response) => { server(response); return send().promise.then(() => assert.fail('sent'), (e) => e); };

  it('says what to do, in words', async () => {
    for (const [response, words, tryLocal] of [
      [json(429, { error: 'Your daily upload limit has been reached. Try again tomorrow.' }), /used today’s uploads from this network/u, true],
      [json(429, { error: 'The monthly upload allowance has been reached.' }), /this month/u, true],
      [json(503, { error: 'Upload queue is busy. Try again later.' }), /Lots of people/u, true],
      [json(403, { error: 'Upload request origin is not allowed.' }), /own address/u, false],
      [new Response('<html>Bad gateway</html>', { status: 502 }), /aren’t working right now/u, true],
      [new Response('<html>all good</html>', { status: 201 }), /aren’t working right now/u, true],
      [lost(), /connection dropped/u, false],
    ]) {
      const error = await said(response);
      assert.match(error.message, words);
      assert.equal(error.tryLocal, tryLocal, error.message);
    }
  });

  it('stops at once when the visitor cancels', async () => {
    const stop = new AbortController();
    server(() => { stop.abort(); return json(201, TICKET); });
    const { promise, puts } = send({ signal: stop.signal, put: async (_url, _headers, _file, signal) => { signal.throwIfAborted(); } });
    await assert.rejects(promise, { name: 'AbortError' });
    assert.equal(puts.length, 0);
  });
});

it('starting an analysis tells "not there" from "no answer"', async () => {
  const start = (...answers) => { server(...answers); return startAnalysis('', ID, 't', new AbortController().signal, answers.length, async () => {}); };
  assert.equal(await start(json(202)), 'started');
  assert.equal(await start(json(409, { error: 'Upload has not finished.' })), 'missing');
  assert.equal(await start(lost(), json(500)), 'unknown');
  await assert.rejects(start(json(403, { error: 'Invalid job token.' })), UploadError);
});
