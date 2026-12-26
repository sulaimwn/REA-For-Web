// Machine code of Intel and AMD processors, as far as a map needs it: how long each instruction is, whether it calls or
// jumps, and which address it names. Nothing is run or simulated.

/** What an instruction does with the flow of the program. */
export const Flow = { on: 0, call: 1, jump: 2, branch: 3, callAt: 4, jumpAt: 5, ends: 6 } as const;
export type Flow = (typeof Flow)[keyof typeof Flow];

/** The last instruction that was read. One object for all of them: there are millions. */
export interface Step {
  /** In bytes. 0: it isn't an instruction. */
  length: number;
  flow: Flow;
  /** Where a call or a jump goes, as an address. For `callAt` and `jumpAt`, the place that holds where. -1: only known when it runs. */
  to: number;
  /** An address the instruction names, such as that of a text. -1 when it names none. */
  names: number;
  /** A number written into the instruction that may be an address, in 32-bit code and code that's never moved. -1 when there's none. */
  number: number;
}
export const newStep = (): Step => ({ length: 0, flow: Flow.on, to: -1, names: -1, number: -1 });

// For each opcode: 1 has a ModRM byte, 2 an 8-bit number, 4 a 16-bit one, 8 one of 32 bits (16 with the prefix 66),
// 16 a relative address of 32 bits, 32 doesn't exist.
const [MODRM, IMM8, IMM16, IMMZ, REL32, BAD] = [1, 2, 4, 8, 16, 32];
const fill = (table: Uint8Array, value: number, ...codes: (number | [from: number, to: number])[]) => { for (const c of codes) { const [from, to] = typeof c === 'number' ? [c, c] : c; table.fill(value, from, to + 1); } };

const ONE = new Uint8Array(256);
for (let i = 0; i < 0x40; i += 8) { fill(ONE, MODRM, [i, i + 3]); fill(ONE, IMM8, i + 4); fill(ONE, IMMZ, i + 5); }
fill(ONE, MODRM, 0x63, [0x84, 0x8f], [0xd0, 0xd3], [0xd8, 0xdf], [0xfe, 0xff], 0xf6, 0xf7);
fill(ONE, IMMZ, 0x68, 0xa9);
fill(ONE, MODRM | IMMZ, 0x69, 0x81, 0xc7);
fill(ONE, IMM8, 0x6a, [0x70, 0x7f], 0xa8, [0xb0, 0xb7], 0xcd, 0xd4, 0xd5, [0xe0, 0xe7], 0xeb);
fill(ONE, MODRM | IMM8, 0x6b, 0x80, 0x82, 0x83, 0xc0, 0xc1, 0xc6);
fill(ONE, IMM16, 0xc2, 0xca);
fill(ONE, IMM16 | IMM8, 0xc8);
fill(ONE, REL32, 0xe8, 0xe9);
// Only 32-bit code gets here with these: newer instructions start with them.
fill(ONE, MODRM, 0x62, 0xc4, 0xc5);

const TWO = new Uint8Array(256).fill(MODRM);
fill(TWO, 0, [0x05, 0x09], 0x0b, 0x0e, [0x30, 0x37], 0x77, [0xa0, 0xa2], [0xa8, 0xaa], [0xc8, 0xcf]);
fill(TWO, REL32, [0x80, 0x8f]);
fill(TWO, MODRM | IMM8, 0x0f, [0x70, 0x73], 0xa4, 0xac, 0xba, 0xc2, [0xc4, 0xc6]);
fill(TWO, BAD, 0x04, 0x0a, 0x0c, [0x24, 0x27], 0x36, 0x39, [0x3b, 0x3f]);

/**
 * Reads the instruction at `at`, which is at `address` when the program runs, into `step`. `is64`: code for 64 bits.
 */
export function readX86(b: Uint8Array, at: number, end: number, address: number, is64: boolean, step: Step): void {
  step.length = 0; step.flow = Flow.on; step.to = step.names = step.number = -1;
  let p = at;
  let is16 = false;
  let short = false;
  let rex = 0;
  // Prefixes, in any order. Compilers put at most a few, and no instruction is longer than 15 bytes.
  for (; ; p++) {
    if (p >= end || p - at > 14) return;
    const c = b[p]!;
    if (c === 0x66) is16 = true;
    else if (c === 0x67) short = true;
    else if (c === 0xf0 || c === 0xf2 || c === 0xf3 || c === 0x2e || c === 0x36 || c === 0x3e || c === 0x26 || c === 0x64 || c === 0x65) { /* says nothing here */ }
    else break;
  }
  if (is64 && (b[p]! & 0xf0) === 0x40) rex = b[p++]!;
  let op = b[p++]!;
  let map = 1;
  let shape: number;
  const next = b[p]!;
  const isVex = is64 || (next & 0xc0) === 0xc0;
  if ((op === 0xc5 || op === 0xc4 || op === 0x62) && isVex) {
    // Newer instructions pack their prefixes: two, three or four bytes, then the opcode.
    map = op === 0xc5 ? 1 : next & (op === 0x62 ? 7 : 31);
    p += op === 0xc5 ? 1 : op === 0xc4 ? 2 : 3;
    op = b[p++]!;
    if (map < 1 || map > 7) return;
    shape = map === 1 ? (op === 0x77 ? 0 : TWO[op]! === (MODRM | IMM8) ? MODRM | IMM8 : MODRM) : map === 3 ? MODRM | IMM8 : MODRM;
    op = -1;
  } else if (op === 0x0f) {
    op = b[p++]!;
    if (op === 0x38) { p++; shape = MODRM; op = -1; } else if (op === 0x3a) { p++; shape = MODRM | IMM8; op = -1; } else { shape = TWO[op]!; op += 0x100; }
  } else {
    if (op === 0x8f && (next & 0x38) !== 0 && (next & 31) >= 8) { map = next & 31; p += 3; shape = map === 8 ? MODRM | IMM8 : map === 10 ? MODRM | IMMZ : MODRM; op = -1; }
    else shape = ONE[op]!;
    // Codes that 64-bit programs gave up.
    if (is64 && op >= 0 && (op === 0x9a || op === 0xea || op === 0xd4 || op === 0xd5 || op === 0x60 || op === 0x61 || op === 0x82 || op === 0xce || (op < 0x40 && (op & 7) >= 6))) return;
  }
  if (shape & BAD) return;

  let reg = 0;
  /** The place in memory it uses, when that's one fixed address. */
  let place = -1;
  let isRelative = false;
  if (shape & MODRM) {
    if (p >= end) return;
    const m = b[p++]!;
    const [mod, rm] = [m >> 6, m & 7];
    reg = (m >> 3) & 7;
    if (mod !== 3) {
      if (short && !is64) p += mod === 1 ? 1 : mod === 2 || rm === 6 ? 2 : 0;
      else {
        let base = rm;
        let index = false;
        if (rm === 4) { const sib = b[p++]!; base = sib & 7; index = (sib & 0x38) !== 0x20 || (rex & 2) !== 0; }
        if (mod === 1) p++;
        else if (mod === 2 || base === 5) {
          if (mod === 0 && !(rm === 4 && index)) { place = u32(b, p); isRelative = is64 && rm !== 4; }
          else if (mod === 0 && !is64) step.number = u32(b, p); // `table[eax * 4]`
          p += 4;
        }
      }
    }
  }
  let number = -1;
  if (shape & IMM8) p++;
  if (shape & IMM16) p += 2;
  if (shape & IMMZ) { if (is16) p += 2; else { number = u32(b, p); p += 4; } }
  if (op === 0xf6 && reg < 2) p++;
  else if (op === 0xf7 && reg < 2) p += is16 ? 2 : 4;
  else if (op >= 0xb8 && op <= 0xbf) { if (rex & 8) { number = u32(b, p) + (u32(b, p + 4)) * 0x100000000; p += 8; } else if (is16) p += 2; else { number = u32(b, p); p += 4; } }
  else if (op >= 0xa0 && op <= 0xa3) { if (!is64 && !short) place = u32(b, p); p += is64 ? (short ? 4 : 8) : short ? 2 : 4; }
  else if (op === 0x9a || op === 0xea) p += is16 ? 4 : 6;
  let relative = 0;
  if (shape & REL32) { relative = i32(b, p); p += 4; } else if (op === 0xeb || (op >= 0x70 && op <= 0x7f) || (op >= 0xe0 && op <= 0xe3)) relative = (b[p - 1]! << 24) >> 24;
  if (p > end) return;
  step.length = p - at;
  const after = address + step.length;
  if (place !== -1) place = isRelative ? after + (place | 0) : place;
  if (number !== -1) step.number = number;

  switch (op) {
    case 0xe8: step.flow = Flow.call; step.to = after + relative; break;
    case 0xe9: case 0xeb: step.flow = Flow.jump; step.to = after + relative; break;
    case 0xc3: case 0xc2: case 0xcb: case 0xca: case 0xcf: case 0xf4: case 0xcc: case 0x10b: step.flow = Flow.ends; break;
    case 0xff:
      if (reg === 2 || reg === 3) { step.flow = Flow.callAt; step.to = place; } else if (reg === 4 || reg === 5) { step.flow = Flow.jumpAt; step.to = place; } else step.names = place;
      break;
    default:
      if ((op >= 0x70 && op <= 0x7f) || (op >= 0xe0 && op <= 0xe3) || (op >= 0x180 && op <= 0x18f)) { step.flow = Flow.branch; step.to = after + relative; }
      else step.names = place;
  }
  // Addresses of 32 bits start over at the end.
  if (!is64 && step.flow !== Flow.on && step.flow !== Flow.callAt && step.flow !== Flow.jumpAt && step.to !== -1) step.to >>>= 0;
}

const u32 = (b: Uint8Array, p: number) => (b[p]! | (b[p + 1]! << 8) | (b[p + 2]! << 16)) + b[p + 3]! * 0x1000000;
const i32 = (b: Uint8Array, p: number) => b[p]! | (b[p + 1]! << 8) | (b[p + 2]! << 16) | (b[p + 3]! << 24);
