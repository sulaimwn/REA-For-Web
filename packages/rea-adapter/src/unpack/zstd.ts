// Zstandard, the way newer tars, Linux packages and disk images are packed. Written after the format's public description
// (RFC 8878). A block has fresh bytes and a list of steps: each step takes some of the fresh ones, then some that were there
// before. All of it goes straight to where it belongs, and that's also the window, however long it has to be.
import { damaged, MOST, Unreadable, viewOf } from './archive.js';

export const ZSTD = [0x28, 0xb5, 0x2f, 0xfd] as const;
/** The most that one block holds. */
const BLOCK = 128 * 1024;
/** Copies are made four bytes at a time. What's too much is written over by the next one, and after the last one there's room for it. */
const SPARE = 4;
/** How much is unpacked before somebody is told how far it is. */
const PIECE = 8 * 1024 * 1024;

/** One of the numbers in a step. A symbol says about how much it is, and a few bits after that what's to be added. */
interface Kind {
  /** Where its states are among all of them, and how many bits they may have at most. */
  at: number;
  most: number;
  /** The smallest number that each symbol stands for, and how many bits it needs after it. */
  values: Int32Array;
  extras: Uint8Array;
  /** How often each symbol comes up where a block doesn't say so, and how many bits the states have then. */
  usual: Int16Array;
  bits: number;
}
/** The numbers of a symbol begin where those of the one before it end. */
function kindOf(at: number, most: number, first: number, extras: number[], bits = 0, usual: number[] = []): Kind {
  const values = new Int32Array(extras.length);
  for (const [s, n] of extras.entries()) { values[s] = first; first += 2 ** n; }
  return { at, most, values, extras: Uint8Array.from(extras), usual: Int16Array.from(usual), bits };
}
const times = (n: number, x: number): number[] => Array<number>(n).fill(x);
/** How many fresh bytes. */
const FRESH = kindOf(0, 9, 0, [...times(16, 0), 1, 1, 1, 1, 2, 2, 3, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], 6, [4, 3, ...times(11, 2), ...times(3, 1), ...times(9, 2), 3, 2, ...times(5, 1), ...times(4, -1)]);
/** How many from before. */
const AGAIN = kindOf(512, 9, 3, [...times(32, 0), 1, 1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], 6, [1, 4, 3, ...times(6, 2), ...times(37, 1), ...times(7, -1)]);
/** How far back those are. Whatever is below 1 stands for one of the last three distances. */
const BACK = kindOf(1024, 8, -2, Array.from({ length: 31 }, (_, s) => s), 5, [...times(6, 1), 2, 2, 2, ...times(15, 1), ...times(5, -1)]);
/** No part of a step: how long the codes of the fresh bytes are is packed in the same way. */
const WEIGHTS = kindOf(1280, 6, 0, times(12, 0));
/** Where the values of all states begin. */
const VALUES = 1344;

// What a block needs. Nothing in here is of use after a call.
/** Of each state: where the next one is, how many bits are to be added to that, and how many to its value. */
const states = new Int32Array(VALUES * 2);
/** By the next few bits: which byte they stand for, and how many of them do. */
const codes = new Uint16Array(1 << 11);
const fresh = new Uint8Array(BLOCK + SPARE);
const freshView = viewOf(fresh);

/** The `n` bits that come `skip` bits after a place. */
const bitsAfter = (input: Uint8Array, at: number, skip: number, n: number): number => {
  const p = at + (skip >> 3);
  return ((input[p]! | (input[p + 1]! << 8) | (input[p + 2]! << 16) | (input[p + 3]! << 24)) >>> (skip & 7)) & ((1 << n) - 1);
};
/** The last `n` of the first `left` bits. That's how most streams are read: from their end. `base` is four bytes before the first one. */
const bitsBefore = (view: DataView, base: number, left: number, n: number): number => ((view.getInt32(base + ((left + 7) >> 3), true) << ((0 - left) & 7)) >>> 1) >>> (31 - n);
/** How many bits such a stream has. The highest one that's set only marks its end. */
function bitsIn(input: Uint8Array, from: number, end: number): number {
  if (end <= from || end > input.length || input[end - 1] === 0) throw damaged();
  return (end - from) * 8 + 23 - Math.clz32(input[end - 1]!);
}

/** Lays out the states of a kind, by how often each symbol comes up. */
function layOut(kind: Kind, counts: Int16Array, bits: number): void {
  const size = 1 << bits;
  const symbols = new Uint8Array(size);
  const next = new Uint16Array(counts.length);
  // Those that come up less than once have the last places. The others are spread over the rest.
  let high = size - 1;
  for (let s = 0; s < counts.length; s++) { next[s] = Math.abs(counts[s]!); if (counts[s] === -1) symbols[high--] = s; }
  const step = (size >> 1) + (size >> 3) + 3;
  for (let s = 0, p = 0; s < counts.length; s++) for (let i = 0; i < counts[s]!; i++) { symbols[p] = s; do p = (p + step) & (size - 1); while (p > high); }
  for (let i = 0; i < size; i++) {
    const s = symbols[i]!;
    const n = next[s]!++;
    const more = bits - 31 + Math.clz32(n);
    states[kind.at + i] = (kind.at + (n << more) - size) | (more << 16) | (kind.extras[s]! << 24);
    states[VALUES + kind.at + i] = kind.values[s]!;
  }
}
/** Reads how often each symbol of a kind comes up, and lays out its states. Gives how many bits they have, and where that ends. */
function statesIn(input: Uint8Array, at: number, end: number, kind: Kind): [number, number] {
  const bits = bitsAfter(input, at, 0, 4) + 5;
  if (bits > kind.most) throw damaged();
  const counts = new Int16Array(kind.extras.length);
  let read = 4;
  for (let s = 0, left = 1 << bits; left > 0;) {
    if (s >= counts.length) throw damaged();
    // A number from 0 to one more than what's left. The low ones do with a bit less.
    const length = 32 - Math.clz32(left + 1);
    const low = (1 << length) - left - 2;
    let n = bitsAfter(input, at, read, length - 1);
    read += length - 1;
    if (n >= low) { if (bitsAfter(input, at, read++, 1)) n += (1 << (length - 1)) - low; }
    counts[s++] = n - 1;
    left -= Math.abs(n - 1);
    // After one that never comes up, it says how many more don't.
    for (let more = n === 1 ? 3 : 0; more === 3; s += more) { more = bitsAfter(input, at, read, 2); read += 2; }
  }
  at += (read + 7) >> 3;
  if (at > end) throw damaged();
  layOut(kind, counts, bits);
  return [bits, at];
}

/** Reads the codes of the fresh bytes. Gives how long the longest one is, and where that ends. */
function codesIn(input: Uint8Array, view: DataView, at: number, end: number): [number, number] {
  // The more weight a byte has, the shorter its code.
  const weights = new Uint8Array(256);
  const head = input[at++]!;
  let n = 0;
  if (head >= 128) {
    for (; n < head - 127; n++) weights[n] = bitsAfter(input, at + (n >> 1), n & 1 ? 0 : 4, 4);
    at += (n + 1) >> 1;
  } else {
    const [bits, from] = statesIn(input, at, at + head, WEIGHTS);
    at += head;
    let left = bitsIn(input, from, at);
    // Two of them take turns, until one needs more bits than there are.
    let a = WEIGHTS.at + bitsBefore(view, from - 4, left, bits);
    let b = WEIGHTS.at + bitsBefore(view, from - 4, left - bits, bits);
    for (left -= bits * 2; left >= 0; [a, b] = [b, a]) {
      if (n > 253) throw damaged();
      weights[n++] = states[VALUES + a]!;
      const more = states[a]! >>> 16;
      a = (states[a]! & 0xffff) + bitsBefore(view, from - 4, left, more);
      left -= more;
    }
    weights[n++] = states[VALUES + a]!;
  }
  if (at > end) throw damaged();
  let sum = 0;
  for (let s = 0; s < n; s++) sum += (1 << weights[s]!) >> 1;
  // The last one isn't written down: together they make a power of two.
  const longest = 32 - Math.clz32(sum);
  const rest = (1 << longest) - sum;
  if (sum === 0 || longest > 11 || (rest & (rest - 1)) !== 0) throw damaged();
  weights[n++] = 32 - Math.clz32(rest);
  for (let weight = 1, to = 0; weight <= longest; weight++) for (let s = 0; s < n; s++) if (weights[s] === weight) for (const stop = to + (1 << (weight - 1)); to < stop; to++) codes[to] = s | ((longest + 1 - weight) << 8);
  return [longest, at];
}

/** Reads fresh bytes from a stream of codes. `shift`: 32 without the length of the longest one. */
function decode(view: DataView, base: number, left: number, at: number, to: number, shift: number): void {
  while (at < to) {
    if (left < 0) throw damaged();
    const code = codes[(view.getInt32(base + ((left + 7) >> 3), true) << ((0 - left) & 7)) >>> shift]!;
    fresh[at++] = code;
    left -= code >> 8;
  }
  if (left !== 0) throw damaged();
}
/** The same from two streams at once, two bytes from each at a time. A processor does that faster than one after the other. */
function decodeTwo(input: Uint8Array, view: DataView, first: number, second: number, end: number, at: number, to: number, stop: number, shift: number): void {
  let leftA = bitsIn(input, first, second), leftB = bitsIn(input, second, end);
  const baseA = first - 4, baseB = second - 4, apart = to - at;
  for (const last = at + stop - to - 1; at < last; at += 2) {
    if ((leftA | leftB) < 0) throw damaged();
    let word = view.getInt32(baseA + ((leftA + 7) >> 3), true) << ((0 - leftA) & 7);
    let code = codes[word >>> shift]!;
    fresh[at] = code;
    leftA -= code >> 8;
    code = codes[(word << (code >> 8)) >>> shift]!;
    fresh[at + 1] = code;
    leftA -= code >> 8;
    word = view.getInt32(baseB + ((leftB + 7) >> 3), true) << ((0 - leftB) & 7);
    code = codes[word >>> shift]!;
    fresh[apart + at] = code;
    leftB -= code >> 8;
    code = codes[(word << (code >> 8)) >>> shift]!;
    fresh[apart + at + 1] = code;
    leftB -= code >> 8;
  }
  decode(view, baseA, leftA, at, to, shift);
  decode(view, baseB, leftB, apart + at, stop, shift);
}

// A frame can have a checksum behind it: the lower half of an XXH64, which is made for numbers of 64 bits. Here each has an
// upper and a lower half.
type Long = readonly [number, number];
const [A, B, C, D, E]: [Long, Long, Long, Long, Long] = [[0x9e3779b1, 0x85ebca87], [0xc2b2ae3d, 0x27d4eb4f], [0x165667b1, 0x9e3779f9], [0x85ebca77, 0xc2b2ae63], [0x27d4eb2f, 0x165667c5]];
const plus = ([a, b]: Long, [c, d]: Long): Long => { const low = (b >>> 0) + (d >>> 0); return [(a + c + (low > 0xffffffff ? 1 : 0)) | 0, low | 0]; };
const mixed = ([a, b]: Long, [c, d]: Long): Long => [a ^ c, b ^ d];
const turned = ([a, b]: Long, n: number): Long => [(a << n) | (b >>> (32 - n)), (b << n) | (a >>> (32 - n))];
/** Only 32 bits of a product come out right, so the lower halves go in as quarters. */
const product = ([a, b]: Long, [c, d]: Long): Long => {
  const first = Math.imul(b & 0xffff, d & 0xffff), second = (Math.imul(b >>> 16, d & 0xffff) + (first >>> 16)) | 0, third = (Math.imul(b & 0xffff, d >>> 16) + (second & 0xffff)) | 0;
  return [(Math.imul(b >>> 16, d >>> 16) + (second >>> 16) + (third >>> 16) + Math.imul(a, d) + Math.imul(b, c)) | 0, (third << 16) | (first & 0xffff)];
};
const stirred = (x: Long): Long => product(turned(product(x, B), 31), A);
/** Goes over every fourth number of eight bytes. It's what `plus`, `product` and `turned` do, all in one place: that's how it's fast. */
function lane(view: DataView, at: number, end: number, [h, l]: Long): Long {
  const [bh, bl, ah, al] = [B[0] | 0, B[1] | 0, A[0] | 0, A[1] | 0];
  const b0 = bl & 0xffff, b1 = bl >>> 16, a0 = al & 0xffff, a1 = al >>> 16;
  for (; at < end; at += 32) {
    const low = view.getInt32(at, true), high = view.getInt32(at + 4, true);
    let x = low & 0xffff, y = low >>> 16;
    let first = Math.imul(x, b0), second = (Math.imul(y, b0) + (first >>> 16)) | 0, third = (Math.imul(x, b1) + (second & 0xffff)) | 0;
    const more = (third << 16) | (first & 0xffff);
    h = (h + Math.imul(y, b1) + (second >>> 16) + (third >>> 16) + Math.imul(high, bl) + Math.imul(low, bh)) | 0;
    l = (l + more) | 0;
    if ((l >>> 0) < (more >>> 0)) h = (h + 1) | 0;
    const th = (h << 31) | (l >>> 1), tl = (l << 31) | (h >>> 1);
    x = tl & 0xffff; y = tl >>> 16;
    first = Math.imul(x, a0); second = (Math.imul(y, a0) + (first >>> 16)) | 0; third = (Math.imul(x, a1) + (second & 0xffff)) | 0;
    l = (third << 16) | (first & 0xffff);
    h = (Math.imul(y, a1) + (second >>> 16) + (third >>> 16) + Math.imul(th, al) + Math.imul(tl, ah)) | 0;
  }
  return [h, l];
}
function sumOf(bytes: Uint8Array): number {
  const view = viewOf(bytes);
  let at = bytes.length - (bytes.length % 32);
  let sum: Long = E;
  if (at > 0) {
    let lanes: Long[] = [plus(A, B), B, [0, 0], [~A[0], -A[1]]];
    // In pieces that stay close to the processor, since each of the four goes over all of it.
    for (let from = 0; from < at; from += 65_536) lanes = lanes.map((so, i) => lane(view, from + i * 8, Math.min(at, from + 65_536), so));
    sum = [1, 7, 12, 18].map((n, i) => turned(lanes[i]!, n)).reduce(plus);
    for (const one of lanes) sum = plus(product(mixed(sum, stirred(one)), A), D);
  }
  sum = plus(sum, [0, bytes.length]);
  for (; at + 8 <= bytes.length; at += 8) sum = plus(product(turned(mixed(sum, stirred([view.getInt32(at + 4, true), view.getInt32(at, true)])), 27), A), D);
  if (at + 4 <= bytes.length) { sum = plus(product(turned(mixed(sum, product([0, view.getInt32(at, true)], A)), 23), B), C); at += 4; }
  for (; at < bytes.length; at++) sum = product(turned(mixed(sum, product([0, bytes[at]!], E)), 11), A);
  sum = product(mixed(sum, [0, sum[0] >>> 1]), B);
  sum = product(mixed(sum, [sum[0] >>> 29, (sum[1] >>> 29) | (sum[0] << 3)]), C);
  return (sum[0] ^ sum[1]) >>> 0;
}

/** Puts one frame after the other together, block by block. */
class Unpacker {
  /** How much there is so far, and where the frame began: nothing from before that is used in it. */
  to = 0;
  private start = 0;
  // What a block leaves for those after it: the last three distances, how many bits the states of each kind have, and how
  // long the longest code is. There are no states and no codes yet where that's below 0.
  private last: [number, number, number] = [1, 4, 8];
  private bits: [number, number, number] = [-1, -1, -1];
  private longest = -1;
  private readonly view: DataView;
  constructor(private readonly input: Uint8Array, public out: Uint8Array) { this.view = viewOf(input); }

  begin(): void { this.start = this.to; this.last = [1, 4, 8]; this.bits = [-1, -1, -1]; this.longest = -1; }
  /** Unpacks a block, and nothing past `limit`. */
  block(at: number, end: number, limit: number): void {
    const [held, from] = this.freshIn(at, end);
    this.steps(from, end, held, limit);
  }

  /** Reads the fresh bytes of a block. Gives how many there are, and where that ends. */
  private freshIn(at: number, end: number): [number, number] {
    const { input, view } = this;
    const kind = input[at]! & 3, format = (input[at]! >> 2) & 3;
    if (kind < 2) {
      // As they are, or one that's repeated.
      const n = format === 1 ? bitsAfter(input, at, 4, 12) : format === 3 ? bitsAfter(input, at, 4, 20) : input[at]! >> 3;
      const from = at + (format === 1 ? 2 : format === 3 ? 3 : 1);
      const stop = from + (kind === 0 ? n : 1);
      if (n > BLOCK || stop > end) throw damaged();
      if (kind === 0) fresh.set(input.subarray(from, stop)); else fresh.fill(input[from]!, 0, n);
      return [n, stop];
    }
    const bits = format < 2 ? 10 : format * 4 + 6;
    const n = bitsAfter(input, at, 4, bits);
    let from = at + ((bits + 2) >> 2);
    const stop = from + bitsAfter(input, at, 4 + bits, bits);
    if (n > BLOCK || stop > end) throw damaged();
    // Otherwise they have the codes of the block before.
    if (kind === 2) [this.longest, from] = codesIn(input, view, from, stop);
    if (this.longest < 0) throw damaged();
    const shift = 32 - this.longest;
    if (format === 0) decode(view, from - 4, bitsIn(input, from, stop), 0, n, shift);
    else {
      // Four streams, and the first three have the same number of bytes.
      const each = (n + 3) >> 2;
      if (from + 6 > stop || each * 3 > n) throw damaged();
      const second = from + 6 + view.getUint16(from, true);
      const third = second + view.getUint16(from + 2, true);
      const fourth = third + view.getUint16(from + 4, true);
      decodeTwo(input, view, from + 6, second, third, 0, each, each * 2, shift);
      decodeTwo(input, view, third, fourth, stop, each * 2, each * 3, n, shift);
    }
    return [n, stop];
  }

  /** Takes the steps of a block. `held`: how many fresh bytes there are for that. */
  private steps(at: number, end: number, held: number, limit: number): void {
    const { input, view, out, start } = this;
    let { to } = this;
    let count = input[at++]!, taken = 0;
    if (count === 255) { count = bitsAfter(input, at, 0, 16) + 0x7f00; at += 2; } else if (count > 127) count = ((count - 128) << 8) | input[at++]!;
    if (count > 0) {
      const base = this.statesFor(at, end) - 4;
      let left = bitsIn(input, base + 4, end);
      const outView = viewOf(out);
      let [last1, last2, last3] = this.last;
      // Where it is with each of the three numbers: how many fresh bytes, how far back, and how many from there.
      let a = FRESH.at + bitsBefore(view, base, left, this.bits[0]); left -= this.bits[0];
      let b = BACK.at + bitsBefore(view, base, left, this.bits[1]); left -= this.bits[1];
      let c = AGAIN.at + bitsBefore(view, base, left, this.bits[2]); left -= this.bits[2];
      for (;;) {
        if (left < 0) throw damaged();
        const stateA = states[a]!, stateB = states[b]!, stateC = states[c]!;
        let run = states[VALUES + a]!, back = states[VALUES + b]!, again = states[VALUES + c]!;
        const extraA = stateA >>> 24, extraB = stateB >>> 24, extraC = stateC >>> 24;
        let word = view.getInt32(base + ((left + 7) >> 3), true) << ((0 - left) & 7);
        if (extraA + extraB + extraC <= 25) {
          back += (word >>> 1) >>> (31 - extraB); word <<= extraB;
          again += (word >>> 1) >>> (31 - extraC); word <<= extraC;
          run += (word >>> 1) >>> (31 - extraA);
          left -= extraA + extraB + extraC;
        } else {
          // There are only 25 bits in a word for sure.
          const high = extraB >> 1;
          back += bitsBefore(view, base, left, high) << (extraB - high); left -= high;
          back += bitsBefore(view, base, left, extraB - high); left -= extraB - high;
          again += bitsBefore(view, base, left, extraC); left -= extraC;
          run += bitsBefore(view, base, left, extraA); left -= extraA;
          if (left < 0) throw damaged();
        }
        if (back > 0) { last3 = last2; last2 = last1; last1 = back; } else {
          // One of the last three. With no fresh bytes in between it can't be the last one: that copy would have gone on. So
          // then it's one of the other two, or the last one less 1.
          const which = back + (run === 0 ? 3 : 2);
          if (which === 0) back = last1; else {
            back = which === 1 ? last2 : which === 2 ? last3 : last1 - 1;
            if (which !== 1) last3 = last2;
            last2 = last1;
            last1 = back;
          }
        }
        const middle = to + run, stop = middle + again;
        if (taken + run > held || stop > limit || back <= 0 || back > middle - start) throw damaged();
        outView.setInt32(to, freshView.getInt32(taken, true), true);
        for (let i = 4; i < run; i += 4) outView.setInt32(to + i, freshView.getInt32(taken + i, true), true);
        taken += run;
        to = middle;
        if (again > 64 && back >= again) out.copyWithin(to, to - back, stop - back);
        else if (back >= 4) do { outView.setInt32(to, outView.getInt32(to - back, true), true); to += 4; } while (to < stop);
        else do { out[to] = out[to - back]!; } while (++to < stop);
        to = stop;
        if (--count === 0) break;
        const moreA = (stateA >>> 16) & 255, moreB = (stateB >>> 16) & 255, moreC = (stateC >>> 16) & 255;
        word = view.getInt32(base + ((left + 7) >> 3), true) << ((0 - left) & 7);
        a = (stateA & 0xffff) + ((word >>> 1) >>> (31 - moreA)); word <<= moreA;
        c = (stateC & 0xffff) + ((word >>> 1) >>> (31 - moreC));
        left -= moreA + moreC;
        b = (stateB & 0xffff) + bitsBefore(view, base, left, moreB);
        left -= moreB;
      }
      if (left !== 0) throw damaged();
      this.last = [last1, last2, last3];
    } else if (at !== end) throw damaged();
    // What no step took comes last.
    if (to + held - taken > limit) throw damaged();
    out.set(fresh.subarray(taken, held), to);
    this.to = to + held - taken;
  }

  /** Gets the states for the steps of a block. Gives where the steps begin. */
  private statesFor(at: number, end: number): number {
    const { input } = this;
    const modes = input[at++]!;
    if (modes & 3) throw damaged();
    for (const [i, kind] of [FRESH, BACK, AGAIN].entries()) {
      // They're the usual ones, or there's only one, or they're written down here, or they stay.
      const mode = (modes >> (6 - i * 2)) & 3;
      if (mode === 0) { layOut(kind, kind.usual, kind.bits); this.bits[i] = kind.bits; }
      else if (mode === 1) {
        const s = input[at++]!;
        if (s >= kind.extras.length) throw damaged();
        states[kind.at] = kind.at | (kind.extras[s]! << 24);
        states[VALUES + kind.at] = kind.values[s]!;
        this.bits[i] = 0;
      } else if (mode === 2) [this.bits[i], at] = statesIn(input, at, end, kind);
      if (this.bits[i]! < 0) throw damaged();
    }
    return at;
  }
}

/** `size`: how much comes out, where it says so. `most`: how much can. */
interface Frame { firstBlock: number; size: number | null; most: number; hasSum: boolean }
/** What kind of block there is, how many bytes it has, and whether it's the last one. */
const blockAt = (input: Uint8Array, at: number): [number, number, boolean] => [bitsAfter(input, at, 1, 2), bitsAfter(input, at, 3, 21), (input[at]! & 1) !== 0];
/** Goes over all frames without unpacking them. */
function framesIn(input: Uint8Array): Frame[] {
  const view = viewOf(input);
  const frames: Frame[] = [];
  for (let at = 0; at < input.length;) {
    if (at + 8 > input.length || frames.length > MOST.files) throw damaged();
    const mark = view.getUint32(at, true);
    // Something else that somebody put there.
    if (mark >>> 4 === 0x184d2a5) { at += 8 + view.getUint32(at + 4, true); if (at > input.length) throw damaged(); continue; }
    if (mark !== 0xfd2fb528) throw damaged();
    const flags = input[at + 4]!;
    const isSmall = (flags & 32) !== 0;
    at += isSmall ? 5 : 6;
    // The name of the dictionary that it was packed with, which is nowhere in here.
    for (let i = [0, 1, 2, 4][flags & 3]!; i > 0; i--) if (input[at++]) throw new Unreadable('unknown');
    const length = [isSmall ? 1 : 0, 2, 4, 8][flags >> 6]!;
    if (at + length > input.length) throw damaged();
    const size = length === 0 ? null : length === 1 ? input[at]! : length === 2 ? view.getUint16(at, true) + 256 : length === 4 ? view.getUint32(at, true) : Number(view.getBigUint64(at, true));
    at += length;
    const firstBlock = at;
    let most = 0;
    for (let isLast = false; !isLast;) {
      if (at + 3 > input.length) throw damaged();
      let [kind, bytes] = [0, 0];
      [kind, bytes, isLast] = blockAt(input, at);
      if (kind === 3 || bytes > BLOCK) throw damaged();
      most += kind === 2 ? BLOCK : bytes;
      at += 3 + (kind === 1 ? 1 : bytes);
    }
    const hasSum = (flags & 4) !== 0;
    if (hasSum) at += 4;
    if (at > input.length || (size !== null && size > most)) throw damaged();
    frames.push({ firstBlock, size, most: size ?? most, hasSum });
  }
  return frames;
}

function roomFor(bytes: number, limit: number): Uint8Array {
  if (bytes <= limit) try { return new Uint8Array(bytes + SPARE); } catch { /* there isn't as much memory */ }
  throw new Unreadable('too-big');
}

/** Unpacks all frames in a row. `size`: how much comes out, where that's known; no more than that is unpacked. `limit`: how much may come out otherwise. */
export function unpackZstd(input: Uint8Array, size: number | null, onShare?: (share: number) => void, limit: number = MOST.unpacked): Uint8Array {
  const frames = framesIn(input);
  const most = frames.reduce((n, f) => n + f.most, 0);
  if (size !== null && size > most) throw damaged();
  const wanted = size ?? Infinity;
  // Less may come out than could, so there's only room for that much once it's needed.
  const all = new Unpacker(input, roomFor(Math.min(most, size === null ? Math.min(limit, Math.max(input.length * 8, PIECE)) : size + BLOCK), limit));
  let told = 0;
  for (const frame of frames) {
    all.begin();
    const start = all.to;
    let [at, isLast] = [frame.firstBlock, false];
    while (!isLast && all.to < wanted) {
      let [kind, bytes] = [0, 0];
      [kind, bytes, isLast] = blockAt(input, at);
      at += 3;
      const end = Math.min(most, all.to + (kind === 2 ? BLOCK : bytes));
      if (end > all.out.length - SPARE) { const more = roomFor(Math.max(end, Math.min(most, limit, all.out.length * 2)), limit); more.set(all.out.subarray(0, all.to)); all.out = more; }
      if (kind === 2) all.block(at, at + bytes, end); else {
        // Bytes as they are, or one that's repeated.
        if (all.to + bytes > end) throw damaged();
        if (kind === 0) all.out.set(input.subarray(at, at + bytes), all.to); else all.out.fill(input[at]!, all.to, end);
        all.to = end;
      }
      at += kind === 1 ? 1 : bytes;
      if (all.to - told >= PIECE) { told = all.to; onShare?.(at / input.length); }
    }
    if (isLast && frame.size !== null && all.to - start !== frame.size) throw damaged();
    if (isLast && frame.hasSum && sumOf(all.out.subarray(start, all.to)) !== viewOf(input).getUint32(at, true)) throw damaged();
  }
  if (size !== null && all.to < size) throw damaged();
  return all.out.subarray(0, size ?? all.to);
}
