// Texts in a compiled program: the ones its code names, and any others worth showing.
import type { Area } from './image.js';

const LONGEST = 1_024;
const isPlain = (c: number) => (c >= 0x20 && c < 0x7f) || c === 9 || c === 10 || c === 13;

/**
 * The text at a place, one or two bytes a letter, up to its zero. Null when there's something else. `until`: Rust and Go
 * write their texts one after another without a zero, so one ends where the next that's named starts.
 */
export function textAt({ bytes, from }: Area, address: number, until = Infinity): string | null {
  const at = address - from;
  if (at < 0 || at + 4 > bytes.length || !isPlain(bytes[at]!)) return null;
  const wide = bytes[at + 1] === 0 && (address & 1) === 0;
  let out = '';
  for (let p = at; p + (wide ? 1 : 0) < bytes.length && out.length < LONGEST; p += wide ? 2 : 1) {
    if (p + from >= until) return out.length >= 3 ? out : null;
    const c = wide ? bytes[p]! | (bytes[p + 1]! << 8) : bytes[p]!;
    if (c === 0) return out.length >= 3 ? out : null;
    if (wide ? c < 0x20 && !isPlain(c) : !isPlain(c) && c < 0x80) return null;
    out += String.fromCharCode(c);
  }
  return null;
}

/** Every text of at least six plain letters, with where it is. `isWhole`: a zero ends it, so nothing else ran into it. */
export function* textsIn({ bytes, from }: Area): Generator<{ at: number; text: string; isWhole: boolean }> {
  const make = (start: number, end: number, step: number) => { let out = ''; for (let p = start; p < end && out.length < LONGEST; p += step) out += String.fromCharCode(bytes[p]!); return out; };
  for (let p = 0; p < bytes.length;) {
    if (!isPlain(bytes[p]!)) { p++; continue; }
    let end = p;
    if (bytes[p + 1] === 0) {
      while (end + 1 < bytes.length && isPlain(bytes[end]!) && bytes[end + 1] === 0) end += 2;
      if (end - p >= 12) { yield { at: from + p, text: make(p, end, 2), isWhole: bytes[end] === 0 && bytes[end + 1] === 0 }; p = end; continue; }
      p++;
      continue;
    }
    while (end < bytes.length && isPlain(bytes[end]!)) end++;
    if (end - p >= 6) yield { at: from + p, text: make(p, end, 1), isWhole: bytes[end] === 0 };
    p = end;
  }
}

/** Where some bytes are first found. */
export function indexOfBytes(bytes: Uint8Array, what: Uint8Array, from = 0): number {
  const first = what[0]!;
  for (let p = bytes.indexOf(first, from); p !== -1 && p + what.length <= bytes.length; p = bytes.indexOf(first, p + 1)) {
    let i = 1;
    while (i < what.length && bytes[p + i] === what[i]) i++;
    if (i === what.length) return p;
  }
  return -1;
}
