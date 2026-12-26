// Libraries whose code is inside a program, by the marks they leave: a copyright line, a release, the path of a source file.
import type { Image } from './image.js';
import { indexOfBytes } from './texts.js';

export interface Inside { name: string; version: string | null }

const MARKS: [name: string, mark: RegExp][] = [
  ['zlib', /\b(?:in|de)flate (\d+(?:\.\d+)+)[\w.-]* Copyright/u], ['OpenSSL', /^OpenSSL (\d+\.\d+\.\d+[a-z]*) \d/u], ['BoringSSL', /\(compatible; BoringSSL\)/u], ['LibreSSL', /LibreSSL (\d+\.\d+\.\d+)/u],
  ['SQLite', /SQLite format 3|^20\d\d-\d\d-\d\d \d\d:\d\d:\d\d [0-9a-f]{64}/u], ['libpng', /libpng version (\d+\.\d+\.\d+)/u], ['libjpeg-turbo', /libjpeg-turbo version (\d+\.\d+(?:\.\d+)?)/u],
  ['curl', /libcurl\/(\d+\.\d+\.\d+)/u], ['Lua', /\bLua (5\.\d+(?:\.\d+)?)\s+Copyright/u], ['LuaJIT', /LuaJIT (\d+\.\d+\.\d+)/u], ['FFmpeg', /FFmpeg version (\d[\w.]*)|\bLav[cf]\d+\.\d+/u], ['bzip2', /bzip2\/libbzip2: internal error/u],
  ['Zstandard', /Frame requires too much memory for decoding/u], ['LZ4', /LZ4F_|ERROR_frameHeader_incomplete/u], ['Expat', /\bexpat_(\d+\.\d+\.\d+)/u], ['Protocol Buffers', /google\.protobuf\./u], ['ICU', /\bicudt(\d+)[lb]\b/u],
  ['Dear ImGui', /Dear ImGui (?:Demo|%s|(\d+\.\d+))/u], ['GLFW', /^(\d+\.\d+\.\d+) (?:Win32|Cocoa|X11|Wayland)/u], ['wxWidgets', /wxWidgets (\d+\.\d+\.\d+)/u], ['Unreal Engine', /\+\+UE\d\+Release-(\d+\.\d+)/u], ['Godot', /Godot Engine v?(\d[\w.]*)/u],
  ['Mbed TLS', /mbed TLS (\d+\.\d+\.\d+)/iu], ['nlohmann/json', /\[json\.exception\./u], ['Crypto++', /CryptoPP|CryptoMaterial: /u], ['FreeType', /FreeType (\d+\.\d+\.\d+)/u], ['HarfBuzz', /HarfBuzz (\d+\.\d+\.\d+)/iu], ['Qt', /QT_LOGGING_RULES|\bQt (\d+\.\d+\.\d+) \(/u],
  ['Tcl', /wrong # args: should be/u], ['mimalloc', /mimalloc: /u], ['jemalloc', /<jemalloc>/u], ['Sentry', /sentry\.native\/(\d+\.\d+\.\d+)/u], ['Crashpad', /crashpad_handler/u], ['Tauri', /tauri:\/\/localhost/u], ['Skia', /SkSL|skia\/(\d+)/u], ['WebView2', /WebView2Loader|EBWebView/u],
];
/** The files these libraries come in when a program doesn't have them inside. Naming or loading one isn't having its code. */
const FILES: Record<string, RegExp> = {
  zlib: /^(?:lib)?z(?:lib\d*|1)?[.-]/iu, OpenSSL: /^(?:lib)?(?:ssl|crypto|ssleay|libeay)/iu, SQLite: /sqlite/iu, libpng: /png/iu, 'libjpeg-turbo': /jpeg/iu, curl: /curl/iu, Lua: /^(?:lib)?lua/iu, FFmpeg: /^(?:lib)?av(?:codec|format|util)/iu, bzip2: /bz(?:ip)?2/iu, Zstandard: /zstd/iu, LZ4: /lz4/iu, Expat: /expat/iu,
  'Protocol Buffers': /protobuf/iu, ICU: /^(?:lib)?icu/iu, Qt: /^(?:lib)?Qt\d/iu, wxWidgets: /^(?:lib)?wx/iu, FreeType: /freetype/iu, HarfBuzz: /harfbuzz/iu, WebView2: /webview2loader/iu, Skia: /skia/iu, Tcl: /^(?:lib)?tcl/iu,
};
/** Programs also print which release of a library they were built with, and hold films that one of them made. Its code leaves more than that. */
const PROOF: Record<string, RegExp> = { OpenSSL: /\bcrypto[\\/]\w+[\\/]\w+\.c\b/u, FFmpeg: /\bAV(?:Codec|Format)Context\b/u };
/** One look that tells whether any of those can be in a text at all. */
const ANY = /flate \d|SSL|SQLite|20\d\d-\d\d-\d\d \d|libpng|libjpeg|libcurl|Lua|FFmpeg|Lav[cf]|bzip2|Frame requires|LZ4|ERROR_frame|expat|protobuf|icudt|ImGui|Win32|Cocoa|X11|wxW|\+\+UE|Godot|mbed|json\.ex|Crypto|FreeType|arfBuzz|ARFBUZZ|Q[Tt]|wrong # args|malloc|crypto[\\/]|AVCodecC|AVFormatC|sentry|crashpad|tauri|SkSL|skia|WebView|registry/u;
/** Rust keeps the path of each source file that can fail, with the name and release of the crate it's from. */
const CRATE = /registry[\\/]src[\\/][^\\/]{1,80}[\\/]([a-z0-9_-]+?)-(\d+\.\d+\.\d+[\w.+-]*)[\\/]/giu;
const MOST = 400;

export function librariesInside(image: Image): Inside[] {
  const found = new Map<string, Inside>();
  const proved = new Set<string>();
  const loads = [...new Set(image.borrowed.map((b) => b.library)), ...(image.about['Libraries'] ?? '').split(', ')].filter(Boolean);
  const isBeside = (name: string) => FILES[name] !== undefined && loads.some((file) => FILES[name]!.test(file));
  const add = (name: string, version: string | null) => { if (isBeside(name)) return; const known = found.get(name); if (!known) { if (found.size < MOST) found.set(name, { name, version }); } else if (!known.version && version) known.version = version; };
  for (const area of image.areas) {
    if (area.runs) continue;
    for (const dep of goModules(area.bytes)) add(dep.name, dep.version);
    for (const text of runsOf(area.bytes)) {
      if (!ANY.test(text)) continue;
      for (const [name, proof] of Object.entries(PROOF)) if (proof.test(text)) proved.add(name);
      for (const [name, mark] of MARKS) { const m = mark.exec(text); if (m) add(name, m[1] ?? null); }
      for (const m of text.matchAll(CRATE)) add(m[1]!, m[2]!);
    }
  }
  return [...found.values()].filter(({ name }) => !(name in PROOF) || proved.has(name)).sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

/** Stretches of plain letters, however long: Rust writes all its texts one after another. */
function* runsOf(bytes: Uint8Array): Generator<string> {
  const decoder = new TextDecoder('latin1');
  for (let p = 0; p < bytes.length;) {
    const c = bytes[p]!;
    if (c < 0x20 || c > 0x7e) { p++; continue; }
    let end = p + 1;
    while (end < bytes.length && bytes[end]! >= 0x20 && bytes[end]! <= 0x7e && end - p < 100_000) end++;
    if (end - p >= 6) yield decoder.decode(bytes.subarray(p, end));
    p = end;
  }
}

/** The module that a Go program itself is: `mod\tgithub.com/cli/cli/v2\tv2.60.0`. */
export function goModule(image: Image): Inside | null {
  const mark = new TextEncoder().encode('\nmod\t');
  for (const { bytes, runs } of image.areas) {
    const at = runs ? -1 : indexOfBytes(bytes, mark);
    if (at === -1) continue;
    const [name, version] = new TextDecoder().decode(bytes.subarray(at + mark.length, at + mark.length + 400)).split('\n')[0]!.split('\t');
    if (name && /^[\w.~/-]+$/u.test(name)) return { name, version: version && /^v\d/u.test(version) ? version : null };
  }
  return null;
}

/** Go writes down every module a program was made from: `dep\tgithub.com/spf13/cobra\tv1.8.0`. */
function* goModules(bytes: Uint8Array): Generator<Inside> {
  const mark = Uint8Array.of(0x0a, 0x64, 0x65, 0x70, 0x09); // a new line, "dep" and a tab
  let at = indexOfBytes(bytes, mark);
  if (at === -1) return;
  const text = new TextDecoder().decode(bytes.subarray(at, Math.min(bytes.length, at + 400_000)));
  for (const line of text.split('\n').slice(1)) {
    const [kind, name, version] = line.split('\t');
    if (kind === '=>' ) continue;
    if (kind !== 'dep' || !name || name.length > 200) break;
    yield { name, version: version ?? null };
    at++;
  }
}
