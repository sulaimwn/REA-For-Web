// Source maps: for every place in a packed file, the place in the file it was made from. Read once from start to end and
// never kept decoded, because a big app's map has millions of entries.

export interface Point { line: number; column: number }
export interface Spot extends Point { source: number }

const COMMA = 44;
const SEMICOLON = 59;
const DIGIT = new Int8Array(128).fill(-1);
[...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].forEach((c, i) => { DIGIT[c.charCodeAt(0)] = i; });

/** A place to look up. When it's a start: how far on its line what starts there goes, and where the space before it begins. */
export interface Lookup extends Point { until?: number; since?: number }

/**
 * For each place, in reading order, what the map ties to it: the last thing on its line up to there. For a start that
 * falls between two things, as in `(0, fs.readFile)(path)`, the first one after it. Reads the mappings once and keeps
 * none of them, because a big app has millions. Throws when they aren't what they should be.
 */
export function locate(mappings: string, places: readonly Lookup[]): (Spot | null)[] {
  const found = places.map((): Spot | null => null);
  let at = 0;
  let next = 0;
  let [source, line, column] = [0, 0, 0];
  const number = (): number => {
    let value = 0;
    for (let shift = 0; ; shift += 5) {
      const digit = DIGIT[mappings.charCodeAt(at++)] ?? -1;
      if (digit < 0 || shift > 30) throw new Error('Not a source map.');
      value += (digit & 31) * 2 ** shift;
      if (digit < 32) return value % 2 ? -Math.floor(value / 2) : value / 2;
    }
  };
  const goesOn = () => at < mappings.length && mappings.charCodeAt(at) !== COMMA && mappings.charCodeAt(at) !== SEMICOLON;
  for (let row = 1; next < places.length; row++) {
    let generated = 0;
    let last: { at: number; spot: Spot | null } = { at: -1, spot: null };
    let waiting: number[] = [];
    const answer = (before: number) => {
      for (let p = places[next]; p && p.line === row && p.column < before; p = places[++next]) {
        found[next] = last.spot;
        if (p.until !== undefined && last.at < (p.since ?? p.column) && before < p.until) waiting.push(next);
      }
    };
    while (at < mappings.length && mappings.charCodeAt(at) !== SEMICOLON) {
      if (mappings.charCodeAt(at) === COMMA) { at++; continue; }
      generated += number();
      answer(generated);
      let spot: Spot | null = null;
      if (goesOn()) {
        source += number(); line += number(); column += number();
        spot = { source, line: line + 1, column };
        if (goesOn()) number();
      }
      if (spot) { for (const i of waiting) found[i] = spot; waiting = []; }
      last = { at: generated, spot };
    }
    answer(Infinity);
    if (at >= mappings.length) break;
    at++;
  }
  return found;
}

export interface FlatMap { mappings: string; sources: (string | null)[]; contents: (string | null)[]; root: string }
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const textOr = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** A map, or the maps in it with where each one starts: bundlers may join several. Null when it isn't one. */
export function partsOf(raw: unknown): { from: Point; map: FlatMap }[] | null {
  if (!object(raw) || raw['version'] !== 3) return null;
  if (Array.isArray(raw['sections'])) {
    const parts = raw['sections'].flatMap((s: unknown) => {
      const offset = object(s) && object(s['offset']) ? s['offset'] : null;
      const inner = object(s) ? partsOf(s['map']) : null;
      return offset && inner?.length === 1 ? [{ from: { line: Number(offset['line']) + 1, column: Number(offset['column']) }, map: inner[0]!.map }] : [];
    });
    return parts.sort((a, b) => a.from.line - b.from.line || a.from.column - b.from.column);
  }
  if (typeof raw['mappings'] !== 'string' || !Array.isArray(raw['sources'])) return null;
  const contents = Array.isArray(raw['sourcesContent']) ? raw['sourcesContent'] : [];
  return [{ from: { line: 1, column: 0 }, map: { mappings: raw['mappings'], sources: raw['sources'].map(textOr), contents: raw['sources'].map((_, i) => textOr(contents[i])), root: textOr(raw['sourceRoot']) ?? '' } }];
}

/** `webpack:///./app/src/menu.ts` and `../../src/menu.ts` as a path a reader knows: `app/src/menu.ts`, `src/menu.ts`. */
export function sourcePath(source: string, root: string, mapPath: string): string {
  const full = /^[\w-]+:\/\//u.test(source) || source.startsWith('/') ? source : `${root && !root.endsWith('/') ? `${root}/` : root}${source}`;
  const bare = full.replace(/^file:\/\/\//u, '/').replace(/^[\w-]+:\/\/[^/]*\//u, '').replace(/\?[\w-]*$/u, '');
  const out: string[] = bare === full && !full.startsWith('/') ? mapPath.split('/').slice(0, -1) : [];
  for (const step of bare.split('/')) if (step === '..') out.pop(); else if (step && step !== '.') out.push(step);
  return out.join('/');
}
