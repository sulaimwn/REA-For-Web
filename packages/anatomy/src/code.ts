// The app's own code behind a claim, cut to the lines that matter, from the excerpts kept with the analysis.
import type { CodeExcerpt, EvidenceLocation, StudioProject } from '@rea-studio/schema';
import { visible } from './text.js';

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
  lines: CodeLine[];
  /** More of the same place isn't shown: it is longer than what was kept or asked for. */
  cut: boolean;
}

/** The most characters of one line that are shown beside a place, and of the place itself. Packed code is one endless line. */
const MOST_BESIDE = 90;
const MOST_HIT = 420;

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
    const last = Math.min(end.line - from.line, lines.length - 1, first + most - 1);
    const shown: CodeLine[] = [];
    for (let i = Math.max(0, first - around); i <= Math.min(lines.length - 1, last + around); i++) {
      const text = lines[i]!;
      const shift = i === 0 ? from.column : 0;
      const a = i < first ? text.length : i === first ? start.column - shift : 0;
      const b = i > last ? 0 : i === end.line - from.line ? Math.min(text.length, end.column - shift) : i < first ? text.length : text.length;
      const inside = i >= first && i <= last;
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
    return { file: at.file, line: start.line, ...(at.map === undefined ? {} : { written: true as const }), lines: shown, cut: end.line - from.line > last };
  };
  return (at, { lines = 6, around = 0, shipped = false } = {}) => (at ? (at.original && !shipped ? find(at.original, lines, around) : null) ?? find({ file: at.file, start: at.start, end: at.end }, lines, around) : null);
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
