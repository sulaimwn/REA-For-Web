// Android App Bundles (.aab), which developers send to Google Play. The code in them is the same as in an app; the
// manifest and the texts are written another way, as protocol buffers (aapt2's Resources.proto).
import { VALUE, type Table, type Value, type Xml } from './resources.js';

const MOST = { depth: 64, elements: 200_000, entries: 1_000_000, text: 4_096 };
const letters = new TextDecoder();

/** One message: its fields by number, each a whole number or a stretch of bytes. */
function* fields(b: Uint8Array): Generator<{ field: number; number: number; bytes: Uint8Array | null }> {
  let p = 0;
  let low = 0;
  const whole = () => { let n = 0, scale = 1; low = 0; for (let i = 0; i < 10; i++) { const c = b[p++] ?? 0; n += (c & 0x7f) * scale; if (i < 5) low |= (c & 0x7f) << (i * 7); scale *= 128; if (!(c & 0x80)) break; } return n; };
  while (p < b.length) {
    const key = whole();
    const [field, kind] = [Math.floor(key / 8), key % 8];
    // Nothing here is bigger than 32 bits, but numbers below zero are written as 64.
    if (kind === 0) { whole(); yield { field, number: low, bytes: null }; }
    else if (kind === 2) { const size = whole(); if (p + size > b.length) return; yield { field, number: 0, bytes: b.subarray(p, p + size) }; p += size; }
    else if (kind === 5 || kind === 1) { const size = kind === 5 ? 4 : 8; yield { field, number: 0, bytes: b.subarray(p, p + size) }; p += size; }
    else return;
  }
}
const one = (b: Uint8Array | null, field: number) => { if (b) for (const f of fields(b)) if (f.field === field) return f; return null; };
const textOf = (b: Uint8Array | null | undefined) => (b ? letters.decode(b.subarray(0, MOST.text * 3)).slice(0, MOST.text) : '');

/** An `Item`: a reference, a text, or a plain value such as a number or yes and no. */
function item(b: Uint8Array | null): Value | null {
  if (!b) return null;
  for (const { field, bytes } of fields(b)) {
    if (field === 1) { const [id, name] = [one(bytes, 2)?.number ?? 0, textOf(one(bytes, 3)?.bytes)]; return { type: VALUE.reference, data: id >>> 0, text: name ? `@${name}` : null }; }
    if (field === 2 || field === 3) return { type: VALUE.text, data: 0, text: textOf(one(bytes, 1)?.bytes) };
    if (field === 4) return { type: VALUE.text, data: 0, text: textOf(one(bytes, 1)?.bytes) };
    if (field === 5) return { type: VALUE.text, data: 0, text: textOf(one(bytes, 1)?.bytes) };
    if (field === 7 && bytes) for (const p of fields(bytes)) {
      if (p.field === 6) return { type: VALUE.whole, data: p.number, text: null };
      if (p.field === 7) return { type: VALUE.hex, data: p.number >>> 0, text: null };
      if (p.field === 8) return { type: VALUE.yesNo, data: p.number, text: null };
    }
  }
  return null;
}

/** An XML file as a bundle keeps it. Null when it isn't one. */
export function readBundleXml(bytes: Uint8Array): Xml | null {
  let count = 0;
  const element = (b: Uint8Array, depth: number): Xml | null => {
    if (depth > MOST.depth || ++count > MOST.elements) return null;
    const x: Xml = { name: '', attributes: new Map(), children: [] };
    for (const f of fields(b)) {
      if (f.field === 3) x.name = textOf(f.bytes);
      else if (f.field === 4 && f.bytes) {
        let [name, text, compiled] = ['', '', null as Value | null];
        for (const a of fields(f.bytes)) { if (a.field === 2) name = textOf(a.bytes); else if (a.field === 3) text = textOf(a.bytes); else if (a.field === 6) compiled = item(a.bytes); }
        if (name && !x.attributes.has(name)) x.attributes.set(name, compiled ?? { type: VALUE.text, data: 0, text });
      } else if (f.field === 5 && f.bytes) { const child = one(f.bytes, 1)?.bytes; const read = child && element(child, depth + 1); if (read) x.children.push(read); }
    }
    return x;
  };
  const root = one(bytes, 1)?.bytes;
  const read = root ? element(root, 0) : null;
  return read?.name ? read : null;
}

/** What each resource number stands for, in a bundle: the value for any language, or else the English one. */
export class BundleResources implements Table {
  private readonly known = new Map<number, { name: string; value: Value | null; rank: number }>();

  static open(bytes: Uint8Array): BundleResources | null {
    try { const r = new BundleResources(bytes); return r.known.size ? r : null; } catch { return null; }
  }
  private constructor(bytes: Uint8Array) {
    for (const p of fields(bytes)) {
      if (p.field !== 2 || !p.bytes) continue;
      const packageId = one(one(p.bytes, 1)?.bytes ?? null, 1)?.number ?? 0x7f;
      for (const t of fields(p.bytes)) {
        if (t.field !== 3 || !t.bytes) continue;
        const [typeId, type] = [one(one(t.bytes, 1)?.bytes ?? null, 1)?.number ?? 0, textOf(one(t.bytes, 2)?.bytes)];
        for (const e of fields(t.bytes)) {
          if (e.field !== 3 || !e.bytes || this.known.size > MOST.entries) continue;
          this.entry(((packageId << 24) | (typeId << 16)) >>> 0, type, e.bytes);
        }
      }
    }
  }
  private entry(above: number, type: string, b: Uint8Array): void {
    let [id, name] = [0, ''];
    let best: { value: Value | null; rank: number } = { value: null, rank: Infinity };
    for (const f of fields(b)) {
      if (f.field === 1) id = one(f.bytes, 1)?.number ?? 0;
      else if (f.field === 2) name = textOf(f.bytes);
      else if (f.field === 6 && f.bytes) {
        const locale = textOf(one(one(f.bytes, 1)?.bytes ?? null, 3)?.bytes);
        const rank = locale === '' ? 0 : locale === 'en' ? 1 : 2;
        if (rank < best.rank) best = { rank, value: item(one(one(f.bytes, 2)?.bytes ?? null, 4)?.bytes ?? null) };
      }
    }
    this.known.set((above | (id & 0xffff)) >>> 0, { name: `${type}/${name}`, ...best });
  }
  name(id: number): string | null { return this.known.get(id >>> 0)?.name ?? null; }
  value(id: number): Value | null { return this.known.get(id >>> 0)?.value ?? null; }
  settle(value: Value | undefined, depth = 0): Value | null {
    if (!value) return null;
    return value.type === VALUE.reference && depth < 8 ? this.settle(this.value(value.data) ?? undefined, depth + 1) : value;
  }
}
