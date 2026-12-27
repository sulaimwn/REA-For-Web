// The tables of a Windows Installer package. All texts are in one place, and what's in the tables are their numbers. Each
// table is a stream in a compound file, and the package's cabinets are streams there too.
import { damaged, exactly, MOST, type Source } from './archive.js';
import { nameOf } from './cab.js';
import { openCompound, type Streams } from './compound.js';

/** Texts are cut off after so many bytes. Nobody has longer ones that matter, and a long one in many places would take forever. */
const LONGEST = 10_000;

/** For each row of a table, what's in some of its columns. Numbers come as text too. Nothing for a table that isn't there. */
export type Rows = (table: string, ...columns: string[]) => Promise<string[][]>;

/** Null when it isn't one. */
export async function openTables(source: Source): Promise<{ rows: Rows; streams: Streams } | null> {
  const streams: Streams = new Map([...await openCompound(source) ?? []].map(([name, stream]) => [plainName(name), stream]));
  const all = async (name: string): Promise<Uint8Array> => {
    const stream = streams.get(name)?.();
    if (stream && stream.size > MOST.list) throw damaged();
    return stream ? exactly(stream, 0, stream.size) : new Uint8Array(0);
  };
  const [pool, data, about] = [await all('!_StringPool'), await all('!_StringData'), await all('!_Columns')];
  if (!streams.has('!_StringPool')) return null;
  if (pool.length < 4) throw damaged();
  const page = numberAt(pool, 0, 4);
  /** How many bytes the number of a text has. */
  const wide = page < 2 ** 31 ? 2 : 3;
  const decode = lettersOf(page % 2 ** 31);
  const ends = [0];
  for (let at = 4, end = 0; at + 4 <= pool.length; at += 4) {
    let size = numberAt(pool, at, 2);
    // Of one that's longer than 64 KB, the next four bytes say how long it is.
    if (size === 0 && numberAt(pool, at + 2, 2) > 0 && at + 8 <= pool.length) { at += 4; size = numberAt(pool, at, 4); }
    ends.push(end += size);
  }
  const texts = [''];
  const text = (n: number): string => (n < ends.length ? texts[n] ??= decode(data.subarray(ends[n - 1], Math.min(ends[n]!, ends[n - 1]! + LONGEST))) : '');

  // Which columns a table has, is in a table as well. In all of them, each row's value for the first column comes first, and
  // then those for the second one.
  const columns = new Map<string, { name: string; order: number; isText: boolean; bytes: number }[]>();
  const count = Math.floor(about.length / (2 * wide + 4));
  for (let i = 0; i < count; i++) {
    const [table, name] = [text(numberAt(about, i * wide, wide)), text(numberAt(about, count * (wide + 2) + i * wide, wide))];
    const [order, type] = [numberAt(about, count * wide + i * 2, 2), numberAt(about, count * (2 * wide + 2) + i * 2, 2)];
    // With 0x0800 it's for texts, unless there's only 0x0900: that's for data with a stream of its own. The last byte is how big a number is.
    const isText = (type & 0x0800) !== 0 && (type & 0x6fff) !== 0x0900;
    const column = { name, order, isText, bytes: isText ? wide : (type & 0x0800) !== 0 || (type & 0xff) <= 2 ? 2 : 4 };
    const others = columns.get(table);
    if (others) others.push(column); else columns.set(table, [column]);
  }

  const rows: Rows = async (table, ...wanted) => {
    const has = (columns.get(table) ?? []).sort((a, b) => a.order - b.order);
    const values = has.length ? await all(`!${table}`) : new Uint8Array(0);
    const rowCount = Math.floor(values.length / has.reduce((n, c) => n + c.bytes, 0)) || 0;
    const places = wanted.map((name) => { const i = has.findIndex((c) => c.name === name); return i < 0 ? null : { ...has[i]!, from: has.slice(0, i).reduce((n, c) => n + c.bytes, 0) * rowCount }; });
    return Array.from({ length: Math.min(MOST.files, rowCount) }, (_, row) => places.map((c) => {
      if (!c) return '';
      const n = numberAt(values, c.from + row * c.bytes, c.bytes);
      // Numbers are kept with half of what fits added, and 0 for none.
      return c.isText ? text(n) : n === 0 ? '' : String(n - 2 ** (c.bytes * 8 - 1));
    }));
  };
  return { rows, streams };
}

function numberAt(b: Uint8Array, at: number, bytes: number): number { let n = 0; for (let i = at + bytes - 1; i >= at; i--) n = n * 256 + b[i]!; return n; }

/** Reads text the way that a code page of Windows has it. */
function lettersOf(page: number): (bytes: Uint8Array) => string {
  const name = { 65001: 'utf-8', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5' }[page] ?? `windows-${page}`;
  try { const letters = new TextDecoder(name); return (bytes) => letters.decode(bytes); } catch { return nameOf; }
}

const LETTERS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz._';
/** Names of streams have room for 31 letters, so two of the usual ones share one that nobody uses. Those of tables come out with a "!" in front. */
export const plainName = (name: string): string => name.replace(/[\u3800-\u4840]/gu, (c) => { const n = c.charCodeAt(0) - 0x3800; return n === 0x1040 ? '!' : n < 0x1000 ? LETTERS[n & 63]! + LETTERS[n >> 6]! : LETTERS[n & 63]!; });
