// Writes small Android apps by hand, instruction by instruction: for what no compiler makes on request, such as an app
// that names its code like a library's. The formats are the ones in Android's own documentation.
import { crc32, deflateRawSync } from 'node:zlib';

class Bytes {
  private b = Buffer.alloc(1 << 14);
  length = 0;
  private room(n: number): void { while (this.length + n > this.b.length) this.b = Buffer.concat([this.b, Buffer.alloc(this.b.length)]); }
  u1(...v: number[]): this { this.room(v.length); for (const x of v) this.b[this.length++] = x & 255; return this; }
  u2(...v: number[]): this { this.room(v.length * 2); for (const x of v) this.length = this.b.writeUInt16LE(x & 0xffff, this.length); return this; }
  u4(...v: number[]): this { this.room(v.length * 4); for (const x of v) this.length = this.b.writeUInt32LE(x >>> 0, this.length); return this; }
  raw(of: Uint8Array): this { this.room(of.length); this.b.set(of, this.length); this.length += of.length; return this; }
  leb(v: number): this { do { const low = v & 127; v >>>= 7; this.u1(v ? low | 128 : low); } while (v); return this; }
  align(n: number): this { while (this.length % n) this.u1(0); return this; }
  set(at: number, v: number): void { this.b.writeUInt32LE(v >>> 0, at); }
  done(): Buffer { return this.b.subarray(0, this.length); }
}

/** `com.example.Main` → `Lcom/example/Main;`. Plain types stay as they are: `int`. */
const PLAIN: Record<string, string> = { void: 'V', int: 'I', boolean: 'Z', long: 'J' };
const typeOf = (name: string) => PLAIN[name] ?? (name.endsWith('[]') ? `[L${name.slice(0, -2).replaceAll('.', '/')};` : `L${name.replaceAll('.', '/')};`);
const OPS = { virtual: 0x6e, super: 0x6f, direct: 0x70, static: 0x71, interface: 0x72 } as const;

/** The instructions of one function. */
export class Code {
  readonly words: number[] = [];
  private readonly labels = new Map<string, number>();
  private readonly later: (() => void)[] = [];
  constructor(private readonly dex: SmallDex) {}
  /** `call('static', 'java.lang.System.loadLibrary', ['void', 'java.lang.String'], 0)`: what it gives comes first, then what it takes. */
  call(kind: keyof typeof OPS, method: string, proto: string[] = ['void'], ...registers: number[]): this {
    const dot = method.lastIndexOf('.');
    const [c = 0, d = 0, e = 0, f = 0, g = 0] = registers;
    this.words.push(OPS[kind] | (g << 8) | (registers.length << 12), this.dex.method(method.slice(0, dot), method.slice(dot + 1), proto), c | (d << 4) | (e << 8) | (f << 12));
    return this;
  }
  text(register: number, value: string): this { this.words.push(0x1a | (register << 8), this.dex.text(value)); return this; }
  /** From -8 to 7. */
  number(register: number, value: number): this { this.words.push(0x12 | (register << 8) | ((value & 15) << 12)); return this; }
  make(register: number, type: string): this { this.words.push(0x22 | (register << 8), this.dex.type(type)); return this; }
  classOf(register: number, type: string): this { this.words.push(0x1c | (register << 8), this.dex.type(type)); return this; }
  fixed(register: number, field: string, type: string): this { this.words.push(0x62 | (register << 8), this.dex.field(field, type)); return this; }
  /** Reads a number that an object keeps. */
  get(register: number, from: number, field: string): this { this.words.push(0x52 | (register << 8) | (from << 12), this.dex.field(field, 'int')); return this; }
  put(register: number, into: number, field: string): this { this.words.push(0x59 | (register << 8) | (into << 12), this.dex.field(field, 'int')); return this; }
  result(register: number): this { this.words.push(0x0c | (register << 8)); return this; }
  label(name: string): this { this.labels.set(name, this.words.length); return this; }
  ifZero(register: number, to: string): this { const at = this.words.length; this.words.push(0x38 | (register << 8), 0); this.later.push(() => { this.words[at + 1] = (this.labels.get(to)! - at) & 0xffff; }); return this; }
  /** Goes to one of these by a number that counts from 0. Any other goes on. */
  choose(register: number, ...to: string[]): this {
    const at = this.words.length;
    this.words.push(0x2b | (register << 8), 0, 0);
    this.later.push(() => {
      if (this.words.length % 2) this.words.push(0);
      this.words[at + 1] = this.words.length - at;
      this.words.push(0x0100, to.length, 0, 0, ...to.flatMap((name) => { const by = this.labels.get(name)! - at; return [by & 0xffff, (by >> 16) & 0xffff]; }));
    });
    return this;
  }
  end(): this { this.words.push(0x0e); return this; }
  finish(): number[] { for (const f of this.later) f(); return this.words; }
}

export interface SmallMethod { name: string; proto?: string[]; isStatic?: boolean; code?: (c: Code) => unknown }
/** `numbers`: whole numbers that its objects keep, set by its constructors alone. */
export interface SmallClass { name: string; base?: string; does?: string[]; source?: string; methods?: SmallMethod[]; isInterface?: boolean; numbers?: string[] }

export class SmallDex {
  private readonly texts = new Map<string, number>();
  private readonly types = new Map<string, number>();
  private readonly protos = new Map<string, { at: number; of: string[] }>();
  private readonly fields = new Map<string, { at: number; type: string; name: string; holds: string }>();
  private readonly methods = new Map<string, { at: number; type: string; name: string; proto: string[] }>();
  private readonly classes: (SmallClass & { codes: (number[] | null)[] })[] = [];
  text(s: string): number { const known = this.texts.get(s) ?? this.texts.size; this.texts.set(s, known); return known; }
  type(name: string): number { const t = typeOf(name); this.text(t); const known = this.types.get(t) ?? this.types.size; this.types.set(t, known); return known; }
  private proto(of: string[]): string { const key = of.join(); if (!this.protos.has(key)) { of.forEach((t) => this.type(t)); this.text('V'); this.protos.set(key, { at: this.protos.size, of }); } return key; }
  method(type: string, name: string, proto: string[]): number {
    const key = `${type}.${name}(${proto.join()})`;
    const known = this.methods.get(key);
    if (known) return known.at;
    this.type(type); this.proto(proto); this.text(name);
    this.methods.set(key, { at: this.methods.size, type, name, proto });
    return this.methods.size - 1;
  }
  field(path: string, holds: string): number {
    const known = this.fields.get(path);
    if (known) return known.at;
    const dot = path.lastIndexOf('.');
    this.type(path.slice(0, dot)); this.type(holds); this.text(path.slice(dot + 1));
    this.fields.set(path, { at: this.fields.size, type: path.slice(0, dot), name: path.slice(dot + 1), holds });
    return this.fields.size - 1;
  }
  add(...classes: SmallClass[]): this {
    for (const c of classes) {
      this.type(c.name); this.type(c.base ?? 'java.lang.Object'); (c.does ?? []).forEach((t) => this.type(t)); if (c.source) this.text(c.source);
      for (const n of c.numbers ?? []) this.field(`${c.name}.${n}`, 'int');
      const codes = (c.methods ?? []).map((m) => { this.method(c.name, m.name, m.proto ?? ['void']); if (!m.code) return null; const code = new Code(this); m.code(code); return code.finish(); });
      this.classes.push({ ...c, codes });
    }
    return this;
  }
  write(): Buffer {
    const o = new Bytes();
    const typeNumber = (name: string) => this.types.get(typeOf(name))!;
    o.raw(Buffer.from('dex\n035\0', 'latin1'));
    while (o.length < 0x70) o.u1(0);
    const at = { texts: o.length, types: 0, protos: 0, fields: 0, methods: 0, classes: 0 };
    for (let i = 0; i < this.texts.size; i++) o.u4(0);
    at.types = o.length; for (const t of this.types.keys()) o.u4(this.texts.get(t)!);
    at.protos = o.length; for (let i = 0; i < this.protos.size; i++) o.u4(0, 0, 0);
    at.fields = o.length; for (const f of this.fields.values()) o.u2(typeNumber(f.type), typeNumber(f.holds)).u4(this.texts.get(f.name)!);
    at.methods = o.length; for (const m of this.methods.values()) o.u2(typeNumber(m.type), this.protos.get(m.proto.join())!.at).u4(this.texts.get(m.name)!);
    at.classes = o.length; for (let i = 0; i < this.classes.length * 8; i++) o.u4(0);
    const list = (types: string[]) => { if (!types.length) return 0; o.align(4); const from = o.length; o.u4(types.length); for (const t of types) o.u2(typeNumber(t)); return from; };
    for (const { at: i, of } of this.protos.values()) { const takes = list(of.slice(1)); [this.texts.get('V')!, typeNumber(of[0]!), takes].forEach((v, k) => o.set(at.protos + i * 12 + k * 4, v)); }
    for (const [i, c] of this.classes.entries()) {
      const own = (c.methods ?? []).map((m, k) => {
        const words = c.codes[k];
        let code = 0;
        if (words) { o.align(4); code = o.length; o.u2(12, (m.isStatic ? 0 : 1) + (m.proto?.length ?? 1) - 1, 5, 0).u4(0, words.length).u2(...words); }
        const isDirect = m.isStatic || m.name.startsWith('<');
        return { row: this.method(c.name, m.name, m.proto ?? ['void']), flags: 1 | (m.isStatic ? 8 : 0) | (m.name.startsWith('<') ? 0x10000 : 0) | (words ? 0 : 0x400), code, isDirect };
      });
      const does = list(c.does ?? []);
      const data = o.length;
      const [direct, virtual] = [own.filter((m) => m.isDirect), own.filter((m) => !m.isDirect)];
      o.leb(0).leb(c.numbers?.length ?? 0).leb(direct.length).leb(virtual.length);
      let before = 0;
      for (const at of (c.numbers ?? []).map((n) => this.field(`${c.name}.${n}`, 'int')).sort((x, y) => x - y)) { o.leb(at - before).leb(0x1011); before = at; }
      for (const group of [direct, virtual]) { let last = 0; for (const m of group.sort((x, y) => x.row - y.row)) { o.leb(m.row - last).leb(m.flags).leb(m.code); last = m.row; } }
      [typeNumber(c.name), c.isInterface ? 0x601 : 1, typeNumber(c.base ?? 'java.lang.Object'), does, c.source ? this.texts.get(c.source)! : 0xffffffff, 0, data, 0].forEach((v, k) => o.set(at.classes + i * 32 + k * 4, v));
    }
    for (const [text, i] of this.texts) { o.set(at.texts + i * 4, o.length); o.leb(text.length).raw(Buffer.from(text)).u1(0); }
    [[32, o.length], [36, 0x70], [40, 0x12345678], [56, this.texts.size], [60, at.texts], [64, this.types.size], [68, at.types], [72, this.protos.size], [76, at.protos], [80, this.fields.size], [84, at.fields], [88, this.methods.size], [92, at.methods], [96, this.classes.length], [100, at.classes]].forEach(([p, v]) => o.set(p!, v!));
    return o.done();
  }
}

export interface Element { name: string; attributes?: Record<string, string | number | boolean>; children?: Element[] }
/** XML the way Android packs it. */
export function packedXml(root: Element): Buffer {
  const pool = new Map<string, number>();
  const s = (t: string) => { const known = pool.get(t) ?? pool.size; pool.set(t, known); return known; };
  const body = new Bytes();
  const walk = (e: Element): void => {
    const all = Object.entries(e.attributes ?? {});
    body.u2(0x102, 16).u4(36 + all.length * 20, 1, 0xffffffff, 0xffffffff, s(e.name)).u2(20, 20, all.length, 0, 0, 0);
    for (const [k, v] of all) body.u4(0xffffffff, s(k), typeof v === 'string' ? s(v) : 0xffffffff).u2(8).u1(0, typeof v === 'string' ? 3 : typeof v === 'boolean' ? 0x12 : 0x10).u4(typeof v === 'string' ? s(v) : typeof v === 'boolean' ? (v ? 0xffffffff : 0) : v);
    (e.children ?? []).forEach(walk);
    body.u2(0x103, 16).u4(24, 1, 0xffffffff, 0xffffffff, s(e.name));
  };
  walk(root);
  const data = new Bytes();
  const places = [...pool.keys()].map((t) => { const from = data.length; if (t.length > 0x7fff) data.u2(0x8000 | (t.length >>> 16)); data.u2(t.length).raw(Buffer.from(t, 'utf16le')).u2(0); return from; });
  data.align(4);
  const size = 28 + places.length * 4 + data.length;
  return new Bytes().u2(3, 8).u4(8 + size + body.length).u2(1, 28).u4(size, places.length, 0, 0, 28 + places.length * 4, 0, ...places).raw(data.done()).raw(body.done()).done();
}

/** `size` can lie about how long a file is, and `like` puts another name on the bytes of an earlier one. */
export function zipOf(files: { name: string; data: Uint8Array; isStored?: boolean; size?: number; like?: number }[]): Buffer {
  const [out, list] = [new Bytes(), new Bytes()];
  const placed: { at: number; packed: Uint8Array; method: number }[] = [];
  for (const f of files) {
    const name = Buffer.from(f.name);
    const method = f.isStored ? 0 : 8;
    let place = f.like === undefined ? undefined : placed[f.like];
    if (!place) { place = { at: out.length, packed: f.isStored ? f.data : deflateRawSync(f.data), method }; out.u4(0x04034b50).u2(20, 0, method, 0, 0).u4(crc32(f.data), place.packed.length, f.size ?? f.data.length).u2(name.length, 0).raw(name).raw(place.packed); }
    placed.push(place);
    list.u4(0x02014b50).u2(20, 20, 0, place.method, 0, 0).u4(crc32(f.data), place.packed.length, f.size ?? f.data.length).u2(name.length, 0, 0, 0, 0).u4(0, place.at).raw(name);
  }
  const from = out.length;
  return Buffer.from(out.raw(list.done()).u4(0x06054b50).u2(0, 0, files.length, files.length).u4(list.length, from).u2(0).done());
}

export const LAUNCHER: Element = { name: 'intent-filter', children: [{ name: 'action', attributes: { name: 'android.intent.action.MAIN' } }, { name: 'category', attributes: { name: 'android.intent.category.LAUNCHER' } }] };
export const waitsFor = (...actions: string[]): Element => ({ name: 'intent-filter', children: actions.map((name) => ({ name: 'action', attributes: { name } })) });
export const part = (kind: 'activity' | 'activity-alias' | 'service' | 'receiver' | 'provider', name: string, attributes: Element['attributes'] = {}, ...children: Element[]): Element => ({ name: kind, attributes: { name, ...attributes }, children });

/** An app of these parts, asking for these permissions, with this code. */
export function smallApp({ id = 'com.example.small', parts, permissions = [], version = '1.0', dexes, more = [] }: { id?: string; parts: Element[]; permissions?: string[]; version?: string; dexes: SmallDex[]; more?: Parameters<typeof zipOf>[0] }): Buffer {
  const manifest = packedXml({ name: 'manifest', attributes: { package: id, versionName: version }, children: [...permissions.map((name) => ({ name: 'uses-permission', attributes: { name: `android.permission.${name}` } })), { name: 'application', attributes: { label: 'Small' }, children: parts }] });
  return zipOf([{ name: 'AndroidManifest.xml', data: manifest }, ...dexes.map((d, i) => ({ name: `classes${i ? i + 1 : ''}.dex`, data: d.write() })), ...more]);
}
