// Go keeps a list of all its functions in every program, for its own error messages. It's still there when a program was
// stripped of its symbols. The layout has changed four times (debug/gosym/pclntab.go in Go's sources).
import type { Area, Image } from './image.js';

const MOST = { functions: 2_000_000, name: 400 };
const MAGIC = new Map([[0xfffffff1, 1.2], [0xfffffff0, 1.18], [0xfffffffa, 1.16], [0xfffffffb, 1.02]]);

/** Where each function starts and what it's called, e.g. `net/http.(*Client).Do`. Null when it's not a Go program. */
export function goFunctions(image: Image): Map<number, string> | null {
  for (const area of image.areas) {
    const { bytes } = area;
    // The list starts with a number that says its layout, two zeros, the smallest step between instructions, and the size of an address.
    for (let p = bytes.indexOf(0xff); p !== -1 && p + 72 < bytes.length; p = bytes.indexOf(0xff, p + 1)) {
      const at = p - 1;
      if (at < 0 || bytes[p + 1] !== 0xff || bytes[p + 2] !== 0xff || bytes[p + 3] !== 0 || bytes[p + 4] !== 0 || at % 4 !== 0 || ![1, 2, 4].includes(bytes[p + 5]!) || (bytes[p + 6] !== 8 && bytes[p + 6] !== 4)) continue;
      const read = listAt(image, area, at);
      if (read) return read;
    }
  }
  return null;
}

/**
 * `github.com/evanw/esbuild/internal/js_parser.(*parser).visit` as its package and the name people use in it:
 * `js_parser.parser.visit`.
 */
export function goName(full: string): { package: string; name: string } {
  // What stands in brackets may have paths of its own: `slices.SortFunc[go.shape.[]example.com/x.T]`.
  // What Go's compiler makes by itself, such as the comparison of two values of a type.
  const made = /^(type|go):(.+)$/su.exec(full);
  if (made) return { package: `${made[1]}:`, name: full };
  const plain = full.replace(/[[(].*$/su, '');
  const dot = plain.indexOf('.', plain.lastIndexOf('/') + 1);
  if (dot === -1) return { package: '', name: full };
  const path = full.slice(0, dot).replaceAll('%2e', '.');
  const rest = full.slice(dot + 1).replace(/^\(\*?([^)]+)\)/u, '$1').replace(/\[(?:[^[\]]|\[[^\]]*\])*\]/gu, '[…]').replace(/\.abi\w+$/u, '');
  // A package at version 2 or later has that number for its last part, and people call it by the one before.
  const last = path.split('/').filter((p, i, all) => !(i > 0 && i === all.length - 1 && /^v\d+$/u.test(p))).at(-1)!;
  return { package: path, name: `${last.replace(/\.v\d+$/u, '')}.${rest}` };
}

function listAt(image: Image, area: Area, at: number): Map<number, string> | null {
  const { bytes } = area;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const layout = MAGIC.get(v.getUint32(at, true));
  if (layout === undefined) return null;
  const size = bytes[at + 7]!;
  try {
    const address = (p: number) => (size === 8 ? Number(v.getBigUint64(p, true)) : v.getUint32(p, true));
    const word = (i: number) => address(at + 8 + i * size);
    const count = word(0);
    if (count < 1 || count > MOST.functions) return null;
    const isNew = layout >= 1.18;
    const runs = image.areas.filter((a) => a.runs);
    const isCode = (x: number) => runs.some((a) => x >= a.from && x < a.from + a.size);
    // Programs that can be put anywhere in memory leave the start empty. It's where the code starts.
    const start = !isNew ? 0 : isCode(word(2)) ? word(2) : (runs.find((a) => /^(?:\.text|__text)$/u.test(a.name)) ?? runs[0])?.from ?? 0;
    const [names, list] = layout === 1.02 ? [at, at + 8 + size] : isNew ? [at + word(3), at + word(7)] : [at + word(2), at + word(6)];
    const base = layout === 1.02 ? at : list;
    const each = isNew ? 8 : size * 2;
    if (names >= bytes.length || list + count * each > bytes.length) return null;
    const out = new Map<number, string>();
    for (let i = 0; i < count; i++) {
      const entry = list + i * each;
      const about = base + (isNew ? v.getUint32(entry + 4, true) : address(entry + size));
      const from = start + (isNew ? v.getUint32(entry, true) : address(entry));
      const name = nameAt(bytes, names + v.getInt32(about + (isNew ? 4 : size), true));
      if (i < 3 && (!isCode(from) || !name)) return null;
      if (name) out.set(from, name);
    }
    return out.size ? out : null;
  } catch { return null; }
}

function nameAt(bytes: Uint8Array, at: number): string {
  let end = at;
  while (end < bytes.length && end - at < MOST.name && bytes[end] !== 0) end++;
  return new TextDecoder().decode(bytes.subarray(at, end));
}
