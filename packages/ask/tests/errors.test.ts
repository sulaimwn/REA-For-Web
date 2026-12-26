// What someone reads when Claude can't answer, from the errors the real SDK makes out of real response bodies.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import { describeAskError } from '../src/errors.js';

const body = (type: string, message: string, details?: object) => JSON.stringify({ type: 'error', error: { type, message, ...(details ? { details } : {}) }, request_id: 'req_1' });
async function failing(fetch: typeof globalThis.fetch, signal?: AbortSignal) {
  const client = new Anthropic({ apiKey: 'test', maxRetries: 0, fetch });
  try {
    await client.beta.messages.stream({ model: 'm', max_tokens: 10, messages: [{ role: 'user', content: 'q' }] }, { signal }).finalMessage();
  } catch (e) {
    return describeAskError(e);
  }
  return assert.fail('expected an error');
}
const answering = (status: number, text: string) => async () => new Response(text, { status, headers: { 'content-type': 'application/json' } });

describe('what went wrong, in words', () => {
  const cases: [name: string, status: number, text: string, say: RegExp, also?: { retry?: boolean; showKeyForm?: boolean }][] = [
    ['no credit, as a bad request', 400, body('invalid_request_error', 'Your credit balance is too low to access the Anthropic API.'), /no credit/u],
    ['no credit, as a billing error', 402, body('billing_error', 'There’s an issue with your billing.'), /no credit/u],
    ['a wrong key', 401, body('authentication_error', 'invalid x-api-key'), /didn’t accept that key/u, { showKeyForm: true }],
    ['an organization that blocks browsers', 401, body('authentication_error', 'CORS requests are not allowed for this Organization because of custom retention settings'), /blocks using its key from a browser/u],
    ['a model that needs data retention', 400, body('invalid_request_error', 'In order to access this model, your organization or workspace must have data retention enabled.'), /data retention/u],
    ['any other bad request', 400, body('invalid_request_error', 'messages.1.content.0: Invalid `signature`'), /new conversation/u],
    ['a model the key can’t use', 403, body('permission_error', 'no'), /isn’t allowed/u],
    ['an unknown model', 404, body('not_found_error', 'model: x'), /isn’t available/u],
    ['too many requests', 429, body('rate_limit_error', 'slow down'), /Wait a minute/u, { retry: true }],
    ['a spending limit', 429, body('rate_limit_error', 'You have reached your API usage limits', { error_code: 'enforced_spend_limit_reached' }), /spending limit/u],
    ['a busy service', 529, body('overloaded_error', 'Overloaded'), /very busy/u, { retry: true }],
    ['a broken service', 500, body('api_error', 'Internal'), /problem on its side/u, { retry: true }],
    ['an error page', 502, '<html>bad gateway</html>', /502/u, { retry: true }],
  ];
  for (const [name, status, text, say, { retry = false, showKeyForm = false } = {}] of cases) {
    it(name, async () => {
      const said = await failing(answering(status, text));
      assert.match(said.message, say);
      assert.doesNotMatch(said.message, /[{}]|"type"/u, 'no raw JSON');
      assert.deepEqual([said.retry, said.showKeyForm], [retry, showKeyForm]);
    });
  }

  it('no connection', async () => assert.match((await failing(async () => { throw new TypeError('Failed to fetch'); })).message, /Couldn’t reach Claude/u));

  it('nothing to say when the visitor pressed Stop', async () => {
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 10);
    const said = await failing((_, init) => new Promise((_resolve, reject) => { init!.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))); }), stop.signal);
    assert.equal(said.message, '');
  });
});
