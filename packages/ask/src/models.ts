// The Claude models a visitor can choose, using their own key.
// Ids and prices: https://platform.claude.com/docs/en/about-claude/models/overview, read 2026-12-25.
export const ASK_MODELS = [
  { id: 'claude-opus-5-6', label: 'Claude Opus 5.6', note: 'the best answers' },
  { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6', note: 'faster, half the price' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', note: 'fastest, about a fortieth of the price' },
] as const;
export type AskModel = (typeof ASK_MODELS)[number]['id'];
export const DEFAULT_ASK_MODEL: AskModel = 'claude-opus-5-6';
