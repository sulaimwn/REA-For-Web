// bzip2, written after the format's public description. Installers made with NSIS have a shorter kind of it, without the
// marks at the start of the file and of each block.
import { damaged, MOST, Unreadable } from './archive.js';

/** The most that one block holds. */
const BLOCK = 900_000;

// For the checksum of a block. It's the one of ZIP files with the highest bit first, and also done four bytes at a time.
const SUMS = new Int32Array(1024);
for (let i = 0; i < 1024; i++) { let c = i < 256 ? i << 24 : SUMS[i - 256]!; for (let k = 0; k < 8; k++) c = c < 0 ? (c << 1) ^ 0x04c11db7 : c << 1; SUMS[i] = c; }
function sumOf(bytes: Uint8Array): number {
  let [sum, at] = [-1, 0];
  for (const end = bytes.length - 3; at < end; at += 4) {
    sum ^= (bytes[at]! << 24) | (bytes[at + 1]! << 16) | (bytes[at + 2]! << 8) | bytes[at + 3]!;
    sum = SUMS[768 + (sum >>> 24)]! ^ SUMS[512 + ((sum >>> 16) & 255)]! ^ SUMS[256 + ((sum >>> 8) & 255)]! ^ SUMS[sum & 255]!;
  }
  for (; at < bytes.length; at++) sum = (sum << 8) ^ SUMS[(sum >>> 24) ^ bytes[at]!]!;
  return ~sum;
}

/** Reads bits, the highest first. */
class Bits {
  private held = 0;
  private count = 0;
  constructor(private readonly input: Uint8Array, private at = 0) {}
  get(n: number): number {
    let out = 0;
    while (n > 0) {
      if (this.count === 0) { const b = this.input[this.at++]; if (b === undefined) throw damaged(); this.held = b; this.count = 8; }
      const some = Math.min(n, this.count);
      out = (out << some) | ((this.held >> (this.count - some)) & ((1 << some) - 1));
      this.count -= some;
      n -= some;
    }
    return out;
  }
  /** Where the next whole byte is. */
  rest(): number { this.count = 0; return this.at; }
}

/** How the codes of one table are told apart: for each length, the last code of that length and where its symbols begin. */
interface Codes { limit: Int32Array; base: Int32Array; symbols: Uint16Array; shortest: number }
function codesOf(lengths: Uint8Array): Codes {
  const symbols = new Uint16Array(lengths.length);
  const [limit, base] = [new Int32Array(22).fill(-1), new Int32Array(22)];
  let [n, code, shortest] = [0, 0, 0];
  for (let length = 1; length <= 20; length++) {
    base[length] = n - code;
    for (let s = 0; s < lengths.length; s++) if (lengths[s] === length) { symbols[n++] = s; code++; shortest ||= length; }
    limit[length] = code - 1;
    code <<= 1;
  }
  return { limit, base, symbols, shortest: shortest || 1 };
}

/** One block, up to where its bytes are in the order that they were sorted in. Gives how many there are. */
function sorted(bits: Bits, into: Uint32Array): number {
  const groups = bits.get(16);
  const used: number[] = [];
  for (let g = 0; g < 16; g++) if (groups & (0x8000 >> g)) { const some = bits.get(16); for (let i = 0; i < 16; i++) if (some & (0x8000 >> i)) used.push(g * 16 + i); }
  const [tables, chosen] = [bits.get(3), bits.get(15)];
  if (!used.length || tables < 2 || tables > 6 || !chosen) throw damaged();
  const order = Array.from({ length: tables }, (_, i) => i);
  const which = Uint8Array.from({ length: chosen }, () => { let j = 0; while (bits.get(1)) if (++j >= tables) throw damaged(); const [t] = order.splice(j, 1); order.unshift(t!); return t!; });
  const symbols = used.length + 2;
  const codes = Array.from({ length: tables }, () => {
    let length = bits.get(5);
    return codesOf(Uint8Array.from({ length: symbols }, () => { for (;;) { if (length < 1 || length > 20) throw damaged(); if (!bits.get(1)) return length; length += bits.get(1) ? -1 : 1; } }));
  });
  const recent = Uint8Array.from(used);
  let [n, group, left, run, step] = [0, 0, 0, 0, 1];
  let table = codes[0]!;
  for (;;) {
    if (left === 0) { if (group >= chosen) throw damaged(); table = codes[which[group++]!]!; left = 50; }
    left--;
    let length = table.shortest;
    let code = bits.get(length);
    while (code > table.limit[length]!) { if (++length > 20) throw damaged(); code = (code << 1) | bits.get(1); }
    const symbol = table.symbols[code + table.base[length]!]!;
    // Two symbols count how often the last byte comes again, as a number whose digits are 1 and 2.
    if (symbol < 2) { run += step << symbol; step *= 2; if (run > BLOCK) throw damaged(); continue; }
    if (run) { if (n + run > into.length) throw damaged(); into.fill(recent[0]!, n, n + run); n += run; run = 0; step = 1; }
    if (symbol === symbols - 1) return n;
    if (n >= into.length) throw damaged();
    const b = recent[symbol - 1]!;
    recent.copyWithin(1, 0, symbol - 1);
    recent[0] = b;
    into[n++] = b;
  }
}

/** `bare`: the shorter kind, which has no checksums either. `size`: how much comes out, where that's known; no more than that is unpacked. `most`: how much may come out otherwise. */
export function unpackBzip2(input: Uint8Array, size: number | null = null, bare = false, most: number = MOST.unpacked): Uint8Array {
  let bits = new Bits(input);
  let out = new Uint8Array(size ?? Math.min(most, Math.max(BLOCK, input.length * 4)));
  const links = new Uint32Array(BLOCK);
  let [at, sums] = [0, 0];
  const room = (n: number) => { if (at + n <= out.length) return; if (size !== null) throw damaged(); if (at + n > most) throw new Unreadable('too-big'); const more = new Uint8Array(Math.min(most, Math.max(out.length * 2, at + n))); more.set(out.subarray(0, at)); out = more; };
  const mark = () => { if (bits.get(24) !== 0x425a68 || bits.get(8) - 0x31 > 8) throw damaged(); };
  if (!bare) mark();
  while (size === null || at < size) {
    let sum = 0;
    if (bare) { const b = bits.get(8); if (b === 0x17) break; if (b !== 0x31) throw damaged(); } else {
      const [high, low] = [bits.get(24), bits.get(24)];
      sum = (bits.get(16) << 16) | bits.get(16);
      if (high === 0x177245 && low === 0x385090) {
        // This one is made of those of all blocks.
        if (sum !== sums) throw damaged();
        sums = 0;
        // Several can follow each other, as when many threads packed one file.
        const next = bits.rest();
        if (next + 14 > input.length || input[next] !== 0x42 || input[next + 1] !== 0x5a) break;
        bits = new Bits(input, next);
        mark();
        continue;
      }
      if (high !== 0x314159 || low !== 0x265359) throw damaged();
      if (bits.get(1)) throw new Unreadable('unknown'); // stirred up, which nothing has done for decades
    }
    const first = bits.get(24);
    const n = sorted(bits, links);
    if (n === 0) continue;
    if (first >= n) throw damaged();
    // Back into the order they came in: each byte says where the next one is.
    const starts = new Uint32Array(257);
    for (let i = 0; i < n; i++) starts[(links[i]! & 0xff) + 1]!++;
    for (let i = 1; i < 257; i++) starts[i]! += starts[i - 1]!;
    for (let i = 0; i < n; i++) { const b = links[i]! & 0xff; links[starts[b]!++]! |= i << 8; }
    let place = links[first]! >>> 8;
    // Four of the same are followed by how many more there are.
    let [same, last] = [0, -1];
    const start = at;
    for (let i = 0; i < n; i++) {
      const b = links[place]! & 0xff;
      place = links[place]! >>> 8;
      if (same === 4) { room(b); out.fill(last, at, at + b); at += b; same = 0; last = -1; continue; }
      if (b === last) same++; else { same = 1; last = b; }
      if (at >= out.length) { if (size !== null) return out; room(1); }
      out[at++] = b;
    }
    if (!bare && sumOf(out.subarray(start, at)) !== sum) throw damaged();
    sums = ((sums << 1) | (sums >>> 31)) ^ sum;
  }
  if (size !== null && at !== size) throw damaged();
  return at === out.length ? out : out.subarray(0, at);
}
