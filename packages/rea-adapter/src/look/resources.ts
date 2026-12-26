// The two formats Android packs an app's settings in: XML as numbers, with its texts in one list, and the table that
// says which text, picture or layout each resource number stands for.

/** What a number in either format means. */
export const VALUE = { reference: 1, text: 3, float: 4, whole: 0x10, hex: 0x11, yesNo: 0x12 } as const;
export interface Value { type: number; data: number; text: string | null }
export interface Xml { name: string; attributes: Map<string, Value>; children: Xml[] }
/** What each resource number stands for. */
export interface Table {
  /** `string/app_name`. */
  name(id: number): string | null;
  value(id: number): Value | null;
  /** What a value comes down to, once every reference in it is followed. */
  settle(value: Value | undefined): Value | null;
}

const MOST = { depth: 64, elements: 200_000, texts: 2_000_000, entries: 65_536, text: 4_096 };

/** Android writes a picture letter such as 🌿 as two halves of three bytes each, which no other reader of UTF-8 takes. */
function letters(bytes: Uint8Array): string {
  const text = new TextDecoder().decode(bytes);
  if (!text.includes('\ufffd')) return text;
  let out = '';
  for (let p = 0; p < bytes.length;) {
    const a = bytes[p]!;
    const length = a < 0x80 ? 1 : a < 0xe0 ? 2 : a < 0xf0 ? 3 : 4;
    if (length === 3 && a === 0xed) out += String.fromCharCode(0xd000 | ((bytes[p + 1]! & 0x3f) << 6) | (bytes[p + 2]! & 0x3f));
    else out += new TextDecoder().decode(bytes.subarray(p, p + length));
    p += length;
  }
  return out;
}

/** The list of texts that both formats start with. */
class Texts {
  readonly count: number;
  private readonly known = new Map<number, string>();
  constructor(private readonly v: DataView, private readonly at: number) {
    this.count = Math.min(MOST.texts, v.getUint32(at + 8, true));
  }
  get(i: number): string | null {
    if (i < 0 || i >= this.count) return null;
    let text = this.known.get(i);
    if (text === undefined) { try { text = this.read(i); } catch { return null; } this.known.set(i, text); }
    return text;
  }
  private read(i: number): string {
    const { v, at } = this;
    let p = at + v.getUint32(at + 20, true) + v.getUint32(at + v.getUint16(at + 2, true) + i * 4, true);
    if (v.getUint32(at + 16, true) & 0x100) {
      const length = () => { const a = v.getUint8(p++); return a & 0x80 ? ((a & 0x7f) << 8) | v.getUint8(p++) : a; };
      length();
      const bytes = Math.min(length(), MOST.text * 3);
      return letters(new Uint8Array(v.buffer, v.byteOffset + p, bytes)).slice(0, MOST.text);
    }
    let length = v.getUint16(p, true);
    p += 2;
    if (length & 0x8000) { length = ((length & 0x7fff) << 16) | v.getUint16(p, true); p += 2; }
    return new TextDecoder('utf-16le').decode(new Uint8Array(v.buffer, v.byteOffset + p, Math.min(length, MOST.text) * 2));
  }
}

/**
 * The attributes that are read here, by Android's own numbers. The names beside the numbers are only for people, and some
 * tools empty them.
 */
const ATTRIBUTES: Record<number, string> = {
  0x01010001: 'label', 0x01010003: 'name', 0x01010006: 'permission', 0x01010007: 'readPermission', 0x01010008: 'writePermission', 0x0101000e: 'enabled', 0x0101000f: 'debuggable', 0x01010010: 'exported',
  0x01010011: 'process', 0x01010018: 'authorities', 0x01010020: 'description', 0x01010024: 'value', 0x01010025: 'resource', 0x01010026: 'mimeType', 0x01010027: 'scheme', 0x01010028: 'host', 0x01010029: 'port',
  0x0101002a: 'path', 0x0101002b: 'pathPrefix', 0x0101002c: 'pathPattern', 0x01010202: 'targetActivity', 0x0101020c: 'minSdkVersion', 0x0101021b: 'versionCode', 0x0101021c: 'versionName', 0x01010270: 'targetSdkVersion',
  0x01010271: 'maxSdkVersion', 0x01010280: 'allowBackup', 0x010104ec: 'usesCleartextTraffic', 0x01010527: 'networkSecurityConfig', 0x01010599: 'foregroundServiceType',
};

/** An XML file as Android packs it. Null when it isn't one. */
export function readXml(bytes: Uint8Array): Xml | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 16 || v.getUint16(0, true) !== 3) return null;
  let texts: Texts | null = null;
  let numbers = 0, count = 0, elements = 0;
  let root: Xml | null = null;
  const open: Xml[] = [];
  try {
    for (let at = v.getUint16(2, true); at + 8 <= bytes.length;) {
      const [kind, size] = [v.getUint16(at, true), v.getUint32(at + 4, true)];
      if (size < 8) break;
      if (kind === 1) texts ??= new Texts(v, at);
      else if (kind === 0x180) { numbers = at + 8; count = (size - 8) >> 2; }
      else if (kind === 0x102 && texts) {
        if (++elements > MOST.elements || open.length > MOST.depth) break;
        const body = at + v.getUint16(at + 2, true);
        const element: Xml = { name: texts.get(v.getUint32(body + 4, true)) ?? '', attributes: new Map(), children: [] };
        const [first, each, many] = [body + v.getUint16(body + 8, true), v.getUint16(body + 10, true) || 20, v.getUint16(body + 12, true)];
        for (let i = 0, a = first; i < many && a + 20 <= at + size; i++, a += each) {
          const nameAt = v.getUint32(a + 4, true);
          const name = (nameAt < count ? ATTRIBUTES[v.getUint32(numbers + nameAt * 4, true)] : undefined) ?? texts.get(nameAt) ?? '';
          const [type, data, raw] = [v.getUint8(a + 15), v.getUint32(a + 16, true), v.getUint32(a + 8, true)];
          if (!element.attributes.has(name)) element.attributes.set(name, { type, data, text: type === VALUE.text ? texts.get(data) : raw === 0xffffffff ? null : texts.get(raw) });
        }
        if (open.length) open.at(-1)!.children.push(element); else root ??= element;
        open.push(element);
      } else if (kind === 0x103) open.pop();
      at += size;
    }
  } catch { /* cut short: what was read so far stands */ }
  return root;
}

export function* everyElement(x: Xml): Generator<Xml> { yield x; for (const c of x.children) yield* everyElement(c); }

/** What each resource number stands for. Of the many versions of a text, the one for any language, or else the English one. */
export class Resources implements Table {
  private readonly texts: Texts;
  /** By package and kind: where the lists for each kind of phone and language are, the plainest first. */
  private readonly lists = new Map<number, { at: number; rank: number }[]>();
  private readonly kinds = new Map<number, { kinds: Texts; names: Texts }>();
  private readonly v: DataView;

  static open(bytes: Uint8Array): Resources | null {
    try { return new Resources(bytes); } catch { return null; }
  }
  private constructor(bytes: Uint8Array) {
    const v = this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (v.getUint16(0, true) !== 2) throw new Error('Not a table of resources.');
    let texts: Texts | null = null;
    for (let at = v.getUint16(2, true); at + 8 <= bytes.length;) {
      const [kind, size] = [v.getUint16(at, true), v.getUint32(at + 4, true)];
      if (size < 8) break;
      if (kind === 1) texts ??= new Texts(v, at);
      else if (kind === 0x200) this.readPackage(at, Math.min(bytes.length, at + size));
      at += size;
    }
    if (!texts) throw new Error('Not a table of resources.');
    this.texts = texts;
    for (const list of this.lists.values()) list.sort((a, b) => a.rank - b.rank);
  }

  private readPackage(start: number, end: number): void {
    const v = this.v;
    const id = v.getUint32(start + 8, true);
    this.kinds.set(id, { kinds: new Texts(v, start + v.getUint32(start + 268, true)), names: new Texts(v, start + v.getUint32(start + 276, true)) });
    for (let at = start + v.getUint16(start + 2, true); at + 8 <= end;) {
      const [kind, size] = [v.getUint16(at, true), v.getUint32(at + 4, true)];
      if (size < 8) break;
      if (kind === 0x201) {
        const key = (id << 8) | v.getUint8(at + 8);
        const config = at + 20;
        const long = v.getUint32(config, true);
        const language = v.getUint32(config + 8, true);
        // Everything after the language, up to where older tools end it, is about the phone: its screen, its size, its version.
        let special = 0;
        for (let p = config + 4; p < config + Math.min(long, 36); p += 4) if (p !== config + 8 && v.getUint32(p, true) !== 0) special++;
        const rank = (language === 0 ? 0 : (language & 0xffff) === 0x6e65 ? 100 : 200) + special;
        const list = this.lists.get(key);
        if (list) list.push({ at, rank }); else this.lists.set(key, [{ at, rank }]);
      }
      at += size;
    }
  }

  name(id: number): string | null {
    const names = this.kinds.get(id >>> 24);
    const entry = this.entry(id);
    if (!names || entry === null) return null;
    try { return `${names.kinds.get(((id >>> 16) & 0xff) - 1) ?? '?'}/${names.names.get(this.keyOf(entry)) ?? '?'}`; } catch { return null; }
  }
  private keyOf(entry: number): number { return this.v.getUint16(entry + 2, true) & 8 ? this.v.getUint16(entry, true) : this.v.getUint32(entry + 4, true); }

  private entry(id: number): number | null {
    const v = this.v;
    const wanted = id & 0xffff;
    for (const { at } of this.lists.get(((id >>> 24) << 8) | ((id >>> 16) & 0xff)) ?? []) {
      try {
        const [flags, count, first] = [v.getUint8(at + 9), v.getUint32(at + 12, true), v.getUint32(at + 16, true)];
        const offsets = at + v.getUint16(at + 2, true);
        let offset = 0xffffffff;
        if (flags & 1) {
          for (let low = 0, high = Math.min(count, MOST.entries) - 1; low <= high;) {
            const middle = (low + high) >> 1;
            const is = v.getUint16(offsets + middle * 4, true);
            if (is === wanted) { offset = v.getUint16(offsets + middle * 4 + 2, true) * 4; break; }
            if (is < wanted) low = middle + 1; else high = middle - 1;
          }
        } else if (wanted < count) {
          if (flags & 2) { const o = v.getUint16(offsets + wanted * 2, true); offset = o === 0xffff ? 0xffffffff : o * 4; } else offset = v.getUint32(offsets + wanted * 4, true);
        }
        if (offset !== 0xffffffff) return at + first + offset;
      } catch { /* a damaged list says nothing */ }
    }
    return null;
  }

  value(id: number): Value | null {
    const at = this.entry(id);
    if (at === null) return null;
    try {
      const v = this.v;
      const flags = v.getUint16(at + 2, true);
      if (flags & 1) return null;
      const [type, data] = flags & 8 ? [flags >> 8, v.getUint32(at + 4, true)] : [v.getUint8(at + 8 + 3), v.getUint32(at + 8 + 4, true)];
      return { type, data, text: type === VALUE.text ? this.texts.get(data) : null };
    } catch { return null; }
  }

  settle(value: Value | undefined, depth = 0): Value | null {
    if (!value) return null;
    return value.type === VALUE.reference && depth < 8 ? this.settle(this.value(value.data) ?? undefined, depth + 1) : value;
  }
}

/** A value as it would be written in the XML it came from. */
export function written(value: Value | undefined, resources: Table | null): string | null {
  const v = (resources ? resources.settle(value) : null) ?? value;
  if (!v) return null;
  switch (v.type) {
    case VALUE.text: return v.text;
    case VALUE.yesNo: return v.data !== 0 ? 'true' : 'false';
    case VALUE.whole: return String(v.data | 0);
    case VALUE.hex: return `0x${v.data.toString(16)}`;
    case VALUE.float: { const b = new DataView(new ArrayBuffer(4)); b.setUint32(0, v.data); return String(Math.round(b.getFloat32(0) * 1e6) / 1e6); }
    case VALUE.reference: return resources?.name(v.data) ? `@${resources.name(v.data)}` : v.text;
    default: return v.text;
  }
}
