// What a program was made with, as far as the file shows. Compilers and packers leave their mark.
import type { Image } from './image.js';
import { indexOfBytes } from './texts.js';

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const readable = (bytes: Uint8Array, at: number, most: number) => { let s = ''; for (let i = at; i < Math.min(bytes.length, at + most) && bytes[i]! >= 0x20 && bytes[i]! < 0x7f; i++) s += String.fromCharCode(bytes[i]!); return s; };

/** Microsoft's linker by release, and what that release of Visual Studio is called. */
const VISUAL_CPP: [from: number, name: string][] = [[1450, '2026'], [1430, '2022'], [1420, '2019'], [1410, '2017'], [1400, '2015'], [1200, '2013'], [1100, '2012'], [1000, '2010'], [900, '2008'], [800, '2005'], [700, '2003'], [600, '6']];

export function madeWith(image: Image, bytes: Uint8Array): string | null {
  const data = image.areas.filter((a) => a.bytes.length > 0);
  const first = (what: string): string | null => { const w = ascii(what); for (const a of data) { const at = indexOfBytes(a.bytes, w); if (at !== -1) return readable(a.bytes, at, 200); } return null; };

  const go = goVersion(data.map((a) => a.bytes));
  if (go) return go;
  // Packed programs unpack themselves when they start. What can be read is only the unpacker.
  if (data.some((a) => /^UPX\d$/u.test(a.name))) return 'UPX';
  if (indexOfBytes(bytes.subarray(Math.max(0, bytes.length - 65_536)), Uint8Array.of(0x4d, 0x45, 0x49, 0x0c, 0x0b, 0x0a, 0x0b, 0x0e)) !== -1) return 'PyInstaller';
  // LLVM, which is written in C++, knows Rust's name for handling errors too. As a function of the program it does say Rust.
  if (first('/rustc/')?.match(/^\/rustc\/[0-9a-f]{40}/u) || first('\\library\\core\\src\\') || [...image.names.values()].includes('rust_eh_personality')) return 'Rust';
  // GCC's mark in a Windows program may only come from MinGW's start-up code. Type names of Clang's C++ library settle it.
  const compiler = image.about['Compiler'] ?? (image.format === 'pe' && first('NSt3__1') ? 'Clang' : null) ?? first('GCC: (') ?? first('clang version ');
  if (image.format === 'pe') {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const pe = v.getUint32(0x3c, true);
    const linker = v.getUint8(pe + 26) * 100 + v.getUint8(pe + 27);
    if (data.some((a) => a.name === 'CODE' || a.name === '.itext') && (first('Embarcadero') || first('Borland') || first('TObject'))) return 'Delphi';
    // Microsoft's linker signs what it makes, between the old DOS part and the rest.
    if (indexOfBytes(bytes.subarray(0, pe), ascii('Rich')) !== -1) { const release = VISUAL_CPP.find(([from]) => linker >= from)?.[1]; return `Visual C++${release ? ` ${release}` : ''}`; }
  }
  if (compiler && /^rustc/u.test(compiler)) return 'Rust';
  if (compiler) return compiler.startsWith('GCC') ? `GCC${/\)\s*(\d+(?:\.\d+)*)/u.exec(compiler)?.[1]?.replace(/^/u, ' ') ?? ''}` : `Clang ${/version (\d+(?:\.\d+)*)/u.exec(compiler)?.[1] ?? ''}`.trim();
  return null;
}

/** Go writes its release into every program it makes, behind a mark. */
function goVersion(areas: Uint8Array[]): string | null {
  const mark = Uint8Array.of(0xff, 0x20, 0x47, 0x6f, 0x20, 0x62, 0x75, 0x69, 0x6c, 0x64, 0x69, 0x6e, 0x66, 0x3a);
  for (const a of areas) for (let at = indexOfBytes(a, mark); at !== -1; at = indexOfBytes(a, mark, at + 16)) {
    // Since 1.18 the text itself follows, with its length in front.
    const version = /^go(\d[\w.]*)/u.exec(readable(a, at + 33, 40))?.[1];
    if (version) return `Go ${version}`;
    // Next comes the size of an address. Other programs hold the mark to recognize Go's.
    if (/^[48]$/u.test(String(a[at + 14])) && (a[at + 15] ?? 0) < 4) return 'Go';
  }
  return null;
}
