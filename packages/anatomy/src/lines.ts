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
  /** The file has a few endless lines, and these are of its code laid out. Their numbers are of nothing that's in the app. */
  laid?: true;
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
  // A list of what's left to do rather than a function that calls itself: texts can be nested deep in changes.
  const todo: [number, number, number, number][] = [[0, a.length, 0, b.length]];
  for (let next = todo.pop(); next; next = todo.pop()) {
    let [a0, a1, b0, b1] = next;
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) out.push([a0++, b0++]);
    while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) out.push([--a1, --b1]);
    if (a0 === a1 || b0 === b1) continue;
    const anchors = onceInBoth(a, b, a0, a1, b0, b1);
    if (anchors.length) {
      out.push(...anchors);
      let [i, j] = [a0, b0];
      for (const [x, y] of [...anchors, [a1, b1] as const]) { if (i < x && j < y) todo.push([i, x, j, y]); [i, j] = [x + 1, y + 1]; }
    } else if ((a1 - a0) * (b1 - b0) <= MOST.table) longest(a, b, a0, a1, b0, b1, out);
  }
  return out.sort((x, y) => x[0] - y[0]);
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

export interface How {
  /** What the lines are known by, where that isn't how they're written. Lines with one key are the same line. */
  keys?: readonly [readonly string[], readonly string[]];
  /** Lines that are only somewhere else now are no change. */
  moved?: boolean;
  /** How much of a line is kept. */
  wide?: number;
}
/** `before` or `after` is empty for a file that only one of the two versions has. */
export const editsBetween = (before: string, after: string, how?: How): Edited => editsIn(linesOf(before), linesOf(after), how);

/** What a run of lines has to say to be known again elsewhere: `} return e` is in every script. */
const TELLING = 24;
/** Lines that are only somewhere else now, a few together. Packers put an app's modules in another order with every build. */
function movedIn(a: Int32Array, b: Int32Array, pairs: readonly [number, number][], keys: readonly string[]): [Uint8Array, Uint8Array] {
  const [old, now] = [new Uint8Array(a.length), new Uint8Array(b.length)];
  for (const [i, j] of pairs) { old[i] = 2; now[j] = 2; }
  // Where each line is among those that have no partner yet, or -1 once it's there twice.
  const at = new Map<number, number>();
  for (let i = 0; i < a.length; i++) if (!old[i]) at.set(a[i]!, at.has(a[i]!) ? -1 : i);
  const isFree = (i: number, j: number) => i >= 0 && j >= 0 && i < a.length && j < b.length && !old[i] && !now[j] && a[i] === b[j];
  for (let j = 0; j < b.length; j++) {
    const i = now[j] ? undefined : at.get(b[j]!);
    if (i === undefined || i < 0 || !isFree(i, j)) continue;
    let [up, down] = [0, 1];
    while (isFree(i - up - 1, j - up - 1)) up++;
    while (isFree(i + down, j + down)) down++;
    let said = 0;
    for (let k = -up; k < down && said < TELLING; k++) said += keys[j + k]!.length;
    if (said >= TELLING) for (let k = -up; k < down; k++) old[i + k] = now[j + k] = 1;
  }
  return [old, now];
}

/** Of a line that's too long to show, the part from a little before it differs from its counterpart. */
function cut(text: string, wide: number, other?: string): string {
  if (text.length <= wide) return text;
  let same = 0;
  if (other !== undefined) while (same < text.length && text[same] === other[same]) same++;
  const from = same === text.length || same < wide * 0.75 ? 0 : same - Math.round(wide / 4);
  return `${from ? '…' : ''}${text.slice(from, from + wide)}${from + wide < text.length ? '…' : ''}`;
}

export function editsIn(old: readonly string[], now: readonly string[], { keys = [old, now], moved = false, wide = MOST.wide }: How = {}): Edited {
  const numbers = new Map<string, number>();
  const numbered = (lines: readonly string[]) => Int32Array.from(lines, (l) => { const known = numbers.get(l); if (known !== undefined) return known; numbers.set(l, numbers.size); return numbers.size - 1; });
  const [a, b] = [numbered(keys[0]), numbered(keys[1])];
  const pairs = matches(a, b);
  const [goneFrom, cameTo] = moved ? movedIn(a, b, pairs, keys[1]) : [null, null];
  const edited: Edited = { added: 0, gone: 0, hunks: [], more: 0 };
  /** The stretch that's being written down, how many lines since its last change, and the lines before the next one. */
  let [hunk, since, shown]: [Hunk | null, number, number] = [null, 0, 0];
  const lead: { text: string; before: number; after: number }[] = [];
  const put = (sign: Line['sign'], text: string, before: number, after: number) => {
    if (sign === ' ') {
      // A stretch ends once more unchanged lines follow than two of them would have between them.
      if (hunk && since < MOST.around) hunk.lines.push({ sign, text: cut(text, wide) });
      since++;
      lead.push({ text, before, after });
      if (lead.length > MOST.around) lead.shift();
      return;
    }
    if (!hunk || since > 2 * MOST.around) {
      const first = lead[0] ?? { before, after };
      hunk = { before: first.before, after: first.after, lines: lead.map((l) => ({ sign: ' ', text: cut(l.text, wide) })) };
      if (shown < MOST.lines) edited.hunks.push(hunk); else edited.more++;
    } else for (const l of lead.slice(Math.max(0, lead.length - Math.max(0, since - MOST.around)))) hunk.lines.push({ sign: ' ', text: cut(l.text, wide) });
    hunk.lines.push({ sign, text });
    if (sign === '+') edited.added++; else edited.gone++;
    shown++; since = 0; lead.length = 0;
  };
  let [i, j] = [0, 0];
  for (const [p, q] of [...pairs, [old.length, now.length] as const]) {
    // The first line that's gone and the first new one are most likely one line, and so on.
    const [i0, j0] = [i, j];
    for (; i < p; i++) if (goneFrom?.[i] !== 1) put('-', cut(old[i]!, wide, j0 + i - i0 < q ? now[j0 + i - i0] : undefined), i + 1, j + 1);
    for (; j < q; j++) put(cameTo?.[j] === 1 ? ' ' : '+', cut(now[j]!, wide, i0 + j - j0 < p ? old[i0 + j - j0] : undefined), i + 1, j + 1);
    if (q < now.length) put(' ', now[q]!, p + 1, q + 1);
    [i, j] = [p + 1, q + 1];
  }
  const long = edited.hunks.at(-1);
  if (long && long.lines.length > 2 * MOST.lines) { long.lines.length = 2 * MOST.lines; edited.more++; }
  return edited;
}

/** In the form that `git diff` prints. Null for a file that isn't there. */
export function patchText(before: string | null, after: string | null, { hunks, more }: Edited): string {
  const far = (h: Hunk, sign: '+' | '-') => h.lines.filter((l) => l.sign !== (sign === '+' ? '-' : '+')).length;
  // A side without any lines starts before the first one.
  const start = (n: number, lines: number) => `${lines ? n : n - 1},${lines}`;
  return [`--- ${before ?? '/dev/null'}`, `+++ ${after ?? '/dev/null'}`, ...hunks.flatMap((h) => [`@@ -${start(h.before, far(h, '-'))} +${start(h.after, far(h, '+'))} @@`, ...h.lines.map((l) => `${l.sign}${l.text}`)]), ...(more ? ['(There’s more of it.)'] : []), ''].join('\n');
}
