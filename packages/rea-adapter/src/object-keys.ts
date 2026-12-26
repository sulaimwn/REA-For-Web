// Which values in an exported object are under their own name.
//
// REA has the place of each value but not the key in front of it, and `{ save, list }`, `{ save: save, list: list }` and
// `{ save: list, list: save }` have the same two names in them. A key takes up room, though, so the columns tell them
// apart. A value that may just as well be under another key is left out.
// The one thing they can't show is two keys of the same length with each other's values: `{ save: load, load: save }`.
import { compare, inOrder, within, type Export, type Place } from './app-code.js';

export interface Value<T> {
  what: T;
  at: Place;
  /** `save() {}`; `save: () => {}`, which REA names after its key; `save`; `store.save`; `require('./notes')`; and the rest, such as a call. */
  kind: 'method' | 'function' | 'name' | 'member' | 'module' | 'other';
  /** Null for a module and the rest. */
  name: string | null;
}

export interface Entries<T> {
  /** `spreadBefore`: how many of `spread` come before it. */
  named: ReadonlyMap<string, { what: T; spreadBefore: number }>;
  /** The modules with exactly the room of three dots in front, in reading order: `...require('./notes')`. */
  spread: readonly T[];
  /** Could this be the key of a value whose key isn't known? Then how many of `spread` come before the last such value, otherwise null. */
  hiddenUnder(name: string): number | null;
}

export interface Writing {
  /** How much of the export is in front of the equals sign, or of the bracket after `export default`. */
  head: number;
  /** The file is written without spaces, as minifiers leave it. Undefined when that isn't known. */
  isTight: boolean | undefined;
}

/** One way to write an object: how far in its first entry starts, the column the others start in, and the room a comma and a colon take. */
interface Layout { opening: number; indent: number; comma: number; colon: number }

/** `least`: the first column that a line in the object starts in, if it has lines of its own. */
function layoutsOf({ at, isModule, localName }: Export, { head, isTight }: Writing, least: number): Layout[] {
  // `export default {` has no equals sign.
  const [spaced, close] = isModule && localName === null ? [' { ', '{'] : [' = { ', '={'];
  const tidy = { opening: head + spaced.length, comma: 2, colon: 2 };
  const tight = { opening: head + close.length, indent: least, comma: 1, colon: 1 };
  if (least === Infinity) return [...(isTight === true ? [] : [{ ...tidy, indent: least }]), ...(isTight === false ? [] : [tight])];
  // REA leaves `export` out of the place of `export const notes = {`.
  const edge = isModule ? 0 : Math.min(at.start.column, at.end.column - 1);
  return [1, 2, 3, 4].map((n) => ({ ...tidy, indent: edge + n })).filter((l) => l.indent <= least);
}

/** The room between where an entry starts and its value. */
function roomBefore({ start }: Place, before: Place | undefined, object: Place, { opening, indent, comma }: Layout): number {
  if (before?.end.line === start.line) return start.column - before.end.column - comma;
  return start.line === object.start.line ? start.column - object.start.column - opening : start.column - indent;
}

/** `all`: the values as REA lists them, in any order and with the ones inside others. */
export function entriesOf<T>(e: Export, writing: Writing, all: readonly Value<T>[]): Entries<T> {
  const values: Value<T>[] = [];
  for (const v of [...all].sort(inOrder)) if (compare(v.at.start, e.at.start) > 0 && !(values.length > 0 && within(values.at(-1)!.at, v.at))) values.push(v);

  const startsLine = values.map((v, i) => v.at.start.line !== e.at.start.line && values[i - 1]?.at.end.line !== v.at.start.line);
  const least = values.reduce((column, v, i) => (startsLine[i] ? Math.min(column, v.at.start.column) : column), Infinity);
  const layouts = layoutsOf(e, writing, least);

  const room = (i: number, l: Layout) => roomBefore(values[i]!.at, values[i - 1]?.at, e.at, l);
  const hasKey = (i: number, l: Layout) => room(i, l) > l.colon;
  const isAlone = (i: number, l: Layout) => (values[i]!.kind === 'method' || values[i]!.kind === 'name') && room(i, l) === 0;
  const isOwn = (i: number, l: Layout) => isAlone(i, l) || (values[i]!.kind !== 'method' && hasKey(i, l) && room(i, l) - l.colon === values[i]!.name?.length);
  const isSpread = (i: number, l: Layout) => values[i]!.kind === 'module' && room(i, l) === '...'.length;
  // `{ ...a, save: remove }` takes the same room as `{abcd:a,remove:remove}`, so whether it's written without spaces has to be known.
  const known = layouts.filter((l) => l.colon === 2 || writing.isTight);
  const fitting = (accepts: (i: number, l: Layout) => boolean) => known.find((l) => values.every((v, i) => (v.name === null ? accepts(i, l) : isOwn(i, l))));
  // The layout that puts every name under itself, and every module behind three dots or else under a key.
  const settled = fitting((i, l) => (values[i]!.kind === 'module' ? isSpread(i, l) : hasKey(i, l))) ?? (values.some((v) => v.name !== null) ? fitting(hasKey) : undefined);
  const possible = settled ? [settled] : layouts;

  const named = new Map<string, { what: T; spreadBefore: number; at: Place; isSure: boolean }>();
  const hidden = new Map<number, number>();
  const spread: T[] = [];
  values.forEach((v, i) => {
    // Without a settled layout some names are under other keys. What needs no key, or is named after it, is sure all the same.
    const isSure = v.kind === 'function' || possible.some((l) => isAlone(i, l) && (!startsLine[i] || l.indent === least));
    if (v.name !== null && (settled || isSure) && possible.some((l) => isOwn(i, l))) {
      // The same name again belongs to an object further in.
      const other = named.get(v.name);
      if (!other || v.at.start.column < other.at.start.column) named.set(v.name, { what: v.what, spreadBefore: spread.length, at: v.at, isSure });
    } else if (possible.some((l) => isSpread(i, l))) spread.push(v.what);
    else for (const l of possible) if (hasKey(i, l)) hidden.set(room(i, l) - l.colon, spread.length);
  });
  return { named: new Map([...named].filter(([name, { isSure }]) => isSure || !hidden.has(name.length))), spread, hiddenUnder: (name) => hidden.get(name.length) ?? null };
}
