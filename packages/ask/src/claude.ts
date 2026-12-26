// A conversation about one app with Claude, using the visitor's own key, straight from their browser to Anthropic.
// Append-only, streamed, cached, and safe to stop half way.
import Anthropic from '@anthropic-ai/sdk';
import { citedNodeIds } from './answer.js';
import { askBrief, ShortIds } from './brief.js';
import { ASK_TOOLS, runLookup, type AppIndex } from './tools.js';
import { estimateCost } from './pricing.js';
import { ASK_SYSTEM_PROMPT } from './prompt.js';
import type { AskAnswer, AskEvents } from './types.js';

type Message = Anthropic.Beta.BetaMessageParam;
type Block = Anthropic.Beta.BetaContentBlock;

/** A declined question moves to another model by itself; the lookup-limit note clears itself at the next question. */
const BETAS = ['server-side-fallback-2026-07-01', 'mid-conversation-system-clear-at-2026-08-21'];
const OVERVIEW_CALL = 'toolu_rea_overview';
const MAX_ROUNDS = 8;
const LIMIT_NOTE = 'The lookup limit for this question is reached. Answer from what you have, and say what you could not check.';
/** Past this, a new conversation is cheaper and clearer. */
const MAX_HISTORY_CHARS = 280_000;

export class AskDeclinedError extends Error {
  override name = 'AskDeclinedError';
}

/**
 * What to send back for an assistant turn. After a refusal part way through a stream, the blocks the first model
 * wrote before the last `fallback` block can't all be replayed. Everything else goes back untouched, which the
 * API requires of thinking blocks.
 */
export function replayable(content: Block[]): Block[] {
  const last = content.map((b) => b.type).lastIndexOf('fallback');
  return last < 0 ? content : content.filter((b, i) => i >= last || !['tool_use', 'thinking', 'redacted_thinking'].includes(b.type));
}

export class ClaudeConversation {
  /** Only finished turns live here. A stopped or failed one never enters it, so the next question starts from a valid history. */
  private history: Message[];
  private readonly client: Anthropic;
  private readonly ids: ShortIds;
  private readonly brief: string;

  constructor(private readonly app: AppIndex, apiKey: string, client?: Anthropic) {
    this.client = client ?? new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
    this.ids = new ShortIds((id) => app.ix.byId.has(id));
    this.brief = askBrief(app.anatomy, app.about, this.ids, '', 24_000);
    // The brief holds text taken from the app, so it goes in a lookup result: never in `system`, never as the visitor's words.
    this.history = [
      { role: 'user', content: 'I have questions about one app. Read its overview first.' },
      { role: 'assistant', content: [{ type: 'tool_use', id: OVERVIEW_CALL, name: 'project_overview', input: {} }] },
    ];
  }

  get isLong(): boolean {
    return JSON.stringify(this.history).length > MAX_HISTORY_CHARS;
  }

  /** Changing model between questions keeps the history: the API drops thinking the new model can't read. */
  async ask(question: string, model: string, { signal, onLookup, onText, onDiscard }: AskEvents = {}): Promise<AskAnswer> {
    const messages: Message[] = [...this.history, this.history.length === 2
      ? { role: 'user', content: [
        // The same bytes for every first question about this app, so another one within five minutes reads it from cache.
        { type: 'tool_result', tool_use_id: OVERVIEW_CALL, content: this.brief, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: question },
      ] }
      : { role: 'user', content: question }];
    let lookups = 0;
    let costUsd: number | null = 0;
    let malformed = 0;
    for (let round = 0; ; round++) {
      signal?.throwIfAborted();
      if (round === MAX_ROUNDS) messages.push({ role: 'system', content: LIMIT_NOTE, clear_at: 'next_user_message' });
      const stream = this.client.beta.messages.stream({
        model, max_tokens: 32_000, system: ASK_SYSTEM_PROMPT, tools: ASK_TOOLS, messages, betas: BETAS, fallbacks: 'default',
        cache_control: { type: 'ephemeral' }, output_config: { effort: 'medium' },
        // `none` re-bills the whole conversation, so it's only for when the note above was ignored.
        ...(round > MAX_ROUNDS ? { tool_choice: { type: 'none' as const } } : {}),
      }, { signal });
      stream.on('text', (delta) => onText?.(delta));
      const reply = await stream.finalMessage();
      const cost = estimateCost(reply.model, reply.usage);
      costUsd = costUsd === null || cost === null ? null : costUsd + cost;
      const stop = reply.stop_reason as string | null;
      if (stop === 'refusal') throw new AskDeclinedError(reply.stop_details?.explanation ?? 'Claude declined to answer this question.');
      if (stop === 'schema_enforcement_failed') { // the lookup came out malformed: drop the reply, run nothing, ask again
        onDiscard?.();
        if (malformed++ < 2) continue;
        throw new Error('Claude’s lookup came back malformed. Ask again.');
      }
      const content = replayable(reply.content);
      const calls = content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');
      if (stop === 'tool_use' && calls.length) {
        // Anything written so far was a note before a lookup, not the answer.
        onDiscard?.();
        messages.push({ role: 'assistant', content });
        messages.push({ role: 'user', content: calls.map((c): Anthropic.Beta.BetaToolResultBlockParam => {
          if (round >= MAX_ROUNDS) return { type: 'tool_result', tool_use_id: c.id, is_error: true, content: LIMIT_NOTE };
          onLookup?.(c.name, c.input);
          lookups++;
          return { type: 'tool_result', tool_use_id: c.id, content: runLookup(this.app, c.name, c.input, this.ids) };
        }) });
        continue;
      }
      const written = content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text').map((b) => b.text).join('').trim();
      if (!written) throw new Error('Claude returned no answer. Ask again, or ask something more specific.');
      // A cut-off lookup has no result, so it must not be replayed.
      messages.push({ role: 'assistant', content: content.filter((b) => b.type !== 'tool_use') });
      this.history = messages;
      const answer = this.ids.restore(written);
      return { answer, cites: citedNodeIds(answer, this.app.ix), lookups, model: reply.model, truncated: stop === 'max_tokens' || stop === 'model_context_window_exceeded', costUsd };
    }
  }

  /** Streaming text shows short ids; the page needs real ones. */
  readable(partial: string): string {
    return this.ids.restore(partial);
  }
}
