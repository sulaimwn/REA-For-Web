// LZMA and LZMA2, the way installers, Linux packages and 7z archives are packed. Written after the format's public
// description. What's unpacked goes straight to where it belongs, and that's also the dictionary: nothing is copied twice.

import { damaged } from './archive.js';

// Where each kind of chance has its place among all of them.
const IS_MATCH = 0, IS_REP = 192, IS_REP_0 = 204, IS_REP_1 = 216, IS_REP_2 = 228, IS_LONG = 240, SLOT = 432, NEAR = 688, ALIGN = 802, LENGTH = 818, REP_LENGTH = 1332, LITERAL = 1846;
/** Among the chances of a length: its three tables. */
const LOW = 2, MIDDLE = 130, HIGH = 258;

/** Unpacks one stretch after another into `out`. A stretch can be left off anywhere and gone on with, so nobody has to know beforehand how much comes out. */
export class Lzma {
  private settings = { literal: 0, place: 0, pos: 0 };
  private chances = new Uint16Array(LITERAL);
  private state = 0;
  private reps: [number, number, number, number] = [0, 0, 0, 0];
  private coder: { input: Uint8Array; next: number; range: number; code: number } = { input: new Uint8Array(0), next: 0, range: 0, code: 0 };
  /** What's left of a repetition that didn't fit any more. */
  private left = 0;
  /** The mark that it's over was there. */
  isOver = false;
  /** How much is unpacked, and from where on that can be used again. */
  at = 0;
  private start = 0;

  constructor(public out: Uint8Array) {}

  setUp(props: number): void {
    if (props >= 225) throw damaged();
    this.settings = { literal: props % 9, place: Math.floor(props / 9) % 5, pos: Math.floor(props / 45) };
    const size = LITERAL + (0x300 << (this.settings.literal + this.settings.place));
    if (this.chances.length !== size) this.chances = new Uint16Array(size);
    this.reset();
  }
  reset(): void { this.chances.fill(1024); this.state = 0; this.reps = [0, 0, 0, 0]; this.left = 0; }
  /** What came so far isn't used again. */
  forget(): void { this.start = this.at; }
  copy(bytes: Uint8Array): void {
    if (this.at + bytes.length > this.out.length) throw damaged();
    this.out.set(bytes, this.at);
    this.at += bytes.length;
  }

  /** Where a stretch begins. The first byte of it is always 0. */
  begin(input: Uint8Array, from = 0): void {
    if (from + 5 > input.length || input[from] !== 0) throw damaged();
    this.coder = { input, next: from + 5, range: -1, code: (input[from + 1]! << 24) | (input[from + 2]! << 16) | (input[from + 3]! << 8) | input[from + 4]! };
    this.isOver = false;
  }
  /** How far it read. */
  get read(): number { return this.coder.next; }
  /** Nothing is left over in what it read, which is how a stretch ends. */
  get isEven(): boolean { return this.coder.code === 0; }
  /** Makes room for this much, if there isn't. */
  grow(size: number): void {
    if (size <= this.out.length) return;
    const out = new Uint8Array(size);
    out.set(this.out.subarray(0, this.at));
    this.out = out;
  }

  /**
   * Unpacks up to `end`, or up to the mark that says it's over.
   * All of it is one function, and every bit is read in place: calls would make it several times slower.
   */
  run(end: number): void {
    const { chances, out, start } = this;
    const { input } = this.coder;
    const last = input.length;
    if (end > out.length) throw damaged();
    const [lc, placeMask, posMask] = [this.settings.literal, (1 << this.settings.place) - 1, (1 << this.settings.pos) - 1];
    let state = this.state, at = this.at, rep0 = this.reps[0], rep1 = this.reps[1], rep2 = this.reps[2], rep3 = this.reps[3];
    let { next, range, code } = this.coder;
    let i = 0, p = 0, bound = 0, left = this.left;
    for (; left > 0 && at < end; left--) { out[at] = out[at - rep0 - 1]!; at++; }

    while (at < end) {
      if (next > last) throw damaged();
      const pos = (at - start) & posMask;
      i = IS_MATCH + (state << 4) + pos; p = chances[i]!; bound = Math.imul(range >>> 11, p);
      if ((code >>> 0) < (bound >>> 0)) {
        range = bound; chances[i] = p + ((2048 - p) >> 5);
        if ((range >>> 24) === 0) { range <<= 8; code = (code << 8) | input[next++]!; }
        // A byte of its own.
        const before = at > start ? out[at - 1]! : 0;
        const table = LITERAL + 0x300 * ((((at - start) & placeMask) << lc) + (before >> (8 - lc)));
        let m = 1;
        if (state >= 7) {
          // Right after a repetition, the byte that would have come next in it is a hint.
          let hint = rep0 < at - start ? out[at - rep0 - 1]! : 0;
          let same = 0x100;
          do {
            hint <<= 1;
            const bit = hint & same;
            i = table + same + bit + m; p = chances[i]!; bound = Math.imul(range >>> 11, p);
            if ((code >>> 0) < (bound >>> 0)) { range = bound; chances[i] = p + ((2048 - p) >> 5); m <<= 1; same &= ~bit; } else { range = (range - bound) | 0; code = (code - bound) | 0; chances[i] = p - (p >> 5); m = (m << 1) | 1; same &= bit; }
            if ((range >>> 24) === 0) { range <<= 8; code = (code << 8) | input[next++]!; }
          } while (m < 0x100);
        } else {
          do {
            i = table + m; p = chances[i]!; bound = Math.imul(range >>> 11, p);
            if ((code >>> 0) < (bound >>> 0)) { range = bound; chances[i] = p + ((2048 - p) >> 5); m <<= 1; } else { range = (range - bound) | 0; code = (code - bound) | 0; chances[i] = p - (p >> 5); m = (m << 1) | 1; }
            if ((range >>> 24) === 0) { range <<= 8; code = (code << 8) | input[next++]!; }
          } while (m < 0x100);
        }
        out[at++] = m;
        state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
        continue;
      }
      range = (range - bound) | 0; code = (code - bound) | 0; chances[i] = p - (p >> 5);
      if ((range >>> 24) === 0) { range <<= 8; code = (code << 8) | input[next++]!; }

      // Something that was there before: from a new distance, or from one of the last four.
      let lengths = LENGTH;
      i = IS_REP + state; p = chances[i]!; bound = Math.imul(range >>> 11, p);
      const isNew = (code >>> 0) < (bound >>> 0);
      if (isNew) { range = bound; chances[i] = p + ((2048 - p) >> 5); } else { range = (range - bound) | 0; code = (code - bound) | 0; chances[i] = p - (p >> 5); }
      if ((range >>> 24) === 0) { range <<= 8; code = (code << 8) | input[next++]!; }
      if (!isNew) {
        if (at === start) throw damaged();
        lengths = REP_LENGTH;
        i = IS_REP_0 + state; p = chances[i]!; bound = Math.imul(range >>> 11, p);
        if ((code >>> 0) < (bound >>> 0)) {
          range = bound; chances[i] = p + ((2048 - p) >> 5);
          if ((range >>> 24) === 0) { range <<= 8; code = (code << 8) | input[next++]!; }
          i = IS_LONG + (state << 4) + pos; p = chances[i]!; bound = Math.imul(range >>> 11, p);
          const isByte = (code >>> 0) < (bound >>> 0);
          if (isByte) { range = bound; chances[i] = p + ((2048 - p) >> 5); } else { range = (range - bound) | 0; code = (code - bound) | 0; chances[i] = p - (p >> 5); }
          if ((range >>> 24) === 0) { range <<= 8; code = (code << 8) | input[next++]!; }
          if (isByte) {
            if (rep0 >= at - start) throw damaged();
            out[at] = out[at - rep0 - 1]!;
            at++;
            state = state < 7 ? 9 : 11;
            continue;
          }
        } else {
          range = (range - bound) | 0; code = (code - bound) | 0; chances[i] = p - (p >> 5);
          if ((range >>> 24) === 0) { range <<= 8; code = (code << 8) | input[next++]!; }
          i = IS_REP_1 + state; p = chances[i]!; bound = Math.imul(range >>> 11, p);
          const isSecond = (code >>> 0) < (bound >>> 0);
          if (isSecond) { range = bound; chances[i] = p + ((2048 - p) >> 5); } else { range = (range - bound) | 0; code = (code - bound) | 0; chances[i] = p - (p >> 5); }
          if ((range >>> 24) === 0) { range <<= 8; code = (code << 8) | input[next++]!; }
          let far = rep1;
          if (!isSecond) {
            i = IS_REP_2 + state; p = chances[i]!; bound = Math.imul(range >>> 11, p);
            if ((code >>> 0) < (bound >>> 0)) { range = bound; chances[i] = p + ((2048 - p) >> 5); far = rep2; } else { range = (range - bound) | 0; code = (code - bound) | 0; chances[i] = p - (p >> 5); far = rep3; rep3 = rep2; }
            if ((range >>> 24) === 0) { range <<= 8; code = (code << 8) | input[next++]!; }
            rep2 = rep1;
          }
          rep1 = rep0;
          rep0 = far;
        }
      }

      // How long it is: in one of three tables, the way there being one or two bits.
      let table = lengths + LOW + (pos << 3), size = 8, count = 2;
      i = lengths; p = chances[i]!; bound = Math.imul(range >>> 11, p);
      if ((code >>> 0) < (bound >>> 0)) { range = bound; chances[i] = p + ((2048 - p) >> 5); } else {
        range = (range - bound) | 0; code = (code - bound) | 0; chances[i] = p - (p >> 5);
        if ((range >>> 24) === 0) { range <<= 8; code = (code << 8) | input[next++]!; }
        i = lengths + 1; p = chances[i]!; bound = Math.imul(range >>> 11, p);
        if ((code >>> 0) < (bound >>> 0)) { range = bound; chances[i] = p + ((2048 - p) >> 5); table = lengths + MIDDLE + (pos << 3); count = 10; } else { range = (range - bound) | 0; code = (code - bound) | 0; chances[i] = p - (p >> 5); table = lengths + HIGH; size = 256; count = 18; }
      }
      if ((range >>> 24) === 0) { range <<= 8; code = (code << 8) | input[next++]!; }
      let m = 1;
      do {
        i = table + m; p = chances[i]!; bound = Math.imul(range >>> 11, p);
        if ((code >>> 0) < (bound >>> 0)) { range = bound; chances[i] = p + ((2048 - p) >> 5); m <<= 1; } else { range = (range - bound) | 0; code = (code - bound) | 0; chances[i] = p - (p >> 5); m = (m << 1) | 1; }
        if ((range >>> 24) === 0) { range <<= 8; code = (code << 8) | input[next++]!; }
      } while (m < size);
      count += m - size;

      if (isNew) {
        rep3 = rep2; rep2 = rep1; rep1 = rep0;
        state = state < 7 ? 7 : 10;
        // How far back: its size first, then its bits. The low ones have chances of their own.
        table = SLOT + ((count < 6 ? count - 2 : 3) << 6);
        m = 1;
        do {
          i = table + m; p = chances[i]!; bound = Math.imul(range >>> 11, p);
          if ((code >>> 0) < (bound >>> 0)) { range = bound; chances[i] = p + ((2048 - p) >> 5); m <<= 1; } else { range = (range - bound) | 0; code = (code - bound) | 0; chances[i] = p - (p >> 5); m = (m << 1) | 1; }
          if ((range >>> 24) === 0) { range <<= 8; code = (code << 8) | input[next++]!; }
        } while (m < 64);
        const slot = m - 64;
        rep0 = slot;
        if (slot >= 4) {
          let bits = (slot >> 1) - 1;
          rep0 = (2 | (slot & 1)) << bits;
          if (slot < 14) table = NEAR + rep0 - slot;
          else {
            let far = 0;
            for (bits -= 4; bits > 0; bits--) {
              range >>>= 1;
              if ((code >>> 0) >= (range >>> 0)) { code = (code - range) | 0; far = (far << 1) | 1; } else far <<= 1;
              if ((range >>> 24) === 0) { range <<= 8; code = (code << 8) | input[next++]!; }
            }
            rep0 = (rep0 + (far << 4)) | 0;
            table = ALIGN;
            bits = 4;
          }
          m = 1;
          for (let k = 0; k < bits; k++) {
            i = table + m; p = chances[i]!; bound = Math.imul(range >>> 11, p);
            if ((code >>> 0) < (bound >>> 0)) { range = bound; chances[i] = p + ((2048 - p) >> 5); m <<= 1; } else { range = (range - bound) | 0; code = (code - bound) | 0; chances[i] = p - (p >> 5); m = (m << 1) | 1; rep0 = (rep0 + (1 << k)) | 0; }
            if ((range >>> 24) === 0) { range <<= 8; code = (code << 8) | input[next++]!; }
          }
          if (rep0 === -1) { this.isOver = true; break; }
        }
      } else state = state < 7 ? 8 : 11;

      if (rep0 < 0 || rep0 >= at - start) throw damaged();
      if (count > end - at) { left = count - (end - at); count = end - at; }
      const to = at + count, back = rep0 + 1;
      if (count > 32 && back >= count) { out.copyWithin(at, at - back, to - back); at = to; } else do { out[at] = out[at - back]!; } while (++at < to);
    }
    this.state = state;
    this.reps = [rep0, rep1, rep2, rep3];
    this.at = at;
    this.left = left;
    this.coder = { input, next, range, code };
  }
}

/** The first `size` bytes of a stream of LZMA, or all of it when it's over before. `props`: five bytes, the settings and how big the dictionary is. */
export function unpackLzma(input: Uint8Array, props: Uint8Array, size: number, onShare?: (share: number) => void): Uint8Array {
  const to = new Lzma(new Uint8Array(size));
  to.setUp(props[0] ?? 255);
  to.begin(input);
  for (let end = 0; to.at < size && !to.isOver;) { end = Math.min(size, end + PIECE); to.run(end); onShare?.(to.at / size); }
  return to.at === size ? to.out : to.out.subarray(0, to.at);
}
/** How much is unpacked before somebody is told how far it is. */
const PIECE = 8 * 1024 * 1024;

/** The same for LZMA2: pieces of LZMA with settings of their own, and pieces that couldn't be made any smaller. */
export function unpackLzma2(input: Uint8Array, size: number, onShare?: (share: number) => void): Uint8Array {
  const to = new Lzma(new Uint8Array(size));
  let told = 0;
  for (let at = 0; to.at < size;) {
    const control = input[at++];
    if (control === undefined || (control > 2 && control < 0x80)) throw damaged();
    if (control === 0) break;
    if (control < 0x80) {
      if (control === 1) to.forget();
      const n = ((input[at]! << 8) | input[at + 1]!) + 1;
      if (at + 2 + n > input.length) throw damaged();
      to.copy(input.subarray(at + 2, at + 2 + Math.min(n, size - to.at)));
      at += 2 + n;
      continue;
    }
    const unpacked = (((control & 0x1f) << 16) | (input[at]! << 8) | input[at + 1]!) + 1;
    const packed = ((input[at + 2]! << 8) | input[at + 3]!) + 1;
    at += 4;
    const renew = (control >> 5) & 3;
    if (renew === 3) to.forget();
    if (renew >= 2) to.setUp(input[at++]!); else if (renew === 1) to.reset();
    const end = to.at + unpacked;
    to.begin(input, at);
    to.run(Math.min(end, size));
    at += packed;
    // A piece takes just as many bytes as it says, and nothing is left over. That's hardly ever so when a bit in it is wrong.
    if (to.at !== Math.min(end, size) || to.read > at || (end <= size && (to.read < at || !to.isEven))) throw damaged();
    if (to.at - told >= PIECE) { told = to.at; onShare?.(to.at / size); }
  }
  return to.at === size ? to.out : to.out.subarray(0, to.at);
}
