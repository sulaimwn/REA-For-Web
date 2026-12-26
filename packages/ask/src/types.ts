export interface AskAnswer {
  /** Markdown. Parts are links to `node:<id>`, with the id as `writeId` writes it. */
  answer: string;
  /** Ids linked in the answer that exist in the project, in order of first mention. */
  cites: string[];
  /** Lookups the model asked for itself. */
  lookups: number;
  model: string;
  truncated: boolean;
  /** The path through the app this answer retells, step by step. */
  path?: string;
  /** Null when the price isn't known; undefined for answers that cost the visitor nothing. */
  costUsd?: number | null;
}

export interface AskTurn {
  question: string;
  answer: string;
}

export interface AskEvents {
  signal?: AbortSignal | undefined;
  onLookup?: ((name: string, input: unknown) => void) | undefined;
  /** More of the answer, as it's written. */
  onText?: ((delta: string) => void) | undefined;
  /** The text so far wasn't the answer: clear it. */
  onDiscard?: (() => void) | undefined;
}
