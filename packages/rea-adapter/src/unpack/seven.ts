// 7z archives. Many installers have one inside, electron-builder's among them. Written after the format's public
// description (7zFormat.txt in the LZMA SDK).
import { damaged, exactly, inflated, MOST, mostIn, safePath, Unreadable, viewOf, type Archive, type Kept, type Source } from './archive.js';
import { unpackBzip2 } from './bzip2.js';
import { crc32 } from './crc.js';
import { unmixArm64, unmixBcj2, unmixX86 } from './filters.js';
import { unpackLzma, unpackLzma2 } from './lzma.js';

export const SEVEN_ZIP = [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c] as const;
/** A stretch of files that's packed as one is unpacked as one up to this size. Of a bigger one, only what's needed is. */
const AT_ONCE = 700_000_000;

/** One step on the way from what's packed to the files. It can take several streams, and gives one. */
interface Coder { id: number; props: Uint8Array; ins: number }
/** Files that are packed together, and the steps that takes. */
interface Stretch {
  coders: Coder[];
  /** Which step's output goes into which input, and which input each packed stream is for. */
  binds: { in: number; out: number }[];
  packed: number[];
  /** How much comes out of each step. */
  sizes: number[];
  /** Where its packed streams are. */
  streams: { at: number; bytes: number }[];
  sum: number | null;
}
interface SevenFile extends Kept { readonly size: number; /** Which stretch it's in, and where in that. */ stretch: number; from: number; sum: number | null }
interface Inside { size: number; sum: number | null }
interface Streams { stretches: Stretch[]; /** The files in each stretch. */ inside: Inside[][] }

/** Reads the numbers and lists that a header is made of. */
class Header {
  at = 0;
  private readonly view: DataView;
  constructor(private readonly bytes: Uint8Array) { this.view = viewOf(bytes); }
  byte(): number { const b = this.bytes[this.at++]; if (b === undefined) throw damaged(); return b; }
  take(n: number): Uint8Array { if (n < 0 || this.at + n > this.bytes.length) throw damaged(); const b = this.bytes.subarray(this.at, this.at + n); this.at += n; return b; }
  u32(): number { if (this.at + 4 > this.bytes.length) throw damaged(); this.at += 4; return this.view.getUint32(this.at - 4, true); }
  /** Up to nine bytes, and the first says how many. */
  number(): number {
    const first = this.byte();
    let value = 0;
    for (let i = 0, mask = 0x80; i < 8; i++, mask >>= 1) {
      if ((first & mask) === 0) return value + (first & (mask - 1)) * 2 ** (8 * i);
      value += this.byte() * 2 ** (8 * i);
    }
    if (!Number.isSafeInteger(value)) throw damaged();
    return value;
  }
  count(most: number): number { const n = this.number(); if (n > most) throw damaged(); return n; }
  bits(n: number): boolean[] { const bytes = this.take(Math.ceil(n / 8)); return Array.from({ length: n }, (_, i) => (bytes[i >> 3]! & (0x80 >> (i & 7))) !== 0); }
  /** A list of bits, or a mark that all of them are set. */
  known(n: number): boolean[] { return this.byte() ? Array<boolean>(n).fill(true) : this.bits(n); }
  sums(n: number): (number | null)[] { return this.known(n).map((is) => (is ? this.u32() : null)); }
  /** What comes next, up to the mark for the end. Each kind is there once, apart from the zeros that only fill it up: again and again, two bytes could keep us busy for hours. */
  *parts(first = this.byte()): Generator<number> {
    const seen = new Set<number>();
    for (let id = first; id !== END; id = this.byte()) { if (seen.has(id) && id !== FILLING) throw damaged(); seen.add(id); yield id; }
  }
}

const END = 0, HEADER = 1, STREAMS = 4, FILES = 5, PACKED = 6, STEPS = 7, INSIDE = 8, SIZES = 9, SUMS = 10, STRETCHES = 11, STEP_SIZES = 12, COUNTS = 13, EMPTY = 14, NOT_FOLDERS = 15, NAMES = 17, CHANGED = 20, ATTRIBUTES = 21, PACKED_HEADER = 23, FILLING = 25;

/** What's packed, and how. Places count from the end of the first 32 bytes. */
function streamsIn(h: Header): Streams {
  let [from, packed]: [number, number[]] = [0, []];
  const stretches: Stretch[] = [];
  let inside: Inside[][] | null = null;
  for (const id of h.parts()) {
    if (id === PACKED) {
      from = 32 + h.number();
      const n = h.count(MOST.files);
      for (const t of h.parts()) { if (t === SIZES) packed = Array.from({ length: n }, () => h.number()); else if (t === SUMS) h.sums(n); else throw damaged(); }
    } else if (id === STEPS) {
      if (h.byte() !== STRETCHES) throw damaged();
      const n = h.count(MOST.files);
      if (h.byte() !== 0) throw damaged();
      for (let i = 0; i < n; i++) stretches.push(stretchIn(h));
      if (h.byte() !== STEP_SIZES) throw damaged();
      for (const s of stretches) s.sizes = s.coders.map(() => h.number());
      for (const t of h.parts()) { if (t === SUMS) h.sums(n).forEach((sum, i) => { stretches[i]!.sum = sum; }); else throw damaged(); }
    } else if (id === INSIDE) {
      let counts = stretches.map(() => 1);
      let t = h.byte();
      if (t === COUNTS) { counts = stretches.map(() => h.count(MOST.files)); t = h.byte(); }
      if (counts.reduce((a, b) => a + b, 0) > MOST.files) throw damaged();
      // The size of the last one in each isn't written down: it's what the others leave.
      inside = stretches.map((s, i) => {
        let left = s.sizes[lastOf(s)]!;
        return Array.from({ length: counts[i]! }, (_, k) => { const size = k + 1 < counts[i]! && t === SIZES ? h.number() : left; left -= size; if (left < 0) throw damaged(); return { size, sum: counts[i] === 1 ? s.sum : null }; });
      });
      if (t === SIZES) t = h.byte();
      for (const id of h.parts(t)) {
        if (id !== SUMS) throw damaged();
        const open = inside.flat().filter((f) => f.sum === null);
        h.sums(open.length).forEach((sum, i) => { open[i]!.sum = sum; });
      }
    } else throw damaged();
  }
  let k = 0;
  for (const s of stretches) for (let i = 0; i < s.packed.length; i++) { const bytes = packed[k++]; if (bytes === undefined) throw damaged(); s.streams.push({ at: from, bytes }); from += bytes; }
  return { stretches, inside: inside ?? stretches.map((s) => [{ size: s.sizes[lastOf(s)]!, sum: s.sum }]) };
}

function stretchIn(h: Header): Stretch {
  const coders = Array.from({ length: h.count(32) }, (): Coder => {
    const flags = h.byte();
    let id = 0;
    for (const b of h.take(flags & 15)) id = id * 256 + b;
    const [ins, outs] = flags & 0x10 ? [h.count(32), h.count(32)] : [1, 1];
    if (outs !== 1) throw new Unreadable('unknown');
    return { id, ins, props: flags & 0x20 ? h.take(h.count(1 << 20)).slice() : new Uint8Array(0) };
  });
  const ins = coders.reduce((n, c) => n + c.ins, 0);
  const binds = coders.slice(1).map(() => ({ in: h.count(ins), out: h.count(coders.length - 1) }));
  // What a step gives goes to one place. Otherwise it could go around in circles, or be made again thousands of times.
  if ([binds.map((b) => b.in), binds.map((b) => b.out)].some((all) => new Set(all).size < all.length)) throw damaged();
  const open = Array.from({ length: ins }, (_, i) => i).filter((i) => !binds.some((b) => b.in === i));
  return { coders, binds, packed: open.length === 1 ? open : open.map(() => h.count(ins)), sizes: [], streams: [], sum: null };
}
/** The step whose output no other one takes: the files themselves. */
const lastOf = ({ coders, binds }: Stretch): number => { const last = coders.findIndex((_, i) => !binds.some((b) => b.out === i)); if (last < 0) throw damaged(); return last; };

function filesIn(h: Header, { inside }: Streams): SevenFile[] {
  const n = h.count(MOST.files);
  let [names, empty, isFile, changed, isLink]: [string[], boolean[], boolean[], number[], boolean[]] = [[], [], [], [], []];
  for (const id of h.parts()) {
    // It says how long it is, and has to do with that.
    const size = h.number();
    const own = new Header(h.take(size));
    /** Something for each file, or only for some. */
    const each = <T>(get: () => T, none: T): T[] => { const known = own.known(n); if (own.byte() !== 0) throw damaged(); return known.map((is) => (is ? get() : none)); };
    if (id === EMPTY) empty = own.bits(n);
    else if (id === NOT_FOLDERS) isFile = own.bits(empty.filter(Boolean).length);
    else if (id === NAMES) { if (own.byte() !== 0) throw damaged(); names = new TextDecoder('utf-16le').decode(own.take(size - 1)).split('\0', n); }
    // In tenths of a microsecond since 1601.
    else if (id === CHANGED) changed = each(() => Math.max(0, Math.round((own.u32() + own.u32() * 2 ** 32) / 1e4 - 11_644_473_600_000)), 0);
    // From Linux and Mac, the upper half has what those say about a file.
    else if (id === ATTRIBUTES) isLink = each(() => { const a = own.u32(); return (a & 0x8000) !== 0 && a >>> 28 === 10; }, false);
  }
  if (names.length !== n) throw damaged();
  let [stretch, k, from, hollow] = [0, 0, 0, 0];
  const files = new Map<string, SevenFile>();
  const add = (file: SevenFile) => { if (!files.has(file.path)) files.set(file.path, file); };
  for (const [i, name] of names.entries()) {
    const path = safePath(name);
    if (empty[i]) { if (isFile[hollow++] && path) add({ path, size: 0, changed: changed[i] ?? 0, stretch: -1, from: 0, sum: null }); continue; }
    while (stretch < inside.length && k >= inside[stretch]!.length) { stretch++; k = 0; from = 0; }
    const inner = inside[stretch]?.[k++];
    if (!inner) throw damaged();
    if (path && !isLink[i]) add({ path, ...inner, changed: changed[i] ?? 0, stretch, from });
    from += inner.size;
  }
  return [...files.values()];
}

/** Null when it isn't one. */
export async function openSevenZip(source: Source): Promise<Archive | null> {
  const head = await source.read(0, 32);
  if (head.length < 32 || SEVEN_ZIP.some((b, i) => head[i] !== b)) return null;
  const v = viewOf(head);
  const [from, bytes] = [Number(v.getBigUint64(12, true)), Number(v.getBigUint64(20, true))];
  if (bytes > MOST.list || crc32(head.subarray(12)) !== v.getUint32(8, true)) throw damaged();
  let [streams, files]: [Streams, SevenFile[]] = [{ stretches: [], inside: [] }, []];
  if (bytes > 0) {
    const list = await exactly(source, 32 + from, bytes);
    if (crc32(list) !== v.getUint32(28, true)) throw damaged();
    let h = new Header(list);
    let id = h.byte();
    // Most have their list packed as well.
    for (let deep = 0; id === PACKED_HEADER && deep < 4; deep++) {
      const { stretches: [only] } = streamsIn(h);
      if (!only || only.sizes[lastOf(only)]! > MOST.list) throw damaged();
      const inner = await unpack(source, only, only.sizes[lastOf(only)]!);
      if (only.sum !== null && crc32(inner) !== only.sum) throw damaged();
      h = new Header(inner);
      id = h.byte();
    }
    if (id !== HEADER) throw damaged();
    for (id of h.parts()) { if (id === STREAMS) streams = streamsIn(h); else if (id === FILES) files = filesIn(h, streams); else throw damaged(); }
  }
  const { stretches, inside } = streams;
  let last: { stretch: number; bytes: Uint8Array } | null = null;
  return {
    files, isSolid: inside.some((all) => all.length > 1),
    async read(file, onShare) {
      const { stretch, from: at, size, sum } = file as SevenFile;
      if (stretch < 0) return new Uint8Array(0);
      if (last?.stretch !== stretch || last.bytes.length < at + size) {
        last = null;
        const s = stretches[stretch]!;
        const all = s.sizes[lastOf(s)]!;
        last = { stretch, bytes: await unpack(source, s, all <= AT_ONCE ? all : at + size, onShare) };
      }
      const got = last.bytes.subarray(at, at + size);
      if (got.length !== size || (sum !== null && crc32(got) !== sum)) throw damaged();
      return got;
    },
    async place(file) {
      const { stretch, from: at, size } = file as SevenFile;
      const s = stretches[stretch];
      return s && s.coders.length === 1 && s.coders[0]!.id === 0 && at + size <= s.streams[0]!.bytes ? { source, at: s.streams[0]!.at + at, bytes: size } : null;
    },
  };
}

/** The first `need` bytes of a stretch, through all of its steps. */
async function unpack(source: Source, s: Stretch, need: number, onShare?: (share: number) => void): Promise<Uint8Array> {
  const most = mostIn(s.streams.reduce((n, { bytes }) => n + bytes, 0));
  /** How much all steps gave together. Mostly there are two: one that unpacks, and one that puts the calls in programs back. */
  let given = 0;
  const firstIn = s.coders.map((_, i) => s.coders.slice(0, i).reduce((n, c) => n + c.ins, 0));
  const input = async (i: number, need: number, onShare?: (share: number) => void): Promise<Uint8Array> => {
    const bind = s.binds.find((b) => b.in === i);
    if (bind) return output(bind.out, need, onShare);
    const stream = s.streams[s.packed.indexOf(i)];
    if (!stream) throw damaged();
    return exactly(source, stream.at, stream.bytes);
  };
  const output = async (step: number, need: number, onShare?: (share: number) => void): Promise<Uint8Array> => {
    const { id, props } = s.coders[step]!;
    const [all, first] = [s.sizes[step]!, firstIn[step]!];
    const size = Math.min(need, all);
    if (size > most || (given += size) > most * 3) throw new Unreadable('too-big');
    /** What's packed. One byte of it can hold so many zeros, and never more. */
    const packed = async (tightest: number) => { const got = await input(first, Infinity); if (size > got.length * tightest) throw damaged(); return got; };
    /** For what's changed in its place: a little more than is needed, since places near the end are left as they are. The bytes of the source itself stay as they were. */
    const more = async () => { const got = await input(first, Math.min(all, (size + 32) & ~15), onShare); return s.binds.some((b) => b.in === first) ? got : got.slice(); };
    switch (id) {
      case 0x00: return (await input(first, size)).subarray(0, size);
      case 0x21: return unpackLzma2(await packed(7_200), size, onShare);
      case 0x030101: return unpackLzma(await packed(7_200), props, size, onShare);
      case 0x040108: return inflated(await packed(1_032), size);
      case 0x040202: return unpackBzip2(await packed(1_500_000), size);
      case 0x04: case 0x03030103: return unmixX86(await more()).subarray(0, size);
      case 0x0a: return unmixArm64(await more()).subarray(0, size);
      case 0x0303011b: {
        const main = await input(first, size, onShare);
        return unmixBcj2(main, await input(first + 1, Infinity), await input(first + 2, Infinity), await input(first + 3, Infinity), size);
      }
      default: throw new Unreadable(id === 0x06f10701 ? 'locked' : 'unknown');
    }
  };
  // There isn't as much memory as it would take.
  try { return await output(lastOf(s), need, onShare); } catch (e) { throw e instanceof RangeError ? new Unreadable('too-big') : e; }
}
