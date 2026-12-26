// Keeps the lines of an app's own code behind what REA found, so a reader can check a claim on the spot.
// Files are read as text and never run. No Node imports: a browser can do this with a file someone picked.
import type { CodeExcerpt, Evidence, EvidenceLocation, OriginalPlace, StudioEdge, StudioNode, StudioProject } from '@rea-studio/schema';
import type { Source } from './look/zip.js';
import { Originals, withOriginals } from './originals.js';

export interface AppFiles {
  /** A file's text, by its path inside the app. Null when it isn't there, isn't a plain file or is too big. */
  read(file: string): Promise<string | null>;
}
/** An app with the names of all its files. */
export interface ListedFiles extends AppFiles {
  list(): Listed[];
  /** One file as bytes, read a part at a time. */
  source?(file: string): Source | null;
}
export interface Listed {
  path: string;
  bytes: number;
  /** Kept next to the archive rather than in it, so it can't be read here. */
  beside: boolean;
}
/** Reads that many bytes from there. Null when the source is shorter. */
export type ReadAt = (at: number, bytes: number) => Promise<Uint8Array | null>;

/** Bigger files are passed over. The largest bundles in real apps are around 20 MB. */
export const MAX_FILE_BYTES = 48 * 1024 * 1024;
const MAX_HEADER_BYTES = 8 * 1024 * 1024;
/** The most files of one archive that are listed. */
const MAX_LISTED = 200_000;

/** The files in an `.asar` archive: two size records, a JSON list of the files, then their bytes. */
export async function asarFiles(readAt: ReadAt): Promise<ListedFiles> {
  const head = await readAt(0, 16);
  const number = (at: number) => new DataView(head!.buffer, head!.byteOffset, 16).getUint32(at, true);
  if (!head || number(0) !== 4 || number(4) > MAX_HEADER_BYTES || number(12) > number(4)) throw new Error('Not an .asar archive.');
  const list = await readAt(16, number(12));
  if (!list) throw new Error('Not an .asar archive.');
  const listing: unknown = JSON.parse(new TextDecoder().decode(list));
  const start = 8 + number(4);
  /** Where a file's bytes are. Null for one that isn't there, or is kept outside. */
  const placeOf = (file: string): { from: number; size: number } | null => {
    let entry: unknown = listing;
    for (const part of file.split('/')) {
      const files = (entry as { files?: unknown } | null)?.files;
      if (!files || typeof files !== 'object' || !Object.hasOwn(files, part)) return null;
      entry = (files as Record<string, unknown>)[part];
    }
    const { size, offset } = (entry ?? {}) as { size?: unknown; offset?: unknown };
    return Number.isSafeInteger(size) && (size as number) >= 0 && typeof offset === 'string' && /^\d{1,15}$/u.test(offset) ? { from: start + Number(offset), size: size as number } : null;
  };
  return {
    list() {
      const found: Listed[] = [];
      const open: [entry: unknown, path: string][] = [[listing, '']];
      for (let next = open.pop(); next && found.length < MAX_LISTED; next = open.pop()) {
        const files = (next[0] as { files?: unknown } | null)?.files;
        if (!files || typeof files !== 'object') continue;
        for (const [name, entry] of Object.entries(files as Record<string, unknown>)) {
          const { size, unpacked, link, files: inner } = (entry ?? {}) as { size?: unknown; unpacked?: unknown; link?: unknown; files?: unknown };
          if (inner) open.push([entry, `${next[1]}${name}/`]);
          else if (link === undefined) found.push({ path: `${next[1]}${name}`, bytes: Number.isSafeInteger(size) ? (size as number) : 0, beside: unpacked === true });
        }
      }
      return found;
    },
    async read(file) {
      const at = placeOf(file);
      const bytes = at && at.size <= MAX_FILE_BYTES ? await readAt(at.from, at.size) : null;
      return bytes && new TextDecoder().decode(bytes);
    },
    source(file) {
      const at = placeOf(file);
      return at && { size: at.size, read: async (from, bytes) => await readAt(at.from + from, Math.max(0, Math.min(bytes, at.size - from))) ?? new Uint8Array(0) };
    },
  };
}

/** Characters kept in one project, and the places looked at to fill them. */
const LIMITS = { total: 900_000, places: 2_000 };
/** Lines kept before and after a place, and the most lines of a place itself. */
const AROUND = 3;
const MAX_LINES = 12;
/** Longer lines are minified code: only what's around the place is kept, and only so much of the place itself. */
const LONG_LINE = 400;
const CHARS_AROUND = 160;
const MAX_CHARS = 1_600;

interface Point { line: number; column: number }
interface Place { file: string; start: Point; end: Point; rank: number; original?: OriginalPlace | undefined }

const NODE_RANK: Partial<Record<StudioNode['kind'], number>> = {
  'ipc-handler': 0, window: 0, 'bridge-api': 0, 'link-scheme': 1, endpoint: 1, storage: 1, worker: 1, 'ipc-channel': 1, 'native-addon': 1, process: 2, 'external-module': 3,
};
/** What a line shows matters more than where a file is mentioned. Null: it covers a whole file, or says nothing new. */
function edgeRank(e: StudioEdge): number | null {
  if (e.relation === 'contains') return null;
  if (e.details.via || e.relation === 'handles' || e.relation === 'sends' || e.relation === 'invokes' || e.relation === 'exposes') return 0;
  return e.relation === 'imports' ? 3 : 1;
}

/** Every record of a place whose code is worth showing, with how telling it is. */
function* telling(project: StudioProject): Generator<[Evidence, rank: number]> {
  for (const n of project.nodes) {
    const rank = NODE_RANK[n.kind];
    if (rank !== undefined) for (const e of n.evidence) yield [e, rank];
  }
  for (const e of project.edges) {
    const rank = edgeRank(e);
    if (rank !== null) yield [e.evidence, rank];
  }
}

function placesOf(project: StudioProject, most: number): Place[] {
  const found = new Map<string, Place>();
  for (const [evidence, rank] of telling(project)) {
    const at = evidence.location;
    if (at?.kind !== 'source-range') continue;
    const key = `${at.file}\0${at.start.line}:${at.start.column}\0${at.end.line}:${at.end.column}`;
    const known = found.get(key);
    if (!known) found.set(key, { file: at.file, start: at.start, end: at.end, rank, original: at.original });
    else if (rank < known.rank) known.rank = rank;
  }
  return [...found.values()].sort((x, y) => x.rank - y.rank).slice(0, most);
}

/** Where each line starts, the way JavaScript counts lines. */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (const m of text.matchAll(/\r\n|[\n\r\u2028\u2029]/gu)) starts.push(m.index + m[0].length);
  return starts;
}

type Kept = CodeExcerpt & { rank: number };
interface Span { from: number; to: number; rank: number }

/** Spans that overlap, or are at most `gap` apart, as one with the rank of its most telling place. */
function join(spans: Span[], gap: number): Span[] {
  const out: Span[] = [];
  for (const next of [...spans].sort((x, y) => x.from - y.from)) {
    const last = out.at(-1);
    if (last && next.from <= last.to + gap) {
      last.to = Math.max(last.to, next.to);
      last.rank = Math.min(last.rank, next.rank);
    } else out.push({ ...next });
  }
  return out;
}

/** The pieces of one file worth keeping for these places, each piece once. */
function cut(file: string, text: string, places: Omit<Place, 'file'>[]): Kept[] {
  const starts = lineStarts(text);
  const endOf = (n: number) => starts[n] ?? text.length;
  // A packed file's line can be megabytes long, so its end is found from behind.
  const line = (n: number) => { let end = endOf(n); while (end > starts[n - 1]! && /[\r\n\u2028\u2029]/u.test(text[end - 1]!)) end--; return text.slice(starts[n - 1], end); };
  const isLong = (n: number) => endOf(n) - starts[n - 1]! > LONG_LINE + 2;
  const lines: Span[] = [];
  /** Stretches of long lines, by line. */
  const stretches = new Map<number, Span[]>();
  for (const { start, end, rank } of places) {
    if (start.line < 1 || start.line > starts.length || end.line < start.line) continue;
    if (isLong(start.line)) {
      const length = line(start.line).length;
      if (start.column >= length) continue;
      const until = Math.min(end.line === start.line ? end.column : length, start.column + MAX_CHARS);
      const span = { from: Math.max(0, start.column - CHARS_AROUND), to: Math.min(length, until + CHARS_AROUND), rank };
      stretches.set(start.line, [...(stretches.get(start.line) ?? []), span]);
      continue;
    }
    let from = start.line;
    while (from > 1 && start.line - from < AROUND && !isLong(from - 1)) from--;
    const last = Math.min(starts.length, end.line + AROUND, start.line + MAX_LINES + AROUND - 1);
    let to = start.line;
    while (to < last && !isLong(to + 1)) to++;
    // Empty lines at either end show nothing.
    while (from < start.line && !line(from).trim()) from++;
    while (to > start.line && !line(to).trim()) to--;
    lines.push({ from, to, rank });
  }
  const whole = join(lines, 1).map(({ from, to, rank }): Kept => ({ file, line: from, column: 0, text: Array.from({ length: to - from + 1 }, (_, i) => line(from + i)).join('\n'), rank }));
  const partial = [...stretches].flatMap(([n, spans]) => {
    const all = line(n);
    return join(spans, 0).map(({ from, to, rank }): Kept => ({ file, line: n, column: from, text: all.slice(from, to), ...(to < all.length ? { cut: true } : {}), rank }));
  });
  return [...whole, ...partial];
}

/**
 * The project with the code behind its facts added, most telling first until the limit is reached. For packed code with a
 * source map, that's also the code as it was written. `files` has to be the app REA read: its places are line and column
 * numbers, which mean something else in any other version.
 */
export async function withExcerpts(given: StudioProject, files: AppFiles, limits: Partial<typeof LIMITS> = {}, originals = new Originals(given, files)): Promise<StudioProject> {
  const { total, places } = { ...LIMITS, ...limits };
  const wanted = new Set<EvidenceLocation>();
  for (const [{ location }] of telling(given)) if (location) wanted.add(location);
  const project = await withOriginals(given, originals, wanted);
  const byFile = new Map<string, Place[]>();
  const written = new Map<string, { file: string; map: string; places: Omit<Place, 'file'>[] }>();
  for (const p of placesOf(project, places)) {
    if (p.original) {
      const { file, map, start, end } = p.original;
      const known = written.get(`${map}\0${file}`) ?? { file, map, places: [] };
      written.set(`${map}\0${file}`, known);
      // What was written is easier to read than what was made of it, so it goes first.
      known.places.push({ start, end, rank: p.rank - 0.5 });
    }
    const list = byFile.get(p.file);
    if (list) list.push(p);
    else byFile.set(p.file, [p]);
  }
  const pieces: Kept[] = [];
  for (const [file, list] of byFile) {
    const text = await files.read(file);
    if (text !== null) pieces.push(...cut(file, text, list));
  }
  for (const { file, map, places } of written.values()) {
    const text = originals.textOf({ file, map });
    if (text !== null) for (const { rank, ...piece } of cut(file, text, places)) pieces.push({ ...piece, map, rank });
  }
  let left = total;
  const kept = pieces.sort((x, y) => x.rank - y.rank).filter((p) => p.text.length <= left && (left -= p.text.length) >= 0);
  kept.sort((x, y) => Number(x.map !== undefined) - Number(y.map !== undefined) || (x.file < y.file ? -1 : x.file > y.file ? 1 : x.line - y.line || x.column - y.column));
  return kept.length ? { ...project, excerpts: kept.map(({ rank: _, ...excerpt }) => excerpt) } : project;
}
