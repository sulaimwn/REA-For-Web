// What tars, packages and single files are packed with: gzip, bzip2, xz, the old .lzma and zstd. The first bytes say which.
import { damaged, MOST, Unreadable, viewOf } from './archive.js';
import { unpackBzip2 } from './bzip2.js';
import { crc32 } from './crc.js';
import { inflateSync } from './inflate.js';
import { Lzma } from './lzma.js';
import { unpackXz, XZ } from './xz.js';
import { unpackZstd, ZSTD } from './zstd.js';

type OnShare = (share: number) => void;
type Unpack = (input: Uint8Array, onShare?: OnShare) => Uint8Array | Promise<Uint8Array>;
const GZIP = [0x1f, 0x8b, 8] as const;
/** How much is unpacked before somebody is told how far it is. */
const PIECE = 8 * 1024 * 1024;

const has = (bytes: Uint8Array, mark: readonly number[], at = 0): boolean => mark.every((b, i) => bytes[at + i] === b);
/** What unpacks something that begins like this. Null when it isn't packed, or in a way that isn't known here. */
export function unpackerFor(head: Uint8Array): Unpack | null {
  if (has(head, GZIP)) return unpackGzip;
  // A block comes next, or the end when there's nothing in it.
  if (has(head, [0x42, 0x5a, 0x68]) && (has(head, [0x31, 0x41, 0x59, 0x26, 0x53, 0x59], 4) || has(head, [0x17, 0x72, 0x45, 0x38, 0x50, 0x90], 4))) return (input) => unpackBzip2(input);
  if (has(head, XZ)) return unpackXz;
  if (has(head, ZSTD) || (head[0]! >> 4 === 5 && has(head, [0x2a, 0x4d, 0x18], 1))) return (input, onShare) => unpackZstd(input, null, onShare);
  return isLzma(head) ? unpackOldLzma : null;
}

/** All of what's packed. Null when it isn't packed, or in a way that isn't known here. */
export async function unpackStream(input: Uint8Array, onShare?: OnShare): Promise<Uint8Array | null> {
  const unpack = unpackerFor(input);
  try { return unpack && await unpack(input, onShare); } catch (e) {
    // What isn't an answer yet is a lack of memory, most likely.
    throw e instanceof Unreadable ? e : new Unreadable(e instanceof RangeError ? 'too-big' : 'damaged');
  }
}

const roomFor = (bytes: number): Uint8Array<ArrayBuffer> => { if (bytes > MOST.unpacked) throw new Unreadable('too-big'); return new Uint8Array(bytes); };

const unpackGzip = async (input: Uint8Array, onShare?: OnShare): Promise<Uint8Array> => await unpackOne(input, onShare) ?? unpackSeveral(input);
/** The web's own way. Null when that isn't all there is, or when it's damaged. */
async function unpackOne(input: Uint8Array, onShare?: OnShare): Promise<Uint8Array | null> {
  if (input.length < 18) return null;
  // The last four bytes say how much comes out, unless it was cut short.
  const size = viewOf(input).getUint32(input.length - 4, true);
  let out = roomFor(size <= Math.min(MOST.unpacked, input.length * 1_032) ? size : Math.min(MOST.unpacked, input.length * 4));
  let next = 0;
  const packed = new ReadableStream<Uint8Array<ArrayBuffer>>({ pull(to) { to.enqueue(input.subarray(next, next += 262_144) as Uint8Array<ArrayBuffer>); if (next >= input.length) to.close(); } });
  const reader = packed.pipeThrough(new DecompressionStream('gzip')).getReader();
  for (let at = 0, told = 0;;) {
    const piece = await reader.read().catch(() => null);
    if (!piece) return null;
    if (piece.done) return out.subarray(0, at);
    const end = at + piece.value.length;
    if (end > out.length) { const more = roomFor(Math.max(end, Math.min(MOST.unpacked, out.length * 2))); more.set(out.subarray(0, at)); out = more; }
    out.set(piece.value, at);
    at = end;
    if (at - told >= PIECE) { told = at; onShare?.(at / out.length); }
  }
}
/** Several can follow each other, and something else may follow them. The web doesn't say where one ends, and leaves out some of it when anything follows. */
function unpackSeveral(input: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  let [at, total] = [0, 0];
  while (has(input, GZIP, at)) {
    // There may be a name in front, and a comment, and more.
    const flags = input[at + 3]!;
    at += 10;
    if (flags & 4) at += 2 + (input[at]! | (input[at + 1]! << 8));
    for (const text of [8, 16]) if (flags & text) { at = input.indexOf(0, at) + 1; if (at === 0) throw damaged(); }
    if (flags & 2) at += 2;
    // How long it is and how much comes out isn't said, so more and more of what's there is tried.
    let part: Uint8Array | null = null;
    for (let size = 131_072; !part; size *= 4) {
      const most = Math.min(size, MOST.unpacked - total + 1);
      try { part = inflateSync(input.subarray(at, at + size), most); } catch (e) { if (at + size >= input.length) throw e; }
      if (part?.length === most) { if (most < size) throw new Unreadable('too-big'); part = null; }
    }
    parts.push(part.slice());
    total += part.length;
    // It ends with its checksum and its size, and the last block may be filled up with zeros.
    const end = new Uint32Array([crc32(part), part.length]);
    at = indexOf(input, new Uint8Array(end.buffer), at) + 8;
    while (input[at] === 0) at++;
  }
  const out = roomFor(total);
  let to = 0;
  for (const part of parts) { out.set(part, to); to += part.length; }
  return out;
}
function indexOf(input: Uint8Array, bytes: Uint8Array, from: number): number {
  for (let at = from; (at = input.indexOf(bytes[0]!, at)) >= 0; at++) if (bytes.every((b, i) => input[at + i] === b)) return at;
  throw damaged();
}

/** The old format has no mark, only its settings: how far back it looks, which is a round number, and how much comes out. */
function isLzma(head: Uint8Array): boolean {
  if (head.length < 18 || head[0]! >= 225 || head[13] !== 0) return false;
  const [far, high] = [viewOf(head).getUint32(1, true), viewOf(head).getUint32(9, true)];
  return far >= 4096 && /^1?10*$|^1{32}$/u.test(far.toString(2)) && (high < 64 || high === 0xffffffff);
}
function unpackOldLzma(input: Uint8Array, onShare?: OnShare): Uint8Array {
  const [low, high] = [viewOf(input).getUint32(5, true), viewOf(input).getUint32(9, true)];
  const size = high === 0xffffffff ? null : high * 2 ** 32 + low;
  // One byte holds 7,000 at the very most.
  if (size !== null && size > input.length * 7_100) throw damaged();
  const to = new Lzma(roomFor(size ?? Math.min(MOST.unpacked, input.length * 4)));
  to.setUp(input[0]!);
  to.begin(input, 13);
  while (!to.isOver && to.at !== size) {
    if (to.at === to.out.length) { if (to.at === MOST.unpacked) throw new Unreadable('too-big'); to.grow(Math.min(MOST.unpacked, to.at * 2)); }
    to.run(Math.min(to.out.length, to.at + PIECE));
    onShare?.(to.read / input.length);
  }
  if (size !== null && to.at !== size) throw damaged();
  return to.out.subarray(0, to.at);
}
