// The names of a C++ program's classes. Even without any other names, programs made with Microsoft's compiler keep them for
// each class with virtual functions, right beside the table of those functions.
import { Areas, type Image } from './image.js';
import { cstring } from './pe.js';

const MOST = 30_000;

/** The table of a class's virtual functions: where it is, and the functions in it. */
export interface ClassTable { name: string; at: number; methods: number[] }

/**
 * Names for the functions in those tables: `Document::Save` isn't known, but `Document::virtual_3` says a lot more than an
 * address. `used`: places that the code names. Where one is in the middle of a table, something else starts there.
 */
export function methodNames(tables: readonly ClassTable[], used: ReadonlySet<number>, step: number): Map<number, string> {
  const names = new Map<number, string>();
  // Classes that build on another share its functions. The one with the shortest table had them first.
  const cut = tables.map((t) => { const end = t.methods.findIndex((_, i) => i > 0 && used.has(t.at + i * step)); return end < 0 ? t : { ...t, methods: t.methods.slice(0, end) }; });
  for (const { name, methods } of cut.sort((a, b) => a.methods.length - b.methods.length)) for (const [i, fn] of methods.entries()) if (!names.has(fn)) names.set(fn, `${name}::virtual_${i + 1}`);
  return names;
}

export function classTables(image: Image): ClassTable[] {
  const tables: ClassTable[] = [];
  if (image.format !== 'pe') return tables;
  const areas = new Areas(image.areas);
  const wide = image.cpu !== 'x86';
  const base = Math.min(...image.areas.map((a) => a.from)) & ~0xffff;
  const step = wide ? 8 : 4;
  const imageBase = wide ? Math.floor(Math.min(...image.areas.map((a) => a.from)) / 0x10000) * 0x10000 : base >>> 0;
  for (const area of image.areas) {
    if (area.runs || area.bytes.length < 32) continue;
    const v = new DataView(area.bytes.buffer, area.bytes.byteOffset, area.bytes.byteLength);
    const pointer = (p: number) => (wide ? Number(v.getBigUint64(p, true)) : v.getUint32(p, true));
    for (let p = 0; p + step * 2 <= area.bytes.length && tables.length < MOST; p += step) {
      const to = pointer(p);
      if (to < imageBase || to > imageBase + 0x7fffffff) continue;
      const name = classAt(to);
      if (!name) continue;
      // The functions follow, one address after another, until something else comes.
      const methods: number[] = [];
      for (let q = p + step; q + step <= area.bytes.length && methods.length < 1_000; q += step) { const fn = pointer(q); if (!fn || !areas.at(fn)?.runs) break; methods.push(fn); }
      if (methods.length) tables.push({ name, at: area.from + p + step, methods });
    }
  }
  return tables;

  /** The class whose description a table points to from just before its first function. */
  function classAt(address: number): string | null {
    const a = areas.at(address);
    if (!a || a.runs) return null;
    const p = address - a.from;
    if (p + 24 > a.bytes.length) return null;
    const v = new DataView(a.bytes.buffer, a.bytes.byteOffset, a.bytes.byteLength);
    const kind = v.getUint32(p, true);
    if (wide ? kind !== 1 || imageBase + v.getUint32(p + 20, true) !== address : kind !== 0) return null;
    const type = (wide ? imageBase : 0) + v.getUint32(p + 12, true) + step * 2;
    const t = areas.at(type);
    if (!t || t.runs || type - t.from + 8 > t.bytes.length) return null;
    const mangled = cstring(t.bytes, type - t.from, 400);
    return /^\.\?A[VU]/u.test(mangled) ? className(mangled.slice(4)) : null;
  }
}

/**
 * `?$basic_ofstream@DU?$char_traits@D@std@@@std@@` → `std::basic_ofstream`: the way Microsoft's compiler writes a class's
 * name down. What's inside a template's brackets is read past. Null when it's written in a way this doesn't know.
 */
export function className(mangled: string): string | null {
  let at = 0;
  const upTo = (end: string) => { const to = mangled.indexOf(end, at); if (to < 0) throw new Error('No end.'); const s = mangled.slice(at, to); at = to + end.length; return s; };
  /** Names from the inside out, up to an extra `@`. */
  const qualified = (depth: number): string[] => {
    const parts: string[] = [];
    while (mangled[at] !== '@') {
      if (at >= mangled.length || depth > 12 || parts.length > 24) throw new Error('No end.');
      if (/\d/u.test(mangled[at]!)) { at++; parts.push(''); } // a name that was written before
      else if (mangled.startsWith('?$', at)) { at += 2; parts.push(upTo('@')); while (mangled[at] !== '@') type(depth + 1); at++; } else if (mangled.startsWith('?A', at)) { upTo('@'); parts.push(''); } else if (mangled[at] === '?') throw new Error('Inside a function.');
      else parts.push(upTo('@'));
    }
    at++;
    return parts;
  };
  const type = (depth: number): void => {
    if (at >= mangled.length || depth > 24) throw new Error('No end.');
    const c = mangled[at++]!;
    if (c === 'V' || c === 'U' || c === 'T') qualified(depth);
    else if (c === 'W') { at++; qualified(depth); } else if (c === '_') at++;
    else if (c === 'P' || c === 'Q' || c === 'R' || c === 'A' || c === 'B') { if (mangled[at] === '6') throw new Error('A function.'); while (mangled[at] === 'E' || mangled[at] === 'I') at++; at++; type(depth + 1); } else if (c === '$') {
      if (mangled[at] === '0') { at++; if (mangled[at] === '?') at++; if (/\d/u.test(mangled[at]!)) at++; else upTo('@'); } else if (mangled.startsWith('$V', at) || mangled.startsWith('$Z', at)) at += 2;
      else if (mangled.startsWith('$Q', at)) { at += 2; while (mangled[at] === 'E' || mangled[at] === 'I') at++; at++; type(depth + 1); } else if (mangled.startsWith('$C', at)) { at += 3; type(depth + 1); } else throw new Error('Something new.');
    } else if (!/[C-Z\d]/u.test(c)) throw new Error('Something new.');
  };
  try {
    const parts = qualified(0).filter((p) => /^\w+$/u.test(p)).reverse();
    return parts.length ? parts.join('::') : null;
  } catch { return null; }
}
