// A Linux program as it is in memory. The same kind of file is used by Android's native libraries, the BSDs and many devices.
import type { Area, Borrowed, Image, Piece } from './image.js';
import { cstring } from './pe.js';

const CPU: Record<number, Image['cpu']> = { 62: 'x64', 3: 'x86', 183: 'arm64' };
const MOST = { sections: 4_000, symbols: 1_000_000, relocations: 2_000_000, pieces: 2_000_000 };

interface Section { name: string; type: number; flags: number; from: number; at: number; size: number; link: number; entry: number }

/** Null when it isn't one, or is for big-endian machines. */
export function elfImage(bytes: Uint8Array): Image | null {
  try { return read(bytes); } catch { return null; }
}

function read(bytes: Uint8Array): Image | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0) !== 0x7f454c46 || bytes[5] !== 1) return null;
  const is64 = bytes[4] === 2;
  const word = (at: number) => (is64 ? Number(v.getBigUint64(at, true)) : v.getUint32(at, true));
  const [type, cpu] = [v.getUint16(16, true), CPU[v.getUint16(18, true)] ?? null];
  const entry = word(24);
  const [headers, sections] = is64 ? [word(32), word(40)] : [v.getUint32(28, true), v.getUint32(32, true)];
  const counts = is64 ? 54 : 42;
  const [headerSize, headerCount, sectionSize, sectionCount, namesIndex] = [0, 2, 4, 6, 8].map((x) => v.getUint16(counts + x, true)) as [number, number, number, number, number];

  // What's loaded, and where: this is all a program needs to run, so it's always right.
  const loads: { from: number; at: number; size: number; full: number; runs: boolean }[] = [];
  let dynamic: { at: number; size: number } | null = null;
  let unwinding = 0;
  for (let i = 0; i < headerCount; i++) {
    const p = headers + i * headerSize;
    const kind = v.getUint32(p, true);
    const h = is64 ? { flags: v.getUint32(p + 4, true), at: word(p + 8), from: word(p + 16), size: word(p + 32), full: word(p + 40) } : { flags: v.getUint32(p + 24, true), at: word(p + 4), from: word(p + 8), size: word(p + 16), full: word(p + 20) };
    if (kind === 1) loads.push({ from: h.from, at: h.at, size: h.size, full: h.full, runs: (h.flags & 1) !== 0 });
    else if (kind === 2) dynamic = { at: h.at, size: h.size };
    else if (kind === 0x6474e550) unwinding = h.from;
  }
  // A program that's put anywhere starts counting at 0. Its first page is moved up, so that no address is 0.
  const base = loads.length && Math.min(...loads.map((l) => l.from)) === 0 ? 0x100000 : 0;
  const fileAt = (address: number): number | null => { for (const l of loads) if (address >= l.from && address < l.from + l.size) return address - l.from + l.at; return null; };

  // The list of sections has names for the parts. Programs can do without it.
  const list: Section[] = [];
  if (sections && sectionSize >= 40) {
    for (let i = 0; i < Math.min(sectionCount, MOST.sections); i++) {
      const s = sections + i * sectionSize;
      if (s + sectionSize > bytes.length) break;
      list.push(is64 ? { name: '', type: v.getUint32(s + 4, true), flags: word(s + 8), from: word(s + 16), at: word(s + 24), size: word(s + 32), link: v.getUint32(s + 40, true), entry: word(s + 56) }
        : { name: '', type: v.getUint32(s + 4, true), flags: word(s + 8), from: word(s + 12), at: word(s + 16), size: word(s + 20), link: v.getUint32(s + 24, true), entry: word(s + 36) });
    }
    const names = list[namesIndex];
    if (names) for (const [i, s] of list.entries()) s.name = cstring(bytes, names.at + v.getUint32(sections + i * sectionSize, true), 100);
  }
  const loaded = list.filter((s) => s.flags & 2 && s.size > 0 && s.name !== '.tbss');
  const areas: Area[] = loaded.length ? loaded.map((s) => ({ name: s.name, from: base + s.from, size: s.size, bytes: s.type === 8 ? new Uint8Array() : bytes.subarray(s.at, Math.min(bytes.length, s.at + s.size)), runs: (s.flags & 4) !== 0 }))
    : loads.map((l, i) => ({ name: `load ${i + 1}`, from: base + l.from, size: l.full, bytes: bytes.subarray(l.at, Math.min(bytes.length, l.at + l.size)), runs: l.runs }));

  const names = new Map<number, string>();
  const pieces: Piece[] = [];
  const starts = new Set<number>();
  const slots = new Map<number, Borrowed>();
  const borrowed: Borrowed[] = [];
  const points = new Map<number, number>();

  // --- symbols: `.symtab` has them all until someone strips it, `.dynsym` what other files need
  const size = is64 ? 24 : 16;
  const symbol = (at: number) => (is64 ? { name: v.getUint32(at, true), info: v.getUint8(at + 4), section: v.getUint16(at + 6, true), value: word(at + 8), size: word(at + 16) }
    : { name: v.getUint32(at, true), info: v.getUint8(at + 12), section: v.getUint16(at + 14, true), value: word(at + 4), size: word(at + 8) });
  const take = (table: number, count: number, texts: number) => {
    for (let i = 1; i < Math.min(count, MOST.symbols) && table + (i + 1) * size <= bytes.length; i++) {
      const s = symbol(table + i * size);
      const kind = s.info & 15;
      if ((kind !== 2 && kind !== 10) || !s.section || !s.value) continue;
      const at = base + s.value;
      const name = cstring(bytes, texts + s.name, 2_048).replace(/@.*$/u, '');
      if (!name) continue;
      starts.add(at);
      const known = names.get(at);
      // Several names for one place: the one without marks is what people know it by.
      if (!known || /^[_.]/u.test(known)) names.set(at, name);
      if (s.size && cpu !== 'x86') pieces.push({ from: at, to: at + s.size, of: at });
    }
  };
  for (const s of list) if ((s.type === 2 || s.type === 11) && list[s.link]) take(s.at, Math.floor(s.size / size), list[s.link]!.at);

  // --- what it borrows, and through which places in memory
  const facts = new Map<number, number>();
  const needed: number[] = [];
  if (dynamic) for (let p = dynamic.at; p + (is64 ? 16 : 8) <= Math.min(bytes.length, dynamic.at + dynamic.size); p += is64 ? 16 : 8) {
    const [tag, value] = [word(p), word(p + (is64 ? 8 : 4))];
    if (tag === 0) break;
    if (tag === 1) needed.push(value); else if (!facts.has(tag)) facts.set(tag, value);
  }
  const table = fileAt(facts.get(6) ?? -1);
  const texts = fileAt(facts.get(5) ?? -1);
  if (table !== null && texts !== null) {
    if (!list.length) take(table, Math.floor((texts - table) / size), texts);
    const seen = new Set<string>();
    const outside = (i: number): Borrowed | null => {
      const at = table + i * size;
      if (!i || at + size > bytes.length) return null;
      const s = symbol(at);
      const name = s.section ? '' : cstring(bytes, texts + s.name, 2_048).replace(/@.*$/u, '');
      return name ? { library: '', name } : null;
    };
    for (const [tag, sizeTag, entrySize] of [[23, 2, is64 && facts.get(20) !== 17 ? 24 : 8], [7, 8, 24], [17, 18, 8]] as const) {
      const from = fileAt(facts.get(tag) ?? -1);
      const total = facts.get(sizeTag) ?? 0;
      if (from === null) continue;
      const step = is64 ? (entrySize === 24 ? 24 : 16) : entrySize === 24 ? 12 : 8;
      for (let p = from, n = 0; p + step <= Math.min(bytes.length, from + total) && n < MOST.relocations; p += step, n++) {
        const place = base + word(p);
        const info = word(p + (is64 ? 8 : 4));
        const [index, kind] = is64 ? [Math.floor(info / 0x100000000), info % 0x100000000] : [info >>> 8, info & 255];
        const isRelative = kind === (cpu === 'arm64' ? 1027 : 8);
        if (isRelative) { if (step === 24 || step === 12) points.set(place, base + word(p + (is64 ? 16 : 8))); continue; }
        const what = outside(index);
        if (!what) { const at = table + index * size; if (index && at + size <= bytes.length) { const s = symbol(at); if (s.section && s.value) points.set(place, base + s.value); } continue; }
        // Data is borrowed too, such as `stdout`. Only what's called is a function.
        const type = symbol(table + index * size).info & 15;
        if (type === 1) continue;
        slots.set(place, what);
        if (!seen.has(what.name)) { seen.add(what.name); borrowed.push(what); }
      }
    }
  }

  // --- where functions are, as the lists for handling errors have it
  if (cpu !== 'x86') { try { for (const p of unwound()) pieces.push(p); } catch { /* as far as it went */ } }
  const passing = new Set(areas.filter((a) => /^\.(?:plt|iplt)/u.test(a.name)));
  const inPassing = (at: number) => { for (const a of passing) if (at >= a.from && at < a.from + a.size) return true; return false; };
  return {
    format: 'elf', cpu, isLibrary: type === 3 && !list.some((s) => s.name === '.interp') && !loads.some(() => false) && !hasInterpreter(), areas, entry: entry ? base + entry : null,
    pieces: pieces.filter((p) => !inPassing(p.from)), starts, names, slots, stubs: new Map(), borrowed, points, isFixed: type === 2, about: aboutOf(),
  };

  function hasInterpreter(): boolean { for (let i = 0; i < headerCount; i++) if (v.getUint32(headers + i * headerSize, true) === 3) return true; return false; }
  function aboutOf(): Record<string, string> {
    const own = facts.get(14);
    const libraries = texts === null ? [] : needed.map((n) => cstring(bytes, texts + n, 200)).filter(Boolean);
    // Every compiler that had a hand in it leaves a line. The last is the program's own; the C library's came first.
    const comment = list.find((s) => s.name === '.comment');
    const made = comment ? new TextDecoder().decode(bytes.subarray(comment.at, comment.at + Math.min(comment.size, 4_096))).split('\0').filter(Boolean) : [];
    const compiler = made.find((m) => /rustc|clang|Swift|GHC/u.test(m)) ?? made.at(-1);
    return { ...(compiler ? { Compiler: compiler } : {}), ...(own !== undefined && texts !== null ? { ProductName: cstring(bytes, texts + own, 200) } : {}), ...(libraries.length ? { Libraries: libraries.join(', ') } : {}) };
  }

  /** `.eh_frame`: for each function, what to undo when an error passes through it, with where it starts and how long it is. */
  function* unwound(): Generator<Piece> {
    const section = list.find((s) => s.name === '.eh_frame');
    let at = section ? section.at : null;
    let end = section ? section.at + section.size : 0;
    let from = section ? section.from : 0;
    if (at === null && unwinding) {
      // Without the list of sections: a small table says where it is.
      const head = fileAt(unwinding);
      if (head === null || bytes[head] !== 1) return;
      const kind = bytes[head + 1]! & 0x7f;
      if (kind !== 0x1b) return;
      from = unwinding + 4 + v.getInt32(head + 4, true);
      at = fileAt(from);
      end = bytes.length;
    }
    if (at === null) return;
    const kinds = new Map<number, number>();
    for (let p = at, n = 0; p + 8 <= end && n < MOST.pieces; n++) {
      const length = v.getUint32(p, true);
      if (length === 0 || length === 0xffffffff || p + 4 + length > end) return;
      const id = v.getUint32(p + 4, true);
      if (id !== 0) {
        const kind = kindOf(p + 4 - id, kinds);
        const wide = kind === 0 && is64;
        const field = p + 8;
        const place = from + (field - at);
        const start = wide ? word(field) : (kind & 0x70) === 0x10 ? place + v.getInt32(field, true) : v.getUint32(field, true);
        const size = wide ? word(field + 8) : v.getUint32(field + 4, true);
        if (start > 0 && size > 0 && size < 1 << 26) yield { from: base + start, to: base + start + size, of: base + start };
      }
      p += 4 + length;
    }
  }
  /** How the addresses of the entries that share a header are written. */
  function kindOf(header: number, known: Map<number, number>): number {
    const before = known.get(header);
    if (before !== undefined) return before;
    let kind = 0;
    const text = cstring(bytes, header + 9, 16);
    if (text.startsWith('z')) {
      let p = header + 9 + text.length + 1;
      const skip = () => { while (bytes[p]! & 0x80) p++; p++; };
      skip(); skip(); skip(); skip(); // two alignments, the return register, the length of what follows
      for (const c of text.slice(1)) {
        if (c === 'R') { kind = bytes[p]!; break; }
        if (c === 'P') { const how = bytes[p++]! & 15; p += how === 0 || how === 4 || how === 12 ? (is64 ? 8 : 4) : how === 2 || how === 10 ? 2 : 4; } else if (c === 'L') p++;
      }
    }
    known.set(header, kind);
    return kind;
  }
}
