// Code inside an Android app that isn't Android's own: the JavaScript of a React Native app, the Dart of a Flutter app,
// the C# of a Unity game. Only its texts are read, which say what it names: addresses above all. Every format is checked
// before anything is taken from it, so that a file that only looks like one gives nothing rather than nonsense.
import { Clr } from './clr.js';
import { Pe } from './pe.js';
import { indexOfBytes, textsIn } from './texts.js';
import type { Zip } from './zip.js';

export interface Inside {
  path: string;
  /** Its own name, when many are packed into the file at that path. */
  name?: string;
  /** What it's written in. */
  language: 'JavaScript' | 'Dart' | 'C#';
  texts: string[];
  /** Packages it says it brings. */
  libraries?: string[];
}

const MB = 1024 * 1024;
const MOST = { file: 128 * MB, texts: 200_000, assemblies: 400 };
const letters = new TextDecoder();

/**
 * Every text in JavaScript that was compiled for Hermes, React Native's own engine. The texts are one long run of
 * letters, and a list says where each one starts and how long it is.
 */
export function hermesTexts(bytes: Uint8Array): string[] | null {
  if (bytes.length < 128) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0, true) !== 0x03bc1fc6 || v.getUint32(4, true) !== 0x1f1903c1) return null;
  const [functions, kinds, names, count, long, size] = [40, 44, 48, 52, 56, 60].map((at) => v.getUint32(at, true)) as [number, number, number, number, number, number];
  const list = 128 + functions * 16 + kinds * 4 + names * 4;
  const longer = list + count * 4;
  const from = longer + long * 8;
  if (names > count || count > MOST.texts * 10 || from + size > bytes.length || v.getUint32(32, true) > bytes.length) return null;
  const out: string[] = [];
  for (let i = 0; i < count && out.length < MOST.texts; i++) {
    const entry = v.getUint32(list + i * 4, true);
    let [at, length] = [(entry >>> 1) & 0x7fffff, entry >>> 24];
    if (length === 0xff) {
      if (at >= long) return null;
      [at, length] = [v.getUint32(longer + at * 8, true), v.getUint32(longer + at * 8 + 4, true)];
    }
    const wide = (entry & 1) === 1;
    if (at + length * (wide ? 2 : 1) > size) return null;
    if (length >= 4 && length < 4_096) out.push(wide ? new TextDecoder('utf-16le').decode(bytes.subarray(from + at, from + at + length * 2)) : letters.decode(bytes.subarray(from + at, from + at + length)));
  }
  return out;
}

/** The texts written in a Unity game's code, from the list that its compiler keeps beside it. */
export function unityTexts(bytes: Uint8Array): string[] | null {
  if (bytes.length < 256) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = v.getInt32(4, true);
  if (v.getUint32(0, true) !== 0xfab11baf || version < 16 || version > 31) return null;
  const [list, listSize, from, size] = [8, 12, 16, 20].map((at) => v.getUint32(at, true)) as [number, number, number, number];
  if (list < 24 || listSize % 8 !== 0 || list + listSize > bytes.length || from + size > bytes.length) return null;
  const out: string[] = [];
  for (let at = list; at < list + listSize && out.length < MOST.texts; at += 8) {
    const [length, start] = [v.getUint32(at, true), v.getUint32(at + 4, true)];
    if (start + length > size) return null;
    if (length >= 4 && length < 4_096) out.push(letters.decode(bytes.subarray(from + start, from + start + length)));
  }
  return out;
}

/** LZ4, the way Xamarin packs a .NET file: what to copy as it is, then how far back to repeat from. */
export function unpackLz4(packed: Uint8Array, size: number): Uint8Array | null {
  const out = new Uint8Array(size);
  let [p, at] = [0, 0];
  const more = (n: number) => { if (n < 15) return n; for (let b = 255; b === 255 && p < packed.length;) { b = packed[p++]!; n += b; } return n; };
  while (p < packed.length) {
    const head = packed[p++]!;
    const plain = more(head >> 4);
    if (p + plain > packed.length || at + plain > size) return null;
    out.set(packed.subarray(p, p + plain), at);
    [p, at] = [p + plain, at + plain];
    if (p >= packed.length) break;
    const back = packed[p]! | (packed[p + 1]! << 8);
    p += 2;
    const length = more(head & 15) + 4;
    if (back === 0 || back > at || at + length > size) return null;
    for (let i = 0; i < length; i++, at++) out[at] = out[at - back]!;
  }
  return at === size ? out : null;
}

/** Microsoft's and Xamarin's own parts of a .NET app. */
const FRAMEWORK = /^(?:System(?:\.|$)|Microsoft\.(?!Maui$)|Mono\.|Xamarin\.|Java\.Interop|mscorlib|netstandard|WindowsBase|_Microsoft|GoogleGson|Newtonsoft\.Json|SkiaSharp|HarfBuzzSharp|SQLitePCLRaw)/u;
/** The name and the texts of one .NET file, packed or not. Null for one that isn't, or that Microsoft wrote. */
function dotnetTexts(given: Uint8Array): { name: string; texts: string[] } | null {
  const v = new DataView(given.buffer, given.byteOffset, given.byteLength);
  const isPacked = given.length > 12 && v.getUint32(0, true) === 0x5a4c4158;
  const size = isPacked ? v.getUint32(8, true) : 0;
  const bytes = isPacked ? (size <= MOST.file ? unpackLz4(given.subarray(12), size) : null) : given;
  const pe = bytes && Pe.open(bytes);
  const clr = pe && Clr.open(pe);
  const name = clr?.assemblyName();
  if (!clr || !name || FRAMEWORK.test(name)) return null;
  const texts: string[] = [];
  try { for (const t of clr.userStrings()) if (t.length >= 4 && texts.push(t) >= MOST.texts) break; } catch { /* as far as it went */ }
  return { name, texts };
}

const JAVASCRIPT_TEXT = /(["'`])((?:https?|wss?):\/\/[^"'`\s\\<>]{4,500})\1/gu;

/** The app's own code that Android's tools know nothing of. */
export async function codeInside(zip: Zip): Promise<Inside[]> {
  const out: Inside[] = [];
  const files = [...zip.files.keys()];
  const first = (...tests: RegExp[]) => { for (const t of tests) { const f = files.find((n) => t.test(n)); if (f) return f; } return undefined; };

  for (const path of files.filter((n) => /^assets\/(?:.+\/)?[\w.-]+\.(?:bundle|jsbundle|hbc)$/u.test(n)).slice(0, 20)) {
    const bytes = await zip.read(path, MOST.file);
    if (!bytes) continue;
    const texts = hermesTexts(bytes) ?? (/^\s*(?:var |\(|!|__d|\/\/|\/\*|"use strict")/u.test(letters.decode(bytes.subarray(0, 200))) ? [...letters.decode(bytes).matchAll(JAVASCRIPT_TEXT)].map((m) => m[2]!) : null);
    if (texts) out.push({ path, language: 'JavaScript', texts });
  }

  const dart = first(/^lib\/arm64-v8a\/libapp\.so$/u, /^lib\/[^/]+\/libapp\.so$/u);
  if (dart && files.some((n) => n.startsWith('assets/flutter_assets/'))) {
    const bytes = await zip.read(dart, MOST.file);
    if (bytes) out.push({ path: dart, language: 'Dart', texts: [...textsIn({ name: 'data', from: 0, size: bytes.length, bytes, runs: false })].map((t) => t.text).filter((t) => /https?:\/\/|\.db$/u.test(t)).slice(0, MOST.texts), libraries: await dartPackages(zip) });
  }

  const unity = first(/^assets\/bin\/Data\/Managed\/Metadata\/global-metadata\.dat$/u);
  if (unity) { const bytes = await zip.read(unity, MOST.file); const texts = bytes && unityTexts(bytes); if (texts) out.push({ path: unity, language: 'C#', texts }); }

  const loose = files.filter((n) => /^(?:assets\/bin\/Data\/Managed|assemblies(?:\/[\w-]+)?)\/[^/]+\.dll$/u.test(n)).slice(0, MOST.assemblies);
  for (const path of loose) {
    if (FRAMEWORK.test(path.split('/').pop()!.replace(/\.dll$/u, '')) || /\/(?:UnityEngine|Unity\.|netstandard)/u.test(path)) continue;
    const bytes = await zip.read(path, 32 * MB);
    const read = bytes && dotnetTexts(bytes);
    if (read) out.push({ path, language: 'C#', texts: read.texts });
  }
  const store = first(/^assemblies\/assemblies\.blob$/u, /^lib\/arm64-v8a\/lib(?:assemblies\.[\w-]+\.blob|assembly-store)\.so$/u, /^lib\/[^/]+\/lib(?:assemblies\.[\w-]+\.blob|assembly-store)\.so$/u);
  const packed = store ? await zip.read(store, MOST.file) : null;
  if (store && packed) for (const one of assembliesIn(packed)) { const read = dotnetTexts(one); if (read) out.push({ path: store, language: 'C#', texts: read.texts, name: `${read.name}.dll` }); }
  return out;
}

/**
 * Newer .NET puts all of an app's files into one: a list of where each starts and how long it is, and then the files.
 * Later releases put an index in front of the list, and all of it into a library that holds nothing else.
 */
export function* assembliesIn(file: Uint8Array): Generator<Uint8Array> {
  const start = indexOfBytes(file, new TextEncoder().encode('XABA'));
  if (start < 0 || start + 20 > file.length) return;
  const bytes = file.subarray(start);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const isFirst = v.getUint32(4, true) === 1;
  const [list, each, field] = isFirst ? [20, 24, 0] : [20 + v.getUint32(16, true), 28, 4];
  for (let i = 0, count = Math.min(MOST.assemblies, v.getUint32(8, true)); i < count && list + (i + 1) * each <= bytes.length; i++) {
    const [at, size] = [v.getUint32(list + i * each + field, true), v.getUint32(list + i * each + field + 4, true)];
    if (at + size <= bytes.length) yield bytes.subarray(at, at + size);
  }
}

/** Flutter packs the licenses of everything it uses, each under the names of the packages it's for. */
async function dartPackages(zip: Zip): Promise<string[]> {
  const packed = await zip.read('assets/flutter_assets/NOTICES.Z', 8 * MB);
  if (!packed || packed[0] !== 0x1f || packed[1] !== 0x8b) return [];
  const reader = new Blob([packed as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const names = new Set<string>();
  let [rest, size, isName] = ['', 0, true];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done || (size += value.length) > 64 * MB) break;
      const lines = (rest + letters.decode(value, { stream: true })).split('\n');
      rest = lines.pop()!;
      for (const line of lines) {
        if (/^-{80}$/u.test(line)) isName = true;
        else if (line.trim() === '') isName = false;
        else if (isName && /^[a-z][a-z\d_]{1,60}$/u.test(line)) names.add(line);
      }
    }
    await reader.cancel();
  } catch { /* what was read so far stands */ }
  return [...names].sort();
}
