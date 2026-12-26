// 7z archives: what's in one, and any file of it. Many installers have one inside, electron-builder's among them. Written
// after the format's public description (7zFormat.txt). Everything in there may be made up, so every place is checked.
import type { Source } from '../look/zip.js';
import { crc32 } from './crc.js';
import { Damaged, unpackLzma, unpackLzma2 } from './lzma.js';
import { unmixBcj2, unmixX86, unmixArm64 } from './filters.js';

const SIGN = [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c];
const MOST = { header: 64 * 1024 * 1024, files: 200_000, folders: 200_000, unpacked: 1_600_000_000 };

interface Coder { id: number; props: Uint8Array; ins: number; outs: number }
interface Folder {
  coders: Coder[];
  /** Which output goes into which input, and which input each packed stream is for. */
  binds: { in: number; out: number }[];
  packed: number[];
  sizes: number[];
  /** Where its packed streams begin, and how long they are. */
  at: number[];
  bytes: number[];
  /** The checksum of what comes out. */
  sum: number | null;
}
export interface SevenFile { path: string; size: number; isFolder: boolean; changed: number; /** Which stretch of the archive it's in, and where in that. */ folder: number; from: number; sum: number | null }

/** Reads the numbers and lists that a header is made of. */
class Header {
  at = 0;
  private readonly view: DataView;
  constructor(private readonly bytes: Uint8Array) { this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); }
  byte(): number { const b = this.bytes[this.at++]; if (b === undefined) throw new Damaged(); return b; }
  take(n: number): Uint8Array { if (n < 0 || this.at + n > this.bytes.length) throw new Damaged(); const b = this.bytes.subarray(this.at, this.at + n); this.at += n; return b; }
  u32(): number { const v = this.view.getUint32(this.at, true); this.at += 4; return v; }
  /** Up to nine bytes, and the first says how many. */
  number(): number {
    const first = this.byte();
    let [value, mask] = [0, 0x80];
    for (let i = 0; i < 8; i++, mask >>= 1) {
      if ((first & mask) === 0) return value + (first & (mask - 1)) * 2 ** (8 * i);
      value += this.byte() * 2 ** (8 * i);
    }
    if (!Number.isSafeInteger(value)) throw new Damaged();
    return value;
  }
  count(most: number): number { const n = this.number(); if (n > most) throw new Damaged(); return n; }
  bits(n: number): boolean[] { const out: boolean[] = []; let [byte, mask] = [0, 0]; for (let i = 0; i < n; i++) { if (!mask) { byte = this.byte(); mask = 0x80; } out.push((byte & mask) !== 0); mask >>= 1; } return out; }
  /** A list of bits, or a mark that all of them are set. */
  defined(n: number): boolean[] { return this.byte() ? Array<boolean>(n).fill(true) : this.bits(n); }
  sums(n: number): (number | null)[] { return this.defined(n).map((is) => (is ? this.u32() : null)); }
}

const END = 0, HEADER = 1, MAIN_STREAMS = 4, FILES = 5, PACK_INFO = 6, UNPACK_INFO = 7, SUB_STREAMS = 8, SIZE = 9, CRC = 10, FOLDER = 11, UNPACK_SIZE = 12, N_STREAMS = 13, EMPTY_STREAM = 14, EMPTY_FILE = 15, NAMES = 17, MTIME = 20, ENCODED = 23;

interface Streams { folders: Folder[]; /** The files in each stretch. */ inside: { size: number; sum: number | null }[][] }

function streamsIn(h: Header, base: number): Streams {
  let [packAt, packSizes]: [number, number[]] = [0, []];
  const folders: Folder[] = [];
  let inside: Streams['inside'] | null = null;
  for (let id = h.byte(); id !== END; id = h.byte()) {
    if (id === PACK_INFO) {
      packAt = base + h.number();
      const n = h.count(MOST.folders * 4);
      for (let t = h.byte(); t !== END; t = h.byte()) { if (t === SIZE) packSizes = Array.from({ length: n }, () => h.number()); else if (t === CRC) h.sums(n); else throw new Damaged(); }
    } else if (id === UNPACK_INFO) {
      if (h.byte() !== FOLDER) throw new Damaged();
      const n = h.count(MOST.folders);
      if (h.byte() !== 0) throw new Damaged();
      for (let i = 0; i < n; i++) folders.push(folderIn(h));
      if (h.byte() !== UNPACK_SIZE) throw new Damaged();
      for (const f of folders) f.sizes = Array.from({ length: f.coders.reduce((k, c) => k + c.outs, 0) }, () => h.number());
      for (let t = h.byte(); t !== END; t = h.byte()) { if (t === CRC) h.sums(n).forEach((sum, i) => { folders[i]!.sum = sum; }); else throw new Damaged(); }
    } else if (id === SUB_STREAMS) {
      let counts = folders.map(() => 1);
      let t = h.byte();
      if (t === N_STREAMS) { counts = folders.map(() => h.count(MOST.files)); t = h.byte(); }
      // The size of the last one in each isn't written down: it's what the others leave.
      inside = folders.map((f, i) => {
        const files: { size: number; sum: number | null }[] = [];
        let left = sizeOf(f);
        for (let n = counts[i]!; n > 0; n--) { const size = n > 1 && t === SIZE ? h.number() : left; files.push({ size, sum: counts[i] === 1 ? f.sum : null }); left -= size; }
        if (left < 0) throw new Damaged();
        return files;
      });
      if (t === SIZE) t = h.byte();
      for (; t !== END; t = h.byte()) {
        if (t !== CRC) throw new Damaged();
        const open = inside.flat().filter((f) => f.sum === null);
        h.sums(open.length).forEach((sum, i) => { open[i]!.sum = sum; });
      }
    } else throw new Damaged();
  }
  let [at, k] = [packAt, 0];
  for (const f of folders) for (let i = 0; i < f.packed.length; i++) { const bytes = packSizes[k++]; if (bytes === undefined) throw new Damaged(); f.at.push(at); f.bytes.push(bytes); at += bytes; }
  return { folders, inside: inside ?? folders.map((f) => [{ size: sizeOf(f), sum: f.sum }]) };
}

function folderIn(h: Header): Folder {
  const coders: Coder[] = [];
  for (let n = h.count(32); n > 0; n--) {
    const flags = h.byte();
    let id = 0;
    for (const b of h.take(flags & 15)) id = id * 256 + b;
    const [ins, outs] = flags & 0x10 ? [h.count(32), h.count(32)] : [1, 1];
    coders.push({ id, ins, outs, props: flags & 0x20 ? h.take(h.count(1 << 20)).slice() : new Uint8Array(0) });
  }
  const [ins, outs] = [coders.reduce((n, c) => n + c.ins, 0), coders.reduce((n, c) => n + c.outs, 0)];
  const binds = Array.from({ length: outs - 1 }, () => ({ in: h.number(), out: h.number() }));
  const open = Array.from({ length: ins }, (_, i) => i).filter((i) => !binds.some((b) => b.in === i));
  const packed = open.length === 1 ? open : open.map(() => h.number());
  return { coders, binds, packed, sizes: [], at: [], bytes: [], sum: null };
}
/** How big a stretch is once it's unpacked: what comes out of the coder that no other one takes from. */
const sizeOf = (f: Folder): number => { const last = f.sizes.findIndex((_, i) => !f.binds.some((b) => b.out === i)); const n = f.sizes[last]; if (n === undefined) throw new Damaged(); return n; };

export class SevenZip {
  private constructor(private readonly source: Source, private readonly streams: Streams, readonly files: readonly SevenFile[]) {}

  /** `at`: where in the file it begins. Null when there's none, or its list is encrypted. */
  static async open(whole: Source, at = 0): Promise<SevenZip | null> {
    const source: Source = at === 0 ? whole : { size: whole.size - at, read: (from, n) => whole.read(at + from, n) };
    const head = await source.read(0, 32);
    if (head.length < 32 || SIGN.some((b, i) => head[i] !== b)) return null;
    const v = new DataView(head.buffer, head.byteOffset, head.byteLength);
    const [from, bytes] = [Number(v.getBigUint64(12, true)), Number(v.getBigUint64(20, true))];
    if (bytes > MOST.header || 32 + from + bytes > source.size) throw new Damaged();
    if (bytes === 0) return new SevenZip(source, { folders: [], inside: [] }, []);
    let h = new Header(await source.read(32 + from, bytes));
    let id = h.byte();
    for (let deep = 0; id === ENCODED; deep++) {
      const { folders } = streamsIn(h, 32);
      if (deep > 3 || folders.length !== 1 || sizeOf(folders[0]!) > MOST.header) throw new Damaged();
      h = new Header(await unpack(source, folders[0]!));
      id = h.byte();
    }
    if (id !== HEADER) throw new Damaged();
    let streams: Streams = { folders: [], inside: [] };
    let files: SevenFile[] = [];
    for (id = h.byte(); id !== END; id = h.byte()) {
      if (id === MAIN_STREAMS) streams = streamsIn(h, 32);
      else if (id === FILES) files = filesIn(h, streams);
      else throw new Damaged();
    }
    return new SevenZip(source, streams, files);
  }

  /** The files that lie in the same stretch have to be unpacked together, up to the last one that's wanted. */
  async read(file: SevenFile, onRead?: (share: number) => void): Promise<Uint8Array> {
    if (file.folder < 0) return new Uint8Array(0);
    if (this.last?.folder !== file.folder) { this.last = null; this.last = { folder: file.folder, bytes: await unpack(this.source, this.streams.folders[file.folder]!, onRead) }; }
    const bytes = this.last.bytes.subarray(file.from, file.from + file.size);
    if (file.sum !== null && crc32(bytes) !== file.sum) throw new Damaged();
    return bytes;
  }
  private last: { folder: number; bytes: Uint8Array } | null = null;
}

function filesIn(h: Header, { inside }: Streams): SevenFile[] {
  const n = h.count(MOST.files);
  let [names, empty, isFile, changed]: [string[], boolean[], boolean[], number[]] = [[], [], [], []];
  for (let id = h.byte(); id !== END; id = h.byte()) {
    const size = h.number();
    const end = h.at + size;
    if (id === EMPTY_STREAM) empty = h.bits(n);
    else if (id === EMPTY_FILE) isFile = h.bits(empty.filter(Boolean).length);
    else if (id === NAMES) {
      if (h.byte() !== 0) throw new Damaged();
      const letters = new TextDecoder('utf-16le').decode(h.take(size - 1));
      names = letters.split('\0').slice(0, n);
    } else if (id === MTIME) {
      const known = h.defined(n);
      if (h.byte() !== 0) throw new Damaged();
      // In tenths of a microsecond since 1601.
      changed = known.map((is) => (is ? Math.round((h.u32() + h.u32() * 2 ** 32) / 1e4 - 11_644_473_600_000) : 0));
    }
    h.at = end;
  }
  if (names.length !== n) throw new Damaged();
  let [folder, k, from, hollow] = [0, 0, 0, 0];
  return names.map((name, i): SevenFile => {
    const path = name.replaceAll('\\', '/');
    if (empty[i]) return { path, size: 0, isFolder: !isFile[hollow++], changed: changed[i] ?? 0, folder: -1, from: 0, sum: null };
    while (folder < inside.length && k >= inside[folder]!.length) { folder++; k = 0; from = 0; }
    const inner = inside[folder]?.[k++];
    if (!inner) throw new Damaged();
    const file = { path, ...inner, isFolder: false, changed: changed[i] ?? 0, folder, from };
    from += inner.size;
    return file;
  });
}

/** One stretch, through all of its coders. */
async function unpack(source: Source, f: Folder, onRead?: (share: number) => void): Promise<Uint8Array> {
  const total = sizeOf(f);
  if (total > MOST.unpacked) throw new Error('This archive is too big for a browser to unpack.');
  const done = new Map<number, Uint8Array>();
  const packed = await Promise.all(f.at.map((at, i) => source.read(at, f.bytes[i]!)));
  if (packed.some((p, i) => p.length !== f.bytes[i])) throw new Damaged();
  const input = (i: number): Uint8Array => { const bind = f.binds.find((b) => b.in === i); if (bind) return output(bind.out); const k = f.packed.indexOf(i); if (k < 0) throw new Damaged(); return packed[k]!; };
  const [firstIn, firstOut]: [number[], number[]] = [[], []];
  let [ins, outs] = [0, 0];
  for (const c of f.coders) { firstIn.push(ins); firstOut.push(outs); ins += c.ins; outs += c.outs; }
  const output = (o: number): Uint8Array => {
    const known = done.get(o);
    if (known) return known;
    const c = f.coders.findIndex((x, i) => o >= firstOut[i]! && o < firstOut[i]! + x.outs);
    const coder = f.coders[c]!;
    const given = Array.from({ length: coder.ins }, (_, i) => input(firstIn[c]! + i));
    const made = decode(coder, given, f.sizes[o]!, onRead);
    done.set(o, made);
    return made;
  };
  return output(f.sizes.findIndex((_, i) => !f.binds.some((b) => b.out === i)));
}

function decode({ id, props }: Coder, given: Uint8Array[], size: number, onRead?: (share: number) => void): Uint8Array {
  const [input] = given;
  switch (id) {
    case 0x00: return input!.subarray(0, size);
    case 0x21: return unpackLzma2(input!, size, onRead && ((n) => onRead(n / input!.length)));
    case 0x030101: return unpackLzma(input!, props, size);
    case 0x04: case 0x03030103: return unmixX86(input!);
    case 0x0a: return unmixArm64(input!);
    case 0x0303011b: return unmixBcj2(given[0]!, given[1]!, given[2]!, given[3]!, size);
    default: throw new Error(id === 0x06f10701 ? 'This archive is locked with a password.' : 'This archive is packed in a way that this site doesn’t know.');
  }
}
