// LZX, the tightest way that Windows packs its cabinets. Written after Microsoft's public descriptions of it (in the
// Cabinet SDK, and [MS-PATCH]). It comes in blocks that hold up to 32 KB each and refer back to what was in the ones before.
// Inside, it's in stretches of any length, and each has codes of its own.
import { damaged } from './archive.js';

/** The most that comes out of a block. */
const BLOCK = 32_768;
/** What a stretch is like: packed, packed with codes for the last bits of distances too, or not packed at all. */
const PACKED = 1, ALIGNED = 2, PLAIN = 3;

// Distances are in slots: where each slot begins, and how many bits say which distance in it is meant.
const FIRST = new Int32Array(50), EXTRA = new Uint8Array(50);
for (let slot = 0, first = -2; slot < 50; slot++) { EXTRA[slot] = slot < 4 ? 0 : Math.min(17, (slot >> 1) - 1); FIRST[slot] = first; first += 1 << EXTRA[slot]!; }

/** Codes of up to 16 bits. All there is to know of them is how long the code of each symbol is, and 0 for one that never comes. */
class Codes {
  readonly lengths: Uint8Array;
  /** What the first bits of a code mean: the symbol, and in the lowest five bits how long the code is. Longer codes are rare. They come behind, by all of their 16 bits less `long`. */
  readonly table: Uint16Array;
  long = 0;
  constructor(symbols: number, private readonly first: number) { this.lengths = new Uint8Array(symbols); this.table = new Uint16Array((1 << first) + (symbols << (15 - first))); }

  build(): void {
    const { lengths, table, first } = this;
    // Where the codes of each length begin, if all of them were filled up to 16 bits.
    const next = new Int32Array(18);
    for (const length of lengths) if (length) next[length + 1]! += 0x10000 >> length;
    for (let length = 1; length < 18; length++) next[length]! += next[length - 1]!;
    if (next[17]! > 0x10000) throw damaged();
    this.long = next[first + 1]! - (1 << first);
    table.fill(0);
    for (let symbol = 0; symbol < lengths.length; symbol++) {
      const length = lengths[symbol]!;
      if (length === 0) continue;
      const code = next[length]!;
      next[length] = code + (0x10000 >> length);
      let i = length <= first ? code >> (16 - first) : code - this.long;
      for (const end = i + (length <= first ? 1 << (first - length) : 0x10000 >> length); i < end; i++) table[i] = (symbol << 5) | length;
    }
  }
}

export class Lzx {
  /** What was unpacked last. When it's full, the half that can still be referred to moves to the front. */
  private readonly window: Uint8Array;
  private at = 0;
  /** How much was unpacked in all. */
  private done = 0;
  /** The block that's being unpacked, with zeros behind it. Up to 32 of its bits are held, the next one on top. */
  private readonly packed = new Uint8Array(0x10000 + 16);
  private last = 0;
  private next = 0;
  private held = 0;
  private count = 0;
  /** What the stretch is like that goes on, and how much of it is left. */
  private kind = 0;
  private left = 0;
  /** The three distances that came last. */
  private readonly recent = new Int32Array([1, 1, 1]);
  private readonly symbols: Codes;
  private readonly lengths = new Codes(249, 10);
  private readonly aligned = new Codes(8, 7);
  private readonly changes = new Codes(20, 7);
  /** One more byte follows a plain stretch of odd length. That can be the first byte of the next block. */
  private isOdd = false;
  private skip = 0;
  /** Up to where a place counts as one in the program, for calls that were rewritten. 0 when none were. */
  private calls = 0;
  private readonly clean = new Uint8Array(BLOCK);

  /** `bits`: how far back it can refer, from 15 (32 KB) to 21 (2 MB). */
  constructor(bits: number) {
    let slots = 0;
    while (slots < 50 && FIRST[slots]! + 2 < 1 << bits) slots++;
    this.symbols = new Codes(256 + slots * 8, 12);
    this.window = new Uint8Array(2 << bits);
  }

  /** What's in the next block. It's good until the one after is unpacked. */
  unpack(block: Uint8Array, size: number): Uint8Array {
    const { packed, window } = this;
    if (size > BLOCK || block.length > 0x10000) throw damaged();
    packed.set(block);
    packed.fill(0, block.length, block.length + 16);
    this.last = block.length;
    this.next = this.skip;
    this.skip = 0;
    if (this.kind !== PLAIN) this.start();
    if (this.done === 0 && this.bits(1)) this.calls = (this.bits(16) << 16) | this.bits(16);
    if (this.at + size > window.length) { window.copyWithin(0, this.at - window.length / 2, this.at); this.at = window.length / 2; }
    for (const end = this.at + size; this.at < end;) {
      if (this.left === 0) { this.begin(); continue; }
      const to = Math.min(end, this.at + this.left);
      this.left -= to - this.at;
      if (this.kind === PLAIN) this.copy(to); else this.run(to);
    }
    this.done += size;
    // Calls are only rewritten in the first gigabyte.
    return this.calls && this.done - size < 2 ** 30 ? this.withCalls(size) : window.subarray(this.at - size, this.at);
  }

  /** Reads bits from the next byte on. */
  private start(): void { this.held = this.count = 0; this.drop(0); }
  private drop(n: number): void {
    this.held <<= n;
    this.count -= n;
    for (; this.count <= 16; this.count += 16) {
      if (this.next > this.last + 4) throw damaged();
      this.held |= (this.packed[this.next]! | (this.packed[this.next + 1]! << 8)) << (16 - this.count);
      this.next += 2;
    }
  }
  /** The next bits, up to 16 of them. */
  private bits(n: number): number { const bits = this.held >>> (32 - n); this.drop(n); return bits; }

  /** What comes before each stretch. */
  private begin(): void {
    const { symbols, lengths, aligned, recent } = this;
    this.kind = this.bits(3);
    this.left = (this.bits(16) << 8) | this.bits(8);
    if (this.kind === PLAIN) {
      // At least one bit is left out, and whole bytes follow.
      const from = this.next - ((this.count - 1) >> 4) * 2;
      if (from + 12 > this.last) throw damaged();
      const v = new DataView(this.packed.buffer, from, 12);
      for (let i = 0; i < 3; i++) recent[i] = v.getInt32(i * 4, true);
      this.next = from + 12;
      this.isOdd = this.left % 2 === 1;
      return;
    }
    if (this.kind !== PACKED && this.kind !== ALIGNED) throw damaged();
    if (this.kind === ALIGNED) { for (let i = 0; i < 8; i++) aligned.lengths[i] = this.bits(3); aligned.build(); }
    this.change(symbols, 0, 256);
    this.change(symbols, 256, symbols.lengths.length);
    symbols.build();
    this.change(lengths, 0, lengths.lengths.length);
    lengths.build();
  }

  /** The lengths of codes come as what's different from the stretch before, in codes that are only for that. */
  private change({ lengths }: Codes, from: number, to: number): void {
    const { changes } = this;
    for (let i = 0; i < 20; i++) changes.lengths[i] = this.bits(4);
    changes.build();
    const symbol = () => {
      const entry = changes.table[this.held >>> 25]! || changes.table[(this.held >>> 16) - changes.long]!;
      if (!entry) throw damaged();
      this.drop(entry & 31);
      return entry >>> 5;
    };
    for (let i = from; i < to;) {
      let [how, times] = [symbol(), 1];
      if (how === 17) times = 4 + this.bits(4); else if (how === 18) times = 20 + this.bits(5); else if (how === 19) { times = 4 + this.bits(1); how = symbol(); if (how > 16) throw damaged(); }
      lengths.fill(how > 16 ? 0 : (lengths[i]! + 17 - how) % 17, i, Math.min(to, i + times));
      i += times;
    }
  }

  /** Goes on up to `to` in a plain stretch. */
  private copy(to: number): void {
    const end = this.next + to - this.at;
    if (end > this.last) throw damaged();
    this.window.set(this.packed.subarray(this.next, end), this.at);
    this.at = to;
    this.next = end;
    if (this.left > 0) return;
    if (this.isOdd) { if (end < this.last) this.next++; else this.skip = 1; }
    this.kind = 0;
    this.start();
  }

  /**
   * Goes on up to `end` in a packed one.
   * All of it is one function, and every bit is read in place: calls would make it several times slower.
   */
  private run(end: number): void {
    const { window, packed, last, recent } = this;
    const { table: symbols, long: longSymbols } = this.symbols;
    const { table: lengths, long: longLengths } = this.lengths;
    const { table: aligned } = this.aligned;
    const isAligned = this.kind === ALIGNED;
    let { at, next, held, count } = this;
    let recent0 = recent[0]!, recent1 = recent[1]!, recent2 = recent[2]!;
    let entry = 0, bits = 0;
    while (at < end) {
      if (next > last + 4) throw damaged();
      entry = symbols[held >>> 20]! || symbols[(held >>> 16) - longSymbols]!;
      if (!entry) throw damaged();
      bits = entry & 31; held <<= bits; count -= bits;
      if (count <= 16) { held |= (packed[next]! | (packed[next + 1]! << 8)) << (16 - count); next += 2; count += 16; }
      entry >>>= 5;
      if (entry < 256) { window[at++] = entry; continue; }

      // Something that was there before: how long it is, and how far back.
      const slot = (entry >>> 3) - 32;
      let length = (entry & 7) + 2;
      if (length === 9) {
        entry = lengths[held >>> 22]! || lengths[(held >>> 16) - longLengths]!;
        if (!entry) throw damaged();
        bits = entry & 31; held <<= bits; count -= bits;
        if (count <= 16) { held |= (packed[next]! | (packed[next + 1]! << 8)) << (16 - count); next += 2; count += 16; }
        length += entry >>> 5;
      }
      let back = recent0;
      if (slot > 2) {
        back = FIRST[slot]!;
        bits = EXTRA[slot]!;
        if (bits > 2 && isAligned) {
          bits -= 3;
          if (bits > 0) {
            back += (held >>> (32 - bits)) << 3; held <<= bits; count -= bits;
            if (count <= 16) { held |= (packed[next]! | (packed[next + 1]! << 8)) << (16 - count); next += 2; count += 16; }
          }
          entry = aligned[held >>> 25]!;
          if (!entry) throw damaged();
          bits = entry & 31;
          back += entry >>> 5;
        } else if (bits > 0) {
          // It takes up to 17, and there may be only 16.
          if (count < bits) { held |= (packed[next]! | (packed[next + 1]! << 8)) << (16 - count); next += 2; count += 16; }
          back += held >>> (32 - bits);
        }
        held <<= bits; count -= bits;
        if (count <= 16) { held |= (packed[next]! | (packed[next + 1]! << 8)) << (16 - count); next += 2; count += 16; }
        recent2 = recent1; recent1 = recent0; recent0 = back;
      } else if (slot === 1) { back = recent1; recent1 = recent0; recent0 = back; } else if (slot === 2) { back = recent2; recent2 = recent0; recent0 = back; }

      if (back < 1 || back > at || length > end - at) throw damaged();
      const to = at + length;
      if (length > 32 && back >= length) { window.copyWithin(at, at - back, to - back); at = to; } else do { window[at] = window[at - back]!; } while (++at < to);
    }
    this.at = at; this.next = next; this.held = held; this.count = count;
    recent[0] = recent0; recent[1] = recent1; recent[2] = recent2;
  }

  /** The calls of a program (E8) say which place they lead to, so that the same place looks the same everywhere. This makes it how far away that is again. The window stays as it was, since that's what the next blocks refer to. */
  private withCalls(size: number): Uint8Array {
    const { clean, calls } = this;
    clean.set(this.window.subarray(this.at - size, this.at));
    const start = this.done - size;
    for (let i = 0; i < size - 10;) {
      if (clean[i] !== 0xe8) { i++; continue; }
      const from = start + i;
      const to = clean[i + 1]! | (clean[i + 2]! << 8) | (clean[i + 3]! << 16) | (clean[i + 4]! << 24);
      if (to >= -from && to < calls) {
        const far = to < 0 ? to + calls : to - from;
        clean[i + 1] = far; clean[i + 2] = far >> 8; clean[i + 3] = far >> 16; clean[i + 4] = far >> 24;
      }
      i += 5;
    }
    return clean.subarray(0, size);
  }
}
