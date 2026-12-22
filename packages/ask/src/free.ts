// The free Ask tier (T030): the same read-only tools, answered by an open model that the website runs on
// Cloudflare Workers AI's free daily allowance, so visitors need no API key.
//
// The tool loop runs in the browser, next to the project (which may be the visitor's own local file);
// only the conversation is sent to the site's /api/ask/free route. The route owns the system prompt and
// the tool list, so it can't be used as a general-purpose free chatbot. Loads no Anthropic SDK code.
import type { StudioProject } from '@rea-studio/schema';
import { ipcAnswer } from './ipc.js';
import { citedNodeIds } from './cite.js';
import { indexGraph, nodeName, type ProjectGraph } from './graph.js';
import { ASK_SYSTEM_PROMPT, STEP_LIMIT_NOTE } from './prompt.js';
import { ASK_TOOLS, runAskTool } from './tools.js';

/** Workers AI model with documented function calling (24k-token context). */
export const FREE_ASK_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const FREE_ASK_MODEL_LABEL = 'Llama 3.3 70B (free, open model)';

/** Limits the route enforces and the client respects, sized for the model's 24k-token context. */
export const FREE_ASK_LIMITS = {
  maxQuestionChars: 1_000,
  maxMessages: 24,
  /** Per message; tool results are truncated to fit. */
  maxMessageChars: 6_000,
  maxTotalChars: 48_000,
  /**
   * Budget on the messages' size as sent: JSON-escaped UTF-8 (`wireBytes`). 36 KB of content plus the per-message
   * JSON overhead stays inside the route's 64 KiB body limit, escapes included. This is a transport budget,
   * not an exact token count; unusually dense text can still exceed the model's context and return a model error.
   */
  maxTotalBytes: 36_000,
  maxToolRounds: 5,
  maxAnswerTokens: 1_024,
} as const;

export type FreeMessage = { role: 'user' | 'assistant' | 'tool'; content: string };
export type FreeToolCall = { name: string; arguments: Record<string, unknown> };
export type FreeChatResponse = { response: string; tool_calls: FreeToolCall[] };
/** One model call through the site's route; `final` asks for an answer without tools. */
export type FreeChat = (request: { messages: FreeMessage[]; final: boolean }, signal?: AbortSignal) => Promise<FreeChatResponse>;

/** The tools in Workers AI's function-calling shape: `{ name, description, parameters }`. */
export function freeAskTools() {
  return ASK_TOOLS.map((t) => ({ name: t.name, description: t.description ?? '', parameters: t.input_schema }));
}

/** The free model's system prompt: Ask's, plus the plain-JSON tool-result convention it uses. */
export const FREE_ASK_SYSTEM_PROMPT = `${ASK_SYSTEM_PROMPT}

Tool results arrive as messages with role "tool", in the order you called the tools. Long results are cut short and say so. A node ID is never a filename. Use the evidence location for files. A bridge member, channel and handler are distinct nodes and need separate citations. If a restricted search is empty, try its API name without a kind filter and follow the returned edges before concluding that evidence is missing.

The project overview is already in the conversation, so don't call it again. Its keyParts hold the main nodes with their ids, and keyLinks say how they connect. If they answer the question, answer straight away; otherwise look up only what is missing. Never repeat a call. The endpoint keyParts are the likely servers and routes the app contacts.

Write for someone who has never seen this app. Explain what each part does and how the parts connect, in plain sentences. For a tour, start with what the app is, then follow it from startup to what the user sees. Do not list raw counts, statuses or JSON field names. Cite at least one node as [name](node:<id>) whenever you mention a part. Copy ids exactly, e.g. [src/main.js](node:n3), and never write "node:" without an id from a tool result.

When the question asks what something is for and the evidence doesn't say, give the likely purpose from its name and call it a guess. Write a Gaps line only for something missing that affects this answer; leave out unrelated gaps.`;

export interface FreeAskOptions {
  chat: FreeChat;
  project: StudioProject | ProjectGraph;
  question: string;
  signal?: AbortSignal;
  onStep?: (step: { type: 'tool'; name: string; input: unknown } | { type: 'answering' }) => void;
}

export interface FreeAskResult {
  answer: string;
  citedNodeIds: string[];
  toolCalls: number;
  model: string;
}

/** Thrown when the free tier is unavailable or used up; the panel offers the Claude-key option instead. */
export class FreeAskUnavailableError extends Error {
  override name = 'FreeAskUnavailableError';
}

const encoder = new TextEncoder();
/** A string's size inside the request body: UTF-8 bytes after JSON escaping, without the quotes. */
export const wireBytes = (text: string) => encoder.encode(JSON.stringify(text)).byteLength - 2;
const bytes = wireBytes;
const CUT_NOTE = ' …[cut short: ask about a more specific node]';
/** Keep both UTF-16 character and wire-byte limits; preserve complete surrogate pairs. */
function fit(text: string, maxChars: number, maxBytes: number): string {
  if (text.length <= maxChars && bytes(text) <= maxBytes) return text;
  let low = 0;
  let high = Math.min(text.length, maxChars - CUT_NOTE.length);
  const prefixBytes = maxBytes - bytes(CUT_NOTE);
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (bytes(text.slice(0, mid)) <= prefixBytes) low = mid;
    else high = mid - 1;
  }
  if (low > 0 && /[\uD800-\uDBFF]/u.test(text[low - 1]!)) low--;
  return `${text.slice(0, low)}${CUT_NOTE}`;
}

/**
 * Short stand-ins (`n1`, `n2`) for node ids. REA ids carry 64 hex digits, which the free model sometimes
 * miscopies, turning a correct citation into "node not found" (T079). They also cost most of its context.
 */
function shortIds(graph: ProjectGraph) {
  const toShort = new Map<string, string>();
  const toReal = new Map<string, string>();
  const shorten = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(shorten);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([key, v]) => {
      if (key !== 'id' || typeof v !== 'string' || !graph.byId.has(v)) return [key, shorten(v)];
      let short = toShort.get(v);
      if (!short) {
        short = `n${toShort.size + 1}`;
        toShort.set(v, short);
        toReal.set(short, v);
      }
      return [key, short];
    }));
  };
  return {
    /** Runs a tool call that uses short ids; the result uses them too. */
    run(name: string, args: Record<string, unknown>): string {
      const real = Object.fromEntries(Object.entries(args).map(([key, v]) =>
        [key, /^(?:id|from_id|to_id)$/u.test(key) && typeof v === 'string' ? toReal.get(v) ?? v : v]));
      return JSON.stringify(shorten(JSON.parse(runAskTool(graph, name, real))));
    },
    /** Puts real ids back into the answer's links. A wrong id is repaired only if the link text names exactly one node the model saw. */
    restore(answer: string): string {
      const byName = new Map<string, string | null>();
      for (const id of toShort.keys()) {
        const name = nodeName(graph.byId.get(id)!);
        byName.set(name, byName.has(name) ? null : id);
      }
      return answer.replace(/\[([^\]\n]*)\]\(node:([^)\n]*)\)/gu, (link, label: string, id: string) => {
        const target = id.trim().replace(/^node:/u, '');
        const real = toReal.get(target) ?? (graph.byId.has(target) ? target : byName.get(label.replace(/[`*]/gu, '').trim()));
        return real ? `[${label}](node:${real})` : link;
      });
    },
  };
}

export async function askProjectFree(opts: FreeAskOptions): Promise<FreeAskResult> {
  const graph = 'byId' in opts.project ? opts.project : indexGraph(opts.project);
  const question = opts.question.trim();
  if (!question) throw new Error('Ask a question first.');
  if (question.length > FREE_ASK_LIMITS.maxQuestionChars) throw new Error(`Keep free questions under ${FREE_ASK_LIMITS.maxQuestionChars} characters.`);
  opts.signal?.throwIfAborted();
  const direct = ipcAnswer(graph, question);
  if (direct) {
    opts.onStep?.({ type: 'tool', name: 'ipc_evidence', input: {} });
    return { answer: direct, citedNodeIds: citedNodeIds(direct, graph), toolCalls: 1, model: 'local-ipc' };
  }
  const messages: FreeMessage[] = [{ role: 'user', content: question }];
  const ids = shortIds(graph);
  // Every question starts from the overview. Left to choose, the free model often searches for words from the
  // question ("external server"), finds nothing and concludes that the app has none (T078).
  opts.onStep?.({ type: 'tool', name: 'project_overview', input: {} });
  messages.push({ role: 'assistant', content: JSON.stringify({ name: 'project_overview', arguments: {} }) });
  messages.push({ role: 'tool', content: fit(ids.run('project_overview', {}), FREE_ASK_LIMITS.maxMessageChars, FREE_ASK_LIMITS.maxTotalBytes / 2) });
  const callKey = (name: string, args: unknown) => JSON.stringify([name, args]);
  const made = new Set([callKey('project_overview', {})]);
  let toolCalls = 1;
  let budgetReached = false;
  for (let round = 0; ; round++) {
    opts.signal?.throwIfAborted();
    // Answer now if the context or round budget is spent.
    const final = budgetReached || round >= FREE_ASK_LIMITS.maxToolRounds
      || messages.length + 3 > FREE_ASK_LIMITS.maxMessages;
    if (final && round > 0) messages.push({ role: 'user', content: STEP_LIMIT_NOTE });
    const reply = await opts.chat({ messages, final }, opts.signal);
    // An unknown tool name gets runAskTool's "Unknown tool" result, so the model can correct itself.
    const calls = final ? [] : reply.tool_calls.filter((c) => typeof c.name === 'string' && c.name.length <= 64);
    if (calls.length === 0) {
      opts.onStep?.({ type: 'answering' });
      const answer = ids.restore(reply.response.trim());
      if (!answer) throw new Error('The free model returned no answer. Try a more specific question.');
      return { answer, citedNodeIds: citedNodeIds(answer, graph), toolCalls, model: FREE_ASK_MODEL };
    }
    const fresh = calls.slice(0, 3).filter((c) => {
      const key = callKey(c.name, c.arguments);
      return !made.has(key) && made.add(key);
    });
    // Only repeats: another round would return the same results, so ask for the answer.
    if (fresh.length === 0) budgetReached = true;
    for (const call of fresh) {
      const assistant = JSON.stringify({ name: call.name, arguments: call.arguments });
      const totalChars = messages.reduce((n, m) => n + m.content.length, 0);
      const totalBytes = messages.reduce((n, m) => n + bytes(m.content), 0);
      // Reserve a final instruction before *each* call, including multi-call replies and large arguments.
      const roomChars = FREE_ASK_LIMITS.maxTotalChars - totalChars - assistant.length - STEP_LIMIT_NOTE.length;
      const roomBytes = FREE_ASK_LIMITS.maxTotalBytes - totalBytes - bytes(assistant) - bytes(STEP_LIMIT_NOTE);
      if (messages.length + 3 > FREE_ASK_LIMITS.maxMessages || assistant.length > FREE_ASK_LIMITS.maxMessageChars
        || roomChars < CUT_NOTE.length || roomBytes < bytes(CUT_NOTE)) {
        budgetReached = true;
        break;
      }
      opts.onStep?.({ type: 'tool', name: call.name, input: call.arguments });
      toolCalls++;
      // Workers AI's documented convention: the chosen call as the assistant turn, then its result.
      messages.push({ role: 'assistant', content: assistant });
      messages.push({ role: 'tool', content: fit(ids.run(call.name, call.arguments),
        Math.min(FREE_ASK_LIMITS.maxMessageChars, roomChars), roomBytes) });
    }
  }
}
