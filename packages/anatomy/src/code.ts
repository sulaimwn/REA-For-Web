// The app's own code behind a claim, cut to the lines that matter, from the excerpts kept with the analysis.
import type { CodeExcerpt, EvidenceLocation, StudioProject } from '@rea-studio/schema';
import { visible } from './text.js';
import { unfold } from './unfold.js';

export type SourceRange = Extract<EvidenceLocation, { kind: 'source-range' }>;

export interface CodeLine {
  /** Null for the rest of a line that is cut: minified code is one line of a million characters. */
  number: number | null;
  /** The line in three parts, with the place itself in the middle. Empty when it doesn't touch the line. */
  before: string;
  hit: string;
  after: string;
}
export interface Snippet {
  file: string;
  line: number;
  /** The code as its authors wrote it, from the app's own source map, rather than the code that runs. */
  written?: true;
  /** Packed code, laid out for reading: white space was added, and nothing else. */
  laid?: true;
  lines: CodeLine[];
  /** More of the same place isn't shown: it is longer than what was kept or asked for. */
  cut: boolean;
}

/** The most characters of one line that are shown beside a place, and of the place itself. Packed code is one endless line. */
const MOST_BESIDE = 90;
const MOST_HIT = 420;
/** Longer lines are packed code. */
const PACKED = 400;
/** Of packed code that's laid out: lines before the place, and all lines, at first and once more is asked for. */
const LAID = { brief: [1, 8], wide: [6, 60] } as const;

/** `lines`: the most lines of the place itself. `around`: lines before and after it. `shipped`: only the code that runs. */
export type FindCode = (at: SourceRange | null | undefined, options?: { lines?: number; around?: number; shipped?: boolean }) => Snippet | null;

/**
 * Looks code up in a project. Everything found is exact text from the app's files, less the indentation all lines share.
 * For packed code it's the code as it was written, when the app ships that too.
 */
export function codeIn(project: Pick<StudioProject, 'excerpts'>): FindCode {
  const byFile = new Map<string, { from: CodeExcerpt; lines: string[] }[]>();
  const keyOf = (file: string, map = '') => `${map}\0${file}`;
  for (const from of project.excerpts ?? []) {
    const key = keyOf(from.file, from.map);
    const list = byFile.get(key) ?? [];
    list.push({ from, lines: from.text.split('\n') });
    byFile.set(key, list);
  }
  const find = (at: Pick<SourceRange, 'file' | 'start' | 'end'> & { map?: string }, most: number, around: number): Snippet | null => {
    const { start, end } = at;
    const piece = byFile.get(keyOf(at.file, at.map))?.find(({ from, lines }) => {
      if (start.line < from.line || start.line >= from.line + lines.length) return false;
      const column = start.line === from.line ? start.column - from.column : start.column;
      return column >= 0 && column <= lines[start.line - from.line]!.length;
    });
    if (!piece) return null;
    const { from, lines } = piece;
    const first = start.line - from.line;
    const end_ = end.line - from.line;
    const last = Math.min(end_, lines.length - 1, first + most - 1);
    const long = lines[first]!;
    if (long.length > PACKED || (first === 0 && from.column > 0) || (from.cut && first === lines.length - 1)) {
      const shift = first === 0 ? from.column : 0;
      const laid = unfold(long, [start.column - shift, end.line === start.line ? end.column - shift : long.length], { isStart: shift === 0, isEnd: !(from.cut && first === lines.length - 1) });
      if (laid) return laidOut(at, laid, around > 0 ? LAID.wide : [LAID.brief[0], Math.max(LAID.brief[1], most)]);
    }
    const shown: CodeLine[] = [];
    const lastShown = Math.min(lines.length - 1, last + around);
    for (let i = Math.max(0, first - around); i <= lastShown; i++) {
      const text = lines[i]!;
      const shift = i === 0 ? from.column : 0;
      const a = i < first ? text.length : i === first ? start.column - shift : 0;
      const b = i === end_ ? Math.min(text.length, end.column - shift) : text.length;
      // Up to where the place really ends, also when that's among the lines that are there to show what comes after it.
      const inside = i >= first && i <= end_;
      shown.push({ number: shift > 0 ? null : from.line + i, before: inside ? text.slice(0, a) : text, hit: inside ? text.slice(a, Math.max(a, b)) : '', after: inside ? text.slice(Math.max(a, b)) : '' });
    }
    // Of a line too long to show, what's around the place.
    for (const l of shown) {
      if (l.before.length > MOST_BESIDE * 2) l.before = `…${l.before.slice(-MOST_BESIDE)}`;
      if (l.after.length > MOST_BESIDE * 2) l.after = `${l.after.slice(0, MOST_BESIDE)}…`;
      if (l.hit.length > MOST_HIT) { l.hit = `${l.hit.slice(0, MOST_HIT)}…`; l.after = ''; }
    }
    const margin = Math.min(...shown.map((l) => { const all = l.before + l.hit + l.after; return all.trim() ? /^[ \t]*/u.exec(all)![0].length : Infinity; }));
    if (Number.isFinite(margin) && margin > 0) for (const l of shown) dedent(l, margin);
    if (from.column > 0 && first === 0 && !shown[0]!.before.startsWith('…')) shown[0]!.before = `…${shown[0]!.before}`;
    if (from.cut && last === lines.length - 1 && !/…$/u.test(shown.at(-1)!.after || shown.at(-1)!.hit)) shown.at(-1)!.after += '…';
    // A comment can hold characters that make the rest of its line look like code. They're shown for what they are.
    for (const l of shown) Object.assign(l, { before: visible(l.before), hit: visible(l.hit), after: visible(l.after) });
    return { file: at.file, line: start.line, ...(at.map === undefined ? {} : { written: true as const }), lines: shown, cut: end_ > lastShown };
  };
  return (at, { lines = 6, around = 0, shipped = false } = {}) => (at ? (at.original && !shipped ? find(at.original, lines, around) : null) ?? find({ file: at.file, start: at.start, end: at.end }, lines, around) : null);
}

function laidOut(at: Pick<SourceRange, 'file' | 'start'> & { map?: string }, { lines, first }: NonNullable<ReturnType<typeof unfold>>, [before, most]: readonly [number, number]): Snippet {
  const from = Math.max(0, first - before);
  const shown = lines.slice(from, from + most).map((l): CodeLine => ({ number: null, ...l }));
  const margin = Math.min(...shown.map((l) => /^ */u.exec(l.before)![0].length));
  for (const l of shown) dedent(l, margin);
  if (from > 0) shown[0]!.before = shown[0]!.before.replace(/^ */u, '$&…');
  const isCut = from + most < lines.length;
  if (isCut) shown.at(-1)!.after += ' …';
  for (const l of shown) Object.assign(l, { before: visible(l.before), hit: visible(l.hit), after: visible(l.after) });
  return { file: at.file, line: at.start.line, ...(at.map === undefined ? {} : { written: true as const }), laid: true, lines: shown, cut: isCut };
}

function dedent(l: CodeLine, by: number) {
  for (const part of ['before', 'hit', 'after'] as const) {
    const n = Math.min(by, l[part].length);
    l[part] = l[part].slice(n);
    by -= n;
  }
}

/** A snippet as plain text. */
export const codeText = (s: Snippet): string => s.lines.map((l) => l.before + l.hit + l.after).join('\n');
