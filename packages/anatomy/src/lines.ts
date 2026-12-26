// What changed in a text, line by line, the way `git diff` shows it. No imports, so a thread can have it by itself.

export interface Line { sign: ' ' | '+' | '-'; text: string }
/** A stretch of changed lines, with a few around it. `before` and `after`: the number of its first line in each version. */
export interface Hunk { before: number; after: number; lines: Line[] }
export interface Edited {
  added: number;
  gone: number;
  hunks: Hunk[];
  /** How many stretches there was no room for. */
  more: number;
}

/** `table`: how many pairs of lines are looked at one by one. `wide`: how much of a line is shown. */
const MOST = { around: 3, lines: 1_500, table: 4_000_000, wide: 400 };

export function linesOf(text: string): string[] {
  const lines = text.split(/\r\n|[\n\r]/u);
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/** Packed code has a few endless lines. Of those it can only be said that they differ. */
export function isPacked(text: string): boolean {
  const lines = linesOf(text);
  return text.length > 2_000 && (text.length / lines.length > 250 || lines.some((l) => l.length > 20_000));
}

/**
 * The lines both have, in order, as pairs of their places. Lines that are there once in each hold the two texts together;
 * what's between them is compared the same way, and what has none of those by the longest run of equal lines.
 */
function matches(a: Int32Array, b: Int32Array): [number, number][] {
  const out: [number, number][] = [];
  const within = (a0: number, a1: number, b0: number, b1: number) => {
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) out.push([a0++, b0++]);
    let same = 0;
    while (a0 < a1 - same && b0 < b1 - same && a[a1 - same - 1] === b[b1 - same - 1]) same++;
    [a1, b1] = [a1 - same, b1 - same];
    if (a0 < a1 && b0 < b1) {
      const anchors = onceInBoth(a, b, a0, a1, b0, b1);
      if (anchors.length) {
        let [i, j] = [a0, b0];
        for (const [x, y] of anchors) { within(i, x, j, y); out.push([x, y]); [i, j] = [x + 1, y + 1]; }
        within(i, a1, j, b1);
      } else if ((a1 - a0) * (b1 - b0) <= MOST.table) longest(a, b, a0, a1, b0, b1, out);
    }
    for (let i = 0; i < same; i++) out.push([a1 + i, b1 + i]);
  };
  within(0, a.length, 0, b.length);
  return out;
}

function onceInBoth(a: Int32Array, b: Int32Array, a0: number, a1: number, b0: number, b1: number): [number, number][] {
  // Where each line is, or -1 once it's there twice.
  const places = (of: Int32Array, from: number, to: number) => { const at = new Map<number, number>(); for (let i = from; i < to; i++) at.set(of[i]!, at.has(of[i]!) ? -1 : i); return at; };
  const [inA, inB] = [places(a, a0, a1), places(b, b0, b1)];
  const pairs: [number, number][] = [];
  for (const [line, i] of inA) { const j = inB.get(line); if (i >= 0 && j !== undefined && j >= 0) pairs.push([i, j]); }
  // The longest run of them that's in the same order in both.
  const [ends, from]: [number[], number[]] = [[], []];
  pairs.forEach(([, j], k) => {
    let [lo, hi] = [0, ends.length];
    while (lo < hi) { const mid = (lo + hi) >> 1; if (pairs[ends[mid]!]![1] < j) lo = mid + 1; else hi = mid; }
    from[k] = lo ? ends[lo - 1]! : -1;
    ends[lo] = k;
  });
  const run: [number, number][] = [];
  for (let k = ends.at(-1) ?? -1; k >= 0; k = from[k]!) run.push(pairs[k]!);
  return run.reverse();
}

function longest(a: Int32Array, b: Int32Array, a0: number, a1: number, b0: number, b1: number, out: [number, number][]) {
  const wide = b1 - b0 + 1;
  const table = new Uint32Array((a1 - a0 + 1) * wide);
  for (let i = a1 - a0 - 1; i >= 0; i--) for (let j = wide - 2; j >= 0; j--) table[i * wide + j] = a[a0 + i] === b[b0 + j] ? table[(i + 1) * wide + j + 1]! + 1 : Math.max(table[(i + 1) * wide + j]!, table[i * wide + j + 1]!);
  for (let i = 0, j = 0; i < a1 - a0 && j < b1 - b0;) {
    if (a[a0 + i] === b[b0 + j]) out.push([a0 + i++, b0 + j++]);
    else if (table[(i + 1) * wide + j]! >= table[i * wide + j + 1]!) i++; else j++;
  }
}

/** `before` or `after` is empty for a file that only one of the two versions has. */
export function editsBetween(before: string, after: string): Edited {
  const [old, now] = [linesOf(before), linesOf(after)];
  const numbers = new Map<string, number>();
  const numbered = (lines: readonly string[]) => Int32Array.from(lines, (l) => { const known = numbers.get(l); if (known !== undefined) return known; numbers.set(l, numbers.size); return numbers.size - 1; });
  const pairs = matches(numbered(old), numbered(now));
  pairs.push([old.length, now.length]);
  const cut = (text: string) => (text.length > MOST.wide ? `${text.slice(0, MOST.wide)}…` : text);
  const edited: Edited = { added: 0, gone: 0, hunks: [], more: 0 };
  let [i, j, shown, hunk]: [number, number, number, Hunk | null] = [0, 0, 0, null];
  /** Where the last change ended, in the newer version's lines. */
  let end = -Infinity;
  for (const [p, q] of pairs) {
    if (p > i || q > j) {
      if (!hunk || j - end > 2 * MOST.around) {
        const lead = Math.min(MOST.around, i, j, j - end);
        hunk = { before: i - lead + 1, after: j - lead + 1, lines: old.slice(i - lead, i).map((text) => ({ sign: ' ', text: cut(text) })) };
        if (shown < MOST.lines) edited.hunks.push(hunk); else edited.more++;
      } else for (const text of now.slice(end, j)) hunk.lines.push({ sign: ' ', text: cut(text) });
      for (const text of old.slice(i, p)) hunk.lines.push({ sign: '-', text: cut(text) });
      for (const text of now.slice(j, q)) hunk.lines.push({ sign: '+', text: cut(text) });
      shown += p - i + q - j;
      [edited.gone, edited.added, end] = [edited.gone + p - i, edited.added + q - j, q];
    }
    // The lines after a change come with it, as far as they go before the next one.
    [i, j] = [p + 1, q + 1];
  }
  return finish(edited, now, cut);
}

/** In the form that `git diff` prints. Null for a file that isn't there. */
export function patchText(before: string | null, after: string | null, { hunks, more }: Edited): string {
  const far = (h: Hunk, sign: '+' | '-') => h.lines.filter((l) => l.sign !== (sign === '+' ? '-' : '+')).length;
  // A side without any lines starts before the first one.
  const start = (n: number, lines: number) => `${lines ? n : n - 1},${lines}`;
  return [`--- ${before ?? '/dev/null'}`, `+++ ${after ?? '/dev/null'}`, ...hunks.flatMap((h) => [`@@ -${start(h.before, far(h, '-'))} +${start(h.after, far(h, '+'))} @@`, ...h.lines.map((l) => `${l.sign}${l.text}`)]), ...(more ? ['(There’s more of it.)'] : []), ''].join('\n');
}

/** Adds the lines that follow each stretch, and cuts one that alone is longer than there's room for. */
function finish(edited: Edited, now: readonly string[], cut: (text: string) => string): Edited {
  edited.hunks.forEach((h, k) => {
    const end = h.after - 1 + h.lines.filter((l) => l.sign !== '-').length;
    const next = edited.hunks[k + 1];
    for (const text of now.slice(end, Math.min(end + MOST.around, next ? next.after - 1 : Infinity))) h.lines.push({ sign: ' ', text: cut(text) });
  });
  const long = edited.hunks.at(-1);
  if (long && long.lines.length > 2 * MOST.lines) { long.lines.length = 2 * MOST.lines; edited.more++; }
  return edited;
}
