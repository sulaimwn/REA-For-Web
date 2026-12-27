// A Mac program as it is in memory, for one kind of processor.
import type { Area, Borrowed, Image } from './image.js';
import { cstring } from './pe.js';

const CPU: Record<number, Image['cpu']> = { 0x01000007: 'x64', 0x0100000c: 'arm64' };
const MOST = { commands: 4_000, symbols: 2_000_000, pointers: 4_000_000 };

/** Null when it isn't one, or is for 32-bit processors. */
export function machoImage(bytes: Uint8Array): Image | null {
  try { return read(bytes); } catch { return null; }
}

function read(bytes: Uint8Array): Image | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0, true) !== 0xfeedfacf) return null;
  const u32 = (at: number) => v.getUint32(at, true);
  const u64 = (at: number) => Number(v.getBigUint64(at, true));
  const cpu = CPU[u32(4)] ?? null;
  const kind = u32(12);
  const areas: Area[] = [];
  const sections: { name: string; from: number; size: number; type: number; first: number; stub: number }[] = [];
  const segments: { from: number; at: number }[] = [];
  const libraries: string[] = [];
  let base = 0;
  let entry: number | null = null;
  let symbols: { at: number; count: number; texts: number } | null = null;
  let passed: { at: number; count: number } | null = null;
  let listed: { at: number; size: number } | null = null;
  let fixes = 0;
  let own = '';
  let isLocked = false;
  for (let at = 32, n = 0; n < Math.min(u32(16), MOST.commands); n++) {
    const [command, size] = [u32(at), u32(at + 4)];
    if (size < 8) break;
    switch (command & 0x7fffffff) {
      case 0x19: { // a segment, with its sections
        const [from, fileAt] = [u64(at + 24), u64(at + 40)];
        if (fileAt + u64(at + 48) > bytes.length) return null; // cut short
        const name = cstring(bytes.subarray(at + 8, at + 24), 0);
        if (name === '__TEXT') base = from;
        segments.push({ from, at: fileAt });
        for (let i = 0; i < u32(at + 64); i++) {
          const s = at + 72 + i * 80;
          const [title, start, length, offset, flags] = [cstring(bytes.subarray(s, s + 16), 0), u64(s + 32), u64(s + 40), u32(s + 48), u32(s + 64)];
          const type = flags & 0xff;
          const isEmpty = type === 1 || type === 12;
          areas.push({ name: title, from: start, size: length, bytes: isEmpty ? new Uint8Array() : bytes.subarray(offset, Math.min(bytes.length, offset + length)), runs: (flags & 0x80000400) !== 0 });
          sections.push({ name: title, from: start, size: length, type, first: u32(s + 68), stub: u32(s + 72) });
        }
        break;
      }
      case 0x2: symbols = { at: u32(at + 8), count: Math.min(u32(at + 12), MOST.symbols), texts: u32(at + 16) }; break;
      case 0xb: passed = { at: u32(at + 56), count: u32(at + 60) }; break;
      case 0xc: case 0x18: case 0x1f: case 0x20: case 0x23: libraries.push(cstring(bytes, at + u32(at + 8), 1_024)); break;
      case 0xd: own = cstring(bytes, at + u32(at + 8), 1_024); break;
      case 0x26: listed = { at: u32(at + 8), size: u32(at + 12) }; break;
      case 0x28: entry = u64(at + 8); break;
      case 0x34: fixes = u32(at + 8); break;
      case 0x21: case 0x2c: isLocked = u32(at + 16) !== 0; break;
    }
    at += size;
  }

  // --- the names it has, and what it borrows
  const names = new Map<number, string>();
  const starts = new Set<number>();
  const slots = new Map<number, Borrowed>();
  const stubs = new Map<number, Borrowed>();
  const points = new Map<number, number>();
  const known = new Map<string, Borrowed>();
  const borrow = (name: string, library: number): Borrowed => { let b = known.get(name); if (!b) known.set(name, b = { library: libraries[library - 1] ?? '', name }); return b; };
  const offers = new Map<string, number>();
  const symbol = (i: number) => { const p = symbols!.at + i * 16; return { name: cstring(bytes, symbols!.texts + u32(p), 2_048), type: bytes[p + 4]!, section: bytes[p + 5]!, more: v.getUint16(p + 6, true), value: u64(p + 8) }; };
  for (let i = 0; symbols && i < symbols.count; i++) {
    const s = symbol(i);
    if (s.type & 0xe0) continue; // notes for debuggers
    const area = s.section ? areas[s.section - 1] : undefined;
    if ((s.type & 14) === 14 && area?.runs && s.name) { starts.add(s.value); if (kind !== 2 && (s.type & 0x11) === 1) offers.set(s.name, s.value); if (!names.has(s.value) || /^(?:ltmp|l_|L)/u.test(names.get(s.value)!)) names.set(s.value, s.name); }
  }
  for (const s of sections) {
    // Places through which borrowed functions are called, and small pieces of code that go through them. One list says whose.
    const step = s.type === 8 ? s.stub : s.type === 6 || s.type === 7 ? 8 : 0;
    for (let i = 0; step && passed && symbols && i < Math.floor(s.size / step); i++) {
      const place = passed.at + (s.first + i) * 4;
      const index = s.first + i < passed.count && place + 4 <= bytes.length ? u32(place) : 0x80000000;
      if (index & 0xc0000000 || index >= symbols.count) continue;
      const { name, type, more, value } = symbol(index);
      if ((type & 14) !== 0) { if (step === 8 && value) points.set(s.from + i * 8, value); continue; }
      (s.type === 8 ? stubs : slots).set(s.from + i * step, borrow(name, more >> 8));
    }
  }
  if (fixes) { try { chained(fixes); } catch { /* as far as it went */ } }

  // --- where functions start: each as the distance from the one before
  if (listed) {
    let [at, end, address] = [listed.at, Math.min(bytes.length, listed.at + listed.size), base];
    while (at < end) {
      let step = 0;
      for (let shift = 0; at < end; shift += 7) { const b = bytes[at++]!; step += (b & 0x7f) * 2 ** shift; if (!(b & 0x80)) break; }
      if (!step) break;
      address += step;
      starts.add(address);
    }
  }
  const sorted = [...starts].sort((a, b) => a - b);
  const codes = areas.filter((a) => a.runs);
  const pieces = listed ? sorted.flatMap((from, i) => { const area = codes.find((a) => from >= a.from && from < a.from + a.size); const isStub = sections.some((s) => s.type === 8 && from >= s.from && from < s.from + s.size); return area && !isStub ? [{ from, to: Math.min(sorted[i + 1] ?? Infinity, area.from + area.size), of: from }] : []; }) : [];
  return {
    format: 'macho', cpu, isLibrary: kind !== 2, ...(isLocked ? { isLocked: true as const } : {}), areas, entry: entry === null ? null : base + entry, pieces, starts, names, slots, stubs, borrowed: [...known.values()], offers, points, isFixed: false,
    about: { ...(own ? { ProductName: own.split('/').pop()! } : {}) },
  };

  /** Newer programs keep every address that has to be filled in as a chain: each place says how far the next one is. */
  function chained(at: number): void {
    const [startsAt, importsAt, textsAt, importKind] = [at + u32(at + 4), at + u32(at + 8), at + u32(at + 12), u32(at + 20)];
    let left = MOST.pointers;
    for (let s = 0; s < Math.min(u32(startsAt), segments.length); s++) {
      const info = u32(startsAt + 4 + s * 4);
      if (!info) continue;
      const p = startsAt + info;
      const [pageSize, format, pages] = [v.getUint16(p + 4, true), v.getUint16(p + 6, true), v.getUint16(p + 20, true)];
      const isSigned = format === 1 || format === 9 || format === 12;
      if (!isSigned && format !== 2 && format !== 6) continue;
      const segment = segments[s]!;
      for (let page = 0; page < pages; page++) {
        const first = v.getUint16(p + 22 + page * 2, true);
        if (first === 0xffff || first & 0x8000) continue;
        for (let place = page * pageSize + first; left-- > 0;) {
          const raw = v.getBigUint64(segment.at + place, true);
          const address = segment.from + place;
          const isBorrowed = isSigned ? (raw >> 62n) & 1n : raw >> 63n;
          if (isBorrowed) {
            const i = Number(raw & (isSigned && format === 12 || format === 9 ? 0xffffffn : isSigned ? 0xffffn : 0xffffffn));
            if (importKind === 1 && !slots.has(address)) { const what = u32(importsAt + i * 4); const name = cstring(bytes, textsAt + (what >>> 9), 2_048); if (name && /^_?[\w$]/u.test(name)) slots.set(address, borrow(name, what & 0xff)); }
          } else {
            const isAuth = isSigned && raw >> 63n;
            const target = Number(raw & (isAuth ? 0xffffffffn : isSigned ? 0x7ffffffffffn : 0xfffffffffn));
            points.set(address, isAuth || format === 6 || format === 12 || format === 9 ? base + target : target);
          }
          const next = Number((raw >> 51n) & (isSigned ? 0x7ffn : 0xfffn));
          if (!next) break;
          place += next * (isSigned ? 8 : 4);
        }
      }
    }
  }
}
