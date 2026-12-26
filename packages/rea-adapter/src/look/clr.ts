// The tables a .NET program carries about itself (ECMA-335, partition II): its types, its methods, what they call, and
// the code of each. Read as bytes and never run.
import type { Pe } from './pe.js';

/** The tables, by number. Only the ones a map needs have names here. */
export const T = { Module: 0, TypeRef: 1, TypeDef: 2, Field: 4, MethodDef: 6, InterfaceImpl: 9, MemberRef: 10, CustomAttribute: 12, ModuleRef: 26, TypeSpec: 27, ImplMap: 28, Assembly: 32, AssemblyRef: 35, ManifestResource: 40, NestedClass: 41, MethodSpec: 43 } as const;

/** A column: a number of so many bytes, a place in a heap, a row of a table, or a row of one of several tables. */
type Column = 2 | 4 | 'string' | 'guid' | 'blob' | { row: number } | { any: readonly number[]; bits: number };
const row = (table: number): Column => ({ row: table });
const any = (bits: number, ...tables: number[]): Column => ({ any: tables, bits });
const NONE = -1;
const TYPE = any(2, 2, 1, 27);
const METHOD = any(1, 6, 10);
const ATTRIBUTED = any(5, 6, 4, 1, 2, 8, 9, 10, 0, 14, 23, 20, 17, 26, 27, 32, 35, 38, 39, 40, 42, 44, 43);
const WHERE = any(2, 38, 35, 39);
const TABLES: Record<number, Column[]> = {
  0: [2, 'string', 'guid', 'guid', 'guid'], 1: [any(2, 0, 26, 35, 1), 'string', 'string'], 2: [4, 'string', 'string', TYPE, row(4), row(6)], 3: [row(4)], 4: [2, 'string', 'blob'], 5: [row(6)],
  6: [4, 2, 2, 'string', 'blob', row(8)], 7: [row(8)], 8: [2, 2, 'string'], 9: [row(2), TYPE], 10: [any(3, 2, 1, 26, 6, 27), 'string', 'blob'], 11: [2, any(2, 4, 8, 23), 'blob'],
  12: [ATTRIBUTED, any(3, NONE, NONE, 6, 10, NONE), 'blob'], 13: [any(1, 4, 8), 'blob'], 14: [2, any(2, 2, 6, 32), 'blob'], 15: [2, 4, row(2)], 16: [4, row(4)], 17: ['blob'], 18: [row(2), row(20)], 19: [row(20)],
  20: [2, 'string', TYPE], 21: [row(2), row(23)], 22: [row(23)], 23: [2, 'string', 'blob'], 24: [2, row(6), any(1, 20, 23)], 25: [row(2), METHOD, METHOD], 26: ['string'], 27: ['blob'],
  28: [2, any(1, 4, 6), 'string', row(26)], 29: [4, row(4)], 30: [4, 4], 31: [4], 32: [4, 2, 2, 2, 2, 4, 'blob', 'string', 'string'], 33: [4], 34: [4, 4, 4],
  35: [2, 2, 2, 2, 4, 'blob', 'string', 'string', 'blob'], 36: [4, row(35)], 37: [4, 4, 4, row(35)], 38: [4, 'string', 'blob'], 39: [4, 4, 'string', 'string', WHERE], 40: [4, 4, 'string', WHERE], 41: [row(2), row(2)],
  42: [2, 2, any(1, 2, 6), 'string'], 43: [METHOD, 'blob'], 44: [row(42), TYPE],
};

export interface Token { table: number; row: number }
interface Table { at: number; rows: number; size: number; offsets: number[]; wide: boolean[] }

const BASIC: Record<number, string> = { 1: 'void', 2: 'bool', 3: 'char', 4: 'sbyte', 5: 'byte', 6: 'short', 7: 'ushort', 8: 'int', 9: 'uint', 10: 'long', 11: 'ulong', 12: 'float', 13: 'double', 14: 'string', 22: 'TypedReference', 24: 'nint', 25: 'nuint', 28: 'object' };

/** Bytes that follow each instruction. Those not listed have none; `switch` says itself how many. */
const OPERAND = new Uint8Array(256);
for (const [size, codes] of [
  [1, [0x0e, 0x0f, 0x10, 0x11, 0x12, 0x13, 0x1f, 0xde, ...Array.from({ length: 13 }, (_, i) => 0x2b + i)]], [8, [0x21, 0x23]],
  [4, [0x20, 0x22, 0x27, 0x28, 0x29, 0x6f, 0x70, 0x71, 0x72, 0x73, 0x74, 0x75, 0x79, 0x7b, 0x7c, 0x7d, 0x7e, 0x7f, 0x80, 0x81, 0x8c, 0x8d, 0x8f, 0xa3, 0xa4, 0xa5, 0xc2, 0xc6, 0xd0, 0xdd, ...Array.from({ length: 13 }, (_, i) => 0x38 + i)]],
] as [number, number[]][]) for (const c of codes) OPERAND[c] = size;
const LONG_OPERAND: Record<number, number> = { 0x06: 4, 0x07: 4, 0x09: 2, 0x0a: 2, 0x0b: 2, 0x0c: 2, 0x0d: 2, 0x0e: 2, 0x12: 1, 0x15: 4, 0x16: 4, 0x19: 1, 0x1c: 4 };
/** Instructions that lead to another method, or load a text. */
const CALLS: Record<number, string> = { 0x27: 'jmp', 0x28: 'call', 0x6f: 'callvirt', 0x73: 'newobj' };

/** Past these, a name or a list of names is one that nobody reads to its end. The longest in real programs are far shorter. */
const LONGEST = { name: 512, signature: 4_096 };

export class Clr {
  private readonly view: DataView;
  private readonly tables = new Map<number, Table>();
  private readonly heaps = new Map<string, { at: number; size: number }>();
  private readonly names = new Map<number, string>();
  /** `v4.0.30319`: the release of the format, which hasn't changed since 2010. */
  readonly version: string;
  readonly flags: number;
  readonly entry: Token;
  private readonly resourcesAt: number | null;

  /** Null when it isn't a .NET program, or its tables can't be read. */
  static open(pe: Pe): Clr | null {
    try { return new Clr(pe); } catch { return null; }
  }
  private constructor(private readonly pe: Pe) {
    const v = this.view = pe.view;
    const cli = pe.at(pe.directories[14]?.rva ?? 0);
    if (!pe.directories[14]?.rva || cli === null) throw new Error('Not a .NET program.');
    const root = pe.at(v.getUint32(cli + 8, true));
    if (root === null || v.getUint32(root, true) !== 0x424a5342) throw new Error('No .NET tables.');
    this.flags = v.getUint32(cli + 16, true);
    this.entry = this.token(this.flags & 0x10 ? 0 : v.getUint32(cli + 20, true));
    this.resourcesAt = pe.at(v.getUint32(cli + 24, true));
    const length = v.getUint32(root + 12, true);
    this.version = this.ascii(root + 16, Math.min(length, 255));
    let at = root + 16 + length + 4;
    for (let left = Math.min(16, v.getUint16(at - 2, true)); left > 0; left--) {
      const name = this.ascii(at + 8, 32);
      if (!this.heaps.has(name)) this.heaps.set(name, { at: root + v.getUint32(at, true), size: v.getUint32(at + 4, true) });
      at += 8 + Math.ceil((name.length + 1) / 4) * 4;
    }
    this.readTables();
  }
  private ascii(at: number, most: number): string { let s = ''; for (let i = 0; i < most; i++) { const c = this.view.getUint8(at + i); if (!c) break; s += String.fromCharCode(c); } return s; }

  private readTables(): void {
    const v = this.view;
    const heap = this.heaps.get('#~') ?? this.heaps.get('#-');
    if (!heap) throw new Error('No .NET tables.');
    const sizes = v.getUint8(heap.at + 6);
    const present = [v.getUint32(heap.at + 8, true), v.getUint32(heap.at + 12, true)];
    let at = heap.at + 24;
    const rows = new Array<number>(64).fill(0);
    for (let t = 0; t < 64; t++) if (present[t >> 5]! & (1 << (t & 31))) { rows[t] = v.getUint32(at, true); at += 4; }
    if (sizes & 0x40) at += 4;
    const isWide = (c: Column): boolean => {
      if (typeof c === 'number') return c === 4;
      if (typeof c === 'string') return (sizes & { string: 1, guid: 2, blob: 4 }[c]) !== 0;
      return 'row' in c ? rows[c.row]! > 0xffff : Math.max(...c.any.map((t) => (t === NONE ? 0 : rows[t]!))) >= 2 ** (16 - c.bits);
    };
    for (let t = 0; t < 64; t++) {
      if (!rows[t]) continue;
      const columns = TABLES[t];
      if (!columns) throw new Error('A table nobody knows.');
      const wide = columns.map(isWide);
      const offsets: number[] = [];
      let size = 0;
      for (const w of wide) { offsets.push(size); size += w ? 4 : 2; }
      // More rows than the file has room for is a lie, and lists would go on for ever.
      if (at + size * rows[t]! > v.byteLength) throw new Error('A table that goes past the end.');
      this.tables.set(t, { at, rows: rows[t]!, size, offsets, wide });
      at += size * rows[t]!;
    }
  }

  /** The assembly that a class outside this file is in. */
  assemblyOf(t: Token, depth = 0): string | null {
    if (t.table !== T.TypeRef || depth > 6) return null;
    const scope = this.ref(T.TypeRef, t.row, 0);
    // One class inside another is in the same file as that.
    return scope.table === T.TypeRef ? this.assemblyOf(scope, depth + 1) : scope.table === T.AssemblyRef ? this.text(T.AssemblyRef, scope.row, 6) || null : null;
  }
  rows(table: number): number { return this.tables.get(table)?.rows ?? 0; }
  /** A cell. Rows count from 1, as everywhere in these tables. */
  cell(table: number, rowNumber: number, column: number): number {
    const t = this.tables.get(table);
    if (!t || rowNumber < 1 || rowNumber > t.rows) return 0;
    const at = t.at + (rowNumber - 1) * t.size + t.offsets[column]!;
    return t.wide[column] ? this.view.getUint32(at, true) : this.view.getUint16(at, true);
  }
  /** A cell that names a row of one of several tables. */
  ref(table: number, rowNumber: number, column: number): Token {
    const c = TABLES[table]![column]!;
    const value = this.cell(table, rowNumber, column);
    if (typeof c !== 'object' || !('any' in c)) return { table: typeof c === 'object' ? c.row : 0, row: value };
    return { table: c.any[value & ((1 << c.bits) - 1)] ?? NONE, row: value >>> c.bits };
  }
  token(value: number): Token { return { table: value >>> 24, row: value & 0xffffff }; }

  string(at: number): string {
    const known = this.names.get(at);
    if (known !== undefined) return known;
    const heap = this.heaps.get('#Strings');
    let text = '';
    if (heap && at < heap.size) {
      const from = heap.at + at;
      let end = from;
      while (end < heap.at + heap.size && end - from < LONGEST.name && this.view.getUint8(end) !== 0) end++;
      text = new TextDecoder().decode(this.pe.bytes.subarray(from, end));
    }
    this.names.set(at, text);
    return text;
  }
  text(table: number, rowNumber: number, column: number): string { return this.string(this.cell(table, rowNumber, column)); }
  /** A length in front of bytes: one, two or four bytes long. */
  private length(at: number): [length: number, from: number] {
    const b = this.view.getUint8(at);
    if (!(b & 0x80)) return [b, at + 1];
    if (!(b & 0x40)) return [((b & 0x3f) << 8) | this.view.getUint8(at + 1), at + 2];
    return [((b & 0x1f) << 24) | (this.view.getUint8(at + 1) << 16) | (this.view.getUint8(at + 2) << 8) | this.view.getUint8(at + 3), at + 4];
  }
  private heapBytes(name: string, at: number): Uint8Array {
    const heap = this.heaps.get(name);
    if (!heap || at >= heap.size) return new Uint8Array();
    const [length, from] = this.length(heap.at + at);
    return this.pe.bytes.subarray(from, Math.min(from + length, heap.at + heap.size));
  }
  blob(at: number): Uint8Array { return this.heapBytes('#Blob', at); }
  /** A text the code loads. */
  userString(at: number): string {
    const bytes = this.heapBytes('#US', at);
    let out = '';
    for (let i = 0; i + 1 < Math.min(bytes.length, 4_096); i += 2) out += String.fromCharCode(bytes[i]! | (bytes[i + 1]! << 8));
    return out;
  }
  assemblyName(): string | null { return this.rows(T.Assembly) ? this.text(T.Assembly, 1, 7) || null : null; }
  /** Every text that any of its code loads, in the order it was written. */
  *userStrings(): Generator<string> {
    const heap = this.heaps.get('#US');
    for (let at = 1; heap && at < heap.size;) {
      const [length, from] = this.length(heap.at + at);
      if (length > 1) yield this.userString(at);
      at = from - heap.at + length;
    }
  }
  guid(at: number): string | null {
    const heap = this.heaps.get('#GUID');
    if (!heap || at < 1 || at * 16 > heap.size) return null;
    const b = Array.from(this.pe.bytes.subarray(heap.at + (at - 1) * 16, heap.at + at * 16), (x) => x.toString(16).padStart(2, '0'));
    const part = (...i: number[]) => i.map((x) => b[x]).join('');
    return [part(3, 2, 1, 0), part(5, 4), part(7, 6), part(8, 9), part(10, 11, 12, 13, 14, 15)].join('-');
  }

  private readonly outer = new Map<number, number>();
  /** `Notes.Sync/Worker` for a class inside a class, and its number of type arguments behind a backtick, as the tables have it. */
  typeName({ table, row: r }: Token, depth = 0): string | null {
    if (depth > 12) return null;
    if (table === T.TypeDef) {
      if (!this.outer.size) for (let i = 1; i <= this.rows(T.NestedClass); i++) this.outer.set(this.cell(T.NestedClass, i, 0), this.cell(T.NestedClass, i, 1));
      const [name, space, parent] = [this.text(table, r, 1), this.text(table, r, 2), this.outer.get(r)];
      return !name ? null : parent ? `${this.typeName({ table, row: parent }, depth + 1)}/${name}` : space ? `${space}.${name}` : name;
    }
    if (table === T.TypeRef) {
      const [name, space, scope] = [this.text(table, r, 1), this.text(table, r, 2), this.ref(table, r, 0)];
      return !name ? null : scope.table === T.TypeRef && scope.row ? `${this.typeName(scope, depth + 1)}/${name}` : space ? `${space}.${name}` : name;
    }
    if (table === T.TypeSpec) { const of = this.genericOf(r); return of && this.typeName(of, depth + 1); }
    return null;
  }
  /** What `List<Note>` is made from: `List<T>`. Null for arrays and other shapes. */
  genericOf(spec: number): Token | null {
    const b = this.blob(this.cell(T.TypeSpec, spec, 0));
    // 0x15: made from a generic type. Then whether that's a class or a struct, and which.
    return b[0] === 0x15 ? this.typeIn(b, 2)[0] : b[0] === 0x12 || b[0] === 0x11 ? this.typeIn(b, 1)[0] : null;
  }
  private number(b: Uint8Array, at: number): [value: number, next: number] {
    const x = b[at] ?? 0;
    return !(x & 0x80) ? [x, at + 1] : !(x & 0x40) ? [((x & 0x3f) << 8) | (b[at + 1] ?? 0), at + 2] : [((x & 0x1f) << 24) | ((b[at + 1] ?? 0) << 16) | ((b[at + 2] ?? 0) << 8) | (b[at + 3] ?? 0), at + 4];
  }
  private typeIn(b: Uint8Array, at: number): [Token, next: number] {
    const [value, next] = this.number(b, at);
    return [{ table: [T.TypeDef, T.TypeRef, T.TypeSpec][value & 3] ?? NONE, row: value >>> 2 }, next];
  }

  /** What a method takes and gives back, the way C# writes it. */
  signature(at: number): { takes: string[]; gives: string; generic: number } {
    // 255 things that are all of one class with an endless name: past a point, the rest is only "…".
    let room = LONGEST.signature;
    const cut = (written: string) => { if (written.length > room) return '…'; room -= written.length; return written; };
    const b = this.blob(at);
    let p = 1;
    const number = () => { const [value, next] = this.number(b, p); p = next; return value; };
    const generic = b[0]! & 0x10 ? number() : 0;
    const count = Math.min(number(), 256);
    const type = (depth = 0): string => {
      const kind = b[p++];
      if (kind === undefined || depth > 12) throw new Error('A signature that never ends.');
      if (BASIC[kind]) return BASIC[kind]!;
      switch (kind) {
        case 0x0f: return `${type(depth + 1)}*`;
        case 0x10: return `ref ${type(depth + 1)}`;
        case 0x11: case 0x12: { const [of, next] = this.typeIn(b, p); p = next; return cut(this.typeName(of) ?? '?'); }
        case 0x13: return `T${number() || ''}`;
        case 0x1e: return `M${number() || ''}`;
        case 0x14: { const of = type(depth + 1); const rank = number(); for (let n = number(); n > 0; n--) number(); for (let n = number(); n > 0; n--) number(); return `${of}[${','.repeat(Math.max(0, rank - 1))}]`; }
        case 0x15: { const of = type(depth + 1).replace(/`\d+$/u, ''); const all = Array.from({ length: Math.min(number(), 32) }, () => type(depth + 1)); return `${of}<${all.join(', ')}>`; }
        case 0x1b: { const flags = b[p++]!; if (flags & 0x10) number(); const n = number(); for (let i = 0; i <= n; i++) type(depth + 1); return 'function pointer'; }
        case 0x1d: return `${type(depth + 1)}[]`;
        // Notes for the compiler, a pinned place, the end of the fixed ones.
        case 0x1f: case 0x20: number(); return type(depth + 1);
        case 0x41: case 0x45: return type(depth + 1);
        default: return '?';
      }
    };
    const takes: string[] = [];
    let gives = 'void';
    try { gives = type(); for (let i = 0; i < count; i++) takes.push(type()); } catch { /* as far as it went */ }
    return { takes, gives, generic };
  }

  /** What a method's code calls and which texts it loads. Null when it has no code here. */
  code(method: number): { size: number; calls: { how: string; target: Token }[]; texts: number[] } | null {
    const rva = this.cell(T.MethodDef, method, 0);
    const at = rva ? this.pe.at(rva) : null;
    if (at === null || this.cell(T.MethodDef, method, 1) & 3) return null;
    const v = this.view;
    const head = v.getUint8(at);
    const isTiny = (head & 3) === 2;
    const size = isTiny ? head >> 2 : v.getUint32(at + 4, true);
    let p = at + (isTiny ? 1 : (v.getUint8(at + 1) >> 4) * 4);
    const end = Math.min(p + size, v.byteLength);
    const calls: { how: string; target: Token }[] = [];
    const texts: number[] = [];
    while (p < end) {
      const op = v.getUint8(p++);
      if (op === 0xfe) {
        const second = v.getUint8(p++);
        // The address of a method: a lambda or an event handler, which something calls later.
        if ((second === 0x06 || second === 0x07) && p + 4 <= end) calls.push({ how: 'ldftn', target: this.token(v.getUint32(p, true)) });
        p += LONG_OPERAND[second] ?? 0;
      } else if (op === 0x45) p += 4 + v.getUint32(p, true) * 4;
      else {
        if (CALLS[op] && p + 4 <= end) calls.push({ how: CALLS[op]!, target: this.token(v.getUint32(p, true)) });
        else if (op === 0x72 && p + 4 <= end) texts.push(v.getUint32(p, true) & 0xffffff);
        p += OPERAND[op]!;
      }
    }
    return { size, calls, texts };
  }

  /** The text in an attribute such as `[AssemblyTitle("Notes")]`: its first argument, when that's a text. */
  attributeText(blobAt: number): string | null {
    const b = this.blob(blobAt);
    if (b[0] !== 1 || b[1] !== 0 || b[2] === undefined || b[2] === 0xff) return null;
    const [length, from] = this.number(b, 2);
    return new TextDecoder().decode(b.subarray(from, from + Math.min(length, 4_096)));
  }
  resourceSize(offset: number): number | null {
    try { return this.resourcesAt === null ? null : this.view.getUint32(this.resourcesAt + offset, true); } catch { return null; }
  }
}
