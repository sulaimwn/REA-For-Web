// What a picked file is, found out in the browser before anything else happens to it: a wrong pick is said to be one
// right away, and never costs one of the visitor's 3 uploads a day.
//
// Every rule reads headers only, through Blob.slice(): a few KB for programs, the central directory
// for ZIP files, the JSON header for .asar. The whole file is never read here and nothing is sent.
// No dependencies; works in browsers and in Node (fs.openAsBlob) for tests.

import { isProgram } from './programs.ts';

export type Verdict =
  /** An app. `file` may be renamed so its extension matches what it really is. */
  | 'ok'
  /** Not usable as it is, but the right file can be taken out of it here, in the browser. */
  | 'fixable'
  /** It can be read, but it's probably not what the visitor wants. */
  | 'warn'
  /** Analysis can't work on this file. */
  | 'stop';

export interface Identified {
  verdict: Verdict;
  /** Stable id for tests and for picking help text. */
  id: string;
  /** What the file is, in plain words. */
  title: string;
  /** What to do about it. */
  message: string;
  /** Which "find your file" section helps, or what to do instead: analyze it at home, open it as a map, or pick its folder. */
  help?: 'windows' | 'windows-store' | 'macos' | 'linux' | 'android' | 'dotnet' | 'local' | 'map' | 'folder';
  file?: File;
  fixes?: { label: string; run: () => Promise<File> }[];
}

export interface IdentifyOptions {
  /**
   * Whether the server's analysis worker takes .asar files that list files in app.asar.unpacked. Releases from
   * before T084 don't. A dropped folder works everywhere: mergeUnpacked() puts those files back.
   */
  unpackedAsarSupported?: boolean;
  maxBytes?: number;
  /** Ends whatever is being taken out of an archive. */
  signal?: AbortSignal;
}

const MIB = 1024 * 1024;
const MAX_DIRECTORY = 8 * MIB; // same cap as the worker's preflight

async function read(blob: Blob, start: number, length: number): Promise<DataView> {
  const from = Math.max(0, Math.min(start, blob.size));
  return new DataView(await blob.slice(from, Math.min(blob.size, from + Math.max(0, length))).arrayBuffer());
}
const slice = (v: DataView, at: number, length: number) => new Uint8Array(v.buffer, v.byteOffset + at, Math.max(0, Math.min(length, v.byteLength - at)));
/** One character per byte. (TextDecoder's "latin1" is windows-1252, which changes bytes 0x80-0x9f.) */
const text = (v: DataView, at: number, length: number) => {
  const bytes = slice(v, at, length);
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return out;
};
const utf8 = (v: DataView, at: number, length: number) => new TextDecoder().decode(slice(v, at, length));
const cstring = (v: DataView, at = 0) => { const s = text(v, at, v.byteLength - at); const end = s.indexOf('\0'); return end < 0 ? s : s.slice(0, end); };
const rename = (blob: Blob, name: string) => new File([blob], name, { type: 'application/octet-stream' });
const stem = (name: string) => name.replace(/\.[^.]*$/u, '') || name;
const withExtension = (file: File, allowed: RegExp, extension: string) =>
  allowed.test(file.name) ? file : rename(file, `${file.name}.${extension}`);
const count = (n: number) => n.toLocaleString('en-US');

const DAMAGED = 'This archive is damaged. Download or copy it again.';
/**
 * Unpacks what an archive holds, up to the size it says that has. One that says less than there is, or that there's
 * more than a thousand times what's stored, is damaged, or made to fill up the memory of whoever opens it.
 */
async function inflate(packed: Blob, size: number, signal?: AbortSignal): Promise<Blob> {
  if (size > packed.size * 1_032 + 1_024) throw new Error(DAMAGED);
  const reader = packed.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  for (;;) {
    signal?.throwIfAborted();
    const { done, value } = await reader.read().catch(() => { throw new Error(DAMAGED); });
    if (done) break;
    total += value.length;
    if (total > size) { void reader.cancel().catch(() => {}); throw new Error(DAMAGED); }
    parts.push(value as Uint8Array<ArrayBuffer>);
  }
  if (total !== size) throw new Error(DAMAGED);
  return new Blob(parts);
}

/** A kind of app that the visitor's own browser can read: see read-here.ts. */
export const isReadableHere = ({ id }: Pick<Identified, 'id'>): boolean => /^(?:asar|asar-unpacked|asar-discord-bootstrap|dotnet|updater|windows-program|installer-name|linux-program|macos-program|apk|apk-parts|aab)$/u.test(id);

/** What a picked file comes down to: itself, or an app inside it that can be read here, taken out. */
export async function openUp(file: File, options: IdentifyOptions = {}): Promise<{ file: File; found: Identified; taken: boolean }> {
  let found = await identifyUpload(file, options);
  let taken = false;
  for (let i = 0; i < 3 && found.verdict === 'fixable' && found.fixes?.length; i++) {
    const inner = await found.fixes[0]!.run();
    const next = await identifyUpload(inner, options);
    if (!isReadableHere(next) && next.verdict !== 'fixable') break;
    [file, found, taken] = [inner, next, true];
  }
  return { file: found.file ?? file, found, taken: taken || (found.file !== undefined && found.file !== file) };
}

export async function identifyUpload(file: File, options: IdentifyOptions = {}): Promise<Identified> {
  const max = options.maxBytes ?? 512 * MIB;
  if (file.size === 0) return { verdict: 'stop', id: 'empty', title: 'This file is empty', message: 'Pick a different file.' };
  const head = await read(file, 0, 4096);
  const result = await inspect(file, head, options);
  // Size is checked last: "this is an installer" helps more than "this file is too big".
  if ((result.verdict === 'ok' || result.verdict === 'warn') && (result.file ?? file).size > max)
    return { verdict: 'stop', id: 'too-big', title: `This file is ${Math.ceil(file.size / MIB)} MB`, message: `Uploads stop at ${Math.round(max / MIB)} MB. You can analyze it on your own computer instead.`, help: 'local' };
  return result;
}

async function inspect(file: File, head: DataView, options: IdentifyOptions): Promise<Identified> {
  const u32be = head.byteLength >= 4 ? head.getUint32(0) : 0;
  const u32le = head.byteLength >= 4 ? head.getUint32(0, true) : 0;
  const start = text(head, 0, 8);
  if (start.startsWith('MZ')) return inspectPe(file, head);
  if (start.startsWith('PK\x03\x04') || start.startsWith('PK\x05\x06')) return inspectZip(file, options);
  if (start.startsWith('\x7fELF')) return inspectElf(file, head);
  if (u32be === 0xcafebabe || u32be === 0xcafebabf) return inspectFat(file, head);
  if ([0xcffaedfe, 0xcefaedfe, 0xfeedfacf, 0xfeedface].includes(u32be)) return inspectMachO(file, head);
  if (u32le === 4 && head.byteLength >= 16) return inspectAsar(file, head, options);
  return inspectOther(file, head);
}

// ---------------------------------------------------------------- Electron archives

interface AsarEntry { files?: Record<string, AsarEntry>; size?: number; offset?: string; unpacked?: boolean; link?: string }

async function inspectAsar(file: File, head: DataView, options: IdentifyOptions): Promise<Identified> {
  const damaged: Identified = { verdict: 'stop', id: 'asar-damaged', title: 'This app.asar looks damaged', message: 'Its file list can’t be read. Copy it again from the app’s resources folder.', help: 'windows' };
  const headerSize = head.getUint32(4, true);
  const jsonSize = head.getUint32(12, true);
  if (head.getUint32(8, true) !== headerSize - 4 || jsonSize > headerSize - 8 || headerSize > MAX_DIRECTORY || headerSize > file.size - 8) return damaged;
  let root: AsarEntry;
  try { root = JSON.parse(utf8(await read(file, 16, jsonSize), 0, jsonSize)) as AsarEntry; } catch { return damaged; }
  if (!root.files) return damaged;
  let files = 0, scripts = 0, unpacked = 0;
  const stack = [root];
  for (let entry = stack.pop(); entry; entry = stack.pop()) {
    if (!entry.files) continue;
    for (const [name, child] of Object.entries(entry.files)) {
      if (child.files) { stack.push(child); continue; }
      files++;
      if (child.unpacked) unpacked++;
      else if (/\.[cm]?js$/iu.test(name)) scripts++;
    }
  }
  const member = async (name: string) => {
    const entry = root.files?.[name];
    if (!entry || entry.unpacked || typeof entry.size !== 'number' || !/^\d+$/u.test(entry.offset ?? '') || entry.size > MIB) return '';
    const v = await read(file, 8 + headerSize + Number(entry.offset), entry.size);
    return utf8(v, 0, v.byteLength);
  };
  const sent = withExtension(file, /\.asar$/iu, 'asar');
  // A universal macOS build: app.asar only picks app-arm64.asar or app-x64.asar (@electron/universal).
  if (files <= 3 && /app-(?:\$\{\w+\}|arm64|x64)\.asar/u.test((await member('index.js')) + (await member('index.mjs'))))
    return { verdict: 'stop', id: 'asar-universal-shim', title: 'This app.asar only points to the real one', message: 'The app has one archive per processor. In the same folder, pick app-arm64.asar or app-x64.asar.', help: 'macos' };
  let name = '';
  try { name = String((JSON.parse(await member('package.json') || '{}') as { name?: unknown }).name ?? ''); } catch { /* unreadable package.json: no name */ }
  if (name === 'discord' && scripts <= 5)
    return { verdict: 'warn', id: 'asar-discord-bootstrap', file: sent, title: 'This is only Discord’s start-up screen', message: 'Discord keeps its desktop code in another file. Pick the whole app-… folder that this one came from, or drag it here: the right file is found for you.', help: 'folder' };
  if (scripts === 0)
    return { verdict: 'stop', id: 'asar-no-scripts', title: 'There’s no app code in this archive', message: 'It holds only data files. Look for the file named app.asar in the app’s resources folder.', help: 'windows' };
  if (unpacked > 0 && !options.unpackedAsarSupported)
    return { verdict: 'stop', id: 'asar-unpacked', title: 'We need the folder, not just this file', message: `This app keeps ${count(unpacked)} ${unpacked === 1 ? 'file' : 'files'} next to app.asar, in app.asar.unpacked. Pick the whole resources folder instead, or drag it onto this page.`, help: 'folder' };
  return { verdict: 'ok', id: 'asar', file: sent, title: 'Electron app', message: `${files - unpacked === 1 ? 'One file, a script.' : `${count(files - unpacked)} files, ${scripts === 1 ? 'one of them a script' : `${count(scripts)} of them scripts`}.`}${unpacked ? ` The app keeps ${count(unpacked)} more beside it, in app.asar.unpacked. Pick the whole resources folder, or drop it here, to include ${unpacked === 1 ? 'it' : 'them'}.` : ''}` };
}

// ---------------------------------------------------------------- Windows programs

async function inspectPe(file: File, head: DataView): Promise<Identified> {
  const plain: Identified = { verdict: 'ok', id: 'windows-program', file: withExtension(file, /\.(?:exe|dll)$/iu, 'exe'), title: 'Windows program', message: 'We’ll map its functions and the Windows features it calls.' };
  const pe = head.byteLength >= 0x40 ? head.getUint32(0x3c, true) : 0;
  const nt = await read(file, pe, 4096);
  if (nt.byteLength < 264 || nt.getUint32(0, true) !== 0x4550)
    return { verdict: 'stop', id: 'not-windows-program', title: 'This isn’t a Windows program', message: 'It’s an old DOS program or a damaged file.' };
  const sectionCount = nt.getUint16(6, true);
  const optionalSize = nt.getUint16(20, true);
  const directories = 24 + (nt.getUint16(24, true) === 0x20b ? 112 : 96);
  const directory = (i: number) => ({ rva: nt.getUint32(directories + i * 8, true), size: nt.getUint32(directories + i * 8 + 4, true) });
  const sections: { name: string; virtualSize: number; rva: number; rawSize: number; raw: number }[] = [];
  for (let i = 0; i < sectionCount; i++) {
    const at = 24 + optionalSize + i * 40;
    if (at + 40 > nt.byteLength) break;
    sections.push({ name: text(nt, at, 8).replace(/\0+$/u, ''), virtualSize: nt.getUint32(at + 8, true), rva: nt.getUint32(at + 12, true), rawSize: nt.getUint32(at + 16, true), raw: nt.getUint32(at + 20, true) });
  }
  const offset = (rva: number) => { const s = sections.find((x) => rva >= x.rva && rva < x.rva + Math.max(x.virtualSize, x.rawSize)); return s ? rva - s.rva + s.raw : null; };

  // Export table's module name: Electron keeps "electron.exe" there whatever the app renames the file to.
  let exportName = '';
  const exports = offset(directory(0).rva);
  if (directory(0).rva && exports !== null) {
    const table = await read(file, exports, 40);
    const nameAt = table.byteLength === 40 ? offset(table.getUint32(12, true)) : null;
    if (nameAt !== null) exportName = cstring(await read(file, nameAt, 128));
  }
  // Debug directory: the linker's .pdb path identifies well-known launchers.
  let pdb = '';
  const debug = offset(directory(6).rva);
  if (directory(6).rva && debug !== null) {
    const entries = await read(file, debug, Math.min(directory(6).size, 28 * 16));
    for (let at = 0; at + 28 <= entries.byteLength; at += 28) {
      if (entries.getUint32(at + 12, true) !== 2) continue; // IMAGE_DEBUG_TYPE_CODEVIEW
      const cv = await read(file, entries.getUint32(at + 24, true), Math.min(entries.getUint32(at + 16, true), 1024));
      if (text(cv, 0, 4) === 'RSDS') pdb = cstring(cv, 24);
    }
  }
  if (exportName.toLowerCase() === 'electron.exe')
    return { verdict: 'stop', id: 'electron-exe', title: 'This is the app’s engine, not its code', message: `${file.name} is an Electron app, and its code is in other files of the same folder. Pick that folder, or drag it here: the right ones are found for you.`, help: 'folder' };
  if (/(?:^|[\\/])(?:StubExecutable|updater_launcher)\.pdb$/iu.test(pdb))
    return { verdict: 'stop', id: 'launcher-stub', title: 'This is only a small launcher', message: 'It starts the real app, which is in a folder next to it. Pick the folder that this launcher is in, or drag it here: the newest version is found for you.', help: 'folder' };
  if (/(?:^|[\\/])(?:apphost|singlefilehost)\.pdb$/iu.test(pdb)) {
    const bundle = await dotnetBundle(file, sections);
    if (bundle !== null) {
      const own = await bundledProgram(file, bundle).catch(() => null);
      return own ? { verdict: 'fixable', id: 'dotnet-single-file', title: 'This .NET program is packed into one file', message: `Its own code is in ${own.name}, among the ${count(own.of)} files inside. We can take it out for you.`, fixes: [{ label: `Use ${own.name}`, run: own.take }] }
        : { verdict: 'stop', id: 'dotnet-single-file', title: 'This .NET program is packed into one file', message: 'The list of what’s inside can’t be read. If you have its source, publish it without the single-file option and pick the .dll.', help: 'dotnet' };
    }
    return { verdict: 'stop', id: 'dotnet-apphost', title: 'This .exe only starts the program', message: `The code of this .NET program is in ${stem(file.name)}.dll, in the same folder. Pick that file.`, help: 'dotnet' };
  }
  if (await isInstaller(file, sections, exportName, pdb))
    return { verdict: 'stop', id: 'installer', title: 'This is an installer', message: 'A map of it would show the installer, not the app. Install the app, then pick its own file.', help: 'windows' };
  // No known installer marker, but the name says so ("DiscordSetup.exe").
  if (/setup|install/iu.test(file.name))
    return { ...plain, verdict: 'warn', id: 'installer-name', title: 'This looks like an installer', message: 'A map of it would show the installer, not the app. If you’ve installed the app, pick its own file instead.', help: 'windows' };
  if (directory(14).rva !== 0) {
    if (/^(?:update|squirrel)\.exe$/iu.test(file.name))
      return { verdict: 'warn', id: 'updater', file, title: 'This looks like the app’s updater', message: `${file.name} downloads new versions. It isn’t the app. Pick the folder that it’s in, or drag it here: the newest version is found for you.`, help: 'folder' };
    return { ...plain, id: 'dotnet', title: '.NET program', message: 'We’ll map its types, its methods and the calls between them.' };
  }
  return plain;
}

/**
 * .NET's host program holds a 32-byte marker, SHA-256 of ".net core bundle". The 8 bytes before it are
 * the bundle's position in the file, or zero when the code is in a separate .dll (Microsoft.NET.HostModel, Bundler.cs).
 */
async function dotnetBundle(file: File, sections: { name: string; rawSize: number; raw: number }[]): Promise<number | null> {
  const marker = '\x8b\x12\x02\xb9\x6a\x61\x20\x38\x72\x7b\x93\x02\x14\xd7\xa0\x32\x13\xf5\xb9\xe6\xef\xae\x33\x18\xee\x3b\x2d\xce\x24\xb3\x6a\xae';
  for (const s of sections.filter((x) => x.name === '.data' || x.name === '.rdata')) {
    const v = await read(file, s.raw, Math.min(s.rawSize, 4 * MIB));
    const at = text(v, 0, v.byteLength).indexOf(marker);
    if (at >= 8) return Number(v.getBigUint64(at - 8, true)) || null;
  }
  return null;
}

/**
 * The program's own .dll in such a bundle. The list at `at` says which release wrote it, how many files there are, and
 * for each one where it is, how long, packed to how much (.NET 6 and later), what kind, and its name.
 */
async function bundledProgram(file: File, at: number): Promise<{ name: string; of: number; take: () => Promise<File> } | null> {
  const v = await read(file, at, 4 * MIB);
  let p = 12;
  const name = () => {
    let length = 0;
    for (let shift = 0; ; shift += 7) { const b = v.getUint8(p++); length |= (b & 0x7f) << shift; if (!(b & 0x80) || shift > 14) break; }
    p += length;
    return utf8(v, p - length, length);
  };
  const long = () => { p += 8; return Number(v.getBigInt64(p - 8, true)); };
  const [major, total] = [v.getUint32(0, true), v.getInt32(8, true)];
  if (major < 1 || major > 20 || total < 1 || total > 20_000) return null;
  name();
  if (major >= 2) p += 40; // where two of the files are, and flags
  const files = Array.from({ length: total }, () => {
    const [from, size, packed, kind] = [long(), long(), major >= 6 ? long() : 0, v.getUint8(p++)];
    return { from, size, packed, kind, name: name() };
  });
  // The settings file goes by the program's name, and every program has one.
  const settings = files.find((f) => f.kind === 4)?.name.replace(/\.runtimeconfig\.json$/iu, '.dll');
  const own = files.find((f) => f.name === settings) ?? files.find((f) => f.name.toLowerCase() === `${stem(file.name).toLowerCase()}.dll`);
  if (!own || own.from < 0 || own.from + (own.packed || own.size) > file.size) return null;
  const take = async () => {
    const piece = file.slice(own.from, own.from + (own.packed || own.size));
    return rename(own.packed ? await inflate(piece, own.size) : piece, own.name.split('/').pop()!);
  };
  return { name: own.name, of: total, take };
}

async function isInstaller(file: File, sections: { name: string; rawSize: number; raw: number }[], exportName: string, pdb: string): Promise<boolean> {
  if (sections.some((s) => s.name === '.wixburn') || /(?:^|[\\/])burn\.pdb$/iu.test(pdb)) return true; // WiX bundle
  if (/^setup(?:ldr)?\.e(?:32|64)$/iu.test(exportName)) return true; // Inno Setup
  const end = Math.max(0, ...sections.map((s) => s.raw + s.rawSize));
  if (end >= file.size) return false;
  const overlay = await read(file, end, 64);
  const lead = text(overlay, 0, 64);
  return lead.includes('NullsoftInst') // NSIS: flags, 0xDEADBEEF, "NullsoftInst"
    || lead.startsWith(';!@Install@!') || lead.startsWith('7z\xbc\xaf\x27\x1c') || lead.startsWith('Rar!\x1a\x07'); // self-extracting archives
}

// ---------------------------------------------------------------- Linux programs

async function inspectElf(file: File, head: DataView): Promise<Identified> {
  if (head.byteLength > 10 && head.getUint8(8) === 0x41 && head.getUint8(9) === 0x49)
    return { verdict: 'stop', id: 'appimage', title: 'This is an AppImage: a whole app in one file', message: 'Unpack it first: run it with --appimage-extract, then look in the squashfs-root folder. For an Electron app, pick resources/app.asar.', help: 'linux' };
  const type = head.byteLength > 18 ? head.getUint16(16, head.getUint8(5) === 1) : 0;
  if (type !== 2 && type !== 3)
    return { verdict: 'stop', id: 'elf-object', title: 'This isn’t a finished program', message: 'It’s a build file or a crash dump. Pick the program itself.', help: 'linux' };
  return { verdict: 'ok', id: 'linux-program', file: withExtension(file, /\.(?:elf|so)$/iu, 'elf'), title: 'Linux program', message: 'We’ll map its functions and the library calls it makes.' };
}

// ---------------------------------------------------------------- macOS programs

const CPU: Record<number, string> = { 0x01000007: 'x86_64', 0x0100000c: 'arm64', 7: 'i386', 12: 'arm' };
const CPU_NAME: Record<string, string> = { x86_64: 'Intel', arm64: 'Apple silicon', i386: '32-bit Intel', arm: '32-bit ARM' };

async function inspectMachO(file: File, head: DataView): Promise<Identified> {
  const le = head.getUint32(0) === 0xcffaedfe || head.getUint32(0) === 0xcefaedfe;
  const is64 = head.getUint32(0) === 0xcffaedfe || head.getUint32(0) === 0xfeedfacf;
  const type = head.getUint32(12, le);
  const commands = await read(file, is64 ? 32 : 28, Math.min(head.getUint32(20, le), MIB));
  if (text(commands, 0, commands.byteLength).includes('Electron Framework.framework/'))
    return { verdict: 'stop', id: 'electron-macos', title: 'This is the app’s launcher, not its code', message: 'It’s an Electron app. Its code is in app.asar, in the app’s Contents/Resources folder.', help: 'macos' };
  for (let at = 0; at + 20 <= commands.byteLength;) {
    const command = commands.getUint32(at, le), size = commands.getUint32(at + 4, le);
    if ((command === 0x21 || command === 0x2c) && commands.getUint32(at + 16, le) !== 0)
      return { verdict: 'stop', id: 'macho-encrypted', title: 'This program is encrypted', message: 'Apps from the App Store for iPhone are locked by Apple, so their code can’t be read.' };
    if (size < 8) break;
    at += size;
  }
  if (type !== 2 && type !== 6 && type !== 8)
    return { verdict: 'stop', id: 'macho-object', title: 'This isn’t a finished program', message: 'Pick the program inside the app’s Contents/MacOS folder.', help: 'macos' };
  return { verdict: 'ok', id: 'macos-program', file: withExtension(file, /\.(?:macho|dylib)$/iu, 'macho'), title: `macOS program (${CPU_NAME[CPU[head.getUint32(4, le)] ?? ''] ?? 'unknown processor'})`, message: 'We’ll map its functions and the system calls it makes.' };
}

async function inspectFat(file: File, head: DataView): Promise<Identified> {
  const wide = head.getUint32(0) === 0xcafebabf;
  const n = head.byteLength >= 8 ? head.getUint32(4) : 0;
  // Java class files share this magic number; their next field (the version) reads as 45 or more.
  if (n === 0 || n >= 45)
    return { verdict: 'stop', id: 'java-class', title: 'This is a Java class file', message: 'Java programs aren’t supported yet.' };
  const entry = wide ? 32 : 20;
  const slices: { arch: string; blob: Blob }[] = [];
  for (let i = 0; i < n && 8 + (i + 1) * entry <= head.byteLength; i++) {
    const at = 8 + i * entry;
    const from = wide ? Number(head.getBigUint64(at + 8)) : head.getUint32(at + 8);
    const size = wide ? Number(head.getBigUint64(at + 16)) : head.getUint32(at + 12);
    if (from + size <= file.size) slices.push({ arch: CPU[head.getUint32(at)] ?? 'other', blob: file.slice(from, from + size) });
  }
  // One architecture's bytes are exactly what `lipo -thin` writes, so the browser can cut it out itself.
  const usable = slices.filter((s) => s.arch === 'x86_64' || s.arch === 'arm64').sort((a, b) => (a.arch < b.arch ? 1 : -1));
  const first = usable[0];
  if (!first)
    return { verdict: 'stop', id: 'fat-unsupported', title: 'This macOS program is for old processors', message: 'We read Intel (x86_64) and Apple silicon (arm64) programs.', help: 'macos' };
  const inner = await inspectMachO(rename(first.blob, file.name), await read(first.blob, 0, 4096));
  if (inner.verdict === 'stop') return inner;
  return {
    verdict: 'fixable', id: 'fat-macho', title: 'This program holds one copy per processor', message: 'We read one at a time. They do the same thing, so either is fine.', help: 'macos',
    fixes: usable.map(({ arch, blob }) => ({ label: `Use the ${CPU_NAME[arch]} copy`, run: async () => rename(blob, `${file.name}-${arch}.macho`) })),
  };
}

// ---------------------------------------------------------------- ZIP-based files

interface ZipEntry { name: string; method: number; compressed: number; size: number; at: number }

async function zipEntries(file: File): Promise<ZipEntry[] | null> {
  const tail = await read(file, file.size - Math.min(file.size, 22 + 0xffff), 22 + 0xffff);
  let end = -1;
  for (let at = tail.byteLength - 22; at >= 0; at--) if (tail.getUint32(at, true) === 0x06054b50) { end = at; break; }
  if (end < 0) return null;
  const total = tail.getUint16(end + 10, true), bytes = tail.getUint32(end + 12, true), from = tail.getUint32(end + 16, true);
  if (total === 0xffff || bytes > MAX_DIRECTORY || from + bytes > file.size) return null; // ZIP64 or damaged
  const dir = await read(file, from, bytes);
  const entries: ZipEntry[] = [];
  for (let at = 0; at + 46 <= dir.byteLength && dir.getUint32(at, true) === 0x02014b50;) {
    const nameLength = dir.getUint16(at + 28, true);
    entries.push({ name: utf8(dir, at + 46, nameLength), method: dir.getUint16(at + 10, true), compressed: dir.getUint32(at + 20, true), size: dir.getUint32(at + 24, true), at: dir.getUint32(at + 42, true) });
    at += 46 + nameLength + dir.getUint16(at + 30, true) + dir.getUint16(at + 32, true);
  }
  return entries;
}

/** One file out of a ZIP, without reading the rest of it. */
async function extract(file: File, entry: ZipEntry, name: string, signal?: AbortSignal): Promise<File> {
  const local = await read(file, entry.at, 30);
  const from = entry.at + 30 + local.getUint16(26, true) + local.getUint16(28, true);
  const packed = file.slice(from, from + entry.compressed);
  if (entry.method === 0) return rename(packed, name);
  if (entry.method !== 8) throw new Error('This archive uses a compression method your browser can’t read. Unzip it first.');
  return rename(await inflate(packed, entry.size, signal), name);
}

async function inspectZip(file: File, { signal }: IdentifyOptions): Promise<Identified> {
  const entries = await zipEntries(file);
  if (!entries) return { verdict: 'stop', id: 'zip-damaged', title: 'This file is incomplete', message: 'Its contents can’t be listed. Download or copy it again.' };
  const has = (name: string) => entries.some((e) => e.name === name);
  const base = stem(file.name);
  if (has('AndroidManifest.xml')) {
    if (!entries.some((e) => /^classes\d*\.dex$/u.test(e.name)))
      return { verdict: 'stop', id: 'apk-split', title: 'This is one part of an Android app, without its code', message: 'It holds only resources for one kind of phone. Pick base.apk instead.', help: 'android' };
    return { verdict: 'ok', id: 'apk', file: withExtension(file, /\.apk$/iu, 'apk'), title: 'Android app', message: 'We’ll map its screens, what its code uses of the phone, and the libraries inside.' };
  }
  const apks = entries.filter((e) => /^[^/]+\.apk$/iu.test(e.name) && !/^(?:split_)?config[._]/iu.test(e.name) && !/^split_/iu.test(e.name));
  if (apks.length) {
    return { verdict: 'ok', id: 'apk-parts', file, title: 'Android app in several parts', message: 'All of its parts are read as one app.' };
  }
  if (has('BundleConfig.pb'))
    return { verdict: 'ok', id: 'aab', file: withExtension(file, /\.aab$/iu, 'aab'), title: 'Android App Bundle', message: 'It’s what developers send to Google Play. The app’s own code is in it.' };
  const asars = entries.filter((e) => /(?:^|\/)resources\/app\.asar$/iu.test(e.name));
  const asar = asars[0];
  if (asar)
    return { verdict: 'fixable', id: 'zip-electron', title: 'There’s an Electron app inside', message: 'Its code is in app.asar. We can take it out for you.', fixes: [{ label: 'Use app.asar', run: () => extract(file, asar, `${base}.asar`, signal) }] };
  if (entries.some((e) => /^Payload\/[^/]+\.app\//u.test(e.name)))
    return { verdict: 'stop', id: 'ipa', title: 'This is an iPhone or iPad app', message: 'iOS apps aren’t supported.' };
  if (has('AppxManifest.xml') || has('AppxMetadata/AppxBundleManifest.xml'))
    return { verdict: 'stop', id: 'msix', title: 'This is a Windows app package', message: 'Install the app, then pick its own file.', help: 'windows-store' };
  const mac = entries.find((e) => /\.app\/Contents\/MacOS\/[^/]+$/u.test(e.name));
  if (mac)
    return { verdict: 'fixable', id: 'zip-mac-app', title: 'There’s a macOS app inside', message: `Its program is ${mac.name.split('/').pop()}. We can take it out for you.`, help: 'macos', fixes: [{ label: `Use ${mac.name.split('/').pop()}`, run: () => extract(file, mac, mac.name.split('/').pop() ?? 'program', signal) }] };
  if (has('META-INF/MANIFEST.MF'))
    return { verdict: 'stop', id: 'jar', title: 'This is a Java program', message: 'Java programs aren’t supported yet.' };
  return { verdict: 'stop', id: 'zip', title: 'This is a ZIP file', message: 'Unzip it, then pick the app’s own file from inside.' };
}

// ---------------------------------------------------------------- everything else

async function inspectOther(file: File, head: DataView): Promise<Identified> {
  const start = text(head, 0, 16);
  const stop = (id: string, title: string, message: string, help?: Identified['help']): Identified => ({ verdict: 'stop', id, title, message, ...(help ? { help } : {}) });
  if (start.startsWith('L\0\0\0\x01\x14\x02\0')) return stop('shortcut', 'This is a shortcut', 'It only points to the app. Open the app, then find its file with Task Manager.', 'windows');
  if (start.startsWith('!<arch>\n') && text(head, 8, 13).startsWith('debian-binary')) return stop('deb', 'This is a Linux package (.deb)', 'Unpack it with dpkg-deb -x, then pick the app’s file from inside.', 'linux');
  if (start.startsWith('\xed\xab\xee\xdb')) return stop('rpm', 'This is a Linux package (.rpm)', 'Install or unpack it, then pick the app’s file.', 'linux');
  if (start.startsWith('hsqs')) return stop('snap', 'This is a snap package', 'Install it, then look under /snap.', 'linux');
  if (start.startsWith('xar!')) return stop('pkg', 'This is a macOS installer (.pkg)', 'Install the app, then pick the file inside it.', 'macos');
  if (start.startsWith('\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1')) return stop('msi', 'This is an installer (.msi)', 'Install the app, then pick its own file.', 'windows');
  if (/^(?:7z\xbc\xaf\x27\x1c|Rar!\x1a\x07|\x1f\x8b|\xfd7zXZ\0|BZh)/u.test(start)) return stop('archive', 'This is a compressed archive', 'Unpack it, then pick the app’s own file from inside.');
  const tail = await read(file, file.size - Math.min(512, file.size), 512);
  if (text(tail, 0, 4) === 'koly') return stop('dmg', 'This is a macOS disk image', 'Open it, copy the app to your Applications folder, then pick the file inside it.', 'macos');
  if (/^\s*\{/u.test(start) && /"schemaVersion"/u.test(text(head, 0, 4096))) return stop('studio-json', 'This is a finished map', 'There’s nothing to upload: this site can open it as it is.', 'map');
  return stop('unknown', 'We don’t recognize this file', 'Pick an app’s own program file, or its whole folder.');
}

const listFolder = (dir: FileSystemDirectoryEntry) => new Promise<FileSystemEntry[]>((resolve, reject) => {
  const reader = dir.createReader(), all: FileSystemEntry[] = [];
  const next = () => reader.readEntries((batch) => { if (batch.length) { all.push(...batch); next(); } else resolve(all); }, reject);
  next();
});
const openFile = (entry: FileSystemEntry) => new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));

/** What a dropped folder came down to. */
export interface Found {
  file: File;
  /** Files the app lists but the folder doesn't have. They're left out, so tell the visitor. */
  missing: string[];
  /** For an app folder that was packed here: the files that went in, and the ones that stay on the visitor's disk. */
  packed?: Packed;
  /** A file of the folder that stayed out, and what those are. Nothing about them leaves this computer. */
  beside?: { take: (path: string) => Promise<File | null>; list: () => Promise<{ path: string; bytes: number }[]> };
  /** The rest of the folder that a desktop app is installed in, outside its own code. */
  around?: Surroundings;
  /** The release before this one, when both lay in the folder. */
  older?: { version: string; take: () => Promise<Found> };
  /** It came out of a folder, so a visitor who has to pick it again won't know where it is, or that it isn't on their disk. */
  prepared?: boolean;
}
export interface Packed { sent: string[]; kept: string[] }
/** Files in a folder, by their place in it. They're only listed until somebody wants one. */
export interface Surroundings {
  files: () => Promise<ReadonlyMap<string, File>>;
  take: (path: string) => Promise<File | null>;
}

/** A file out of the archive that an Electron app's code is in. Null when it's not there, or kept outside. */
async function asarFileAt(archive: File, path: string): Promise<File | null> {
  try {
    const head = await read(archive, 0, 16);
    const [headerSize, jsonSize] = [head.getUint32(4, true), head.getUint32(12, true)];
    if (head.getUint32(0, true) !== 4 || headerSize > MAX_DIRECTORY || jsonSize > headerSize) return null;
    let entry: AsarEntry | undefined = JSON.parse(utf8(await read(archive, 16, jsonSize), 0, jsonSize)) as AsarEntry;
    for (const step of path.split('/')) entry = entry?.files && Object.hasOwn(entry.files, step) ? entry.files[step] : undefined;
    if (!entry || entry.unpacked || typeof entry.size !== 'number' || typeof entry.offset !== 'string') return null;
    const from = 8 + headerSize + Number(entry.offset);
    return from + entry.size <= archive.size ? rename(archive.slice(from, from + entry.size), path.split('/').at(-1)!) : null;
  } catch { return null; }
}
async function asarText(archive: File, name: string): Promise<string> {
  const file = await asarFileAt(archive, name);
  return file && file.size <= MIB ? file.text() : '';
}

/** A file out of an Android app, or out of the part of it that has it. */
async function zipFileAt(file: File, path: string, signal: AbortSignal | undefined, isPart = false): Promise<File | null> {
  const entries = await zipEntries(file) ?? [];
  const found = entries.find((e) => e.name === path) ?? entries.find((e) => e.name.endsWith(`/${path}`));
  if (found) return extract(file, found, path.split('/').at(-1)!, signal);
  for (const part of isPart ? [] : entries.filter((e) => /\.apk$/iu.test(e.name))) {
    // The list of files says which part it's in. The map knows it by its place in the app.
    const isNamed = path.startsWith(`${part.name}/`);
    if (!isNamed && path.includes('.apk/')) continue;
    const inner = await zipFileAt(await extract(file, part, part.name, signal), isNamed ? path.slice(part.name.length + 1) : path, signal, true);
    if (inner) return inner;
  }
  return null;
}

/** One file of an app, to be looked at by itself. Null when it isn't in what was picked. `../` leads to what's around its code. */
export async function fileInside({ file, beside, around }: Found, path: string, signal?: AbortSignal): Promise<File | null> {
  if (path.startsWith('../')) return await around?.take(path.slice(3)) ?? null;
  const start = text(await read(file, 0, 4), 0, 4);
  if (start.startsWith('PK')) return zipFileAt(file, path, signal);
  return await asarFileAt(file, path) ?? await beside?.take(path) ?? null;
}
const versionIn = (manifest: string): number[] => { try { return /^\d+(?:\.\d+)*/u.exec(String((JSON.parse(manifest) as { version?: unknown }).version))?.[0].split('.').map(Number) ?? []; } catch { return []; } };
const compareVersions = (a: readonly number[], b: readonly number[]) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (d) return d; } return 0; };

/** Android apps in a folder. There may be several, and only the visitor knows which one is meant. */
const ANDROID = /\.(?:apk|apks|xapk|apkm|aab)$/iu;
const SPLIT = /^(?:split_|config[._]).*\.apk$/iu;

/**
 * The parts of one Android app, as they're copied off a phone, in one file: base.apk, split_config.arm64_v8a.apk and so on.
 * Null when these aren't that. Nothing is copied: the file points to where the parts are.
 */
export function partsTogether(files: readonly File[]): File | null {
  const others = files.filter((f) => !SPLIT.test(f.name));
  const bytes = files.reduce((n, f) => n + f.size, 0);
  if (files.length < 2 || others.length !== 1 || !files.every((f) => /\.apk$/iu.test(f.name)) || bytes > 0xf0000000) return null;
  const [out, list]: [BlobPart[], BlobPart[]] = [[], []];
  let [at, listed] = [0, 0];
  for (const f of files) {
    const name = new TextEncoder().encode(f.name);
    const [local, entry] = [new DataView(new ArrayBuffer(30 + name.length)), new DataView(new ArrayBuffer(46 + name.length))];
    // What both headers say of a file: how it's stored, how big it is, and how long its name is.
    const say = (v: DataView<ArrayBuffer>, mark: number, from: number) => { v.setUint32(0, mark); v.setUint16(from, 20, true); v.setUint16(from + 2, 0x800, true); v.setUint32(from + 14, f.size, true); v.setUint32(from + 18, f.size, true); v.setUint16(from + 22, name.length, true); };
    say(local, 0x504b0304, 4);
    say(entry, 0x504b0102, 6);
    entry.setUint32(42, at, true);
    new Uint8Array(local.buffer, 30).set(name);
    new Uint8Array(entry.buffer, 46).set(name);
    out.push(local.buffer, f);
    list.push(entry.buffer);
    at += local.byteLength + f.size;
    listed += entry.byteLength;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x504b0506);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, listed, true);
  end.setUint32(16, at, true);
  return new File([...out, ...list, end.buffer], `${stem(others[0]!.name)}.apks`, { type: 'application/octet-stream', lastModified: Math.max(...files.map((f) => f.lastModified)) });
}

/**
 * For a dropped folder (a macOS .app is a folder too): the file worth reading, or null.
 * 1. app.asar, at most `maxDepth` levels down. Of several releases side by side, the one that says it's the newest.
 *    Files kept in app.asar.unpacked are put back into it.
 * 2. An app that ships as a plain folder (resources/app, or the dropped folder itself), packed into an .asar.
 * 3. A native macOS app: the program in Contents/MacOS.
 * 4. Any other Windows or Linux program: the one that goes by the folder's name, or else the biggest.
 * A folder with Android apps in it, such as Downloads, gives them all when there are several.
 */
export const findInDroppedFolder = (root: FileSystemDirectoryEntry, maxDepth = 5): Promise<Found | File[] | null> => findApp(root, maxDepth);

/** Names that a map somebody passes on had better not hold. */
const HUSHED = /^\.|secret|credential|passw(?:or)?d|token|service[-_ ]?account|private[-_ ]?key|api[-_ ]?keys?|id_rsa/iu;
/** Everything in a folder but the app's own code, which is read by itself. */
const OWN_CODE = /(?:^|\/)resources\/app(?:-(?:x64|arm64))?(?:\.asar(?:\.unpacked)?)?$/iu;
/** Files that every Electron app has next to its program. */
const ELECTRONS = /^(?:icudtl\.dat|resources\.pak|chrome_100_percent\.pak|v8_context_snapshot[\w.]*\.bin|snapshot_blob\.bin)$/iu;
const MOST_AROUND = 10_000;
/** Only what lies in a folder that an app is installed in is the app's. In any other, such as Downloads, only programs are anybody's business. */
function around(home: FileSystemDirectoryEntry, isCode: (path: string) => boolean = () => false): Surroundings {
  let found: Promise<Map<string, File>> | null = null;
  const files = () => found ??= (async () => {
    const all = new Map<string, File>();
    const isInstalled = /\.app$/iu.test(home.name) || (await listFolder(home).catch(() => [])).some((e) => e.isFile && ELECTRONS.test(e.name));
    let folders: [FileSystemDirectoryEntry, string][] = [[home, '']];
    for (let depth = 0; depth < 16 && folders.length; depth++) {
      const next: typeof folders = [];
      for (const [dir, at] of folders) {
        const entries = (await listFolder(dir).catch(() => [])).filter((e) => !HUSHED.test(e.name) && !isCode(`${at}${e.name}`));
        for (const e of entries) if (e.isDirectory) next.push([e as FileSystemDirectoryEntry, `${at}${e.name}/`]);
        const here = entries.filter((e) => e.isFile && (isInstalled || isProgram(e.name))).slice(0, MOST_AROUND - all.size);
        for (const [i, f] of (await Promise.all(here.map((e) => openFile(e).catch(() => null)))).entries()) if (f) all.set(`${at}${here[i]!.name}`, f);
      }
      folders = next;
    }
    return all;
  })();
  return { files, take: async (path) => (await files()).get(path) ?? null };
}

async function findApp(root: FileSystemDirectoryEntry, maxDepth: number): Promise<Found | File[] | null> {
  const newestFirst = (a: FileSystemEntry, b: FileSystemEntry) => b.name.localeCompare(a.name, 'en', { numeric: true });
  const manifestOf = async (dir: FileSystemDirectoryEntry) => { const e = (await listFolder(dir)).find((x) => x.isFile && x.name === 'package.json'); return e ? (await openFile(e)).text() : null; };
  if ((await manifestOf(root)) !== null) return packFolder(root, `${root.name}.asar`);
  const phone = (await listFolder(root)).filter((e) => e.isFile && ANDROID.test(e.name)).sort(newestFirst);
  if (phone.length) { const files = await Promise.all(phone.slice(0, 40).map(openFile)); const whole = files.length === 1 ? files[0]! : partsTogether(files); return whole ? { file: whole, missing: [], prepared: false } : files; }
  /** Many keep every release in a folder that's named after it. */
  const released = (path: string) => /\d+(?:\.\d+)+(?!.*\d\.\d)/u.exec(path)?.[0].split('.').map(Number) ?? [];
  let level: { dir: FileSystemDirectoryEntry; path: string; up: FileSystemDirectoryEntry[] }[] = [{ dir: root, path: '', up: [] }];
  /** The folder an app is installed in: the one that `resources` is in, or the whole of a Mac app. */
  const homeOf = (dir: FileSystemDirectoryEntry, up: readonly FileSystemDirectoryEntry[]) => (!/^resources$/iu.test(dir.name) ? dir : /^contents$/iu.test(up.at(-1)?.name ?? '') ? up.at(-2) ?? dir : up.at(-1) ?? dir);
  for (let depth = 0; depth <= maxDepth && level.length; depth++) {
    const next: typeof level = [];
    /** Every app on this level, with the release it says it is and when it was last changed. */
    const apps: { version: number[]; changed: number; take: () => Promise<Found> }[] = [];
    for (const { dir, path, up } of level) {
      const home = homeOf(dir, up);
      const rest = { around: around(home, (at) => OWN_CODE.test(at) || (home === dir && OWN_CODE.test(`resources/${at}`))) };
      const said = (manifest: string) => { const v = versionIn(manifest); return v.length ? v : released(path); };
      const entries = (await listFolder(dir)).sort(newestFirst);
      const named = (pattern: RegExp, folder: boolean) => entries.find((e) => e.isDirectory === folder && pattern.test(e.name));
      const asar = named(/^app\.asar$/iu, false);
      if (asar) {
        const file = await openFile(asar);
        // Universal macOS builds: a tiny app.asar that only picks app-x64.asar or app-arm64.asar.
        const split = named(/^app-(?:x64|arm64)\.asar$/iu, false);
        const chosen = file.size < 64 * 1024 && split ? await openFile(split) : file;
        const outside = entries.find((e) => e.isDirectory && e.name.toLowerCase() === `${chosen.name.toLowerCase()}.unpacked`);
        apps.push({ version: said(await asarText(chosen, 'package.json')), changed: chosen.lastModified, take: async () => ({ ...(outside ? await mergeUnpacked(chosen, outside as FileSystemDirectoryEntry) : { file: chosen, missing: [] }), ...rest }) });
        continue;
      }
      const folder = /^resources$/iu.test(dir.name) ? (named(/^app$/iu, true) as FileSystemDirectoryEntry | undefined) : undefined;
      const manifest = folder ? await manifestOf(folder) : null;
      if (folder && manifest !== null) { apps.push({ version: said(manifest), changed: 0, take: async () => ({ ...await packFolder(folder, `${root.name}.asar`), ...rest }) }); continue; }
      next.push(...(entries.filter((e) => e.isDirectory && !/^(?:locales|node_modules|app\.asar\.unpacked)$/iu.test(e.name)) as FileSystemDirectoryEntry[]).map((d) => ({ dir: d, path: `${path}/${d.name}`, up: [...up, dir] })));
    }
    const [newest, before] = apps.map((app, i) => ({ app, i })).sort((a, b) => compareVersions(b.app.version, a.app.version) || b.app.changed - a.app.changed || a.i - b.i).map(({ app }) => app);
    if (newest) {
      const found = await newest.take();
      // Discord's own app.asar only shows its start-up screen. The rest comes along as a module.
      const isStarter = (await identifyUpload(found.file, { unpackedAsarSupported: true, maxBytes: Infinity })).id === 'asar-discord-bootstrap';
      const core = isStarter ? await deepFile(root, /^core\.asar$/iu, maxDepth) : null;
      if (core) return { ...found, file: core, missing: [] };
      return before?.version.length && compareVersions(newest.version, before.version) > 0 ? { ...found, older: { version: before.version.join('.'), take: before.take } } : found;
    }
    level = next;
  }
  if (!/\.app$/iu.test(root.name)) return findProgram(root).then((found) => found && { ...found, around: around(root) });
  const programs = await new Promise<FileSystemEntry[]>((resolve) =>
    root.getDirectory('Contents/MacOS', {}, (dir) => { listFolder(dir as FileSystemDirectoryEntry).then(resolve, () => resolve([])); }, () => resolve([])));
  const program = programs.find((e) => e.isFile && e.name === stem(root.name)) ?? programs.find((e) => e.isFile);
  return program ? { file: await openFile(program), missing: [], around: around(root) } : null;
}

/** The first file with such a name, the newest folder of each level first. */
async function deepFile(root: FileSystemDirectoryEntry, name: RegExp, depth: number): Promise<File | null> {
  const entries = (await listFolder(root)).sort((a, b) => b.name.localeCompare(a.name, 'en', { numeric: true }));
  const here = entries.find((e) => e.isFile && name.test(e.name));
  if (here) return openFile(here);
  for (const e of depth > 0 ? entries : []) { const found = e.isDirectory && !/^(?:locales|node_modules)$/iu.test(e.name) ? await deepFile(e as FileSystemDirectoryEntry, name, depth - 1) : null; if (found) return found; }
  return null;
}

/** Programs that come with another one: they install, update or remove it, or report when it falls over. */
const HELPER = /^(?:unins\w*|\w*uninstall\w*|setup\w*|install\w*|update\w*|\w*updater|\w*crash\w*|\w*helper|squirrel|elevate|createdump|7z\w*|vc_?redist.*|dxsetup)\.exe$/iu;

/** A program for Linux, by its first bytes: nothing in its name says so. */
async function isLinuxProgram(file: File): Promise<boolean> {
  const head = await read(file, 0, 20);
  return head.byteLength === 20 && head.getUint32(0) === 0x7f454c46 && [2, 3].includes(head.getUint16(16, head.getUint8(5) === 1));
}

async function findProgram(root: FileSystemDirectoryEntry): Promise<Found | null> {
  let folders = [root];
  for (let depth = 0; depth < 2 && folders.length; depth++) {
    const inside = await Promise.all(folders.slice(0, 40).map(async (dir) => ({ dir, entries: await listFolder(dir) })));
    const named = (pattern: RegExp) => Promise.all(inside.flatMap(({ dir, entries }) => entries.filter((e) => e.isFile && pattern.test(e.name) && !HELPER.test(e.name)).slice(0, 40).map(async (e) => ({ dir, entries, file: await openFile(e) }))));
    let programs = await named(/\.exe$/iu);
    if (!programs.length) { const plain = await named(/^[^.]+$|\.(?:bin|x86_64|elf)$/iu); const fits = await Promise.all(plain.map((p) => isLinuxProgram(p.file))); programs = plain.filter((_, i) => fits[i]); }
    const plain = (name: string) => stem(name).toLowerCase().replace(/[^a-z0-9]/gu, '');
    const isNamed = (p: (typeof programs)[number]) => Number(plain(p.file.name) === plain(`${root.name}.`) || plain(p.file.name) === plain(`${p.dir.name}.`));
    const best = programs.sort((a, b) => isNamed(b) - isNamed(a) || b.file.size - a.file.size)[0];
    if (best) {
      // .NET's .exe may only start the program. The code is in the .dll beside it.
      const code = best.entries.find((e) => e.isFile && e.name.toLowerCase() === `${stem(best.file.name).toLowerCase()}.dll`);
      const isStarter = code !== undefined && (await identifyUpload(best.file)).id === 'dotnet-apphost';
      return { file: isStarter ? await openFile(code) : best.file, missing: [] };
    }
    folders = inside.flatMap(({ entries }) => entries.filter((e) => e.isDirectory) as FileSystemDirectoryEntry[]);
  }
  return null;
}

/** The archive with this file list in front of these bytes. Offsets in `tree` count from the end of the list. `changed`: when its files last were. */
function asarFile(tree: AsarEntry, body: (Blob | File)[], name: string, changed: number): File {
  const json = new TextEncoder().encode(JSON.stringify(tree));
  const padded = Math.ceil(json.length / 4) * 4;
  const header = new DataView(new ArrayBuffer(16 + padded));
  [4, 8 + padded, 4 + padded, json.length].forEach((value, i) => header.setUint32(i * 4, value, true));
  new Uint8Array(header.buffer, 16).set(json);
  return new File([header.buffer, ...body], name, { type: 'application/octet-stream', lastModified: changed });
}

/**
 * Puts the files from app.asar.unpacked back into the archive, so the analyzer gets the whole app.
 * Files already inside keep their offsets; the others are added after them. An archive that can't be
 * read is returned unchanged (identifyUpload then explains what's wrong).
 */
export async function mergeUnpacked(archive: File, folder: FileSystemDirectoryEntry): Promise<Found> {
  const head = await read(archive, 0, 16);
  const headerSize = head.byteLength === 16 ? head.getUint32(4, true) : 0;
  if (headerSize < 8 || headerSize > MAX_DIRECTORY) return { file: archive, missing: [] };
  let tree: AsarEntry;
  try { tree = JSON.parse(utf8(await read(archive, 16, head.getUint32(12, true)), 0, headerSize)) as AsarEntry; } catch { return { file: archive, missing: [] }; }
  const packed = archive.slice(8 + headerSize);
  const added: File[] = [];
  const missing: string[] = [];
  let offset = packed.size;
  const walk = async (entry: AsarEntry, path: string): Promise<void> => {
    delete entry.unpacked;
    for (const [name, child] of Object.entries(entry.files ?? {})) {
      const at = path ? `${path}/${name}` : name;
      if (child.files) { await walk(child, at); continue; }
      if (!child.unpacked) continue;
      const file = await new Promise<File | null>((resolve) => folder.getFile(at, {}, (e) => (e as FileSystemFileEntry).file(resolve, () => resolve(null)), () => resolve(null)));
      if (!file) { missing.push(at); delete entry.files?.[name]; continue; }
      // No integrity value: signing after packing changes these files, so the recorded hash is often stale.
      (entry.files as Record<string, AsarEntry>)[name] = { size: file.size, offset: String(offset) };
      offset += file.size;
      added.push(file);
    }
  };
  await walk(tree, '');
  return { file: asarFile(tree, [packed, ...added], archive.name, archive.lastModified), missing };
}

/**
 * The files the analyzer reads. Everything else in a folder says nothing about how the app works. Of the .json files
 * that's only what a package says about itself: the others are settings, keys and data.
 */
const READ = /(?:\.(?:[cm]?jsx?|[cm]?tsx?|html?|css|map|node|wasm|asar)|^package\.json)$/iu;
/** A project folder also holds things nobody means to hand over: `.env`, `.git`, and files whose name says what's in them. */
const PRIVATE = /^\.|(?:secret|credential|password|passwd|token|service[-_ ]?account|private[-_ ]?key|api[-_ ]?keys?|id_rsa)[^/]*\.(?:map|html?)$|^(?:secrets?|credentials?|passwords?|api[-_ ]?keys?)(?:\.[\w-]+)?\.[cm]?[jt]sx?$/iu;

/**
 * Packs an app folder into the .asar format the analyzer reads. File contents are referenced, not read.
 * Only what the analyzer can use goes in; the rest is named, so a visitor sees what leaves their computer.
 * Sorted by name, so the same folder always gives the same bytes and can reuse an earlier result.
 */
export async function packFolder(root: FileSystemDirectoryEntry, name: string): Promise<Found> {
  const contents: File[] = [];
  const packed: Packed = { sent: [], kept: [] };
  /** Those that stay, for the list of what was shipped. */
  const others = new Map<string, FileSystemEntry>();
  let offset = 0;
  const manifest = (await listFolder(root)).find((e) => e.isFile && e.name === 'package.json');
  let tools: string[] = [];
  try {
    const { devDependencies, dependencies } = JSON.parse(await (await openFile(manifest!)).text()) as Record<string, object | undefined>;
    tools = Object.keys(devDependencies ?? {}).filter((d) => !Object.hasOwn(dependencies ?? {}, d)).map((d) => `node_modules/${d}`);
  } catch { /* no list of tools to leave out */ }
  const walk = async (dir: FileSystemDirectoryEntry, path: string): Promise<Record<string, AsarEntry>> => {
    const files: Record<string, AsarEntry> = {};
    for (const entry of (await listFolder(dir)).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const at = `${path}${entry.name}`;
      if (entry.isDirectory) {
        // Named as a whole: a project's tools and its history are thousands of files.
        if (entry.name.startsWith('.') || tools.includes(at)) { packed.kept.push(`${at}/`); continue; }
        const inside = await walk(entry as FileSystemDirectoryEntry, `${at}/`);
        if (Object.keys(inside).length) files[entry.name] = { files: inside };
        continue;
      }
      if (!READ.test(entry.name) || PRIVATE.test(entry.name)) { packed.kept.push(at); if (!HUSHED.test(entry.name)) others.set(at, entry); continue; }
      const file = await openFile(entry);
      files[entry.name] = { size: file.size, offset: String(offset) };
      offset += file.size;
      contents.push(file);
      packed.sent.push(at);
    }
    return files;
  };
  const tree = { files: await walk(root, '') };
  const beside = {
    take: async (path: string) => { const entry = others.get(path); return entry ? openFile(entry).catch(() => null) : null; },
    list: async () => (await Promise.all([...others].slice(0, 20_000).map(async ([path, entry]) => ({ path, bytes: await openFile(entry).then((f) => f.size, () => 0) })))),
  };
  return { file: asarFile(tree, contents, name, contents.reduce((latest, f) => Math.max(latest, f.lastModified), 0)), missing: [], packed, beside };
}
