// Packers rewrite programs a little before they pack them: the places that calls and jumps lead to become absolute, so
// that the same place looks the same everywhere. These put them back, in place. Written after the public-domain code of
// the LZMA SDK and XZ Utils, which is the only description there is.
import { damaged } from './archive.js';

/** The highest byte of a place that's near enough to have been rewritten. */
const isNear = (b: number): boolean => b === 0 || b === 0xff;

/** x86 and x64: E8 and E9 begin a call and a jump, and the four bytes after them say where to. */
export function unmixX86(b: Uint8Array): Uint8Array {
  const SHIFT = [0, 1, 2, 2, 3];
  const end = b.length - 5;
  // What the bytes right before looked like. Some places can't tell whether they were rewritten without it.
  let [mask, last] = [0, -5];
  for (let at = 0; at <= end;) {
    if ((b[at]! & 0xfe) !== 0xe8) { at++; continue; }
    const gap = at - last;
    last = at;
    if (gap > 5) mask = 0; else for (let i = 0; i < gap; i++) mask = (mask & 0x77) << 1;
    const before = mask >> 1;
    if (!isNear(b[at + 4]!) || before > 4 || before === 3) {
      mask |= isNear(b[at + 4]!) ? 0x11 : 1;
      at++;
      continue;
    }
    let from = (b[at + 4]! << 24) | (b[at + 3]! << 16) | (b[at + 2]! << 8) | b[at + 1]!;
    let to: number;
    for (;;) {
      to = (from - (at + 5)) | 0;
      if (mask === 0) break;
      const bits = SHIFT[before]! * 8;
      if (!isNear((to >>> (24 - bits)) & 0xff)) break;
      from = to ^ ((bits === 0 ? 0 : 1 << (32 - bits)) - 1);
    }
    b[at + 1] = to; b[at + 2] = to >> 8; b[at + 3] = to >> 16; b[at + 4] = to & 0x1000000 ? 0xff : 0;
    at += 5;
    mask = 0;
  }
  return b;
}

/** ARM64: calls (BL), and the addresses of data that's near (ADRP). */
export function unmixArm64(b: Uint8Array): Uint8Array {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let at = 0; at + 4 <= b.length; at += 4) {
    const code = v.getUint32(at, true);
    if (code >>> 26 === 0x25) v.setUint32(at, (0x94000000 | ((code - (at >>> 2)) & 0x03ffffff)) >>> 0, true);
    else if ((code & 0x9f000000) >>> 0 === 0x90000000) {
      const from = ((code >>> 29) & 3) | ((code >>> 3) & 0x1ffffc);
      if ((from + 0x20000) & 0x1c0000) continue;
      const to = from - (at >>> 12);
      v.setUint32(at, ((code & 0x9000001f) | ((to & 3) << 29) | ((to & 0x3fffc) << 3) | (to & 0x20000 ? 0xe00000 : 0)) >>> 0, true);
    }
  }
  return b;
}

/** x86 and x64 in four pieces: the code, where its calls lead, where its jumps lead, and which of them were taken out. Gives the first `size` bytes. */
export function unmixBcj2(main: Uint8Array, calls: Uint8Array, jumps: Uint8Array, marks: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  const chances = new Uint16Array(258).fill(1024);
  if (marks.length < 5) throw damaged();
  let code = ((marks[1]! << 24) | (marks[2]! << 16) | (marks[3]! << 8) | marks[4]!) >>> 0;
  let [range, mark, from, call, jump, at, before] = [0xffffffff, 5, 0, 0, 0, 0, 0];
  while (at < size) {
    if (from >= main.length) throw damaged();
    const b = main[from++]!;
    out[at++] = b;
    const isJump = (b & 0xfe) === 0xe8;
    if (!isJump && !(before === 0x0f && (b & 0xf0) === 0x80)) { before = b; continue; }
    if (at === size) break;
    const i = b === 0xe8 ? before : b === 0xe9 ? 256 : 257;
    const p = chances[i]!;
    const bound = (range >>> 11) * p;
    const taken = code >= bound;
    if (taken) { range -= bound; code -= bound; chances[i] = p - (p >> 5); } else { range = bound; chances[i] = p + ((2048 - p) >> 5); }
    if (range < 0x1000000) { range = (range << 8) >>> 0; code = ((code << 8) | marks[mark++]!) >>> 0; }
    if (!taken) { before = b; continue; }
    const [list, k] = b === 0xe8 ? [calls, call] : [jumps, jump];
    if (k + 4 > list.length) throw damaged();
    if (b === 0xe8) call += 4; else jump += 4;
    const to = (((list[k]! << 24) | (list[k + 1]! << 16) | (list[k + 2]! << 8) | list[k + 3]!) - (at + 4)) | 0;
    for (let n = 0; n < 4 && at < size; n++) out[at++] = to >> (8 * n);
    before = (to >>> 24) & 0xff;
  }
  return out;
}
