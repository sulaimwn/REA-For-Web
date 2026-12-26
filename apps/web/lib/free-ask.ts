// /api/ask/free (T030): one free-tier model call for the Ask panel, on Cloudflare Workers AI.
// The browser runs the tool loop; this route only accepts that conversation, adds the fixed system prompt
// and Ask tool list, and calls the free model. Guards: same-origin or explicit site/loopback origins, bounded input, a
// per-visitor rate limit, and Workers AI's daily allocation on the Workers Free plan. Paid plans can bill.
import {
  FREE_ASK_LIMITS, FREE_ASK_MODEL, FREE_ASK_SYSTEM_PROMPT, freeAskTools, wireBytes,
  type FreeChatResponse, type FreeMessage, type FreeToolCall,
} from '@rea-studio/ask/free';
import { FREE_ASK_SERVICE_ORIGIN, remoteFreeAskOrigin } from './free-ask-transport.ts';
import { networkOf } from './network.ts';

const MAX_BODY_BYTES = 64 * 1024;
/** Model calls per visitor per minute and per day, counted in this isolate (best effort across the edge). */
const PER_MINUTE = 12;
/** One visitor's share: the whole site gets only a few hundred calls out of a day's free allowance. */
const PER_DAY = 40;

export interface FreeAskEnv {
  AI?: { run(model: string, input: Record<string, unknown>): Promise<unknown> };
  /** Optional Cloudflare rate-limiting binding (`ratelimits` in wrangler.jsonc), if the account has it. */
  ASK_FREE_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'Origin' } });
const fail = (status: number, error: string, message: string) => json(status, { error, message });

const counters = new Map<string, { minute: number; minuteCount: number; day: number; dayCount: number }>();
/** In-isolate limiter: which limit is reached, or null when the question may go ahead. Exported for tests. */
export function freeAskLimit(key: string, now = Date.now()): 'minute' | 'day' | null {
  const minute = Math.floor(now / 60_000);
  const day = Math.floor(now / 86_400_000);
  const c = counters.get(key) ?? { minute, minuteCount: 0, day, dayCount: 0 };
  if (c.minute !== minute) { c.minute = minute; c.minuteCount = 0; }
  if (c.day !== day) { c.day = day; c.dayCount = 0; }
  if (c.dayCount >= PER_DAY) return 'day';
  if (c.minuteCount >= PER_MINUTE) return 'minute';
  c.minuteCount++;
  c.dayCount++;
  // Whoever asked longest ago is forgotten first, so a crowd can't wipe everyone's count at once.
  counters.delete(key);
  counters.set(key, c);
  if (counters.size > 10_000) for (const old of [...counters.keys()].slice(0, 1_000)) counters.delete(old);
  return null;
}

async function boundedText(request: Request): Promise<string | null> {
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/u.test(length) || Number(length) > MAX_BODY_BYTES)) return null;
  const reader = request.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

/** Validates the browser's conversation; returns an error message, or the messages. */
export function parseFreeAskBody(value: unknown): { messages: FreeMessage[]; final: boolean } | string {
  const body = value as { messages?: unknown; final?: unknown } | null;
  if (!body || typeof body !== 'object' || !Array.isArray(body.messages)) return 'Expected { messages, final }.';
  const messages = body.messages as unknown[];
  if (messages.length < 1 || messages.length > FREE_ASK_LIMITS.maxMessages) return 'Too many messages.';
  let total = 0;
  let totalBytes = 0;
  const clean: FreeMessage[] = [];
  for (const [i, m] of messages.entries()) {
    const { role, content } = (m ?? {}) as { role?: unknown; content?: unknown };
    if (!['user', 'assistant', 'tool'].includes(role as string) || typeof content !== 'string') return 'Invalid message.';
    if (i === 0 && (role !== 'user' || content.length > FREE_ASK_LIMITS.maxQuestionChars)) return 'The first message must be a short question.';
    if (content.length > FREE_ASK_LIMITS.maxMessageChars) return 'A message is too long.';
    total += content.length;
    totalBytes += wireBytes(content);
    // Forward only validated fields; arbitrary browser-supplied message metadata stays out of inference.
    clean.push({ role: role as FreeMessage['role'], content });
  }
  if (total > FREE_ASK_LIMITS.maxTotalChars || totalBytes > FREE_ASK_LIMITS.maxTotalBytes) return 'The conversation is too long.';
  return { messages: clean, final: body.final === true };
}

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const parsed = (s: string): unknown => { try { return JSON.parse(s); } catch { return null; } };

// Unknown names pass through (bounded): the browser answers them with an "Unknown tool" result.
function toolCall(value: unknown): FreeToolCall[] {
  const c = object(value) && object(value['function']) ? value['function'] : value;
  if (!object(c) || typeof c['name'] !== 'string' || !c['name'] || c['name'].length > 64) return [];
  const raw = c['arguments'] ?? c['parameters'];
  const args = typeof raw === 'string' ? parsed(raw) : raw;
  return [{ name: c['name'], arguments: object(args) ? args : {} }];
}

/**
 * A Workers AI reply → `{ response, tool_calls, cut }`. Llama 3.3 answers with `response` and `tool_calls`, newer
 * models with OpenAI's `choices`, and either may write a lookup out as plain text instead of calling it.
 */
export function normalizeFreeReply(raw: unknown): FreeChatResponse {
  const r = object(raw) ? raw : {};
  const choice = Array.isArray(r['choices']) ? r['choices'][0] : null;
  const message = object(choice) && object(choice['message']) ? choice['message'] : r;
  const content = message['content'] ?? message['response'];
  const response = typeof content === 'string' ? content : object(content) ? JSON.stringify(content) : '';
  const usage = object(r['usage']) ? r['usage'] : {};
  const cut = (object(choice) && choice['finish_reason'] === 'length') || Number(usage['completion_tokens'] ?? 0) >= FREE_ASK_LIMITS.maxAnswerTokens;
  const listed = (Array.isArray(message['tool_calls']) ? message['tool_calls'] : []).slice(0, 3).flatMap(toolCall);
  if (listed.length) return { response, tool_calls: listed, cut };
  // Only a reply that is nothing but a call to one of our lookups counts. An answer that quotes JSON stays an answer.
  const written = toolCall(parsed(response.trim().replace(/^```(?:json)?\s*|\s*```$/gu, '').replace(/^<\|python_tag\|>/u, '')));
  return written.length && freeAskTools().some((t) => t.name === written[0]!.name) ? { response: '', tool_calls: written, cut } : { response, tool_calls: [], cut };
}

/**
 * The browser's Origin must be this site: its URL origin, or the Host it was addressed to (proxies and local
 * previews rewrite the request URL). Stops other websites from spending the allowance from their visitors'
 * browsers; non-browser clients are bounded by the rate and daily limits instead.
 */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== origin) return false;
    return origin === new URL(request.url).origin || parsed.host === request.headers.get('host');
  } catch {
    return false;
  }
}

/** Cross-origin callers only reach the canonical Cloudflare service, never an arbitrary fork. */
function remoteOrigin(request: Request): string | null {
  const origin = request.headers.get('origin');
  if (!origin || !remoteFreeAskOrigin(origin)) return null;
  return new URL(request.url).origin === FREE_ASK_SERVICE_ORIGIN || request.headers.get('host') === 'reaforweb.com'
    ? origin : null;
}

export function handleFreeAskOptions(request: Request): Response {
  const origin = remoteOrigin(request) ?? (sameOrigin(request) ? request.headers.get('origin') : null);
  if (!origin) return fail(403, 'forbidden', 'Free questions work only from this site’s Ask panel.');
  const headers = (request.headers.get('access-control-request-headers') ?? '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean);
  if (request.headers.get('access-control-request-method') !== 'POST' || headers.some(h => h !== 'content-type')) {
    return fail(403, 'forbidden', 'Unsupported free question request.');
  }
  return new Response(null, { status: 204, headers: {
    'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST',
    'access-control-allow-headers': 'Content-Type', 'cache-control': 'no-store', vary: 'Origin',
  } });
}

export async function handleFreeAsk(request: Request, env: FreeAskEnv): Promise<Response> {
  const origin = remoteOrigin(request);
  if (!sameOrigin(request) && !origin) return fail(403, 'forbidden', 'Free questions work only from this site’s Ask panel.');
  const response = await answerFreeAsk(request, env);
  if (origin) response.headers.set('access-control-allow-origin', origin);
  return response;
}

async function answerFreeAsk(request: Request, env: FreeAskEnv): Promise<Response> {
  if (!env.AI) return fail(503, 'unavailable', 'Free questions aren’t available on this server. Use your own Claude key instead.');
  const text = await boundedText(request);
  if (text === null) return fail(413, 'too_large', 'This conversation is too large for the free tier.');
  let value: unknown;
  try { value = JSON.parse(text); } catch { return fail(400, 'bad_request', 'Invalid JSON.'); }
  const parsed = parseFreeAskBody(value);
  if (typeof parsed === 'string') return fail(400, 'bad_request', parsed);

  const visitor = networkOf(request.headers.get('cf-connecting-ip') ?? 'unknown');
  if (env.ASK_FREE_LIMITER && !(await env.ASK_FREE_LIMITER.limit({ key: `ask-free:${visitor}` })).success) {
    return fail(429, 'rate_limited', 'Too many free questions at once. Wait a minute, or use your own Claude key.');
  }
  const limit = freeAskLimit(visitor);
  if (limit === 'day') return fail(429, 'rate_limited', `Your network has asked its ${PER_DAY} free questions for today. There are more after midnight UTC, or you can use your own Claude key.`);
  if (limit) return fail(429, 'rate_limited', 'Too many free questions at once. Wait a minute, or use your own Claude key.');

  try {
    const raw = await env.AI.run(FREE_ASK_MODEL, {
      messages: [{ role: 'system', content: FREE_ASK_SYSTEM_PROMPT }, ...parsed.messages],
      ...(parsed.final ? {} : { tools: freeAskTools() }),
      max_tokens: FREE_ASK_LIMITS.maxAnswerTokens,
    });
    // What a question costs, so the limits above can follow real use. Never what was asked.
    if (object(raw) && object(raw['usage'])) console.log(JSON.stringify({ event: 'free-ask', usage: raw['usage'] }));
    return json(200, normalizeFreeReply(raw));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // Workers Free rejects requests past its daily allocation (4006). Paid accounts may bill overages.
    if (/4006|daily free allocation|neurons/iu.test(message)) {
      return fail(429, 'exhausted', 'Today’s free questions are used up. They reset at midnight UTC; you can also use your own Claude key.');
    }
    return fail(502, 'model_error', 'The free model didn’t answer. Try again in a moment.');
  }
}
