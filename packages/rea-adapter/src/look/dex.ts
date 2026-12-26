// An Android app's compiled code, as its own lists tell it: classes, functions, texts, and for each function the
// instructions. Nothing is run. Every number may be wrong or made up: reading past the end gives zeros or throws, and
// every list stops at a limit.

export interface Member { /** Its row in the list of functions or fields. */ row: number; flags: number; /** Where its instructions are; 0 without any. */ code: number }
export interface Members { staticFields: Member[]; fields: Member[]; direct: Member[]; virtual: Member[] }
/** A fixed value: a number, a text, a class (as its row), or a list of those. */
export type Fixed = { kind: 'number'; value: number } | { kind: 'text'; value: string } | { kind: 'type'; row: number } | { kind: 'list'; items: Fixed[] } | { kind: 'mark'; type: number; values: Map<string, Fixed> } | { kind: 'other' };
/** A note on a class or function that's kept for the running app, such as `@GET("/notes")`. */
export interface Mark { type: number; values: Map<string, Fixed> }

export const FLAG = { public: 1, static: 8, bridge: 0x40, native: 0x100, interface: 0x200, abstract: 0x400, synthetic: 0x1000, constructor: 0x10000 } as const;
/** `text`: the longest name in real apps has 165 letters. Something longer is a text that nobody reads to its end. */
const MOST = { members: 65_536, list: 65_536, depth: 6, text: 4_096 };

export class Dex {
  readonly u8: Uint8Array;
  readonly u16: Uint16Array;
  readonly view: DataView;
  readonly texts: number;
  readonly types: number;
  readonly protos: number;
  readonly fields: number;
  readonly methods: number;
  readonly classes: number;
  private readonly at: { texts: number; types: number; protos: number; fields: number; methods: number; classes: number };
  private readonly known: (string | undefined)[] = [];

  /** Newer tools can put several lists of code in one file. */
  static all(bytes: Uint8Array): Dex[] {
    const out: Dex[] = [];
    // The instructions are read two bytes at a time, which wants an even start.
    const even = bytes.byteOffset % 4 === 0 ? bytes : bytes.slice();
    for (let at = 0; at + 0x70 <= even.length && out.length < 64;) {
      try { out.push(new Dex(even, at)); } catch { break; }
      const size = out.at(-1)!.view.getUint32(at + 32, true);
      if (size < 0x70 || out.at(-1)!.version < 41) break;
      at += size;
    }
    return out;
  }

  readonly version: number;
  private constructor(bytes: Uint8Array, start: number) {
    const v = this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.u8 = bytes;
    this.u16 = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1);
    if (v.getUint32(start, true) !== 0x0a786564 || v.getUint32(start + 40, true) !== 0x12345678) throw new Error('Not Android code.');
    this.version = Number(String.fromCharCode(bytes[start + 4]!, bytes[start + 5]!, bytes[start + 6]!)) || 0;
    const list = (at: number, each: number): [count: number, at: number] => {
      const [count, from] = [v.getUint32(start + at, true), v.getUint32(start + at + 4, true)];
      if (from + count * each > bytes.length) throw new Error('Damaged Android code.');
      return [count, from];
    };
    const [texts, types, protos, fields, methods, classes] = [list(56, 4), list(64, 4), list(72, 12), list(80, 8), list(88, 8), list(96, 32)];
    [this.texts, this.types, this.protos, this.fields, this.methods, this.classes] = [texts[0], types[0], protos[0], fields[0], methods[0], classes[0]];
    this.at = { texts: texts[1], types: types[1], protos: protos[1], fields: fields[1], methods: methods[1], classes: classes[1] };
  }

  text(i: number): string {
    const known = this.known[i];
    if (known !== undefined) return known;
    if (i >= this.texts) return '';
    const { u8 } = this;
    let p = this.view.getUint32(this.at.texts + i * 4, true);
    while (u8[p]! & 0x80) p++;
    p++;
    let out = '';
    for (let a = u8[p]; a !== undefined && a !== 0 && out.length < MOST.text; a = u8[p]) {
      if (a < 0x80) { out += String.fromCharCode(a); p++; }
      else if (a < 0xe0) { out += String.fromCharCode(((a & 0x1f) << 6) | (u8[p + 1]! & 0x3f)); p += 2; }
      else { out += String.fromCharCode(((a & 0xf) << 12) | ((u8[p + 1]! & 0x3f) << 6) | (u8[p + 2]! & 0x3f)); p += 3; }
    }
    return (this.known[i] = out);
  }
  /** Whether a text starts like a web address, without making a text of it. */
  isAddress(i: number): boolean {
    if (i >= this.texts) return false;
    const { u8 } = this;
    let p = this.view.getUint32(this.at.texts + i * 4, true);
    while (u8[p]! & 0x80) p++;
    p++;
    const [a, b, c, d] = [u8[p], u8[p + 1], u8[p + 2], u8[p + 3]];
    return (a === 0x68 && b === 0x74 && c === 0x74 && d === 0x70) || (a === 0x77 && b === 0x73 && (c === 0x3a || (c === 0x73 && d === 0x3a)));
  }
  /** `Lcom/example/Main;` */
  type(i: number): string { return i < this.types ? this.text(this.view.getUint32(this.at.types + i * 4, true)) : ''; }
  protoOf(method: number): number { return this.view.getUint16(this.at.methods + method * 8 + 2, true); }
  methodType(method: number): number { return this.view.getUint16(this.at.methods + method * 8, true); }
  methodText(method: number): number { return this.view.getUint32(this.at.methods + method * 8 + 4, true); }
  fieldType(field: number): number { return this.view.getUint16(this.at.fields + field * 8, true); }
  /** What it holds, as a class. */
  fieldHolds(field: number): number { return this.view.getUint16(this.at.fields + field * 8 + 2, true); }
  fieldText(field: number): number { return this.view.getUint32(this.at.fields + field * 8 + 4, true); }
  gives(proto: number): number { return this.view.getUint32(this.at.protos + proto * 12 + 4, true); }
  takes(proto: number): number[] { return this.typeList(this.view.getUint32(this.at.protos + proto * 12 + 8, true)); }
  private typeList(at: number): number[] {
    if (at === 0) return [];
    const count = Math.min(MOST.list, this.view.getUint32(at, true));
    return Array.from({ length: count }, (_, i) => this.view.getUint16(at + 4 + i * 2, true));
  }

  private classCell(row: number, column: number): number { return this.view.getUint32(this.at.classes + row * 32 + column * 4, true); }
  classType(row: number): number { return this.classCell(row, 0); }
  classFlags(row: number): number { return this.classCell(row, 1); }
  /** The class it builds on; -1 for `Object`, which builds on nothing. */
  superType(row: number): number { const t = this.classCell(row, 2); return t === 0xffffffff ? -1 : t; }
  interfaces(row: number): number[] { return this.typeList(this.classCell(row, 3)); }
  /** The file it was written in, as far as the app's makers left that in. */
  sourceFile(row: number): string | null { const t = this.classCell(row, 4); return t === 0xffffffff ? null : this.text(t) || null; }

  members(row: number): Members {
    const out: Members = { staticFields: [], fields: [], direct: [], virtual: [] };
    const from = this.classCell(row, 6);
    if (from === 0) return out;
    const { u8 } = this;
    let p = from;
    const number = () => { let n = 0; for (let shift = 0; shift < 35; shift += 7) { const b = u8[p++] ?? 0; n |= (b & 0x7f) << shift; if (!(b & 0x80)) break; } return n >>> 0; };
    const counts = [number(), number(), number(), number()].map((n) => Math.min(n, MOST.members)) as [number, number, number, number];
    for (const [i, list] of [out.staticFields, out.fields, out.direct, out.virtual].entries()) {
      let at = 0;
      for (let k = 0; k < counts[i]! && p < u8.length; k++) { at += number(); list.push({ row: at, flags: number(), code: i < 2 ? 0 : number() }); }
    }
    return out;
  }

  /** The values a class's fixed fields start with, in the order of its list of them. */
  startValues(row: number): Fixed[] {
    const at = this.classCell(row, 7);
    if (at === 0) return [];
    try { return new Values(this, at).list(); } catch { return []; }
  }

  /** The notes on a class (`own`), and on its functions by their row. */
  marks(row: number): { own: Mark[]; methods: Map<number, Mark[]> } {
    const out = { own: [] as Mark[], methods: new Map<number, Mark[]>() };
    const at = this.classCell(row, 5);
    if (at === 0) return out;
    const v = this.view;
    try {
      out.own = this.markSet(v.getUint32(at, true));
      const [fields, methods] = [v.getUint32(at + 4, true), Math.min(MOST.members, v.getUint32(at + 8, true))];
      for (let i = 0, p = at + 16 + fields * 8; i < methods; i++, p += 8) out.methods.set(v.getUint32(p, true), this.markSet(v.getUint32(p + 4, true)));
    } catch { /* what was read so far stands */ }
    return out;
  }
  private markSet(at: number): Mark[] {
    if (at === 0) return [];
    const out: Mark[] = [];
    for (let i = 0, count = Math.min(64, this.view.getUint32(at, true)); i < count; i++) {
      const values = new Values(this, this.view.getUint32(at + 4 + i * 4, true) + 1);
      out.push(values.mark());
    }
    return out;
  }

  /** The line each instruction was written on, as steps: from that instruction on, that line. */
  lines(code: number): { at: number; line: number }[] {
    const out: { at: number; line: number }[] = [];
    const from = this.view.getUint32(code + 8, true);
    if (from === 0 || from >= this.u8.length) return out;
    const { u8 } = this;
    let p = from;
    const number = () => { let n = 0; for (let shift = 0; shift < 35; shift += 7) { const b = u8[p++] ?? 0; n |= (b & 0x7f) << shift; if (!(b & 0x80)) break; } return n >>> 0; };
    const signed = () => { let n = 0, shift = 0, b = 0; do { b = u8[p++] ?? 0; n |= (b & 0x7f) << shift; shift += 7; } while (b & 0x80 && shift < 35); return shift < 32 && b & 0x40 ? n | (-1 << shift) : n; };
    let [line, at] = [number(), 0];
    for (let names = Math.min(256, number()); names > 0; names--) number();
    while (p < u8.length && out.length < 20_000) {
      const op = u8[p++]!;
      if (op === 0) break;
      if (op === 1) at += number();
      else if (op === 2) line += signed();
      else if (op === 3) { number(); number(); number(); }
      else if (op === 4) { number(); number(); number(); number(); }
      else if (op === 5 || op === 6 || op === 9) number();
      else if (op >= 10) { line += -4 + ((op - 10) % 15); at += Math.floor((op - 10) / 15); out.push({ at, line }); }
    }
    return out;
  }
}

/** Reads values the way notes and fixed fields keep them. */
class Values {
  constructor(private readonly dex: Dex, private p: number) {}
  private number(): number { let n = 0; for (let shift = 0; shift < 35; shift += 7) { const b = this.dex.u8[this.p++] ?? 0; n |= (b & 0x7f) << shift; if (!(b & 0x80)) break; } return n >>> 0; }
  list(depth = 0): Fixed[] {
    const count = Math.min(MOST.list, this.number());
    const out: Fixed[] = [];
    for (let i = 0; i < count && this.p < this.dex.u8.length; i++) out.push(this.one(depth));
    return out;
  }
  mark(depth = 0): Mark {
    const type = this.number();
    const values = new Map<string, Fixed>();
    for (let i = Math.min(256, this.number()); i > 0 && this.p < this.dex.u8.length; i--) { const name = this.dex.text(this.number()); values.set(name, this.one(depth)); }
    return { type, values };
  }
  private one(depth: number): Fixed {
    if (depth > MOST.depth) throw new Error('Too deep.');
    const head = this.dex.u8[this.p++] ?? 0;
    const [kind, extra] = [head & 0x1f, head >> 5];
    if (kind === 0x1c) return { kind: 'list', items: this.list(depth + 1) };
    if (kind === 0x1d) return { ...this.mark(depth + 1), kind: 'mark' };
    if (kind === 0x1e) return { kind: 'other' };
    if (kind === 0x1f) return { kind: 'number', value: extra };
    let n = 0;
    for (let i = 0; i <= extra; i++) n += (this.dex.u8[this.p++] ?? 0) * 2 ** (i * 8);
    if (kind === 0x17) return { kind: 'text', value: this.dex.text(n) };
    if (kind === 0x18) return { kind: 'type', row: n };
    if (kind === 0x04) return { kind: 'number', value: extra === 3 ? n | 0 : (n << (24 - extra * 8)) >> (24 - extra * 8) };
    return kind <= 0x06 ? { kind: 'number', value: n } : { kind: 'other' };
  }
}

/** `Lcom/example/Main$Notes;` → `com.example.Main$Notes`; `[I` → `int[]`. */
export function plainType(type: string): string {
  const deep = type.lastIndexOf('[') + 1;
  const one = type.charCodeAt(deep) === 0x4c ? type.slice(deep + 1, -1).replaceAll('/', '.') : { V: 'void', Z: 'boolean', B: 'byte', S: 'short', C: 'char', I: 'int', J: 'long', F: 'float', D: 'double' }[type.slice(deep)] ?? type.slice(deep);
  return one + '[]'.repeat(deep);
}

/** How long each instruction is, in steps of two bytes, by its first byte. */
export const LENGTH = new Uint8Array(256).fill(1);
const long = (length: number, ...ranges: [from: number, to?: number][]) => { for (const [from, to = from] of ranges) LENGTH.fill(length, from, to + 1); };
long(2, [0x02], [0x05], [0x08], [0x13], [0x15, 0x16], [0x19, 0x1a], [0x1c], [0x1f, 0x20], [0x22, 0x23], [0x29], [0x2d, 0x3d], [0x44, 0x6d], [0x90, 0xaf], [0xd0, 0xe2], [0xfe, 0xff]);
long(3, [0x03], [0x06], [0x09], [0x14], [0x17], [0x1b], [0x24, 0x26], [0x2a, 0x2c], [0x6e, 0x72], [0x74, 0x78], [0xfc, 0xfd]);
long(4, [0xfa, 0xfb]);
long(5, [0x18]);

/** The length of a table of jumps or numbers that sits among the instructions, in steps; 0 when there's none here. */
export function tableLength(u16: Uint16Array, at: number): number {
  const count = u16[at + 1]!;
  switch (u16[at]) {
    case 0x0100: return count * 2 + 4;
    case 0x0200: return count * 4 + 2;
    case 0x0300: return Math.floor((count * (u16[at + 2]! + u16[at + 3]! * 65_536) + 1) / 2) + 4;
    default: return 0;
  }
}
