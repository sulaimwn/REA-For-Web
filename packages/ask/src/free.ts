// The free Ask tier (T030): an open model that the website runs on Cloudflare Workers AI's free daily allowance,
// so visitors need no key.
//
// The lookups run in the browser, next to the project (which may be the visitor's own local file); only the
// conversation goes to the site's /api/ask/free route. The route owns the system prompt and the tool list, so it
// can't be used as a general-purpose free chatbot. Loads no Anthropic SDK code.
import { citedNodeIds } from './answer.js';
import { askBrief, type ShortIds } from './brief.js';
import { directAnswer } from './direct.js';
export { asksWhatChanged } from './everyday.js';
import { ASK_TOOLS, idsFor, runLookup, type AppIndex } from './tools.js';
import { ASK_SYSTEM_PROMPT, STEP_LIMIT_NOTE } from './prompt.js';
import { seedLookups } from './seed.js';
import type { AskAnswer, AskEvents, AskTurn } from './types.js';

/** Workers AI model with documented function calling (24k-token context). */
export const FREE_ASK_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const FREE_ASK_MODEL_LABEL = 'Llama 3.3 70B';
/** Answered by this page from the map, with no model involved. */
export const FROM_THE_MAP = 'map';

/** Limits the route enforces and the client respects, sized for the model's 24k-token context. */
export const FREE_ASK_LIMITS = {
  maxQuestionChars: 1_000,
  maxMessages: 24,
  /** Per message; lookup results are cut to fit. */
  maxMessageChars: 6_000,
  maxTotalChars: 48_000,
  /**
   * Budget on the messages' size as sent: JSON-escaped UTF-8 (`wireBytes`). 36 KB of content plus the per-message
   * JSON overhead stays inside the route's 64 KiB body limit, escapes included. This is a transport budget,
   * not an exact token count; unusually dense text can still exceed the model's context and return a model error.
   */
  maxTotalBytes: 36_000,
  maxToolRounds: 3,
  maxAnswerTokens: 1_024,
} as const;

export type FreeMessage = { role: 'user' | 'assistant' | 'tool'; content: string };
export type FreeToolCall = { name: string; arguments: Record<string, unknown> };
export type FreeChatResponse = {
  response: string;
  tool_calls: FreeToolCall[];
  /** The reply ran into its length limit. */
  cut?: boolean;
};
/** One model call through the site's route; `final` asks for an answer without lookups. */
export type FreeChat = (request: { messages: FreeMessage[]; final: boolean }, signal?: AbortSignal) => Promise<FreeChatResponse>;

/** The lookups in Workers AI's function-calling shape: `{ name, description, parameters }`. */
export function freeAskTools() {
  return ASK_TOOLS.map((t) => ({ name: t.name, description: t.description ?? '', parameters: t.input_schema }));
}

export const FREE_ASK_SYSTEM_PROMPT = `${ASK_SYSTEM_PROMPT}

Lookup results arrive as messages with role "tool". Long ones are cut short and say so.

The last message may repeat the question and say how to answer. If a fact you need is missing, call one tool before you answer. Don't repeat a call. Never write a tool call or JSON in an answer.`;

/** Thrown when the free tier is unavailable or used up; the panel offers the Claude-key option instead. */
export class FreeAskUnavailableError extends Error {
  override name = 'FreeAskUnavailableError';
}

const encoder = new TextEncoder();
/** A string's size inside the request body: UTF-8 bytes after JSON escaping, without the quotes. */
export const wireBytes = (text: string) => encoder.encode(JSON.stringify(text)).byteLength - 2;
const CUT_NOTE = ' …[cut short: ask about a more specific part]';

/** Keeps both the character and the byte limit, without splitting a surrogate pair. */
export function fit(text: string, maxChars: number, maxBytes: number): string {
  if (text.length <= maxChars && wireBytes(text) <= maxBytes) return text;
  let low = 0;
  let high = Math.min(text.length, maxChars - CUT_NOTE.length);
  const prefixBytes = maxBytes - wireBytes(CUT_NOTE);
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (wireBytes(text.slice(0, mid)) <= prefixBytes) low = mid;
    else high = mid - 1;
  }
  if (low > 0 && /[\uD800-\uDBFF]/u.test(text[low - 1]!)) low--;
  return `${text.slice(0, low)}${CUT_NOTE}`;
}

const WHAT_IS_IT = /\bwhat (?:is|does|do|are)\b.*\b(?:app|program|this|it)\b|\bput together\b|\bbuilt\b|\btour\b/iu;

/** The question again, last, with how to answer it. A small model follows what it read most recently. */
export function restated(question: string): string {
  return `Question: ${question}

If the facts above answer it, answer now. If one specific fact is missing, call one tool to get it first.
Write for a curious person who does not program:
- Start with the answer itself, in one or two plain sentences. No heading.
- Then at most 5 short points. Each is a full sentence that says what something does or lets the app do, with one link copied exactly from above, such as [name](node:n4).
- Only include points that help answer this question. Never list parts by type, and never list a part without saying why it matters here.
- When a name only suggests something, say "probably".
${WHAT_IS_IT.test(question) ? '- If you recognize the app by name, you may add one sentence about what it is generally known for, starting with "From general knowledge,".\n' : ''}- Finish with one sentence about what the analysis could not see, only if it changes this answer.`;
}

const call = (name: string, args: Record<string, unknown>): FreeMessage => ({ role: 'assistant', content: JSON.stringify({ name, arguments: args }) });
/** How many earlier turns go along with a follow-up. */
const KEEP_TURNS = 4;

/** A conversation with the free model. Each question is sent as a fresh, complete request inside the route's limits. */
export class FreeConversation {
  private readonly ids: ShortIds;
  private turns: AskTurn[] = [];

  constructor(private readonly app: AppIndex, private readonly chat: FreeChat) {
    this.ids = idsFor(app);
  }

  /** Everything the model reads before its first word about a question. */
  opening(question: string): FreeMessage[] {
    const max = FREE_ASK_LIMITS.maxMessageChars;
    const past = this.turns.slice(-KEEP_TURNS);
    const messages: FreeMessage[] = [
      { role: 'user', content: past[0]?.question ?? question },
      call('project_overview', {}),
      { role: 'tool', content: fit(askBrief(this.app.anatomy, this.app.about, this.ids, question, max - 400), max, max * 2) },
    ];
    past.forEach((turn, i) => {
      if (i > 0) messages.push({ role: 'user', content: turn.question });
      messages.push({ role: 'assistant', content: fit(this.ids.shorten(turn.answer), 1_500, 3_000) });
    });
    if (past.length) messages.push({ role: 'user', content: question });
    const seed = seedLookups(this.app.parts, this.ids, question);
    // "Why does it need that?" names nothing. After an earlier answer, "no match" would only mislead.
    if (seed && (seed.found || !past.length)) messages.push(call('search_nodes', { query: seed.query, kind: 'any' }), { role: 'tool', content: fit(seed.text, 4_000, 8_000) });
    messages.push({ role: 'user', content: restated(question) });
    return messages;
  }

  /** An answer that the page gave by itself, for the questions that come after it. */
  remember(question: string, answer: string): void { this.turns.push({ question, answer }); }

  /** `isDeeper`: the map's own answer wasn't what was meant, so the model is asked. */
  async ask(asked: string, { signal, onLookup }: AskEvents = {}, isDeeper = false): Promise<AskAnswer> {
    const question = asked.trim();
    if (!question) throw new Error('Ask a question first.');
    if (question.length > FREE_ASK_LIMITS.maxQuestionChars) throw new Error(`Keep free questions under ${FREE_ASK_LIMITS.maxQuestionChars.toLocaleString('en-US')} characters.`);
    signal?.throwIfAborted();
    const direct = isDeeper ? null : directAnswer(this.app, question);
    if (direct) {
      this.turns.push({ question, answer: direct.answer });
      return { ...direct, cites: citedNodeIds(direct.answer, this.app.ix), lookups: 0, model: FROM_THE_MAP, truncated: false };
    }
    const messages = this.opening(question);
    const made = new Set<string>();
    let lookups = 0;
    let spent = false;
    for (let round = 0; ; round++) {
      signal?.throwIfAborted();
      // Answer now if the rounds, the messages or the size budget are used up.
      const final = spent || round >= FREE_ASK_LIMITS.maxToolRounds || messages.length + 3 > FREE_ASK_LIMITS.maxMessages;
      if (final && round > 0) messages.push({ role: 'user', content: STEP_LIMIT_NOTE });
      const reply = await this.chat({ messages, final }, signal);
      const calls = final ? [] : reply.tool_calls.filter((c) => typeof c.name === 'string' && c.name.length <= 64);
      if (calls.length === 0) {
        const answer = this.ids.restore(reply.response.trim());
        if (!answer) throw new Error('The free model returned no answer. Ask it again, or ask something more specific.');
        this.turns.push({ question, answer });
        return { answer, cites: citedNodeIds(answer, this.app.ix), lookups, model: FREE_ASK_MODEL, truncated: reply.cut === true };
      }
      const fresh = calls.slice(0, 3).filter((c) => {
        const key = JSON.stringify([c.name, c.arguments]);
        return !made.has(key) && made.add(key);
      });
      // Only repeats: another round would return the same results, so ask for the answer.
      if (fresh.length === 0) spent = true;
      for (const c of fresh) {
        const request = call(c.name, c.arguments);
        const chars = messages.reduce((n, m) => n + m.content.length, 0);
        const bytes = messages.reduce((n, m) => n + wireBytes(m.content), 0);
        // Keep room for the closing note before every lookup, also when one reply asks for several.
        const roomChars = FREE_ASK_LIMITS.maxTotalChars - chars - request.content.length - STEP_LIMIT_NOTE.length;
        const roomBytes = FREE_ASK_LIMITS.maxTotalBytes - bytes - wireBytes(request.content) - wireBytes(STEP_LIMIT_NOTE);
        if (messages.length + 3 > FREE_ASK_LIMITS.maxMessages || request.content.length > FREE_ASK_LIMITS.maxMessageChars || roomChars < 400 || roomBytes < 400) {
          spent = true;
          break;
        }
        onLookup?.(c.name, c.arguments);
        lookups++;
        // Workers AI's documented convention: the chosen call as the assistant turn, then its result.
        messages.push(request, { role: 'tool', content: fit(runLookup(this.app, c.name, c.arguments, this.ids), Math.min(FREE_ASK_LIMITS.maxMessageChars, roomChars), roomBytes) });
      }
    }
  }
}
