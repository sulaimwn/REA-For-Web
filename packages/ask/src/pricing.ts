// What a Claude answer cost, estimated from the usage the API reports.
// Rates in USD per million tokens: https://platform.claude.com/docs/en/about-claude/pricing, read 2026-12-25.
type Rate = readonly [input: number, output: number, cacheRead: number];

/** The offered models, plus every model a server-side refusal fallback can land on. */
const RATES: Record<string, Rate> = {
  'claude-opus-5-6': [4, 20, 0.2], 'claude-opus-5-5': [4, 20, 0.2], 'claude-opus-5': [5, 25, 0.5], 'claude-opus-4-8': [5, 25, 0.5],
  'claude-sonnet-5-6': [2, 10, 0.1], 'claude-sonnet-5-5': [2, 10, 0.1], 'claude-sonnet-5': [2, 10, 0.2],
  'claude-haiku-5-5': [0.1, 0.5, 0.01],
};
/** Haiku 5.5 costs more once a prompt passes 100,000 tokens. */
const HAIKU_LONG: Rate = [0.5, 2.5, 0.05];

/** Exact ids only: a prefix match would price claude-opus-5-6 as claude-opus-5. */
const rateFor = (model: string): Rate | null => RATES[model] ?? RATES[model.replace(/-\d{8}$/u, '')] ?? null;

export interface Tokens {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}
interface Attempt extends Tokens { type: string; model?: string | null }

function price(model: string, u: Tokens): number | null {
  const read = u.cache_read_input_tokens ?? 0;
  const write = u.cache_creation_input_tokens ?? 0;
  const rate = /^claude-haiku-5-5/u.test(model) && u.input_tokens + read + write > 100_000 ? HAIKU_LONG : rateFor(model);
  // Automatic caching writes for five minutes, at 1.25 times the input price.
  return rate && (u.input_tokens * rate[0] + u.output_tokens * rate[1] + read * rate[2] + write * rate[0] * 1.25) / 1e6;
}

/**
 * Null when a rate isn't known. Top-level usage covers only the attempt that answered; `iterations` lists every
 * model that ran, declined ones included.
 */
export function estimateCost(model: string, usage: Tokens & { iterations?: readonly object[] | null }): number | null {
  const attempts = ((usage.iterations ?? []) as Attempt[]).filter((i) => i.type === 'message' || i.type === 'fallback_message');
  if (!attempts.length) return price(model, usage);
  let sum = 0;
  for (const a of attempts) {
    const p = price(a.model ?? model, a);
    if (p === null) return null;
    sum += p;
  }
  return sum;
}
