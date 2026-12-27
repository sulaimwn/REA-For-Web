// What machine code inside another app borrows from the system and from other files, by the lists it keeps of that. Its
// code isn't read here: that's what a map of its own is for.
import { elfImage } from './elf.js';
import type { Borrowed } from './image.js';
import { printer } from '../print.js';
import { machoImage } from './macho.js';
import { Pe } from './pe.js';
import type { Source } from './zip.js';

/** Names by the library they're from. Empty for a library that isn't said, as in most Linux programs. */
export type Borrows = Record<string, string[]>;
const MOST_NAMES = 4_000;

/** Of a Mac program with one copy per processor, the first that can be read. */
function oneCopy(bytes: Uint8Array): Uint8Array {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 28 || v.getUint32(0) !== 0xcafebabe) return bytes;
  for (let i = 0; i < Math.min(8, v.getUint32(4)) && 28 + i * 20 <= bytes.length; i++) { const [cpu, at, size] = [v.getUint32(8 + i * 20), v.getUint32(16 + i * 20), v.getUint32(20 + i * 20)]; if ((cpu === 0x0100000c || cpu === 0x01000007) && at + size <= bytes.length) return bytes.subarray(at, at + size); }
  return bytes;
}

/** Null when it's no machine code, or can't be read. */
export function borrowedBy(given: Uint8Array): Borrows | null {
  let all: Borrowed[] | null = null;
  try {
    const bytes = oneCopy(given);
    if (bytes[0] === 0x4d && bytes[1] === 0x5a) { const pe = Pe.open(bytes); all = !pe || pe.directories[14]?.rva ? null : pe.imports().map(({ library, name, ordinal }) => ({ library, name: name ?? `#${ordinal}` })); }
    else if (bytes[0] === 0x7f && bytes[1] === 0x45) all = elfImage(bytes)?.borrowed ?? null;
    else if (bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe) all = machoImage(bytes)?.borrowed ?? null;
  } catch { return null; }
  if (!all) return null;
  const by = new Map<string, Set<string>>();
  for (const { library, name } of all) { const names = by.get(library); if (names) names.add(name); else by.set(library, new Set([name])); }
  // One library can lend it thousands of functions. What it takes from the others still has its place.
  let left = MOST_NAMES;
  const kept = new Map([...by].sort((x, y) => x[1].size - y[1].size).map(([library, names], i, { length }) => { const some = [...names].slice(0, Math.floor(left / (length - i))); left -= some.length; return [library, some]; }));
  return Object.fromEntries([...by.keys()].map((library) => [library, kept.get(library)!]));
}

const STEP = 8 * 1024 * 1024;
/** Up to this size a program is read whole. Of a bigger one for Windows, only the parts that say what it borrows are kept. */
const WHOLE = 48 * 1024 * 1024;
const MOST_WHOLE = 200 * 1024 * 1024;
/** What a file borrows, where it's machine code that can be read, and its mark in any case. Null when it's too big for that. */
export async function borrowsOf(source: Source): Promise<{ borrows?: Borrows; print: string } | null> {
  const print = printer(source.size);
  const head = await source.read(0, Math.min(source.size, HEAD));
  const pe = source.size > WHOLE ? Pe.open(head) : null;
  if (!pe && source.size > MOST_WHOLE) return null;
  // Memory that nothing is put into costs next to nothing.
  const bytes = new Uint8Array(source.size);
  const wanted = pe?.sections.filter((s) => [0, 1, 12, 13].some((i) => { const rva = pe.directories[i]?.rva; return rva !== undefined && rva !== 0 && rva >= s.rva && rva < s.rva + s.rawSize; })).map((s) => [s.raw, s.raw + s.rawSize] as const);
  bytes.set(head);
  for (let at = 0; at < source.size; at += STEP) {
    const piece = await source.read(at, Math.min(STEP, source.size - at));
    print.add(piece);
    if (!wanted) bytes.set(piece, at);
    else for (const [from, to] of wanted) { const [a, b] = [Math.max(from, at), Math.min(to, at + piece.length)]; if (a < b) bytes.set(piece.subarray(a - at, b - at), a); }
  }
  const borrows = borrowedBy(bytes);
  return { ...(borrows ? { borrows } : {}), print: print.done() };
}

const HEAD = 4096;
/** What a Windows program says of itself in its details, without reading the rest of it. */
export async function detailsOf(source: Source): Promise<Record<string, string>> {
  const head = await source.read(0, HEAD);
  const whole = Pe.open(head);
  const at = whole?.directories[2]?.rva;
  const part = whole?.sections.find((s) => at !== undefined && at >= s.rva && at < s.rva + s.rawSize);
  if (!part || part.rawSize > 48 * 1024 * 1024) return {};
  // The same program with only that one part in it.
  const bytes = new Uint8Array(HEAD + part.rawSize);
  bytes.set(head);
  bytes.set(await source.read(part.raw, part.rawSize), HEAD);
  const small = Pe.open(bytes)!;
  for (const s of small.sections) if (s.rva === part.rva) s.raw = HEAD; else s.rawSize = 0;
  return small.about();
}

/**
 * The same by the release of its JavaScript engine, which a small file next to it begins with: `15.0.245.23-electron.0` is
 * the one of Chromium 150, and that's in Electron 43. Since Electron 15 every second Chromium gets one. Main numbers only.
 */
export async function electronBy(snapshot: Source): Promise<{ electron: string; chromium: string } | null> {
  // A byte right in front of it can look like a digit of it.
  const [, major, minor] = /([1-3]\d)\.(\d)\.\d+(?:\.\d+)?-electron\.\d/u.exec(new TextDecoder('latin1').decode(await snapshot.read(0, 256))) ?? [];
  const chromium = Number(major) * 10 + Number(minor);
  return chromium >= 94 && chromium % 2 === 0 ? { electron: String((chromium - 64) / 2), chromium: String(chromium) } : null;
}

/** What Electron says of itself to every server: `Chrome/148.0.7778.97 Electron/42.0.1`. */
const SAYS = /Chrome\/(\d+(?:\.\d+)+) Electron\/(\d+\.\d+\.\d+[\w.-]{0,30})/u;
/** Which Electron a program is, from the program itself. It can have 200 MB, and is read a piece at a time. */
export async function electronIn(source: Source): Promise<{ electron: string; chromium: string } | null> {
  const letters = new TextDecoder('latin1');
  let tail = '';
  for (let at = 0; at < source.size; at += STEP) {
    const text = tail + letters.decode(await source.read(at, STEP));
    const [, chromium, electron] = SAYS.exec(text) ?? [];
    if (electron && chromium) return { electron, chromium };
    tail = text.slice(-120);
  }
  return null;
}
