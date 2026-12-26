// Android's build tool folds many small classes into one to save space: every button's code in one `onClick`, with a
// number that says which of them an object is. Read as one, each button would seem to do what all of them do. This finds
// such functions, and which of their instructions belong to which number.
import { type Dex, LENGTH, type Members, tableLength } from './dex.js';

const FINAL = 0x10;
const MOST = { head: 14, cases: 1_024 };

export const signed = (n: number) => (n << 16) >> 16;
export const stepOf = (u16: Uint16Array, i: number): number => { const word = u16[i]!; return (word & 0xff) === 0 && word !== 0 ? Math.max(1, tableLength(u16, i)) : LENGTH[word & 0xff]!; };
/** Which register an instruction writes. -1 for none. */
export function writes(u16: Uint16Array, i: number): number {
  const word = u16[i]!, op = word & 0xff;
  if (op === 0x03 || op === 0x06 || op === 0x09) return u16[i + 1]!;
  if (op === 0x01 || op === 0x04 || op === 0x07 || op === 0x12 || op === 0x20 || op === 0x21 || op === 0x23 || (op >= 0x52 && op <= 0x58) || (op >= 0x7b && op <= 0x8f) || (op >= 0xb0 && op <= 0xd7)) return (word >> 8) & 0xf;
  return op === 0x02 || op === 0x05 || op === 0x08 || (op >= 0x0a && op <= 0x0d) || (op >= 0x13 && op <= 0x1c) || op === 0x22 || (op >= 0x2d && op <= 0x31) || (op >= 0x44 && op <= 0x4a) || (op >= 0x60 && op <= 0x66) || (op >= 0x90 && op <= 0xaf) || (op >= 0xd8 && op <= 0xe2) || op >= 0xfe ? word >> 8 : -1;
}
/** The whole number an instruction puts in a register. Null for any other. */
export function numberIn(u16: Uint16Array, i: number): number | null {
  const word = u16[i]!, op = word & 0xff;
  return op === 0x12 ? (word << 16) >> 28 : op === 0x13 ? signed(u16[i + 1]!) : op === 0x14 ? u16[i + 1]! | (u16[i + 2]! << 16) : op === 0x15 ? u16[i + 1]! << 16 : null;
}
/** The places a switch goes to, each with its number. */
function choices(u16: Uint16Array, i: number, start: number, end: number): [value: number, to: number][] {
  const t = i + (u16[i + 1]! | (u16[i + 2]! << 16));
  if (t <= start || t >= end || (u16[t] !== 0x0100 && u16[t] !== 0x0200)) return [];
  const count = Math.min(u16[t + 1]!, MOST.cases);
  const long = (at: number) => u16[at]! | (u16[at + 1]! << 16);
  return Array.from({ length: count }, (_, k): [number, number] => (u16[t] === 0x0100 ? [long(t + 2) + k, i + long(t + 4 + k * 2)] : [long(t + 2 + k * 2), i + long(t + 2 + u16[t + 1]! * 2 + k * 2)]));
}
/** Where an instruction may go on, besides the next one. */
export function jumps(u16: Uint16Array, i: number, start: number, end: number): number[] {
  const word = u16[i]!, op = word & 0xff;
  if (op === 0x28) return [i + ((word << 16) >> 24)];
  if (op === 0x29) return [i + signed(u16[i + 1]!)];
  if (op === 0x2a) return [i + (u16[i + 1]! | (u16[i + 2]! << 16))];
  if (op >= 0x32 && op <= 0x3d) return [i + signed(u16[i + 1]!)];
  return op === 0x2b || op === 0x2c ? choices(u16, i, start, end).map(([, to]) => to) : [];
}
export const endsHere = (op: number) => (op >= 0x0e && op <= 0x11) || op === 0x27 || (op >= 0x28 && op <= 0x2a);

/** For stretches of instructions, where an error in them is caught. */
function catches(dex: Dex, code: number): { from: number; end: number; to: number[] }[] {
  const { view: v, u8 } = dex;
  const [tries, length] = [v.getUint16(code + 6, true), v.getUint32(code + 12, true)];
  if (!tries) return [];
  const p = code + 16 + length * 2 + (length & 1 ? 2 : 0);
  const list = p + tries * 8;
  let q = 0;
  const number = () => { let n = 0; for (let s = 0; s < 35; s += 7) { const b = u8[q++] ?? 0; n |= (b & 0x7f) << s; if (!(b & 0x80)) break; } return n >>> 0; };
  const withSign = () => { let n = 0, s = 0, b = 0; do { b = u8[q++] ?? 0; n |= (b & 0x7f) << s; s += 7; } while (b & 0x80 && s < 35); return s < 32 && b & 0x40 ? n | (-1 << s) : n; };
  return Array.from({ length: tries }, (_, k) => {
    const from = v.getUint32(p + k * 8, true);
    q = list + v.getUint16(p + k * 8 + 6, true);
    const size = withSign();
    const to: number[] = [];
    for (let h = 0; h < Math.min(Math.abs(size), 64); h++) { number(); to.push(number()); }
    if (size <= 0) to.push(number());
    return { from, end: from + v.getUint16(p + k * 8 + 4, true), to };
  });
}

/** `id`: the number of the class it was before, or null for every number that isn't told apart. `has`: the places of its instructions. */
export interface Case { id: number | null; has: ReadonlySet<number> }

/** The whole numbers that an object keeps and only its constructors set. One of them may say what it was: `$r8$classId`, before its name was cut. */
export const markersOf = (dex: Dex, fields: Members['fields']): ReadonlySet<number> => new Set(fields.filter((f) => f.flags & FINAL && dex.type(dex.fieldHolds(f.row)) === 'I').map((f) => f.row));

/** The cases of a function that starts by asking which class its object was. Null for any other function. */
export function casesOf(dex: Dex, markers: ReadonlySet<number>, code: number): { field: number; cases: Case[] } | null {
  const { u16 } = dex;
  const start = (code + 16) >> 1;
  const end = Math.min(u16.length, start + (u16[start - 2]! + u16[start - 1]! * 65_536));
  const self = u16[start - 8]! - u16[start - 7]!;
  let register = -1, field = -1;
  /** Small numbers it's compared with: `if (this.a == 1)`. */
  const known = new Map<number, number>();
  const found: [id: number | null, entry: number][] = [];
  let at = start;
  for (let k = 0; at < end && k < MOST.head; k++) {
    const word = u16[at]!, op = word & 0xff;
    if (register === -1 && op === 0x52 && word >> 12 === self) {
      if (!markers.has(u16[at + 1]!)) return null;
      register = (word >> 8) & 0xf;
      field = u16[at + 1]!;
    } else if (register !== -1 && (op === 0x2b || op === 0x2c) && word >> 8 === register) {
      found.push(...choices(u16, at, start, end), [null, at + 3]);
      break;
    } else if (register !== -1 && (op === 0x38 || op === 0x39) && word >> 8 === register) {
      const there = at + signed(u16[at + 1]!);
      found.push([0, op === 0x38 ? there : at + 2]);
      if (op === 0x39) { found.push([null, there]); break; }
      at += 2;
      if (!isAsking(u16, at, end, register)) { found.push([null, at]); break; }
      continue;
    } else if (register !== -1 && (op === 0x32 || op === 0x33) && (((word >> 8) & 0xf) === register || word >> 12 === register)) {
      const other = ((word >> 8) & 0xf) === register ? word >> 12 : (word >> 8) & 0xf;
      const value = known.get(other);
      if (value === undefined) return null;
      const there = at + signed(u16[at + 1]!);
      found.push([value, op === 0x32 ? there : at + 2]);
      if (op === 0x33) { found.push([null, there]); break; }
      at += 2;
      if (!isAsking(u16, at, end, register)) { found.push([null, at]); break; }
      continue;
    } else if ((op >= 0x6e && op <= 0x78) || endsHere(op) || (op >= 0x2b && op <= 0x3d)) return null;
    const value = numberIn(u16, at);
    const r = writes(u16, at);
    if (r >= 0 && r !== register) { if (value === null) known.delete(r); else known.set(r, value); }
    at += stepOf(u16, at);
  }
  if (found.length < 2) return null;
  const errors = catches(dex, code);
  const head: number[] = [];
  for (let i = start; i <= at && i < end; i += stepOf(u16, i)) head.push(i);
  const cases = found.map(([id, entry]): Case => {
    const has = new Set<number>(head);
    const queue = [entry];
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      for (let i = next; i >= start && i < end && !has.has(i); i += stepOf(u16, i)) {
        has.add(i);
        for (const to of jumps(u16, i, start, end)) if (!has.has(to)) queue.push(to);
        for (const e of errors) if (i - start >= e.from && i - start < e.end) for (const to of e.to) if (!has.has(start + to)) queue.push(start + to);
        if (endsHere(u16[i]! & 0xff)) break;
      }
    }
    return { id, has };
  });
  return { field, cases };
}
/** Whether it goes on asking for the same number: a chain of `if`s rather than a switch. */
function isAsking(u16: Uint16Array, at: number, end: number, register: number): boolean {
  for (let k = 0; at < end && k < 3; k++) {
    const word = u16[at]!, op = word & 0xff;
    if ((op === 0x32 || op === 0x33) && (((word >> 8) & 0xf) === register || word >> 12 === register)) return true;
    if ((op === 0x38 || op === 0x39) && word >> 8 === register) return true;
    if (numberIn(u16, at) === null) return false;
    at += stepOf(u16, at);
  }
  return false;
}

/** How a constructor sets that number: always the same one, or the one it's given as its so-manieth word. Null when neither is sure. */
export function markedBy(dex: Dex, code: number, field: number): { is: number } | { word: number } | null {
  const { u16 } = dex;
  const start = (code + 16) >> 1;
  const end = Math.min(u16.length, start + (u16[start - 2]! + u16[start - 1]! * 65_536));
  const given = u16[start - 8]! - u16[start - 7]!;
  /** What's in the registers that were written since the start. Null for something that isn't a plain number. */
  const now = new Map<number, number | null>();
  for (let i = start; i < end; i += stepOf(u16, i)) {
    const word = u16[i]!;
    if ((word & 0xff) === 0x59 && u16[i + 1] === field) { const r = (word >> 8) & 0xf; const value = now.get(r); return typeof value === 'number' ? { is: value } : value === undefined && r > given ? { word: r - given } : null; }
    const r = writes(u16, i);
    if (r >= 0) now.set(r, numberIn(u16, i));
  }
  return null;
}

/** For the calls at these places, the number that their so-manieth argument is. Goes straight through the code, which is how such numbers are written: right before the call. */
export function numbersGiven(u16: Uint16Array, start: number, end: number, wanted: ReadonlyMap<number, number>): Map<number, number | null> {
  const [out, now] = [new Map<number, number | null>(), new Map<number, number>()];
  for (let i = start; i < end && out.size < wanted.size; i += stepOf(u16, i)) {
    const nth = wanted.get(i);
    if (nth !== undefined) {
      const word = u16[i]!;
      const r = (word & 0xff) >= 0x74 ? u16[i + 2]! + nth : nth === 4 ? (word >> 8) & 0xf : (u16[i + 2]! >> (nth * 4)) & 0xf;
      out.set(i, now.get(r) ?? null);
    }
    const r = writes(u16, i);
    if (r >= 0) { const value = numberIn(u16, i); if (value === null) now.delete(r); else now.set(r, value); }
  }
  return out;
}
