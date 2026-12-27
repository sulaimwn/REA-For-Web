// Deflate, unpacked right away. Browsers have that too (see `inflated`), but it takes them a while to get going: nearly
// twice as long as this for 128 KB, and seven times as long for 8 KB. Some formats have thousands of such pieces. Written
// after RFC 1950 and 1951.
import { damaged, viewOf } from './archive.js';
import { repeat } from './lz.js';

/** Codes of up to this many bits are found in one look, and longer ones in two. */
const LOOK = 10;
const MASK = (1 << LOOK) - 1;
// What a code means is one number. Its lowest 4 bits say how long the code is, the 4 from bit 8 on how many more bits come
// after it, and the upper half is a byte, a length, a distance, or where to look on. Those for bytes are below zero.
const BYTE = 1 << 31, END = 0x8000, LONGER = 0x4000, WRONG = 0x2000;

const LETTERS = new Int32Array(288).fill(WRONG);
for (let i = 0; i < 256; i++) LETTERS[i] = BYTE | (i << 16);
LETTERS[256] = END;
for (let i = 0, from = 3; i < 28; i++) { const more = i < 8 ? 0 : (i >> 2) - 1; LETTERS[257 + i] = (from << 16) | (more << 8); from += 1 << more; }
LETTERS[285] = 258 << 16;
const DISTANCES = new Int32Array(32).fill(WRONG);
for (let i = 0, from = 1; i < 30; i++) { const more = i < 4 ? 0 : (i >> 1) - 1; DISTANCES[i] = (from << 16) | (more << 8); from += 1 << more; }
const NUMBERS = Int32Array.from({ length: 19 }, (_, i) => i << 16);
/** The order in which a block says how long the codes for its lengths are. */
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
/** How long the codes are in a block that doesn't say. */
const FIXED = Uint8Array.from({ length: 320 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : i < 288 ? 8 : 5));

// The same tables serve every block. Behind the first look there's room for the second one: 32 places for each start that
// longer codes have in common, which is never less than two of them.
const letters = new Int32Array(1024 + 144 * 32);
const distances = new Int32Array(1024 + 16 * 32);
const lengths = new Uint8Array(320);
const counts = new Uint16Array(16);
const starts = new Uint16Array(16);
const sorted = new Uint16Array(288);

// The loop that unpacks looks out for the ends only once in each round. So there are zeros behind the input, and room behind
// what comes out, for more than one round can take: 17 bytes, and 262.
const ZEROS = 20;
const ROOM = 264;

/** Reads bits, the lowest first. */
class Bits {
  readonly bytes: Uint8Array;
  /** Where the input ends. */
  readonly last: number;
  held = 0;
  count = 0;
  constructor(input: Uint8Array, public next: number) {
    this.last = input.length;
    this.bytes = new Uint8Array(input.length + ZEROS);
    this.bytes.set(input);
  }
  peek(n: number): number {
    for (; this.count < n; this.count += 8) this.held |= this.bytes[this.next++]! << this.count;
    return this.held & ((1 << n) - 1);
  }
  get(n: number): number {
    const value = this.peek(n);
    this.held >>>= n;
    this.count -= n;
    this.check();
    return value;
  }
  /** Bits from behind the end are made up. */
  check(): void { if (this.next - (this.count >> 3) > this.last) throw damaged(); }
  /** Goes on with the next whole byte. */
  align(): void { this.next -= this.count >> 3; this.held = 0; this.count = 0; }
}

/** Fills a table with what the codes mean, by how long each code is. Gives the mask for the second look. */
function fill(table: Int32Array, lengths: Uint8Array, meanings: Int32Array): number {
  counts.fill(0);
  for (let i = 0; i < lengths.length; i++) counts[lengths[i]!]!++;
  let [longest, left] = [0, 1];
  for (let n = 1, at = 0; n <= 15; n++) {
    left = left * 2 - counts[n]!;
    if (left < 0) throw damaged();
    if (counts[n]) longest = n;
    starts[n] = at;
    at += counts[n]!;
  }
  // Bits that mean nothing are only right when there's a single code, or none.
  if (left > 0 && longest > 1) throw damaged();
  if (left > 0) table.fill(WRONG, 0, 1 << LOOK);
  for (let i = 0; i < lengths.length; i++) if (lengths[i]) sorted[starts[lengths[i]!]!++] = i;
  const second = longest > LOOK ? 1 << (longest - LOOK) : 1;
  // The first bit of a code is the lowest one here, so codes are counted up from the other end.
  let [code, start, at, room] = [0, -1, 0, 1 << LOOK];
  for (let n = 1, k = 0; n <= longest; n++) {
    for (let c = counts[n]!; c > 0; c--) {
      const meaning = meanings[sorted[k++]!]! | n;
      if (n <= LOOK) for (let i = code; i <= MASK; i += 1 << n) table[i] = meaning;
      else {
        if ((code & MASK) !== start) { start = code & MASK; at = room; room += second; table[start] = LONGER | (at << 16); }
        for (let i = code >> LOOK; i < second; i += 1 << (n - LOOK)) table[at + i] = meaning;
      }
      let bit = 1 << (n - 1);
      while (code & bit) { code ^= bit; bit >>= 1; }
      code |= bit;
    }
  }
  return second - 1;
}

/** The tables still have the codes of a block that doesn't say any. */
let areFixed = false;
/** Fills both tables with the codes of a block. Gives the masks for their second look. */
function codesIn(bits: Bits, isFixed: boolean): [number, number] {
  if (isFixed) {
    // Such a block can be over after 10 bits, and filling the tables takes a hundred times as long as that.
    if (!areFixed) { fill(letters, FIXED.subarray(0, 288), LETTERS); fill(distances, FIXED.subarray(288), DISTANCES); }
    areFixed = true;
    return [0, 0];
  }
  areFixed = false;
  const [first, second, some] = [bits.get(5) + 257, bits.get(5) + 1, bits.get(4) + 4];
  if (first > 286 || second > 30) throw damaged();
  lengths.fill(0);
  for (let i = 0; i < some; i++) lengths[ORDER[i]!] = bits.get(3);
  fill(distances, lengths.subarray(0, 19), NUMBERS);
  for (let i = 0; i < first + second;) {
    const meaning = distances[bits.peek(7)]!;
    if (meaning & WRONG) throw damaged();
    bits.get(meaning & 15);
    const n = meaning >> 16;
    if (n < 16) { lengths[i++] = n; continue; }
    // The last one again, or zeros.
    if (n === 16 && i === 0) throw damaged();
    const times = n === 16 ? 3 + bits.get(2) : n === 17 ? 3 + bits.get(3) : 11 + bits.get(7);
    if (i + times > first + second) throw damaged();
    lengths.fill(n === 16 ? lengths[i - 1]! : 0, i, i += times);
  }
  if (lengths[256] === 0) throw damaged();
  return [fill(letters, lengths.subarray(0, first), LETTERS), fill(distances, lengths.subarray(first, first + second), DISTANCES)];
}

/**
 * Unpacks a block up to its end, or until there's more than `size`. Gives how much there is then.
 * All of it is one function, and bits are read in place: calls would make it several times slower.
 */
function unpackBlock(bits: Bits, out: Uint8Array, size: number, at: number, [longLetters, longDistances]: [number, number]): number {
  const [packed, unpacked, last] = [viewOf(bits.bytes), viewOf(out), bits.last];
  let { next, held, count } = bits;
  while (at <= size) {
    if (next > last + 4) throw damaged();
    // From here on there are 24 bits or more.
    held |= packed.getInt32(next, true) << count; next += (31 - count) >> 3; count |= 24;
    let meaning = letters[held & MASK]!;
    if (meaning < 0) {
      held >>>= meaning & 15; count -= meaning & 15;
      out[at++] = meaning >> 16;
      // Bytes rarely come alone, and there are enough bits for two.
      meaning = letters[held & MASK]!;
      if (meaning < 0) { held >>>= meaning & 15; count -= meaning & 15; out[at++] = meaning >> 16; continue; }
      held |= packed.getInt32(next, true) << count; next += (31 - count) >> 3; count |= 24;
    }
    if (meaning & (LONGER | END | WRONG)) {
      if (meaning & LONGER) meaning = letters[(meaning >> 16) + ((held >>> LOOK) & longLetters)]!;
      if (meaning & WRONG) throw damaged();
      if (meaning < 0) { held >>>= meaning & 15; count -= meaning & 15; out[at++] = meaning >> 16; continue; }
      if (meaning & END) { held >>>= meaning & 15; count -= meaning & 15; break; }
    }

    // Something that was there before: how long it is, and how far back.
    held >>>= meaning & 15; count -= meaning & 15;
    let more = (meaning >> 8) & 15;
    const length = (meaning >> 16) + (held & ((1 << more) - 1));
    held >>>= more; count -= more;
    held |= packed.getInt32(next, true) << count; next += (31 - count) >> 3; count |= 24;
    meaning = distances[held & MASK]!;
    if (meaning & LONGER) meaning = distances[(meaning >> 16) + ((held >>> LOOK) & longDistances)]!;
    if (meaning & WRONG) throw damaged();
    held >>>= meaning & 15; count -= meaning & 15;
    more = (meaning >> 8) & 15;
    if (count < more) { held |= packed.getInt32(next, true) << count; next += (31 - count) >> 3; count |= 24; }
    const back = (meaning >> 16) + (held & ((1 << more) - 1));
    held >>>= more; count -= more;
    if (back > at) throw damaged();
    repeat(out, unpacked, at, at + length, back);
    at += length;
  }
  bits.next = next; bits.held = held; bits.count = count;
  bits.check();
  return at;
}

/** The checksum that's behind zlib's data. */
function adler32(bytes: Uint8Array): number {
  let a = 1, b = 0;
  for (let i = 0; i < bytes.length;) {
    // With more bytes than that at once, the sums could get too big.
    const end = Math.min(bytes.length, i + 3800);
    for (; i < end; i++) { a = (a + bytes[i]!) | 0; b = (b + a) | 0; }
    // Without the zeros, Chrome takes these for fractions from here on, which is eight times slower.
    a = (a % 65521) | 0; b = (b % 65521) | 0;
  }
  return ((b << 16) | a) >>> 0;
}

/** The first `size` bytes of it, or all when it's over before. `zlib`: with two bytes in front, and a checksum behind. Then all of it has to fit: what's damaged can go on and on, and nobody would notice. */
export function inflateSync(input: Uint8Array, size: number, zlib = false): Uint8Array {
  if (zlib && (input.length < 2 || (input[0]! & 15) !== 8 || ((input[0]! << 8) | input[1]!) % 31 !== 0 || input[1]! & 32)) throw damaged();
  const bits = new Bits(input, zlib ? 2 : 0);
  const out = new Uint8Array(size + ROOM);
  let at = 0;
  for (let isLast = false; !isLast && at <= size;) {
    isLast = bits.get(1) === 1;
    const kind = bits.get(2);
    if (kind === 3) throw damaged();
    if (kind > 0) { at = unpackBlock(bits, out, size, at, codesIn(bits, kind === 1)); continue; }
    // Bytes as they are.
    bits.align();
    const n = bits.get(16);
    if (bits.get(16) !== (n ^ 0xffff) || bits.next + n > input.length) throw damaged();
    out.set(input.subarray(bits.next, bits.next + Math.min(n, size - at)), at);
    at += n;
    bits.next += n;
  }
  const got = out.subarray(0, Math.min(at, size));
  bits.align();
  if (zlib && (at > size || bits.next + 4 > input.length || viewOf(input).getUint32(bits.next) !== adler32(got))) throw damaged();
  return got;
}
