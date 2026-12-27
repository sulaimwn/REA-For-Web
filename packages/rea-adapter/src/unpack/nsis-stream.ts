// What NSIS packs, in any of its three ways. Nothing says how much comes out, so there's more room made on the way. The
// web's own DecompressionStream can't be used for its deflate, since old versions of NSIS have a kind of their own.
import { damaged, mostIn, Unreadable } from './archive.js';
import { unpackBzip2 } from './bzip2.js';
import { unmixX86 } from './filters.js';
import { Lzma } from './lzma.js';

type OnShare = (share: number) => void;
/** How much is unpacked before somebody is told how far it is. */
const PIECE = 8 * 1024 * 1024;

/** How LZMA begins here: settings that are always the same, how far back it looks, which is whole 64 KB, and a zero. */
export const isLzma = (b: Uint8Array, at = 0): boolean => b[at] === 0x5d && b[at + 1] === 0 && b[at + 2] === 0 && b[at + 5] === 0;

/** All that comes out. Which way it's packed, its first bytes say. */
export function unpackNsis(input: Uint8Array, onShare?: OnShare): Uint8Array {
  try {
    if (isLzma(input)) return unpackLzma(input, onShare);
    // Some builds of NSIS say in front of it whether the calls in programs were rewritten first.
    if (input[0]! <= 1 && isLzma(input, 1)) { const out = unpackLzma(input.subarray(1), onShare); return input[0] ? unmixX86(out) : out; }
    if (input[0] === 0x31) return unpackBzip2(input, null, true, mostIn(input.length));
    return unpackDeflate(input, onShare);
  } catch (e) {
    // There isn't as much memory as it would take.
    throw e instanceof RangeError ? new Unreadable('too-big') : e;
  }
}

/** How much room to make when it's all used up: by how much came out of what's read so far. */
function roomFor(at: number, read: number, all: number): number {
  if (at >= mostIn(all)) throw new Unreadable('too-big');
  return Math.min(mostIn(all), Math.ceil(Math.max(at * 1.5, (at / read) * all * 1.1)) + 65_536);
}
const roomAtFirst = (packed: number): number => Math.min(mostIn(packed), packed + 65_536);

function unpackLzma(input: Uint8Array, onShare?: OnShare): Uint8Array {
  const to = new Lzma(new Uint8Array(roomAtFirst(input.length)));
  to.setUp(input[0]!);
  to.begin(input, 5);
  while (!to.isOver) {
    if (to.at === to.out.length) to.grow(roomFor(to.at, to.read, input.length));
    to.run(Math.min(to.out.length, to.at + PIECE));
    onShare?.(Math.min(1, to.read / input.length));
  }
  return to.out.subarray(0, to.at);
}

// How long a repetition is, and how far back: where each code begins, and how many bits say how much more it is.
const [LENGTH, LENGTH_BITS, BACK, BACK_BITS] = [new Uint16Array(32), new Uint8Array(32), new Uint16Array(288), new Uint8Array(288)];
for (let i = 0, first = 3; i < 28; i++) { LENGTH_BITS[i] = i < 8 ? 0 : (i >> 2) - 1; LENGTH[i] = first; first += 1 << LENGTH_BITS[i]!; }
LENGTH[28] = 258;
for (let i = 0, first = 1; i < 30; i++) { BACK_BITS[i] = i < 4 ? 0 : (i >> 1) - 1; BACK[i] = first; first += 1 << BACK_BITS[i]!; }
/** The order in which the lengths of the codes for lengths come. */
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
/** The codes for when none are made for what's in there. */
const USUAL = Uint8Array.from({ length: 288 }, (_, s) => (s < 144 ? 8 : s < 256 ? 9 : s < 280 ? 7 : 8));
/** Stands for bits that are no code: a length and a distance of 0. */
const NOTHING = (287 << 4) | 1;

// What the next bits stand for: a symbol, and in the lowest four bits how long its code is. Used again for each block.
const symbols = new Uint16Array(1 << 15);
const distances = new Uint16Array(1 << 15);

/** Fills a table by how long the code of each symbol is. Gives as many bits as the longest code has, all of them set. */
function fill(table: Uint16Array, lengths: Uint8Array): number {
  const next = new Uint16Array(17);
  let [longest, code] = [0, 0];
  for (const n of lengths) if (n) { next[n + 1]!++; if (n > longest) longest = n; }
  for (let n = 1; n <= longest; n++) { code = (code + next[n]!) << 1; next[n] = code; }
  if (code + next[longest + 1]! > 1 << longest) throw damaged();
  const size = 1 << longest;
  table.fill(NOTHING, 0, size);
  for (let s = 0; s < lengths.length; s++) {
    const n = lengths[s]!;
    if (n === 0) continue;
    // The first bit of a code is the lowest of those that come next.
    let place = 0;
    for (let k = 0, bits = next[n]!++; k < n; k++, bits >>= 1) place = (place << 1) | (bits & 1);
    for (; place < size; place += 1 << n) table[place] = (s << 4) | n;
  }
  return size - 1;
}

/** Reads bits, the lowest first. */
class Bits {
  next = 0;
  held = 0;
  count = 0;
  /** The block is over. */
  isOver = false;
  constructor(readonly input: Uint8Array) {}
  get(n: number): number {
    while (this.count < n) { if (this.next >= this.input.length) throw damaged(); this.held |= this.input[this.next++]! << this.count; this.count += 8; }
    const value = this.held & ((1 << n) - 1);
    this.held >>>= n;
    this.count -= n;
    return value;
  }
  symbol(table: Uint16Array, mask: number): number {
    while (this.count < 15 && this.next < this.input.length) { this.held |= this.input[this.next++]! << this.count; this.count += 8; }
    const entry = table[this.held & mask]!;
    this.get(entry & 15);
    return entry >> 4;
  }
  /** What isn't packed: from the next whole byte on, first how long it is. Then comes the same with all bits turned around, but not in old versions of NSIS. */
  plain(): Uint8Array {
    const { input } = this;
    this.next -= this.count >> 3;
    this.held = this.count = 0;
    const size = this.get(16);
    if ((input[this.next]! | (input[this.next + 1]! << 8)) === (size ^ 0xffff)) this.next += 2;
    if (this.next + size > input.length) throw damaged();
    this.next += size;
    return input.subarray(this.next - size, this.next);
  }
}

/** Fills both tables with the codes of a block. */
function codesIn(bits: Bits, kind: number): [number, number] {
  if (kind === 3) throw damaged();
  if (kind === 1) return [fill(symbols, USUAL), fill(distances, new Uint8Array(30).fill(5))];
  const [count, more, some] = [257 + bits.get(5), 1 + bits.get(5), 4 + bits.get(4)];
  const first = new Uint8Array(19);
  for (let i = 0; i < some; i++) first[ORDER[i]!] = bits.get(3);
  const mask = fill(symbols, first);
  const lengths = new Uint8Array(count + more);
  for (let i = 0; i < lengths.length;) {
    const s = bits.symbol(symbols, mask);
    if (s < 16) { lengths[i++] = s; continue; }
    // The one before comes again, or a row of zeros.
    const times = s === 16 ? 3 + bits.get(2) : s === 17 ? 3 + bits.get(3) : 11 + bits.get(7);
    if (s > 18 || i + times > lengths.length || (s === 16 && i === 0)) throw damaged();
    lengths.fill(s === 16 ? lengths[i - 1]! : 0, i, i += times);
  }
  return [fill(symbols, lengths.subarray(0, count)), fill(distances, lengths.subarray(count))];
}

/** Unpacks up to the end of the block, or until `out` is nearly full. As in LZMA, all of it is one function. */
function run(bits: Bits, out: Uint8Array, at: number, mask: number, distanceMask: number): number {
  const { input } = bits;
  const [last, end] = [input.length, out.length - 258];
  let { next, held, count } = bits;
  while (at <= end) {
    if (next > last + 4) throw damaged();
    if (count < 16) { held |= (input[next]! | (input[next + 1]! << 8)) << count; next += 2; count += 16; }
    let entry = symbols[held & mask]!;
    held >>>= entry & 15; count -= entry & 15;
    entry >>= 4;
    if (entry < 256) { out[at++] = entry; continue; }
    if (entry === 256) { bits.isOver = true; break; }

    // Something that was there before.
    if (count < 16) { held |= (input[next]! | (input[next + 1]! << 8)) << count; next += 2; count += 16; }
    let more = LENGTH_BITS[entry - 257]!;
    const length = LENGTH[entry - 257]! + (held & ((1 << more) - 1));
    held >>>= more; count -= more;
    if (count < 16) { held |= (input[next]! | (input[next + 1]! << 8)) << count; next += 2; count += 16; }
    entry = distances[held & distanceMask]!;
    held >>>= entry & 15; count -= entry & 15;
    entry >>= 4;
    if (count < 16) { held |= (input[next]! | (input[next + 1]! << 8)) << count; next += 2; count += 16; }
    more = BACK_BITS[entry]!;
    const back = BACK[entry]! + (held & ((1 << more) - 1));
    held >>>= more; count -= more;

    if (length === 0 || back === 0 || back > at) throw damaged();
    const to = at + length;
    if (length > 32 && back >= length) { out.copyWithin(at, at - back, to - back); at = to; } else do { out[at] = out[at - back]!; } while (++at < to);
  }
  if (next - (count >> 3) > last) throw damaged();
  bits.next = next; bits.held = held; bits.count = count;
  return at;
}

function unpackDeflate(input: Uint8Array, onShare?: OnShare): Uint8Array {
  const bits = new Bits(input);
  let out = new Uint8Array(roomAtFirst(input.length));
  let [at, told] = [0, 0];
  const grow = (atLeast: number) => { const more = new Uint8Array(Math.max(atLeast, roomFor(at, bits.next, input.length))); more.set(out.subarray(0, at)); out = more; };
  for (let isLast = 0; !isLast;) {
    isLast = bits.get(1);
    const kind = bits.get(2);
    if (kind === 0) {
      const plain = bits.plain();
      if (at + plain.length > out.length) grow(at + plain.length);
      out.set(plain, at);
      at += plain.length;
    } else {
      const masks = codesIn(bits, kind);
      for (bits.isOver = false; !bits.isOver;) { if (at + 258 > out.length) grow(at + 258); at = run(bits, out, at, ...masks); }
    }
    if (at - told > PIECE) { told = at; onShare?.(Math.min(1, bits.next / input.length)); }
  }
  return out.subarray(0, at);
}
