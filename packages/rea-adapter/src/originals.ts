// Where packed code was written. Many apps ship source maps: for every place in a bundle, the place in the file its
// authors wrote, often with that file's text. `main.js`, line 2 says little; `main-process/menu.ts`, line 84 says a lot.
//
// A map comes from the app, like everything else in it, and nothing checks that it's true. So it only ever adds to a
// place in the code that runs, and never stands in for it.
import type { EvidenceLocation, OriginalPlace, StudioProject } from '@rea-studio/schema';
import type { AppFiles } from './excerpts.js';
import { locate, partsOf, sourcePath, type FlatMap, type Lookup, type Point, type Spot } from './source-map.js';

/** What bundlers write themselves, such as `webpack/bootstrap` and `external commonjs "electron"`. Nobody's file. */
const MADE_UP = /^(?:external\b|ignored\b|webpack\/|\(webpack\)|\0)/u;

type Range = Pick<Extract<EvidenceLocation, { kind: 'source-range' }>, 'file' | 'start' | 'end'>;

const lineStarts = (text: string): number[] => { const starts = [0]; for (const m of text.matchAll(/\r\n|[\n\r\u2028\u2029]/gu)) starts.push(m.index + m[0].length); return starts; };
const TOKEN = /\/\/[^\n]*|\/\*[^]*?\*\/|[\w$]+|(["'`])(?:\\.|(?!\1)[^\\])*\1?|./suy;
const CLOSES: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
/** Reads text word by word, keeping count of the brackets that are open. */
class Reader {
  readonly open: string[] = [];
  constructor(private readonly text: string, public at: number) {}
  peek(): string | null { TOKEN.lastIndex = this.at; return TOKEN.exec(this.text)?.[0] ?? null; }
  next(): string | null {
    const token = this.peek();
    if (token === null) return null;
    this.at += token.length;
    if (CLOSES[token]) this.open.push(CLOSES[token]); else if (token === this.open.at(-1)) this.open.pop();
    return token;
  }
  /** The next word that isn't white space or a comment. */
  ahead(): string | null {
    const here = this.at;
    let t = this.peek();
    while (t !== null && /^(?:\s|\/[/*])/u.test(t)) { this.at += t.length; t = this.peek(); }
    this.at = here;
    return t;
  }
}
/** How often something is called in `a.b(1).c(2)`. Packed code writes `(0, a.b)(1)` for `b(1)`. */
function callsIn(text: string): number {
  const r = new Reader(text, 0);
  let calls = text.startsWith('(0,') ? -1 : 0;
  for (let t = r.next(); t !== null; t = r.next()) if (t === ')' && r.open.length === 0) calls++;
  return calls;
}
/** The end of what starts at `from` and is called that often: `app.on('ready', () => { … })`. Null when there's no such thing. */
function callEnd(text: string, from: number, calls: number): number | null {
  const r = new Reader(text, from);
  for (let done = 0; ;) {
    if (r.open.length === 0) {
      const next = r.ahead();
      if (done > 0 && (done >= calls || next === null || !/^[.?([!`]/u.test(next))) return r.at;
      if (next === null || /^[;,=)}\]]$/u.test(next) || (done === 0 && r.at - from > 400)) return null;
    }
    const token = r.next();
    if (token === null) return null;
    if (token === ')' && r.open.length === 0) done++;
  }
}
/** The end of what starts at `from` and whose last word is at `last`: with the brackets that it opened closed again. */
function endOf(text: string, from: number, last: number): number {
  const r = new Reader(text, from);
  while (r.at <= last) if (r.next() === null) return r.at;
  let end = r.at;
  while (r.open.length) {
    const [before, next] = [r.open.length, r.ahead()];
    if (next === null || (next !== r.open.at(-1) && next !== ',' && next !== ';')) break;
    while (r.next() !== next);
    if (r.open.length < before) end = r.at;
  }
  return end;
}

/** The map of one shipped file: named at its end, written into it, or next to it. */
async function mapOf(file: string, text: string, files: AppFiles, listed: string | undefined): Promise<{ path: string; raw: unknown } | null> {
  const at = text.lastIndexOf('//# sourceMappingURL=');
  const url = at === -1 ? null : /^\S*/u.exec(text.slice(at + 21))![0];
  try {
    const inline = url && /^data:application\/json[^,]*?(;base64)?,/u.exec(url);
    if (inline) {
      const data = url.slice(inline[0].length);
      const json = inline[1] ? new TextDecoder().decode(Uint8Array.from(atob(data), (c) => c.charCodeAt(0))) : decodeURIComponent(data);
      return { path: file, raw: JSON.parse(json) };
    }
    const here = url && !/^[\w-]+:|^\//u.test(url) ? sourcePath(decodeURIComponent(url), '', file) : null;
    for (const path of new Set([listed, here, `${file}.map`])) {
      const map = path ? await files.read(path) : null;
      if (path && map !== null) return { path, raw: JSON.parse(map) };
    }
  } catch { /* not a map */ }
  return null;
}

/** How long a text is, and a short mark that's the same for the same text, however its lines end. For telling versions apart, not for security. */
export function printOf(text: string): { lines: number; print: string } {
  let [a, b, lines] = [0xdeadbeef, 0x41c6ce57, text.length ? 1 : 0];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 13 && text.charCodeAt(i + 1) === 10) continue;
    if (c === 10 && i + 1 < text.length) lines++;
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return { lines, print: (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) };
}

/** The files a source map says a packed file was made from, by the names its authors gave them, with the text it has of them. */
export async function sourcesIn(map: string, files: AppFiles): Promise<{ file: string; name: string; text: string | null }[]> {
  try { return sourcesOfParts(partsOf(JSON.parse(await files.read(map) ?? '')) ?? [], map); } catch { return []; }
}
const sourcesOfParts = (parts: readonly { map: FlatMap }[], at: string) => parts.flatMap(({ map: { sources, contents, root } }) => sources.flatMap((name, i) => {
  const file = name && sourcePath(name, root, at);
  return file && !MADE_UP.test(file) ? [{ file, name, text: contents[i] ?? null }] : [];
}));

/** One packed file with the map that says where it came from. */
interface Packed { code: string; lines: number[]; path: string; parts: { from: Point; map: FlatMap }[] }
const originalKey = (at: Pick<OriginalPlace, 'map' | 'file'>) => `${at.map}\0${at.file}`;

export class Originals {
  private readonly packed = new Map<string, Packed | null>();
  private readonly texts = new Map<string, { text: string; lines: number[] }>();
  /** The source map REA found for a file, and the names REA gives the files in it: the same file should have one name. */
  private readonly listed: ReadonlyMap<string, string>;
  private readonly known: ReadonlyMap<string, string>;

  /** `files` has to be the app that `project` is about. */
  constructor(project: StudioProject, private readonly files: AppFiles) {
    const paths = new Map(project.nodes.flatMap((n) => ('path' in n && n.path ? [[n.id, n] as const] : [])));
    this.listed = new Map(project.edges.flatMap((e) => { const [from, to] = [paths.get(e.source), paths.get(e.target)]; return e.relation === 'maps_to' && to?.kind === 'source-map' && to.available && to.path && from ? [[from.path!, to.path] as const] : []; }));
    this.known = new Map(project.nodes.flatMap((n) => (n.kind === 'source-file' ? [[`${n.sourceMapPath}\0${n.originalName}`, n.path] as const] : [])));
  }

  /** The whole text of the file a place is in, when the map has it. */
  textOf(at: Pick<OriginalPlace, 'map' | 'file'>): string | null { return this.texts.get(originalKey(at))?.text ?? null; }

  /** The name a function had where it was written, for places where it's called. Packing often leaves one letter of it. */
  async names(calls: readonly Range[]): Promise<Map<Range, string>> {
    const names = new Map<Range, string>();
    for (const [range, at] of await this.find(calls)) {
      const from = this.texts.get(originalKey(at));
      const called = from && /^(?:[\w$]+(?:\s*[?!]?\.\s*))*([A-Za-z_$][\w$]*)/u.exec(from.text.slice(from.lines[at.start.line - 1]! + at.start.column, from.lines[at.start.line - 1]! + at.start.column + 300))?.[1];
      if (called) names.set(range, called);
    }
    return names;
  }

  /** What `sourcesIn` gives, without reading a map twice. */
  async sourcesOf(map: string): Promise<{ file: string; name: string; text: string | null }[]> {
    const known = [...this.packed.values()].find((p) => p?.path === map)?.parts;
    return known ? sourcesOfParts(known, map) : sourcesIn(map, this.files);
  }

  private async load(file: string): Promise<Packed | null> {
    const known = this.packed.get(file);
    if (known !== undefined) return known;
    const code = await this.files.read(file);
    const found = code === null ? null : await mapOf(file, code, this.files, this.listed.get(file));
    const parts = found && partsOf(found.raw);
    const packed = parts?.length ? { code: code!, lines: lineStarts(code!), path: found!.path, parts } : null;
    this.packed.set(file, packed);
    return packed;
  }

  /** Where each place was written, for those that a source map knows. */
  async find<R extends Range>(ranges: Iterable<R>): Promise<Map<R, OriginalPlace>> {
    const byFile = new Map<string, R[]>();
    for (const at of ranges) byFile.set(at.file, [...(byFile.get(at.file) ?? []), at]);
    const places = new Map<R, OriginalPlace>();
    for (const [file, list] of byFile) {
      const packed = await this.load(file);
      if (!packed) continue;
      let spots: ReturnType<typeof spotsOf<R>>;
      try { spots = spotsOf(packed, list); } catch { this.packed.set(file, null); continue; }
      for (const [range, { first, last }] of spots) {
        const place = first && this.place(packed, range, first, last);
        if (place) places.set(range, place);
      }
    }
    return places;
  }

  private place(packed: Packed, range: Range, first: MapSpot, last: MapSpot | undefined): OriginalPlace | null {
    const source = first.map.sources[first.source];
    const file = source && (this.known.get(`${packed.path}\0${source}`) ?? sourcePath(source, first.map.root, packed.path));
    if (!file || MADE_UP.test(file)) return null;
    const start = { line: first.line, column: first.column };
    const place: OriginalPlace = { file, map: packed.path, start, end: start };
    const text = first.map.contents[first.source] ?? null;
    if (text === null) return place;
    const key = originalKey(place);
    const kept = this.texts.get(key) ?? { text, lines: lineStarts(text) };
    const { lines } = kept;
    const offset = (p: Point): number | null => { const from = lines[p.line - 1]; return from !== undefined && from + p.column <= (lines[p.line] ?? text.length) ? from + p.column : null; };
    const from = offset(first);
    // A map that points outside its own text is wrong about everything.
    if (from === null) return null;
    this.texts.set(key, kept);
    const to = last && last.map === first.map && last.source === first.source ? offset(last) : null;
    const shipped = packed.code.slice((packed.lines[range.start.line - 1] ?? NaN) + range.start.column, (packed.lines[range.end.line - 1] ?? NaN) + range.end.column);
    const calls = shipped.endsWith(')') ? callsIn(shipped) : 0;
    const end = (calls > 0 ? callEnd(text, from, calls) : null) ?? endOf(text, from, to !== null && to > from ? to : from);
    let line = first.line - 1;
    while (line + 1 < lines.length && lines[line + 1]! <= end) line++;
    return { ...place, end: { line: line + 1, column: end - lines[line]! } };
  }
}

type MapSpot = Spot & { map: FlatMap };
/** What the map says about the first character of each range, and about its last. */
function spotsOf<R extends Range>({ code, lines, parts }: Packed, ranges: readonly R[]): Map<R, { first?: MapSpot; last?: MapSpot }> {
  const spaceBefore = ({ line, column }: Point) => { const start = lines[line - 1] ?? NaN; let at = start + column; while (at > start && /\s/u.test(code[at - 1]!)) at--; return at - start; };
  const points = ranges.flatMap((range): { range: R; first: boolean; at: Lookup }[] => [
    { range, first: true, at: { ...range.start, since: spaceBefore(range.start), until: range.end.line === range.start.line ? range.end.column : Infinity } },
    { range, first: false, at: range.end.column > 0 ? { line: range.end.line, column: range.end.column - 1 } : range.start },
  ]).sort((a, b) => a.at.line - b.at.line || a.at.column - b.at.column);
  const spots = new Map<R, { first?: MapSpot; last?: MapSpot }>();
  for (const [i, { from, map }] of parts.entries()) {
    const until = parts[i + 1]?.from;
    const mine = points.filter(({ at }) => (at.line > from.line || (at.line === from.line && at.column >= from.column)) && (!until || at.line < until.line || (at.line === until.line && at.column < until.column)));
    // Places in a part are counted from where it starts.
    const shift = (p: Lookup) => (p.line === from.line ? from.column : 0);
    const answers = locate(map.mappings, mine.map(({ at }) => ({ line: at.line - from.line + 1, column: at.column - shift(at), ...(at.until === undefined ? {} : { until: at.until - shift(at), since: at.since! - shift(at) }) })));
    mine.forEach(({ range, first }, j) => { const spot = answers[j]; if (spot) spots.set(range, { ...spots.get(range), [first ? 'first' : 'last']: { ...spot, map } }); });
  }
  return spots;
}

/** The project with the original place added to every place in `wanted` that a source map knows. */
export async function withOriginals(project: StudioProject, originals: Originals, wanted: ReadonlySet<EvidenceLocation>): Promise<StudioProject> {
  type Place = Extract<EvidenceLocation, { kind: 'source-range' }>;
  const places = await originals.find([...wanted].filter((at): at is Place => at.kind === 'source-range'));
  if (!places.size) return project;
  const move = <T extends { location: EvidenceLocation | null }>(e: T): T => { const original = places.get(e.location as Place); return original ? { ...e, location: { ...(e.location as Place), original } } : e; };
  return {
    ...project,
    nodes: project.nodes.map((n) => (n.evidence.some((e) => places.has(e.location as Place)) ? { ...n, evidence: n.evidence.map(move) } : n)),
    edges: project.edges.map((e) => (places.has(e.evidence.location as Place) ? { ...e, evidence: move(e.evidence) } : e)),
  };
}
