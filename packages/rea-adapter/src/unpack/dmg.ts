// Disk images for Macs (.dmg): a whole disk, cut into chunks that are packed one by one, and at the end a list of where
// they are. The disk is read as if it was there, and only the chunks that this takes are unpacked. Apple doesn't describe
// the format. What's known of it comes from people who looked at many such files.
import { openApfs } from './apfs.js';
import { damaged, exactly, MOST, mostIn, Unreadable, viewOf, within, type Archive, type Source } from './archive.js';
import { unpackBzip2 } from './bzip2.js';
import { openHfs } from './hfs.js';
import { inflateSync } from './inflate.js';
import { unpackLzfse } from './lzfse.js';
import { careful, indexAt } from './mac-files.js';
import { unpackXz } from './xz.js';

/** Places on the disk are counted in these. */
const SECTOR = 512;
/** The most that one chunk may hold. Macs put 1 MB in each. */
const MOST_IN_CHUNK = 64 * 1024 * 1024;
/** How much of what was unpacked is kept for whatever is read next. */
const MOST_KEPT = 32 * 1024 * 1024;

// How a chunk is packed. Kinds with nothing in them are for zeros, for what was never used, for remarks, and for the end.
const PLAIN = 1, ZLIB = 0x80000005, BZIP2 = 0x80000006, LZFSE = 0x80000007, LZMA = 0x80000008;
const NOTHING = [0, 2, 0x7ffffffe, 0xffffffff];
interface Chunk {
  readonly kind: number;
  /** Where it begins on the disk, and how much of that it is. */
  readonly from: number;
  readonly size: number;
  /** Where it is in the file, and how much of that it takes. */
  readonly at: number;
  readonly packed: number;
}

const LETTERS = new TextDecoder('latin1');
const longAt = (v: DataView, at: number): number => v.getUint32(at) * 2 ** 32 + v.getUint32(at + 4);

/** Bytes that are written as text. */
function bytesIn(text: string): DataView {
  let letters = '';
  try { letters = atob(text); } catch { throw damaged(); }
  const v = new DataView(new ArrayBuffer(letters.length));
  for (let i = 0; i < letters.length; i++) v.setUint8(i, letters.charCodeAt(i));
  return v;
}
/** All chunks that hold something, by their place on the disk. `list`: a property list, with a table for each partition in it. */
function chunksIn(list: string, base: number): Chunk[] {
  const chunks: Chunk[] = [];
  const start = list.indexOf('<key>blkx</key>');
  for (const [, text] of list.slice(start, list.indexOf('</array>', start)).matchAll(/<data>([^<]*)<\/data>/gu)) {
    const table = bytesIn(text!);
    if (table.getUint32(0) !== 0x6d697368) throw damaged(); // "mish"
    const [first, data] = [longAt(table, 8), base + longAt(table, 24)];
    for (let i = 0, p = 204; i < table.getUint32(200); i++, p += 40) {
      const [kind, size, packed] = [table.getUint32(p), longAt(table, p + 16) * SECTOR, longAt(table, p + 32)];
      if (NOTHING.includes(kind) || size === 0) continue;
      if (kind === PLAIN && packed < size) throw damaged();
      if (kind !== PLAIN && (size > MOST_IN_CHUNK || packed > 2 * MOST_IN_CHUNK)) throw new Unreadable('too-big');
      chunks.push({ kind, from: (first + longAt(table, p + 8)) * SECTOR, size, at: data + longAt(table, p + 24), packed });
    }
  }
  // Should two of them be for the same place, the first one counts.
  let end = 0;
  return chunks.sort((a, b) => a.from - b.from).filter(({ from, size }) => { if (from < end) return false; end = from + size; return true; });
}

/** What's in a chunk, which has to be exactly as much as it says. One that's damaged can go on for longer, and its checksum only comes after that. */
async function unpackChunk(source: Source, { kind, size, at, packed }: Chunk): Promise<Uint8Array> {
  const input = await exactly(source, at, packed);
  const unpack = (): Uint8Array => {
    switch (kind) {
      case ZLIB: return inflateSync(input, size, true);
      case BZIP2: return unpackBzip2(input, null, false, size);
      case LZFSE: return unpackLzfse(input, size);
      case LZMA: return unpackXz(input, undefined, size);
      default: throw new Unreadable('unknown');
    }
  };
  try {
    const bytes = unpack();
    if (bytes.length === size) return bytes;
  } catch (e) { if (!(e instanceof Unreadable) || e.why !== 'too-big') throw e; }
  throw damaged();
}

/** How much work it is to unpack a chunk, in bytes. One that goes in takes much longer than one that comes out. */
const workFor = ({ kind, size, packed }: Chunk): number => (kind === PLAIN ? 0 : size + 32 * packed);
interface Disk extends Source {
  /** Does something that reads the disk, to get so many bytes from it. What takes too much work for that was made to take forever. */
  fairly<T>(bytes: number, task: () => Promise<T>): Promise<T>;
}
/** The disk that the chunks make up. Between them, it's empty. */
function diskOf(source: Source, chunks: readonly Chunk[], size: number): Disk {
  const kept = new Map<Chunk, Promise<Uint8Array>>();
  let room = MOST_KEPT;
  // The same few bytes can be in there for thousands of chunks.
  if (chunks.reduce((n, chunk) => n + workFor(chunk), 0) > 2 ** 30 + 128 * source.size) throw new Unreadable('too-big');
  let [left, tasks] = [0, 0];
  const unpacked = (chunk: Chunk): Promise<Uint8Array> => {
    let bytes = kept.get(chunk);
    if (bytes) kept.delete(chunk); else {
      // Even one with next to nothing in it takes a while.
      left -= workFor(chunk) + 2 ** 20;
      if (left < 0) throw new Unreadable('too-big');
      bytes = unpackChunk(source, chunk);
      room -= chunk.size;
    }
    // Those that nobody asked for in a while come first, and go first.
    kept.set(chunk, bytes);
    for (const old of kept.keys()) { if (room >= 0 || old === chunk) break; kept.delete(old); room += old.size; }
    return bytes;
  };
  return {
    size,
    read: (at, bytes) => careful(async () => {
      const end = Math.min(at + bytes, size);
      const out = new Uint8Array(Math.max(0, end - at));
      for (let i = indexAt(chunks, at); i < chunks.length && chunks[i]!.from < end; i++) {
        const chunk = chunks[i]!;
        const [start, stop] = [Math.max(at, chunk.from), Math.min(end, chunk.from + chunk.size)];
        if (start >= stop) continue;
        const got = chunk.kind === PLAIN ? await exactly(source, chunk.at + start - chunk.from, stop - start) : (await unpacked(chunk)).subarray(start - chunk.from, stop - chunk.from);
        if (got.length !== stop - start) throw damaged();
        out.set(got, start - at);
      }
      return out;
    }),
    async fairly(bytes, task) {
      // Even where files and trees lie all over a disk, this is enough to unpack each of its chunks a few times. Tasks at the same time share it.
      left = (tasks++ ? left : 0) + 2 ** 28 + 128 * source.size + 2 * bytes;
      try { return await task(); } finally { tasks--; }
    },
  };
}

/** Where a volume may be: on all of the disk, or in one of its partitions. */
async function partsOf(disk: Source): Promise<Source[]> {
  const parts = [disk];
  const head = viewOf(await disk.read(0, 2 * SECTOR));
  if (head.byteLength < 2 * SECTOR) return parts;
  if (LETTERS.decode(new Uint8Array(head.buffer, head.byteOffset + SECTOR, 8)) === 'EFI PART') {
    const [list, count, bytes] = [72, 80, 84].map((at) => head.getUint32(SECTOR + at, true)) as [number, number, number];
    const entries = viewOf(await disk.read(list * SECTOR, Math.min(count, 256) * Math.min(bytes, 1024)));
    for (let p = 0; bytes >= 128 && p + bytes <= entries.byteLength; p += bytes) {
      const [first, last] = [p + 32, p + 40].map((at) => entries.getUint32(at + 4, true) * 2 ** 32 + entries.getUint32(at, true)) as [number, number];
      if (first > 0 && last >= first) parts.push(within(disk, first * SECTOR, (last - first + 1) * SECTOR));
    }
  } else if (head.getUint16(0) === 0x4552) {
    // Apple's own way: a block for each partition, and every one of them says how many there are.
    const block = head.getUint16(2);
    for (let i = 1, count = 1; i <= Math.min(count, 256); i++) {
      const entry = viewOf(await disk.read(i * block, SECTOR));
      if (entry.byteLength < SECTOR || entry.getUint16(0) !== 0x504d) break;
      count = entry.getUint32(4);
      parts.push(within(disk, entry.getUint32(8) * block, entry.getUint32(12) * block));
    }
  } else if (head.getUint16(510) === 0x55aa) {
    // The way of PCs: up to four of them, at the end of the first sector.
    for (let p = 446; p < 510; p += 16) { const [first, count] = [head.getUint32(p + 8, true), head.getUint32(p + 12, true)]; if (first > 0 && count > 0) parts.push(within(disk, first * SECTOR, count * SECTOR)); }
  }
  return parts;
}
async function volumeOn(disk: Source): Promise<Archive | null> {
  for (const part of await partsOf(disk)) {
    const volume = await openHfs(part) ?? await openApfs(part);
    if (volume) return volume;
  }
  return null;
}

/** Null for anything but a disk image, or a disk with one of a Mac's own file systems. */
export const openDmg = (source: Source): Promise<Archive | null> => careful(async () => {
  const [head, tail] = [await source.read(0, 8), await source.read(Math.max(0, source.size - SECTOR), SECTOR)];
  if (LETTERS.decode(head) === 'encrcdsa' || LETTERS.decode(tail.subarray(-8)) === 'cdsaencr') throw new Unreadable('locked');
  const isImage = tail.length === SECTOR && LETTERS.decode(tail.subarray(0, 4)) === 'koly';
  let volume: Archive | null = null;
  if (!isImage) volume = await volumeOn(source); else {
    const v = viewOf(tail);
    const [base, size, list, bytes] = [longAt(v, 24), longAt(v, 32), longAt(v, 216), longAt(v, 224)];
    if (v.getUint32(60) > 1) throw new Unreadable('unknown'); // The rest is in other files.
    if (bytes > MOST.list) throw new Unreadable('too-big');
    // An image that's made to be written to has no list, and the disk is in it as it is.
    if (bytes === 0) volume = await volumeOn(within(source, base, size));
    else {
      const chunks = chunksIn(LETTERS.decode(await exactly(source, list, bytes)), base);
      const last = chunks.at(-1);
      const disk = diskOf(source, chunks, Math.max(longAt(v, 492) * SECTOR, last ? last.from + last.size : 0));
      volume = await disk.fairly(0, () => volumeOn(disk));
      volume &&= inTurns(volume, disk, mostIn(source.size));
    }
    if (!volume) throw new Unreadable('unknown');
  }
  return volume;
});
/** The same volume, where each question is a task of its own. No file is bigger than `most`. */
const inTurns = (volume: Archive, disk: Disk, most: number): Archive => ({
  ...volume,
  async read(file, onShare) {
    if (file.size! > most) throw new Unreadable('too-big');
    return disk.fairly(file.size!, () => volume.read(file, onShare));
  },
  async place(file) {
    const at = await volume.place!(file);
    return at && { ...at, source: { size: at.source.size, read: (from, bytes) => disk.fairly(bytes, () => at.source.read(from, bytes)) } };
  },
});
