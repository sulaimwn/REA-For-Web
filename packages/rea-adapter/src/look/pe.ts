// A Windows program's own tables: its sections, what it borrows and offers, and what it says about itself. Read as bytes
// and never run. Every number in it may be wrong or made up: a view throws when it's read past its end, and lists stop
// at a limit.
export interface Section { name: string; rva: number; size: number; raw: number; rawSize: number; runs: boolean; /** Windows drops it once the program has started: notes for debuggers and the like. */ isPassing: boolean }
export interface Imported { library: string; name: string | null; ordinal: number | null; /** Where the program keeps the function's address. */ slot: number }

/** One character per byte, up to the first zero. */
export function cstring(bytes: Uint8Array, at: number, most = 4_096): string {
  let end = at;
  while (end < bytes.length && end - at < most && bytes[end] !== 0) end++;
  let out = '';
  for (let i = at; i < end; i += 8_192) out += String.fromCharCode(...bytes.subarray(i, Math.min(end, i + 8_192)));
  return out;
}
const utf16 = (view: DataView, at: number, chars: number) => { let out = ''; for (let i = 0; i < chars; i++) out += String.fromCharCode(view.getUint16(at + i * 2, true)); return out; };

const MOST = { sections: 96, libraries: 2_000, names: 40_000, resources: 4_000 };

export class Pe {
  readonly view: DataView;
  readonly machine: number;
  readonly is64: boolean;
  readonly isLibrary: boolean;
  readonly imageBase: number;
  /** What was taken off every address, and comes off those that its data holds too. */
  readonly lift: bigint;
  /** Where Windows starts it, as an address inside the image. */
  readonly entry: number;
  /** 2: a program with windows. 3: one for the command line. */
  readonly subsystem: number;
  readonly sections: Section[] = [];
  readonly directories: { rva: number; size: number }[] = [];

  /** Null when it isn't one. */
  static open(bytes: Uint8Array): Pe | null {
    try { return new Pe(bytes); } catch { return null; }
  }
  private constructor(readonly bytes: Uint8Array) {
    const v = this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const pe = v.getUint32(0x3c, true);
    if (v.getUint16(0, true) !== 0x5a4d || v.getUint32(pe, true) !== 0x4550) throw new Error('Not a Windows program.');
    this.machine = v.getUint16(pe + 4, true);
    this.isLibrary = (v.getUint16(pe + 22, true) & 0x2000) !== 0;
    const at = pe + 24;
    const magic = v.getUint16(at, true);
    if (magic !== 0x10b && magic !== 0x20b) throw new Error('Not a Windows program.');
    this.is64 = magic === 0x20b;
    this.entry = v.getUint32(at + 16, true);
    // Up where Windows' own core lives, addresses are too big for a plain number. Such a program is read as if it started at 0.
    const base = this.is64 ? v.getBigUint64(at + 24, true) : BigInt(v.getUint32(at + 28, true));
    this.lift = base > 1n << 52n ? base : 0n;
    this.imageBase = Number(base - this.lift);
    this.subsystem = v.getUint16(at + 68, true);
    const directories = at + (this.is64 ? 112 : 96);
    const count = Math.min(16, v.getUint32(directories - 4, true));
    for (let i = 0; i < count; i++) this.directories.push({ rva: v.getUint32(directories + i * 8, true), size: v.getUint32(directories + i * 8 + 4, true) });
    const table = at + v.getUint16(pe + 20, true);
    for (let i = 0; i < Math.min(MOST.sections, v.getUint16(pe + 6, true)); i++) {
      const s = table + i * 40;
      this.sections.push({
        name: cstring(bytes.subarray(s, s + 8), 0), size: v.getUint32(s + 8, true), rva: v.getUint32(s + 12, true), rawSize: v.getUint32(s + 16, true), raw: v.getUint32(s + 20, true), runs: (v.getUint32(s + 36, true) & 0x20000000) !== 0, isPassing: (v.getUint32(s + 36, true) & 0x02000000) !== 0,
      });
    }
  }

  /** Some of it is missing: a download that stopped, or a copy of a file that was still being written. */
  get isCut(): boolean { return this.sections.some((s) => s.rawSize > 0 && s.raw + s.rawSize > this.bytes.length + 0x1000); }

  /** Where an address inside the image is in the file. Null for memory that's empty at the start, and for no memory at all. */
  at(rva: number): number | null {
    for (const s of this.sections) if (rva >= s.rva && rva < s.rva + s.rawSize) return rva - s.rva + s.raw;
    return null;
  }
  private directory(i: number): { at: number; rva: number; size: number } | null {
    const d = this.directories[i];
    const at = d && d.rva ? this.at(d.rva) : null;
    return at === null || at === undefined ? null : { at, rva: d!.rva, size: d!.size };
  }
  textAt(rva: number, most = 512): string | null { const at = this.at(rva); return at === null ? null : cstring(this.bytes, at, most); }

  /** What it borrows from other files, the parts it loads only when needed included. */
  imports(): Imported[] {
    const found: Imported[] = [];
    const take = (library: string, names: number, slots: number) => {
      const width = this.is64 ? 8 : 4;
      for (let i = 0; found.length < MOST.names; i++) {
        const at = this.at(names + i * width);
        if (at === null) return;
        const low = this.view.getUint32(at, true);
        const high = this.is64 ? this.view.getUint32(at + 4, true) : low;
        if (low === 0 && (!this.is64 || high === 0)) return;
        const byNumber = (high & 0x80000000) !== 0;
        const name = byNumber ? null : this.textAt((low & 0x7fffffff) + 2);
        found.push({ library, name: name || null, ordinal: byNumber ? low & 0xffff : null, slot: slots + i * width });
      }
    };
    const list = (index: number, size: number, read: (at: number) => { name: number; names: number; slots: number }) => {
      const d = this.directory(index);
      for (let i = 0; d && i < MOST.libraries; i++) {
        try {
          const { name, names, slots } = read(d.at + i * size);
          if (!name) return;
          const library = this.textAt(name, 260);
          if (library) take(library, names, slots);
        } catch { return; }
      }
    };
    const u32 = (at: number) => this.view.getUint32(at, true);
    list(1, 20, (at) => ({ name: u32(at + 12), names: u32(at) || u32(at + 16), slots: u32(at + 16) }));
    // Old linkers wrote whole addresses here instead of ones that count from the start of the image.
    list(13, 32, (at) => { const base = u32(at) & 1 ? 0 : this.imageBase; return { name: u32(at + 4) && u32(at + 4) - base, names: u32(at + 16) - base, slots: u32(at + 12) - base }; });
    return found;
  }

  /** What it offers other programs. */
  exports(): { name: string; rva: number }[] {
    const d = this.directory(0);
    if (!d) return [];
    const found: { name: string; rva: number }[] = [];
    try {
      const [functions, names, ordinals] = [28, 32, 36].map((x) => this.at(this.view.getUint32(d.at + x, true)));
      const count = Math.min(MOST.names, this.view.getUint32(d.at + 24, true));
      if (functions == null || names == null || ordinals == null) return [];
      for (let i = 0; i < count; i++) {
        const name = this.textAt(this.view.getUint32(names + i * 4, true));
        const rva = this.view.getUint32(functions + this.view.getUint16(ordinals + i * 2, true) * 4, true);
        // An address inside the table itself is the name of a function in another file.
        if (name && !(rva >= d.rva && rva < d.rva + d.size)) found.push({ name, rva });
      }
    } catch { /* what could be read */ }
    return found;
  }

  /** The version resource, as Explorer shows it under Details: `ProductName`, `FileDescription`, `CompanyName` … */
  about(): Record<string, string> {
    const d = this.directory(2);
    const said: Record<string, string> = {};
    if (!d) return said;
    try {
      const v = this.view;
      const inside = (at: number, want: number | null): number | null => {
        const total = Math.min(MOST.resources, v.getUint16(at + 12, true) + v.getUint16(at + 14, true));
        for (let i = 0; i < total; i++) {
          const entry = at + 16 + i * 8;
          if (want === null || v.getUint32(entry, true) === want) return v.getUint32(entry + 4, true);
        }
        return null;
      };
      // Kind 16, then its first name and its first language.
      let next = inside(d.at, 16);
      for (let i = 0; i < 2 && next !== null && next & 0x80000000; i++) next = inside(d.at + (next & 0x7fffffff), null);
      if (next === null || next & 0x80000000) return said;
      const at = this.at(v.getUint32(d.at + next, true));
      if (at === null) return said;
      const end = at + Math.min(65_536, v.getUint32(d.at + next + 4, true));
      // A tree of blocks: length, length of the value, kind, a name, then the value or more blocks, each on a multiple of four.
      const block = (from: number, depth: number): number => {
        const [length, valueLength] = [v.getUint16(from, true), v.getUint16(from + 2, true)];
        if (length < 6 || depth > 4) return end;
        let name = '';
        let p = from + 6;
        for (let c = v.getUint16(p, true); c !== 0 && name.length < 128; c = v.getUint16(p, true)) { name += String.fromCharCode(c); p += 2; }
        p += 2;
        const align = (x: number) => at + Math.ceil((x - at) / 4) * 4;
        p = align(p);
        if (depth === 3) { if (valueLength && !(name in said)) said[name] = utf16(v, p, Math.min(valueLength, 512)).replace(/\0.*$/su, '').trim(); return from + length; }
        if (depth === 0) p = align(p + valueLength);
        while (p < from + length && p < end) { const to = block(p, depth + 1); if (to <= p) break; p = align(to); }
        return from + length;
      };
      block(at, 0);
    } catch { /* what could be read */ }
    return said;
  }
}
