// The conversation with Claude. A stand-in for the network returns real-shaped event streams, so the installed SDK
// does the parsing.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import { AskDeclinedError, ClaudeConversation } from '../src/claude.js';
import { ASK_MODELS } from '../src/models.js';
import { estimateCost } from '../src/pricing.js';
import type { AppIndex } from '../src/tools.js';
import { app, idOf } from './apps.js';

type Block = { type: string } & Record<string, unknown>;
type Sent = { body: Record<string, any>; beta: string | null };
const M = 'claude-opus-5-6';

/** One streamed response made of content blocks. */
function sse(blocks: Block[], stop: string, usage: object = {}, stopDetails: object | null = null): Response {
  const events: string[] = [];
  const push = (type: string, data: object) => events.push(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  const base = { input_tokens: 100, cache_read_input_tokens: 1000, cache_creation_input_tokens: 50, output_tokens: 1 };
  push('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: M, content: [], stop_reason: null, stop_sequence: null, usage: base } });
  blocks.forEach((b, index) => {
    if (b.type === 'text') {
      push('content_block_start', { index, content_block: { type: 'text', text: '' } });
      for (const text of (b['text'] as string).match(/.{1,12}/gsu) ?? []) push('content_block_delta', { index, delta: { type: 'text_delta', text } });
    } else if (b.type === 'thinking') {
      push('content_block_start', { index, content_block: { type: 'thinking', thinking: '', signature: '' } });
      push('content_block_delta', { index, delta: { type: 'signature_delta', signature: b['signature'] } });
    } else if (b.type === 'tool_use') {
      push('content_block_start', { index, content_block: { type: 'tool_use', id: b['id'], name: b['name'], input: {} } });
      push('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b['input']) } });
    } else push('content_block_start', { index, content_block: b });
    push('content_block_stop', { index });
  });
  push('message_delta', { delta: { stop_reason: stop, stop_sequence: null, stop_details: stopDetails }, usage: { ...base, output_tokens: 20, ...usage } });
  push('message_stop', {});
  return new Response(events.join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } });
}
const text = (t: string): Block => ({ type: 'text', text: t });
const lookup = (id: string, name: string, input: object): Block => ({ type: 'tool_use', id, name, input });

let tiny: AppIndex;
before(async () => { tiny = await app('tiny-electron.asar.rea-7.2.0.json', 'Tiny Notes'); });

function talk(script: (Response | ((init: RequestInit) => Promise<Response>))[]) {
  const sent: Sent[] = [];
  const client = new Anthropic({
    apiKey: 'test', maxRetries: 0, dangerouslyAllowBrowser: true,
    fetch: async (_url, init) => {
      sent.push({ body: JSON.parse(String(init!.body)), beta: new Headers(init!.headers).get('anthropic-beta') });
      const next = script.shift();
      assert.ok(next, 'unexpected extra request');
      return typeof next === 'function' ? next(init!) : next;
    },
  });
  return { sent, chat: new ClaudeConversation(tiny, 'test', client) };
}
const same = (a: unknown, b: unknown) => assert.equal(JSON.stringify(a), JSON.stringify(b));

describe('a conversation with Claude', () => {
  it('streams, looks things up, and only ever adds to what it sent before', async () => {
    const { sent, chat } = talk([
      sse([{ type: 'thinking', signature: 'SIG1' }, text('Let me look.'), lookup('toolu_1', 'search_nodes', { query: 'save', kind: 'any' })], 'tool_use'),
      sse([{ type: 'thinking', signature: 'SIG2' }, text('It writes a file.')], 'end_turn'),
      sse([text('Yes, only on this computer.')], 'end_turn'),
    ]);
    const events: string[] = [];
    const first = await chat.ask('What happens when I click save?', M, { onText: () => events.push('text'), onDiscard: () => events.push('discard'), onLookup: (name) => events.push(name) });
    assert.equal(first.answer, 'It writes a file.');
    assert.equal(first.lookups, 1);
    assert.deepEqual(events.filter((e, i) => e !== events[i - 1]), ['text', 'discard', 'search_nodes', 'text']);
    await chat.ask('Is it kept private?', M);
    const [a, b, c] = sent.map((s) => s.body) as [Sent['body'], Sent['body'], Sent['body']];
    same(b['messages'].slice(0, a['messages'].length), a['messages']);
    same(c['messages'].slice(0, b['messages'].length), b['messages']);
    assert.equal(b['messages'][3].content[0].signature, 'SIG1');
    assert.equal(c['messages'][5].content[0].signature, 'SIG2');
    assert.ok(!sent.some((s) => s.body['tool_choice']), 'a changed tool choice would pay for the whole conversation again');
  });

  it('gives the overview as a cached lookup result, never as instructions', async () => {
    const { sent, chat } = talk([sse([text('ok')], 'end_turn')]);
    await chat.ask('q', M);
    const { messages, system } = sent[0]!.body;
    assert.deepEqual(messages[2].content.map((x: Block) => x.type), ['tool_result', 'text']);
    assert.match(messages[2].content[0].content, /^Tiny Notes \(called tiny-electron in its own files\)/u);
    assert.ok(messages[2].content[0].cache_control);
    assert.doesNotMatch(system, /notes:save/u);
  });

  it('shows the model short ids and the page real ones', async () => {
    const save = idOf(tiny, 'notes:save', 'Message');
    const { sent, chat } = talk([sse([text('ok')], 'end_turn'), sse([text('ok')], 'end_turn')]);
    await chat.ask('q', M);
    const seen = JSON.stringify(sent[0]!.body['messages']);
    assert.ok(!seen.includes(save), 'no long id reaches the model');
    const short = /\[notes:save\]\(node:(n\d+)\)/u.exec(seen)![1]!;
    assert.equal(chat.readable(`It sends [notes:save](node:${short}).`), `It sends [notes:save](node:${save}).`);
  });

  it('drops a stopped question whole, so the next one starts from a valid history', async () => {
    const stop = new AbortController();
    const { sent, chat } = talk([
      sse([text('First answer.')], 'end_turn'),
      sse([lookup('toolu_2', 'project_overview', {})], 'tool_use'),
      (init) => new Promise((_resolve, reject) => { init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))); setTimeout(() => stop.abort(), 10); }),
      sse([text('Third answer.')], 'end_turn'),
    ]);
    await chat.ask('one', M);
    await assert.rejects(chat.ask('two', M, { signal: stop.signal }));
    await chat.ask('three', M);
    const last = sent.at(-1)!.body['messages'];
    assert.deepEqual(last.map((m: { role: string }) => m.role), ['user', 'assistant', 'user', 'assistant', 'user']);
    assert.equal(last.at(-1).content, 'three');
  });

  it('carries on after another model took over part way, and counts what both cost', async () => {
    const attempt = (type: string, model: string, input: number, output: number) => ({ type, model, input_tokens: input, output_tokens: output, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 });
    const { sent, chat } = talk([
      sse([{ type: 'thinking', signature: 'OLD' }, text('Partly '), { type: 'fallback', from: { model: M }, to: { model: 'claude-opus-4-8' }, trigger: { type: 'refusal', category: 'cyber' } }, text('answered.')], 'end_turn',
        { iterations: [attempt('message', M, 1000, 100), attempt('fallback_message', 'claude-opus-4-8', 1200, 200)] }),
      sse([text('Next.')], 'end_turn'),
    ]);
    const first = await chat.ask('q', M);
    assert.equal(first.answer, 'Partly answered.');
    assert.equal(first.costUsd!.toFixed(6), ((1000 * 4 + 100 * 20 + 1200 * 5 + 200 * 25) / 1e6).toFixed(6));
    await chat.ask('q2', M);
    assert.deepEqual(sent[1]!.body['messages'][3].content.map((x: Block) => x.type), ['text', 'fallback', 'text'], 'the first model’s thinking can’t be replayed');
    assert.match(sent[1]!.beta!, /server-side-fallback/u);
    assert.equal(sent[0]!.body['fallbacks'], 'default');
  });

  it('asks again when a lookup comes back malformed', async () => {
    const { sent, chat } = talk([sse([text('x')], 'schema_enforcement_failed'), sse([text('Fine.')], 'end_turn')]);
    assert.equal((await chat.ask('q', M)).answer, 'Fine.');
    same(sent[0]!.body['messages'], sent[1]!.body['messages']);
  });

  it('ends a long search with a note that clears itself', async () => {
    const { sent, chat } = talk([...Array.from({ length: 8 }, (_, i) => sse([lookup(`toolu_${i}`, 'search_nodes', { query: `q${i}`, kind: 'any' })], 'tool_use')), sse([text('Best effort.')], 'end_turn')]);
    assert.equal((await chat.ask('q', M)).lookups, 8);
    const last = sent.at(-1)!.body;
    assert.equal(last['messages'].at(-1).clear_at, 'next_user_message');
    assert.equal(last['tool_choice'], undefined);
  });

  it('says when Claude declined, and when an answer was cut off', async () => {
    await assert.rejects(talk([sse([], 'refusal', {}, { type: 'refusal', explanation: 'Not this one.' })]).chat.ask('q', M), (e) => e instanceof AskDeclinedError && /Not this one/u.test(e.message));
    assert.equal((await talk([sse([text('Half an')], 'max_tokens')]).chat.ask('q', M)).truncated, true);
  });
});

it('prices models by their exact id', () => {
  for (const [model, perMillion] of [['claude-opus-5-6', 4], ['claude-opus-5-5', 4], ['claude-opus-5', 5], ['claude-haiku-5-5', 0.1], ['claude-unknown', null]] as const)
    assert.equal(estimateCost(model, { input_tokens: 10_000, output_tokens: 0 }), perMillion === null ? null : perMillion / 100);
  for (const { id } of ASK_MODELS) assert.ok(estimateCost(id, { input_tokens: 1, output_tokens: 1 }), `${id} has a price`);
  assert.equal(estimateCost('claude-haiku-5-5', { input_tokens: 200_000, output_tokens: 0 }), 0.1, 'long prompts cost five times as much');
});
