// The analyzer repeats some notes once per file, hundreds of times over. This says each once, with a count.

export interface NoteGroup {
  /** The note as REA wrote it; for a group, the first of them. */
  text: string;
  /** How many notes say the same thing about different files or numbers. */
  count: number;
}

const shapeOf = (note: string) => note
  .replace(/[^\s:;,'"()]+\.(?:[cm]?js|[cm]?ts|jsx|tsx|node|json|map|html?|css)\b/giu, '¶')
  .replace(/\d[\d.,]*/gu, '#');

export function groupNotes(notes: readonly string[]): NoteGroup[] {
  const groups = new Map<string, NoteGroup>();
  for (const text of notes) {
    const shape = shapeOf(text);
    const known = groups.get(shape);
    if (known) known.count++;
    else groups.set(shape, { text, count: 1 });
  }
  return [...groups.values()];
}

const REASONS: [RegExp, string][] = [
  [/semantic analysis of .* was not started|semantic graph .* exceeds/iu, 'Read, but not in depth: REA had used up its room for detail'],
  [/exceeds? the parent's (?:remaining )?result budget/iu, 'REA ran out of room before it could record how these are joined up'],
  [/exhausted its heap|out of memory/iu, 'REA ran out of memory on these'],
  [/timed? ?out|deadline/iu, 'REA ran out of time on these'],
];

/** Why REA couldn't read something. Reasons it gives often are put in plain words; others stay as REA wrote them. */
export const reasonWords = (message: string | null | undefined): string => (message ? REASONS.find(([p]) => p.test(message))?.[1] ?? message : 'REA didn’t give a reason');
