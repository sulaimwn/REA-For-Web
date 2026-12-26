// A Windows program as it is in memory.
import type { Borrowed, Image, Piece } from './image.js';
import { cstring, type Pe } from './pe.js';

const CPU: Record<number, Image['cpu']> = { 0x8664: 'x64', 0x14c: 'x86', 0xaa64: 'arm64' };
const MOST = { pieces: 2_000_000, names: 400_000 };

export function peImage(pe: Pe): Image {
  const { view: v, imageBase: base } = pe;
  const cpu = CPU[pe.machine] ?? null;
  const areas = pe.sections.filter((s) => s.rva > 0 && (s.runs || !s.isPassing)).map((s) => ({ name: s.name, from: base + s.rva, size: Math.max(s.size, s.rawSize), bytes: pe.bytes.subarray(s.raw, Math.min(pe.bytes.length, s.raw + s.rawSize)), runs: s.runs }));
  const slots = new Map<number, Borrowed>();
  const borrowed: Borrowed[] = [];
  for (const i of pe.imports()) {
    const what = { library: i.library, name: i.name ?? `#${i.ordinal}` };
    borrowed.push(what);
    slots.set(base + i.slot, what);
  }
  const names = new Map<number, string>();
  const starts = new Set<number>();
  const offers = new Map<string, number>();
  for (const e of pe.exports()) { const at = base + e.rva; if (pe.isLibrary) offers.set(e.name, at); if (!names.has(at)) names.set(at, e.name); starts.add(at); }
  try { for (const s of symbolsOf(pe)) { names.set(s.at, s.name); starts.add(s.at); } } catch { /* as far as it went */ }
  try { for (const at of guarded(pe)) starts.add(at); } catch { /* most programs have no such list */ }
  const pieces = cpu === 'x86' ? [] : piecesOf(pe, cpu);
  return {
    format: 'pe', cpu, isLibrary: pe.isLibrary, areas, entry: pe.entry ? base + pe.entry : null, pieces, starts, names, slots, stubs: new Map(), borrowed, offers,
    isFixed: !pe.is64, ...(pe.lift ? { lift: pe.lift } : {}), about: pe.about(), ...(cpu === 'x86' ? { starts: new Set([...starts, ...pointed(pe)]) } : {}),
  };

  /** For each function that can fail or be interrupted, 64-bit Windows needs to know where it starts and ends. */
  function piecesOf(pe: Pe, cpu: Image['cpu']): Piece[] {
    const d = pe.directories[3];
    const at = d?.rva ? pe.at(d.rva) : null;
    if (at === null || !d) return [];
    const found: Piece[] = [];
    const size = cpu === 'arm64' ? 8 : 12;
    for (let i = 0; i < Math.min(MOST.pieces, Math.floor(d.size / size)); i++) {
      const p = at + i * size;
      if (p + size > v.byteLength) break;
      const from = v.getUint32(p, true);
      if (!from) continue;
      if (cpu === 'arm64') {
        const data = v.getUint32(p + 4, true);
        const more = data & 3 ? null : pe.at(data);
        const length = data & 3 ? ((data >>> 2) & 0x7ff) * 4 : more === null || more + 4 > v.byteLength ? 0 : (v.getUint32(more, true) & 0x3ffff) * 4;
        // Kind 2 is a part of a function that was moved away.
        if (length) found.push({ from: base + from, to: base + from + length, of: base + from });
        continue;
      }
      let of = from;
      let info = v.getUint32(p + 8, true);
      for (let hops = 0; hops < 8; hops++) {
        const u = pe.at(info);
        if (u === null || u + 4 > v.byteLength || !(v.getUint8(u) & 0x20)) break;
        // A part that was moved away: what follows names the part it belongs to.
        const chained = u + 4 + ((v.getUint8(u + 2) + 1) & ~1) * 2;
        if (chained + 12 > v.byteLength) break;
        of = v.getUint32(chained, true);
        info = v.getUint32(chained + 8, true);
      }
      found.push({ from: base + from, to: base + v.getUint32(p + 4, true), of: base + of });
    }
    return found;
  }
  /** Functions that may be called through a pointer. Windows checks such calls against this list. */
  function* guarded(pe: Pe): Generator<number> {
    const d = pe.directories[10];
    const at = d?.rva ? pe.at(d.rva) : null;
    if (at === null) return;
    const length = v.getUint32(at, true);
    if (length < (pe.is64 ? 0x94 : 0x5c)) return;
    const [table, count, flags] = pe.is64 ? [Number(v.getBigUint64(at + 0x80, true) - pe.lift), Number(v.getBigUint64(at + 0x88, true)), v.getUint32(at + 0x90, true)] : [v.getUint32(at + 0x50, true), v.getUint32(at + 0x54, true), v.getUint32(at + 0x58, true)];
    const list = table ? pe.at(table - base) : null;
    const step = 4 + (flags >>> 28);
    if (list !== null) for (let i = 0; i < Math.min(count, MOST.pieces) && list + i * step + 4 <= v.byteLength; i++) yield base + v.getUint32(list + i * step, true);
  }
  /** In 32-bit programs, addresses of code that data holds, by the list of places to change when the program is moved. */
  function pointed(pe: Pe): number[] {
    const d = pe.directories[5];
    const code = pe.sections.filter((s) => s.runs);
    const inCode = (rva: number) => code.some((s) => rva >= s.rva && rva < s.rva + s.rawSize);
    const found: number[] = [];
    let at = d?.rva ? pe.at(d.rva) : null;
    if (at === null || !d) return found;
    const end = Math.min(at + d.size, v.byteLength);
    /** By where they are in memory, the addresses that data holds. */
    const held = new Map<number, number>();
    const tables: number[] = [];
    while (at + 8 <= end && held.size < MOST.pieces) {
      const [page, size] = [v.getUint32(at, true), v.getUint32(at + 4, true)];
      if (size < 8) break;
      const isCode = code.some((s) => page >= s.rva && page < s.rva + s.size);
      for (let i = at + 8; i + 2 <= Math.min(at + size, end); i += 2) {
        const entry = v.getUint16(i, true);
        const rva = page + (entry & 0xfff);
        const place = entry >> 12 === 3 ? pe.at(rva) : null;
        const to = place === null || place + 4 > v.byteLength ? 0 : v.getUint32(place, true) - base;
        if (place === null || to <= 0) continue;
        // `jmp [eax*4 + table]`: what's in that table are the cases of a `switch`, not functions.
        if (isCode && place >= 3 && pe.bytes[place - 3] === 0xff && pe.bytes[place - 2] === 0x24 && (pe.bytes[place - 1]! & 0xc7) === 0x85) { tables.push(to); continue; }
        if (!inCode(to)) continue;
        if (!isCode) { held.set(rva, to); continue; }
        // In the code itself, a place is part of a jump or a text as often as a function. One that's handed over is pushed
        // or put somewhere, and a function starts after the end of another one.
        const target = pe.at(to)!;
        const before = pe.bytes[target - 1];
        const isHanded = pe.bytes[place - 1] === 0x68 || (pe.bytes[place - 1]! & 0xf8) === 0xb8 || (pe.bytes[place - 4] === 0xc7 && pe.bytes[place - 3] === 0x44 && pe.bytes[place - 2] === 0x24) || (pe.bytes[place - 3] === 0xc7 && pe.bytes[place - 2] === 0x45) || (pe.bytes[place - 6] === 0xc7 && pe.bytes[place - 5] === 0x05) || (pe.bytes[place - 3] === 0xc7 && pe.bytes[place - 2] === 0x04 && pe.bytes[place - 1] === 0x24);
        if (isHanded && (before === 0xcc || before === 0x90 || before === 0xc3 || (pe.bytes[target - 3] === 0xc2 && before === 0))) found.push(base + to);
      }
      at += size;
    }
    const starts = new Set(tables);
    for (const table of starts) for (let p = table; held.has(p) && (p === table || !starts.has(p)); p += 4) held.delete(p);
    for (const to of held.values()) found.push(base + to);
    return found;
  }
}

/** Names that some compilers leave in, such as GCC when nobody asked it to strip them. */
function* symbolsOf(pe: Pe): Generator<{ at: number; name: string }> {
  const v = pe.view;
  const head = v.getUint32(0x3c, true) + 4;
  const [table, count] = [v.getUint32(head + 8, true), Math.min(MOST.names, v.getUint32(head + 12, true))];
  if (!table || !count) return;
  const texts = table + v.getUint32(head + 12, true) * 18;
  for (let i = 0; i < count; i++) {
    const at = table + i * 18;
    if (at + 18 > v.byteLength) return;
    const [value, section, type, more] = [v.getUint32(at + 8, true), v.getInt16(at + 12, true), v.getUint16(at + 14, true), v.getUint8(at + 17)];
    const s = section > 0 ? pe.sections[section - 1] : undefined;
    if (type === 0x20 && s?.runs) {
      const name = v.getUint32(at, true) === 0 ? cstring(pe.bytes, texts + v.getUint32(at + 4, true), 1_024) : cstring(pe.bytes.subarray(at, at + 8), 0);
      if (name) yield { at: pe.imageBase + s.rva + value, name };
    }
    i += more;
  }
}
