// The .xz format: LZMA2 in blocks, with a list at the end that says how big each one is.
import { damaged, MOST, Unreadable, viewOf } from './archive.js';
import { crc32 } from './crc.js';
import { unmixArm64, unmixX86 } from './filters.js';
import { unpackLzma2 } from './lzma.js';

export const XZ = [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00] as const;
/** How long the checksum of a block is, by its kind. */
const CHECKS = [0, 4, 4, 4, 8, 8, 8, 16, 16, 16, 32, 32, 32, 64, 64, 64];

/** The two kinds that are looked at: the checksum of ZIP files, and the usual one of 64 bits. The others take as long as unpacking does. */
const SHORT = 1, USUAL = 4;
// The one of 64 bits, in halves. Its lowest bit comes first. It's done four bytes at a time, like `crc32`.
const [LOW, HIGH] = [new Int32Array(1024), new Int32Array(1024)];
for (let i = 0; i < 1024; i++) {
  let [low, high] = i < 256 ? [i, 0] : [LOW[i - 256]!, HIGH[i - 256]!];
  for (let k = 0; k < 8; k++) { const isOdd = low & 1; low = (low >>> 1) | (high << 31); high >>>= 1; if (isOdd) { low ^= 0xd7870f42; high ^= 0xc96c5795; } }
  LOW[i] = low;
  HIGH[i] = high;
}
/** Gives the lower half and the upper one. */
function crc64(bytes: Uint8Array): [number, number] {
  const v = viewOf(bytes);
  let low = -1, high = -1, at = 0;
  for (const end = bytes.length - 3; at < end; at += 4) {
    const word = low ^ v.getInt32(at, true);
    const a = 768 + (word & 255), b = 512 + ((word >>> 8) & 255), c = 256 + ((word >>> 16) & 255), d = word >>> 24;
    low = high ^ LOW[a]! ^ LOW[b]! ^ LOW[c]! ^ LOW[d]!;
    high = HIGH[a]! ^ HIGH[b]! ^ HIGH[c]! ^ HIGH[d]!;
  }
  for (; at < bytes.length; at++) { const a = (low ^ bytes[at]!) & 255; low = ((low >>> 8) | (high << 24)) ^ LOW[a]!; high = (high >>> 8) ^ HIGH[a]!; }
  return [~low, ~high];
}

/** `check`: what kind of checksum comes after it. */
interface Block { at: number; packed: number; size: number; check: number }

/** Up to nine bytes of seven bits each, the low ones first. Gives the number and where it ends. */
function number(b: Uint8Array, at: number): [number, number] {
  let value = 0;
  for (let i = 0; i < 9; i++) { const x = b[at + i]; if (x === undefined) throw damaged(); value += (x & 0x7f) * 2 ** (7 * i); if (!(x & 0x80)) { if (!Number.isSafeInteger(value)) throw damaged(); return [value, at + i + 1]; } }
  throw damaged();
}

/** Its blocks, by the list at the end. Several files can follow each other in one. */
function blocksOf(input: Uint8Array): Block[] {
  const v = viewOf(input);
  const all: Block[] = [];
  let end = input.length;
  while (end >= 32) {
    while (end >= 36 && v.getUint32(end - 4, true) === 0) end -= 4;
    if (input[end - 2] !== 0x59 || input[end - 1] !== 0x5a) throw damaged();
    const list = end - 12 - (v.getUint32(end - 8, true) + 1) * 4;
    if (list < 12 || input[list] !== 0) throw damaged();
    const check = input[end - 3]! & 15;
    let [count, p] = number(input, list + 1);
    if (count > MOST.files - all.length) throw damaged();
    const blocks: Block[] = [];
    let bytes = 0;
    for (; count > 0; count--) {
      let [packed, size] = [0, 0];
      [packed, p] = number(input, p);
      [size, p] = number(input, p);
      // One byte holds 7,000 at the very most.
      if (size > packed * 7_100) throw damaged();
      blocks.push({ at: bytes, packed: packed - CHECKS[check]!, size, check });
      bytes += Math.ceil(packed / 4) * 4;
    }
    const start = list - bytes;
    if (start < 12 || XZ.some((b, i) => input[start - 12 + i] !== b)) throw damaged();
    // This goes from the last file to the first one.
    for (const b of blocks.reverse()) { b.at += start; all.push(b); }
    end = start - 12;
  }
  if (end !== 0) throw damaged();
  return all.reverse();
}

function unpackBlock(input: Uint8Array, { at, packed, size, check }: Block, onShare?: (share: number) => void): Uint8Array {
  const v = viewOf(input);
  const head = (input[at]! + 1) * 4;
  if (head < 8 || head > packed || at + packed > input.length || crc32(input.subarray(at, at + head - 4)) !== v.getUint32(at + head - 4, true)) throw damaged();
  const flags = input[at + 1]!;
  let p = at + 2;
  // Both sizes may be written here too. The list has them in any case.
  for (const bit of [0x40, 0x80]) if (flags & bit) [, p] = number(input, p);
  const filters: number[] = [];
  for (let i = 0; i <= (flags & 3); i++) { let [id, length] = [0, 0]; [id, p] = number(input, p); [length, p] = number(input, p); if (length && id !== 0x21) throw new Unreadable('unknown'); p += length; filters.push(id); }
  if (filters.pop() !== 0x21) throw new Unreadable('unknown');
  const out = unpackLzma2(input.subarray(at + head, at + packed), size, onShare);
  if (out.length !== size) throw damaged();
  for (const id of filters.reverse()) { if (id === 0x04) unmixX86(out); else if (id === 0x0a) unmixArm64(out); else throw new Unreadable('unknown'); }
  // The checksum is behind it, at a multiple of four.
  const sum = at + Math.ceil(packed / 4) * 4;
  if (check === SHORT && crc32(out) !== v.getUint32(sum, true)) throw damaged();
  if (check === USUAL) { const [low, high] = crc64(out); if (low !== v.getInt32(sum, true) || high !== v.getInt32(sum + 4, true)) throw damaged(); }
  return out;
}

/** All of it. `most`: how much may come out. */
export function unpackXz(input: Uint8Array, onShare?: (share: number) => void, most: number = MOST.unpacked): Uint8Array {
  const blocks = blocksOf(input);
  const size = blocks.reduce((n, b) => n + b.size, 0);
  if (size > most) throw new Unreadable('too-big');
  if (blocks.length === 1) return unpackBlock(input, blocks[0]!, onShare);
  const out = new Uint8Array(size);
  let at = 0;
  for (const b of blocks) { out.set(unpackBlock(input, b), at); at += b.size; onShare?.(at / size); }
  return out;
}
