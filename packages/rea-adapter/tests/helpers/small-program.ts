// Compiled programs written by hand, byte by byte, for what no program in our samples does.

const u16 = (n: number) => [n & 255, (n >> 8) & 255];
const u32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const u64 = (n: number | bigint) => { const b = BigInt(n); return [...u32(Number(b & 0xffffffffn)), ...u32(Number((b >> 32n) & 0xffffffffn))]; };
const text = (s: string) => [...new TextEncoder().encode(s), 0];
/** Bytes written as in a disassembly: `55 8b ec`. */
export const hex = (s: string) => s.trim().split(/\s+/u).map((x) => parseInt(x, 16));

class Out {
  readonly bytes: number[] = [];
  put(at: number, what: readonly number[]): void { for (let i = 0; i < what.length; i++) this.bytes[at + i] = what[i]!; }
  done(size: number): Uint8Array { return Uint8Array.from({ length: size }, (_, i) => this.bytes[i] ?? 0); }
}

/**
 * A 32-bit Windows program that starts at 0x401000. `code` goes there and `data` to 0x402000. `moved`: the addresses of
 * places that hold an address, which every program that can be moved lists.
 */
export function smallExe({ code, data = [], moved = [], isLibrary = false }: { code: number[]; data?: number[]; moved?: number[]; isLibrary?: boolean }): Uint8Array {
  const o = new Out();
  o.put(0, [0x4d, 0x5a]); o.put(0x3c, u32(0x80));
  o.put(0x80, [0x50, 0x45, 0, 0, ...u16(0x14c), ...u16(3), ...u32(0), ...u32(0), ...u32(0), ...u16(224), ...u16(isLibrary ? 0x2102 : 0x102)]);
  const head = 0x98;
  o.put(head, [...u16(0x10b), 14, 0, ...u32(0x1000), ...u32(0x1000), ...u32(0), ...u32(0x1000), ...u32(0x1000), ...u32(0x2000), ...u32(0x400000), ...u32(0x1000), ...u32(0x200)]);
  o.put(head + 56, [...u32(0x4000), ...u32(0x400), ...u32(0), ...u16(3)]); o.put(head + 92, u32(16));
  // One block for each page of 4,096 bytes that holds such a place.
  const pages = [...new Set(moved.map((a) => (a - 0x400000) & ~0xfff))];
  const blocks = pages.flatMap((page) => { const at = moved.map((a) => a - 0x400000).filter((a) => (a & ~0xfff) === page); if (at.length % 2) at.push(-1); return [...u32(page), ...u32(8 + at.length * 2), ...at.flatMap((a) => u16(a < 0 ? 0 : 0x3000 | (a & 0xfff)))]; });
  o.put(head + 96 + 5 * 8, [...u32(0x3000), ...u32(blocks.length)]);
  for (const [i, [name, rva, raw, flags, body]] of ([['.text', 0x1000, 0x400, 0x60000020, code], ['.data', 0x2000, 0x1400, 0xc0000040, data], ['.reloc', 0x3000, 0x2400, 0x42000040, blocks]] as const).entries()) {
    o.put(head + 224 + i * 40, [...text(name).concat(new Array(8).fill(0)).slice(0, 8), ...u32(0x1000), ...u32(rva), ...u32(0x1000), ...u32(raw), ...u32(0), ...u32(0), ...u32(0), ...u32(flags)]);
    o.put(raw, body);
  }
  return o.done(0x3400);
}

/**
 * A 64-bit Linux program or library: `code` runs at 0x1000, `data` lies at 0x2000. `relr`: the packed list of places that
 * hold an address. `needs`: the libraries it can't do without. `borrows`: functions, each with the library whose release it
 * asks for, or none. `offers`: functions of its own by name.
 */
export function smallElf({ code, data = [], relr = [], needs = [], borrows = [], offers = [], isProgram = true }: {
  code: number[]; data?: number[]; relr?: (number | bigint)[]; needs?: string[]; borrows?: { name: string; from?: string; weak?: true }[]; offers?: { name: string; at: number }[]; isProgram?: boolean;
}): Uint8Array {
  const o = new Out();
  const strings: number[] = [0];
  const named = new Map<string, number>();
  const s = (what: string) => { let at = named.get(what); if (at === undefined) { named.set(what, at = strings.length); strings.push(...text(what)); } return at; };
  const withRelease = [...new Set(borrows.flatMap((b) => (b.from ? [b.from] : [])))];
  const symbols = [...u64(0), ...u64(0), ...u64(0), ...borrows.flatMap((b) => [...u32(s(b.name)), b.weak ? 0x22 : 0x12, 0, ...u16(0), ...u64(0), ...u64(0)]), ...offers.flatMap((f) => [...u32(s(f.name)), 0x12, 0, ...u16(1), ...u64(f.at), ...u64(1)])];
  const releases = [...u16(0), ...borrows.flatMap((b) => u16(b.from ? 2 + withRelease.indexOf(b.from) : 1)), ...offers.flatMap(() => u16(1))];
  const asked = withRelease.flatMap((file, i) => [...u16(1), ...u16(1), ...u32(s(file)), ...u32(16), ...u32(i + 1 < withRelease.length ? 32 : 0), ...u32(0), ...u16(0), ...u16(2 + i), ...u32(s(`V${i}`)), ...u32(0)]);
  const slots = borrows.flatMap((_, i) => [...u64(0x2800 + i * 8), ...u64((BigInt(i + 1) << 32n) | 7n), ...u64(0)]);
  const relrAt = 0x3000, symAt = 0x3100, relAt = 0x3800, verAt = 0x3a00, needAt = 0x3b00, strAt = 0x3e00, dynAt = 0x4400;
  const dynamic = [...needs.flatMap((n) => [1, s(n)]), 5, strAt, 6, symAt, 10, strings.length, 11, 24, ...(relr.length ? [36, relrAt, 35, relr.length * 8, 37, 8] : []), ...(borrows.length ? [23, relAt, 2, slots.length, 20, 7, 0x6ffffff0, verAt, 0x6ffffffe, needAt, 0x6fffffff, withRelease.length] : []), 0, 0];
  o.put(0, [0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0, ...u64(0), ...u16(3), ...u16(62), ...u32(1), ...u64(isProgram ? 0x1000 : 0), ...u64(64), ...u64(0), ...u32(0), ...u16(64), ...u16(56), ...u16(isProgram ? 4 : 3), ...u16(64), ...u16(0), ...u16(0)]);
  const segment = (i: number, kind: number, flags: number, from: number, size: number) => o.put(64 + i * 56, [...u32(kind), ...u32(flags), ...u64(from), ...u64(from), ...u64(from), ...u64(size), ...u64(size), ...u64(0x1000)]);
  segment(0, 1, 5, 0, 0x2000); segment(1, 1, 6, 0x2000, 0x3000); segment(2, 2, 6, dynAt, dynamic.length * 8);
  if (isProgram) { segment(3, 3, 4, 0x200, 9); o.put(0x200, text('/lib/ld-x')); }
  o.put(0x1000, code); o.put(0x2000, data); o.put(relrAt, relr.flatMap(u64)); o.put(symAt, symbols); o.put(relAt, slots); o.put(verAt, releases); o.put(needAt, asked); o.put(strAt, strings); o.put(dynAt, dynamic.flatMap(u64));
  return o.done(0x5000);
}
