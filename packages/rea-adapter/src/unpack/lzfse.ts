// LZFSE and LZVN, Apple's own ways to pack: newer disk images use the first, and files that a Mac packed by itself the second.
// Nothing describes them but the code that Apple published, so that's where the facts are from; the code here isn't.
import { damaged, Unreadable, viewOf } from './archive.js';

// What a block begins with: "bvx", and a letter for its kind.
const STORED = 0x2d787662, PACKED = 0x32787662, SMALL = 0x6e787662, OLD = 0x31787662;

// A packed block says three things again and again: how many bytes come next that weren't there before, how many come after
// them that were, and how far back that is. Each is a symbol and some more bits. The first symbols stand for one number each,
// and from there on every symbol goes on where the one before ends.
const NEW_BITS = Uint8Array.from({ length: 20 }, (_, i) => [2, 3, 5, 8][i - 16] ?? 0);
const AGAIN_BITS = Uint8Array.from({ length: 20 }, (_, i) => [3, 5, 8, 11][i - 16] ?? 0);
const BACK_BITS = Uint8Array.from({ length: 64 }, (_, i) => i >> 2);

// The tables are used again for each block. For each state there's one number: in its upper half the next state, to which some
// bits are added. Its lowest byte says how many bits to take, and the one above it is the byte that the state stands for or,
// with the other three tables, how many of the bits belong to the symbol.
const byteStates = new Int32Array(1024);
const newStates = new Int32Array(64), newFrom = new Int32Array(64);
const againStates = new Int32Array(64), againFrom = new Int32Array(64);
const backStates = new Int32Array(256), backFrom = new Int32Array(256);
/** How often each symbol comes: of those that say how many are new, how many come again and how far back, and of the bytes. */
const shares = new Uint16Array(20 + 20 + 64 + 256);
/** All the bytes of a block that weren't there before. */
const MOST_NEW = 40_000;
const fresh = new Uint8Array(MOST_NEW + 3);

/** Reads the shares. Each takes from 2 to 14 bits, and the lowest ones say how many. */
function readShares(input: Uint8Array, at: number, end: number): void {
  let [held, count] = [0, 0];
  for (let i = 0; i < shares.length; i++) {
    for (; count < 14 && at < end; count += 8) held |= input[at++]! << count;
    const [bits, share] = !(held & 1) ? [2, (held >> 1) & 1]
      : !(held & 2) ? [3, 2 + ((held >> 2) & 1)]
      : !(held & 4) ? [5, 4 + ((held >> 3) & 3)]
      : !(held & 8) ? [8, 8 + ((held >> 4) & 15)]
      : [14, 24 + ((held >> 4) & 1023)];
    shares[i] = share;
    held >>>= bits;
    count -= bits;
  }
  if (count < 0) throw damaged();
}

/** Every symbol has as many states as its share, one after the other. The rarer it is, the more bits it takes to say which state is next. */
function fillStates(states: Int32Array, first: number, symbols: number): void {
  const all = states.length;
  let n = 0;
  for (let symbol = 0; symbol < symbols; symbol++) {
    const share = shares[first + symbol]!;
    if (share === 0) continue;
    if (n + share > all) throw damaged();
    const bits = Math.clz32(share) - Math.clz32(all);
    const long = ((2 * all) >> bits) - share;
    for (let i = 0; i < share; i++) {
      const next = i < long ? ((share + i) << bits) - all : (i - long) << (bits - 1);
      states[n++] = (next << 16) | (symbol << 8) | (i < long ? bits : bits - 1);
    }
  }
  states.fill(0, n);
}
/** The same for symbols that stand for numbers. `from` gets the number that each state's bits are added to. */
function fillNumbers(states: Int32Array, from: Int32Array, first: number, more: Uint8Array): void {
  fillStates(states, first, more.length);
  const numbers = new Int32Array(more.length);
  for (let i = 1; i < more.length; i++) numbers[i] = numbers[i - 1]! + (1 << more[i - 1]!);
  for (let i = 0; i < states.length; i++) {
    const state = states[i]!, symbol = (state >> 8) & 255;
    from[i] = numbers[symbol]!;
    states[i] = (state & ~0xffff) | (more[symbol]! << 8) | ((state & 255) + more[symbol]!);
  }
}

/**
 * Unpacks a block that begins at `at`: to `out`, from `to` up to `end`. Gives where the next one begins.
 * Its bits are read from their end to their start. A number of up to 25 bits is always within four bytes.
 */
function unpackBlock(input: Uint8Array, at: number, out: Uint8Array, to: number, end: number): number {
  const view = viewOf(input);
  if (at + 32 > input.length) throw damaged();
  // At its start there are numbers of 3, 10, 20 and 32 bits, one right after the other.
  const [a, b, c, d, head, e] = [8, 12, 16, 20, 24, 28].map((i) => view.getUint32(at + i, true)) as [number, number, number, number, number, number];
  const [all, freshBytes, times, bytes] = [a & 0xfffff, (a >>> 20) | ((b & 0xff) << 12), (b >>> 8) & 0xfffff, (d >>> 8) & 0xfffff];
  const [first, middle] = [at + head, at + head + freshBytes];
  // After it, there's at least the mark of the next block.
  if (head < 32 || middle + bytes + 4 > input.length || all > Math.min(MOST_NEW, end - to + 3) || times > Math.min(10_000, end - to)) throw damaged();
  readShares(input, at + 32, first);
  fillNumbers(newStates, newFrom, 0, NEW_BITS);
  fillNumbers(againStates, againFrom, 20, AGAIN_BITS);
  fillNumbers(backStates, backFrom, 40, BACK_BITS);
  fillStates(byteStates, 104, 256);

  // The new bytes come first, all together, from four states that take turns.
  let [s0, s1, s2, s3] = [c & 1023, (c >>> 10) & 1023, (c >>> 20) & 1023, (c >>> 30) | ((d & 0xff) << 2)];
  let bit = freshBytes * 8 - 7 + ((b >>> 28) & 7);
  for (let i = 0; i < all; i += 4) {
    let s = byteStates[s0]!;
    bit -= s & 255; fresh[i] = s >> 8; s0 = (s >> 16) + ((view.getUint32(first + (bit >> 3), true) >>> (bit & 7)) & ((1 << s) - 1));
    s = byteStates[s1]!;
    bit -= s & 255; fresh[i + 1] = s >> 8; s1 = (s >> 16) + ((view.getUint32(first + (bit >> 3), true) >>> (bit & 7)) & ((1 << s) - 1));
    s = byteStates[s2]!;
    bit -= s & 255; fresh[i + 2] = s >> 8; s2 = (s >> 16) + ((view.getUint32(first + (bit >> 3), true) >>> (bit & 7)) & ((1 << s) - 1));
    s = byteStates[s3]!;
    bit -= s & 255; fresh[i + 3] = s >> 8; s3 = (s >> 16) + ((view.getUint32(first + (bit >> 3), true) >>> (bit & 7)) & ((1 << s) - 1));
    if (bit < 0) throw damaged();
  }

  let [newState, againState, backState] = [e & 1023, (e >>> 10) & 1023, (e >>> 20) & 1023];
  if (newState > 63 || againState > 63 || backState > 255) throw damaged();
  bit = bytes * 8 - 7 + ((d >>> 28) & 7);
  let next = 0, back = 0;
  for (let i = 0; i < times; i++) {
    let s = newStates[newState]!, more = (s >> 8) & 255;
    bit -= s & 255;
    let got = (view.getUint32(middle + (bit >> 3), true) >>> (bit & 7)) & ((1 << s) - 1);
    const count = newFrom[newState]! + (got & ((1 << more) - 1));
    newState = (s >> 16) + (got >>> more);

    s = againStates[againState]!; more = (s >> 8) & 255;
    bit -= s & 255;
    got = (view.getUint32(middle + (bit >> 3), true) >>> (bit & 7)) & ((1 << s) - 1);
    const again = againFrom[againState]! + (got & ((1 << more) - 1));
    againState = (s >> 16) + (got >>> more);

    s = backStates[backState]!; more = (s >> 8) & 255;
    bit -= s & 255;
    got = (view.getUint32(middle + (bit >> 3), true) >>> (bit & 7)) & ((1 << s) - 1);
    // 0 is for as far back as the last time.
    back = backFrom[backState]! + (got & ((1 << more) - 1)) || back;
    backState = (s >> 16) + (got >>> more);

    if (bit < 0 || next + count > all || to + count + again > end) throw damaged();
    for (const stop = next + count; next < stop;) out[to++] = fresh[next++]!;
    if (again === 0) continue;
    if (back === 0 || back > to) throw damaged();
    if (again > 32 && back >= again) { out.copyWithin(to, to - back, to - back + again); to += again; } else for (const stop = to + again; to < stop; to++) out[to] = out[to - back]!;
  }
  if (to !== end) throw damaged();
  return middle + bytes;
}

/** LZVN: whole bytes say the same three things. Unpacks from `at` on to `out`, from `to` up to `end`. */
function unpackSmall(input: Uint8Array, at: number, last: number, out: Uint8Array, to: number, end: number): void {
  let back = 0;
  while (to < end) {
    if (at >= last) throw damaged();
    const code = input[at++]!;
    let [count, again] = [0, 0];
    if (code >= 0xe0) {
      // Only one of the two.
      const n = (code & 15) || 16 + (input[at++]! & 255);
      if (code >= 0xf0) again = n; else count = n;
    } else if ((code & 0xe0) === 0xa0) {
      const more = input[at]! | (input[at + 1]! << 8);
      at += 2;
      [count, again, back] = [(code >> 3) & 3, (((code & 7) << 2) | (more & 3)) + 3, more >> 2];
    } else {
      const far = code & 7;
      if (code === 0x0e || code === 0x16) continue; // does nothing
      if ((code & 0x70) === 0x70 || (code & 0xf0) === 0xd0 || (far === 6 && code < 0x40)) throw damaged();
      [count, again] = [code >> 6, ((code >> 3) & 7) + 3];
      // 6 is for as far back as the last time.
      if (far === 7) { back = input[at]! | (input[at + 1]! << 8); at += 2; } else if (far !== 6) back = (far << 8) | input[at++]!;
    }
    if (at + count > last || to + count + again > end) throw damaged();
    for (const stop = to + count; to < stop;) out[to++] = input[at++]!;
    if (again === 0) continue;
    if (back === 0 || back > to) throw damaged();
    if (again > 32 && back >= again) { out.copyWithin(to, to - back, to - back + again); to += again; } else for (const stop = to + again; to < stop; to++) out[to] = out[to - back]!;
  }
}

/** All `size` bytes of a stream of LZFSE. */
export function unpackLzfse(input: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  const view = viewOf(input);
  for (let at = 0, to = 0; to < size;) {
    if (at + 12 > input.length) throw damaged();
    const mark = view.getUint32(at, true);
    const end = to + view.getUint32(at + 4, true);
    if (end > size) throw damaged();
    if (mark === PACKED) at = unpackBlock(input, at, out, to, end);
    else if (mark === SMALL) {
      // What's too little for the other way.
      const next = at + 12 + view.getUint32(at + 8, true);
      if (next > input.length) throw damaged();
      unpackSmall(input, at + 12, next, out, to, end);
      at = next;
    } else if (mark === STORED) {
      const next = at + 8 + end - to;
      if (next > input.length) throw damaged();
      out.set(input.subarray(at + 8, next), to);
      at = next;
    } else throw mark === OLD ? new Unreadable('unknown') : damaged();
    to = end;
  }
  return out;
}

/** All `size` bytes of LZVN that stands by itself. */
export function unpackLzvn(input: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  unpackSmall(input, 0, input.length, out, 0, size);
  return out;
}
