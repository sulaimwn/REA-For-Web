// Compound files: a small file system in one file. Old Office documents are such files, and Windows Installer packages.
// Streams, which are its files, are cut into sectors that can lie anywhere. Written after [MS-CFB].
import { damaged, exactly, MOST, viewOf, type Source } from './archive.js';

/** The streams, by their names. Each is only looked for when it's asked for. */
export type Streams = Map<string, () => Source>;

/** Null when it isn't one. What's in folders of its own is left out. */
export async function openCompound(source: Source): Promise<Streams | null> {
  const head = await source.read(0, 512);
  if ([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].some((b, i) => head[i] !== b)) return null;
  const h = viewOf(head);
  const sector = head.length < 512 ? 0 : 1 << h.getUint16(30, true);
  if (sector !== 512 && sector !== 4096) throw damaged();
  const next = await sectorsIn(source, h, sector);
  const streamAt = (first: number, size: number) => streamOf(source, next, first, sector, sector, size);

  // What there is, is listed in a stream too. Nobody says how long that one is.
  const first = h.getUint32(48, true);
  let size = 0;
  for (let n = first; n * 4 < next.byteLength; n = next.getUint32(n * 4, true)) { size += sector; if (size > MOST.list) throw damaged(); }
  if (size === 0) throw damaged();
  const list = viewOf(await exactly(streamAt(first, size), 0, size));
  const placeOf = (entry: number) => [list.getUint32(entry + 116, true), sector === 512 ? list.getUint32(entry + 120, true) : Number(list.getBigUint64(entry + 120, true))] as const;
  // The small ones share a stream, which has smaller sectors and a table of its own.
  const small = streamAt(...placeOf(0));
  const smallTable = streamAt(h.getUint32(60, true), h.getUint32(64, true) * sector);
  const smallNext = viewOf(await exactly(smallTable, 0, smallTable.size));

  const streams: Streams = new Map();
  // The list is a tree. Each entry says which ones are on both sides of it.
  const entries = new Set([list.getUint32(76, true)]);
  for (const i of entries) {
    const at = i * 128;
    if (at + 128 > size) continue;
    entries.add(list.getUint32(at + 68, true)).add(list.getUint32(at + 72, true));
    const letters = Math.min(32, list.getUint16(at + 64, true) >> 1) - 1;
    const name = Array.from({ length: Math.max(0, letters) }, (_, k) => String.fromCharCode(list.getUint16(at + k * 2, true))).join('');
    const [from, bytes] = placeOf(at);
    if (list.getUint8(at + 66) === 2) streams.set(name, () => (bytes < 4096 ? streamOf(small, smallNext, from, 0, 64, bytes) : streamAt(from, bytes)));
  }
  return streams;
}

/** For every sector, which one comes after it. The first sector says where this table lies, and a chain of others does when there's no room for all of that. */
async function sectorsIn(source: Source, h: DataView, sector: number): Promise<DataView> {
  const count = Math.ceil(source.size / sector);
  const needed = Math.ceil(count / (sector / 4));
  const own: number[] = [];
  const add = (v: DataView, from: number, to: number) => { for (let at = from; at < to; at += 4) if (v.getUint32(at, true) < count) own.push(v.getUint32(at, true)); };
  add(h, 76, 512);
  for (let n = h.getUint32(68, true), before = 0; n < count && own.length < needed && own.length > before;) {
    before = own.length;
    const more = viewOf(await exactly(source, (n + 1) * sector, sector));
    add(more, 0, sector - 4);
    n = more.getUint32(sector - 4, true);
  }
  own.length = Math.min(own.length, needed);
  const table = new Uint8Array(own.length * sector);
  for (let i = 0; i < own.length; i += 64) await Promise.all(own.slice(i, i + 64).map(async (n, k) => table.set(await exactly(source, (n + 1) * sector, sector), (i + k) * sector)));
  return viewOf(table);
}

/** A stream as a file of its own. `front`: what comes before the first sector. */
function streamOf(source: Source, next: DataView, first: number, front: number, sector: number, size: number): Source {
  if (size > source.size) throw damaged();
  const parts: { at: number; from: number; bytes: number }[] = [];
  let last: (typeof parts)[number] | undefined;
  for (let n = first, from = 0; from < size; from += sector) {
    const at = front + n * sector;
    if (n * 4 + 4 > next.byteLength || at + Math.min(sector, size - from) > source.size) throw damaged();
    if (last && last.at + last.bytes === at) last.bytes += sector; else parts.push(last = { at, from, bytes: sector });
    n = next.getUint32(n * 4, true);
  }
  return {
    size,
    async read(at, bytes) {
      const end = Math.min(size, at + bytes);
      if (end <= at) return new Uint8Array(0);
      const pieces = await Promise.all(parts.filter((p) => p.from < end && p.from + p.bytes > at).map((p) => {
        const from = Math.max(at, p.from);
        return exactly(source, p.at + from - p.from, Math.min(end, p.from + p.bytes) - from);
      }));
      if (pieces.length === 1) return pieces[0]!;
      const all = new Uint8Array(end - at);
      let done = 0;
      for (const piece of pieces) { all.set(piece, done); done += piece.length; }
      return all;
    },
  };
}
