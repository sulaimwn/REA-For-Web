// LZ4 and LZO1X, which are quicker to unpack than anything else. Images for Linux have their blocks packed with them.
// Written after the public descriptions of both: the one of LZ4's blocks, and the one of LZO's streams that comes with Linux.
// Bytes are copied four at a time, and up to three too many. The next ones go over those, and the last ones have room.
import { damaged, viewOf } from './archive.js';

/** Puts new bytes at a place, up to `to`. The views are of the same bytes. */
function take(input: Uint8Array, packed: DataView, from: number, out: Uint8Array, unpacked: DataView, at: number, to: number): void {
  if (to - at > 64 || from + to - at + 3 > input.length) out.set(input.subarray(from, from + to - at), at);
  else for (; at < to; at += 4, from += 4) unpacked.setInt32(at, packed.getInt32(from, true), true);
}
/** Puts bytes there that were there before, so many back. They can be some of the very ones that this makes. */
export function repeat(out: Uint8Array, unpacked: DataView, at: number, to: number, back: number): void {
  if (back < 4) for (; at < to; at++) out[at] = out[at - back]!;
  else for (; at < to; at += 4) unpacked.setInt32(at, unpacked.getInt32(at - back, true), true);
}

/** The first `size` bytes of a block of LZ4, or all of it when it's over before. */
export function unpackLz4(input: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size + 3);
  const [packed, unpacked, last] = [viewOf(input), viewOf(out), input.length];
  let next = 0, at = 0;
  while (next < last && at < size) {
    // One number says how many new bytes come, and how many come again after them. What doesn't fit goes on in the bytes after it.
    const both = input[next++]!;
    let run = both >> 4;
    if (run === 15) for (let more = 255; more === 255; run += more) { if (next >= last) throw damaged(); more = input[next++]!; }
    if (next + run > last) throw damaged();
    let to = Math.min(size, at + run);
    take(input, packed, next, out, unpacked, at, to);
    at = to;
    next += run;
    // Nothing comes again after the last ones.
    if (next === last || at === size) break;

    if (next + 2 > last) throw damaged();
    const back = input[next]! | (input[next + 1]! << 8);
    next += 2;
    let length = both & 15;
    if (length === 15) for (let more = 255; more === 255; length += more) { if (next >= last) throw damaged(); more = input[next++]!; }
    if (back === 0 || back > at) throw damaged();
    to = Math.min(size, at + length + 4);
    repeat(out, unpacked, at, to, back);
    at = to;
  }
  return out.subarray(0, at);
}

/** The same for LZO1X. */
export function unpackLzo(input: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size + 3);
  const [packed, unpacked, last] = [viewOf(input), viewOf(out), input.length];
  let next = 0, at = 0, back = 0, length = 0;
  // How many new bytes come next. How many came last decides what a low code means.
  let run = 0;
  if (last > 0 && input[0]! > 17) { run = input[0]! - 17; next = 1; }
  while (at < size) {
    if (next + run > last) throw damaged();
    let to = Math.min(size, at + run);
    if (run > 0) take(input, packed, next, out, unpacked, at, to);
    at = to;
    next += run;
    if (at === size) break;
    // There's a mark at the very end, so at least its three bytes are left.
    if (next + 3 > last) throw damaged();
    const code = input[next++]!;
    if (code >= 64) {
      // 3 to 8 bytes, from the last 2 KB.
      length = (code >> 5) + 1;
      back = (input[next++]! << 3) + ((code >> 2) & 7) + 1;
      run = code & 3;
    } else if (code >= 16) {
      // Any number of bytes, from the last 16 KB, or from the 32 KB before those. A length that doesn't fit goes on, and each 0 stands for 255.
      const most = code >= 32 ? 31 : 7;
      length = code & most;
      if (length === 0) { for (length = most; input[next] === 0; next++) length += 255; if (next + 3 > last) throw damaged(); length += input[next++]!; }
      length += 2;
      const far = input[next]! | (input[next + 1]! << 8);
      next += 2;
      back = (far >> 2) + (code >= 32 ? 1 : 0x4000 + ((code & 8) << 11));
      run = far & 3;
      // The mark.
      if (back === 0x4000 && code < 32) break;
    } else if (run === 0) {
      // Four new bytes or more.
      run = code;
      if (run === 0) { for (run = 15; input[next] === 0; next++) run += 255; if (next >= last) throw damaged(); run += input[next++]!; }
      run += 3;
      continue;
    } else {
      // 3 bytes from a little over 2 KB back, or 2 from the last KB.
      const isAfterMany = run > 3;
      length = isAfterMany ? 3 : 2;
      back = (input[next++]! << 2) + (code >> 2) + (isAfterMany ? 0x801 : 1);
      run = code & 3;
    }
    if (back > at) throw damaged();
    to = Math.min(size, at + length);
    repeat(out, unpacked, at, to, back);
    at = to;
  }
  return out.subarray(0, at);
}
