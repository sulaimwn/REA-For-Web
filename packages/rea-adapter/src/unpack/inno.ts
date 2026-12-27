// Installers made with Inno Setup. Behind its own code, such a program has the files, packed in chunks, and a list of all
// that it installs. The list changed with almost every version. Written after its definition in Inno Setup's public source.
import type { Installer, InstallerAct } from '@rea-studio/schema';
import { blank, damaged, exactly, inflated, MOST, mostIn, safePath, Unreadable, viewOf, type Archive, type Kept, type Source } from './archive.js';
import { unpackBzip2 } from './bzip2.js';
import { crc32 } from './crc.js';
import { Lzma } from './lzma.js';
import { programIn } from './program.js';

/** The versions of the list that are known, and what its header is made of in each: so many texts, so many bytes up to the one that says how files are packed, and so many after it. 7.2.0 is how its preview has it. */
const HEADERS: Readonly<Record<string, readonly [texts: number, before: number, after: number]>> = {
  '5.5.0': [27, 77, 18], '5.5.6': [28, 77, 18], '5.5.7': [28, 74, 18], '6.0.0': [30, 84, 18], '6.1.0': [30, 84, 18], '6.3.0': [32, 84, 17],
  '6.4.0.1': [32, 96, 16], '6.4.2': [33, 96, 16], '6.4.3': [33, 96, 16], '6.5.0': [34, 48, 16], '6.5.2': [34, 56, 16], '6.6.0': [34, 64, 16],
  '6.6.1': [34, 65, 16], '6.7.0': [39, 75, 18], '7.0.0.3': [39, 79, 18], '7.1.1': [38, 79, 18], '7.2.0': [38, 79, 18],
};
interface Version { id: string; since: (id: string) => boolean; /** Before 6.0 there was an Inno Setup without Unicode as well. */ isWide: boolean }

/** What an entry of each kind is made of: so many texts, then so many bytes. They come in this order. */
const shapesOf = ({ since, isWide }: Version): Record<string, readonly [texts: number, bytes: number]> => ({
  language: since('6.6.0') ? [8, 19] : [10, isWide ? 21 : 25],
  message: [2, 4],
  permission: [1, 0],
  type: [4, 30],
  component: [5, since('6.7.0') ? 39 : 42],
  task: [6, since('6.7.0') ? 23 : 26],
  folder: [7, 27],
  ...(since('6.5.0') && { key: [3, 0] as const }),
  file: since('7.0.0') ? [16, 81] : since('6.7.0') ? [16, 80] : since('6.5.0') ? [16, 77] : [10, 43],
  place: [0, 0], // where the files are is in a block of its own
  icon: [13, since('6.1.0') ? 48 : 32],
  setting: [10, 21],
  registry: [9, since('7.0.0') ? 30 : 29],
  removal: [7, 21],
  'later removal': [7, 21],
  run: since('7.0.0') ? [14, 28] : [13, 27],
  'later run': since('7.0.0') ? [14, 28] : [13, 27],
});
interface Entry { texts: string[]; rest: DataView }

const PLAIN = 0, ZLIB = 1, BZIP2 = 2, LZMA = 3, LZMA2 = 4;
/** The most zeros that one byte can hold, by the way it's packed. What says it has more was made to fill up somebody's memory. */
const TIGHTEST = [1, 1_032, 1_500_000, 7_200, 7_200];
/** Files that are packed together. In many installers each file has a chunk of its own. `size`: how much comes out. */
interface Chunk { at: number; packed: number; way: number; isLocked: boolean; files: number; size: number }
/** Where the bytes of a file are. `isMixed`: calls and jumps in it were rewritten, to pack better. `sum`: its SHA-1, or its SHA-256 in newer ones. Null where nobody checks. */
interface Place { chunk: Chunk; from: number; size: number; changed: number; isMixed: boolean; sum: Uint8Array | null }
interface InnoFile extends Kept, Place { readonly size: number; readonly changed: number }
type OnShare = (share: number) => void;

/** Where the list and the chunks begin. A resource of the program has a table that says so, in newer ones in 64 bits. */
async function tableIn(source: Source): Promise<{ list: number; chunks: number } | null> {
  for (const { at, bytes } of (await (await programIn(source))?.carried()) ?? []) {
    if (bytes < 44 || bytes > 256) continue;
    const table = await exactly(source, at, bytes);
    if (!Array.from('rDlPtS\xcd\xe6\xd7{\x0b*').every((c, i) => table[i] === c.charCodeAt(0))) continue;
    const v = viewOf(table);
    const version = v.getUint32(12, true);
    if (version !== 1 && version !== 2) throw new Unreadable('unknown');
    const long = (p: number) => Number(v.getBigUint64(p, true));
    const [total, list, chunks] = version === 1 ? [v.getUint32(16, true), v.getUint32(32, true), v.getUint32(36, true)] : [long(16), long(40), long(48)];
    if (crc32(table.subarray(0, bytes - 4)) !== v.getUint32(bytes - 4, true) || total > source.size) throw damaged();
    return { list, chunks };
  }
  return null;
}

/** Which version the list is, and where it goes on. */
async function versionAt(source: Source, at: number): Promise<{ version: Version; next: number }> {
  const said = new TextDecoder('latin1').decode(await exactly(source, at, 64));
  const [, id = '', wide] = /^Inno Setup Setup Data \((\d[\d.]*)\)( \(u\))?\0/u.exec(said) ?? [];
  if (!HEADERS[id]) throw new Unreadable('unknown');
  const number = (of: string) => { const [a = 0, b = 0, c = 0] = of.split('.').map(Number); return (a * 100 + b) * 100 + c; };
  const since = (other: string) => number(id) >= number(other);
  const version = { id, since, isWide: wide !== undefined || since('6.3.0') };
  if (!since('6.5.0')) return { version, next: at + 64 };
  // What takes a password: nothing, the files, or the list as well.
  const lock = await exactly(source, at + 64, 53);
  if (crc32(lock.subarray(4)) !== viewOf(lock).getUint32(0, true)) throw damaged();
  if (lock[4] === 2) throw new Unreadable('locked');
  return { version, next: at + 64 + 53 };
}

interface Block { bytes: Uint8Array; isPacked: boolean; end: number }
/** One of the two blocks that the list is in. */
async function blockAt(source: Source, at: number): Promise<Block> {
  const head = await exactly(source, at, 13);
  const v = viewOf(head);
  // Since 6.7.0 its size is a longer number. The checksum in front tells which it is.
  const length = [5, 9].find((n) => crc32(head.subarray(4, 4 + n)) === v.getUint32(0, true));
  if (!length) throw damaged();
  const [start, size] = [at + 4 + length, length === 5 ? v.getUint32(4, true) : Number(v.getBigUint64(4, true))];
  if (size > MOST.list) throw damaged();
  const all = await exactly(source, start, size);
  // Each piece of 4 KB has a checksum in front.
  const bytes = new Uint8Array(size - Math.ceil(size / 4_100) * 4);
  for (let from = 0, to = 0; from < size; from += 4_100, to += 4_096) {
    const piece = all.subarray(from + 4, from + 4_100);
    if (crc32(piece) !== viewOf(all).getUint32(from, true)) throw damaged();
    bytes.set(piece, to);
  }
  return { bytes, isPacked: head[3 + length] === 1, end: start + size };
}

/** Reads a block. It's unpacked no further than somebody reads: at its end there are pictures, which nobody needs. */
class Reader {
  private at = 0;
  private readonly bytes: Uint8Array;
  private readonly packed: Lzma | null;
  private readonly letters;
  constructor({ bytes, isPacked }: Block, { isWide }: Version) {
    this.bytes = bytes;
    this.letters = new TextDecoder(isWide ? 'utf-16le' : 'windows-1252');
    this.packed = isPacked ? new Lzma(new Uint8Array(Math.min(MOST.list, bytes.length * 8))) : null;
    this.packed?.setUp(bytes[0] ?? 255);
    this.packed?.begin(bytes, 5);
  }
  take(n: number): Uint8Array {
    const { at, packed } = this;
    const end = at + n;
    if (end > (packed ? MOST.list : this.bytes.length)) throw damaged();
    if (packed && end > packed.at) {
      if (end > packed.out.length) packed.grow(Math.min(MOST.list, end * 2));
      packed.run(end);
      if (packed.at < end) throw damaged();
    }
    this.at = end;
    return (packed?.out ?? this.bytes).subarray(at, end);
  }
  number(): number { return viewOf(this.take(4)).getUint32(0, true); }
  text(): string {
    const n = this.number();
    // Windows takes no command that's longer than this, and no path.
    if (n > 65_536) throw damaged();
    return n ? this.letters.decode(this.take(n)) : '';
  }
  entry(texts: number, bytes: number): Entry { return { texts: Array.from({ length: texts }, () => this.text()), rest: viewOf(this.take(bytes)) }; }
  skip(texts: number, bytes: number): void { for (; texts > 0; texts--) this.take(this.number()); this.take(bytes); }
  /** Whether a word comes next. It's still there to be read. */
  isAtWord(): boolean {
    const { at } = this;
    const n = this.number();
    const is = n < 256 && /^\w+$/u.test(this.letters.decode(this.take(n)));
    this.at = at;
    return is;
  }
}

interface Entries { header: string[]; rights: Installer['rights']; /** How chunks are packed, unless they aren't. */ way: number; places: number; files: Entry[]; icons: Entry[]; values: Entry[]; runs: Entry[]; laterRuns: Entry[]; /** The parts of the app that nobody can leave out, in small letters. */ fixed: Set<string> }
function entriesIn(list: Reader, version: Version): Entries {
  const [texts, before, after] = HEADERS[version.id]!;
  const { texts: header } = list.entry(texts, 0);
  // The licence, two more pages and the script. Without Unicode there's a table of letters after them.
  list.skip(4, version.isWide ? 0 : 32);
  const shapes = Object.entries(shapesOf(version));
  const counts = new Map(shapes.map(([kind]) => [kind, list.number()]));
  if ([...counts.values()].reduce((a, b) => a + b) > MOST.files) throw damaged();
  // Right before how things are packed: what it asks for, whether that can be changed, and two on languages.
  const asked = list.take(before).at(version.since('6.0.0') ? -4 : -3);
  const way = list.take(1)[0]!;
  list.take(after);
  // Some installers were made with a changed Inno Setup that has one byte more here, and says it's 5.5.0 as well. The name of a language has to follow.
  if (version.id === '5.5.0' && !list.isAtWord()) list.take(1);
  const found: Entries = { header, rights: asked === 2 ? 'administrator' : asked === 3 ? 'user' : null, way, places: counts.get('place')!, files: [], icons: [], values: [], runs: [], laterRuns: [], fixed: new Set() };
  const parts: Entry[] = [];
  const wanted: Record<string, Entry[]> = { component: parts, file: found.files, icon: found.icons, registry: found.values, run: found.runs, 'later run': found.laterRuns };
  for (const [kind, [texts, bytes]] of shapes) {
    const into = wanted[kind];
    for (let n = counts.get(kind)!; n > 0; n--) if (into) into.push(list.entry(texts, bytes)); else list.skip(texts, bytes);
  }
  for (const { texts, rest } of parts) if (rest.getUint8(version.since('6.7.0') ? 30 : 33) & 1) found.fixed.add(texts[0]!.toLowerCase());
  return found;
}

/** Where the bytes of each file are. */
function placesIn(list: Reader, { places, way }: Entries, start: number, { since }: Version): Place[] {
  // Without a start the chunks aren't in here, but in other files next to this one.
  if (places > 0 && start === 0) throw new Unreadable('unknown');
  const [long, sum] = [since('6.5.2') ? 8 : 4, since('6.4.0') ? 32 : 20];
  const end = 32 + long + sum;
  const length = end + 16 + (since('6.4.3') ? 1 : since('6.3.0') ? 3 : 2);
  const [mixed, locked, packed] = since('6.4.3') ? [4, 8, 16] as const : [16, 64, 128] as const;
  const chunks = new Map<number, Chunk>();
  return Array.from({ length: places }, () => {
    const bytes = list.take(length);
    const v = viewOf(bytes);
    const number = (p: number) => Number(v.getBigUint64(p, true));
    const [at, from, size, flags] = [start + (long === 8 ? number(8) : v.getUint32(8, true)), number(8 + long), number(16 + long), bytes[end + 16]!];
    const chunk = chunks.get(at) ?? { at: at + 4, packed: number(24 + long), way: flags & packed ? way : PLAIN, isLocked: (flags & locked) !== 0, files: 0, size: 0 };
    chunks.set(at, chunk);
    chunk.files++;
    chunk.size = Math.max(chunk.size, from + size);
    // In tenths of a microsecond since 1601.
    const changed = Math.max(0, Math.round(number(end) / 1e4 - 11_644_473_600_000));
    return { chunk, from, size, changed, isMixed: (flags & mixed) !== 0, sum: bytes.slice(end - sum, end) };
  });
}

/** From the app's folder on, or below the name that Inno Setup has for another one, as in "{tmp}/setup.dll". A brace that's just a brace is written twice. */
const pathOf = (place: string): string | null => safePath(place.replace(/^\{app\}/u, '').replaceAll('{{', '{'));

/** Whether something is only for a Windows that's older than 10. `below`: the version it's too old for, such as 0x06010000 for Windows 7. */
const isPast = (below: number): boolean => below > 0 && below <= 0x0a000000;
/** How well a file fits most computers of today, from 0 to 5, by the conditions it's installed under. Of several for one place, each is for another processor or an older Windows. */
function fitOf(conditions: string, below: number): number {
  if (isPast(below)) return 0;
  const words = conditions.toLowerCase().match(/(?:\bnot\s+)?\w+/gu) ?? [];
  const has = (pattern: RegExp) => words.some((word) => pattern.test(word));
  if (has(/^(?!not\s).*arm64/u)) return 2;
  // As in Is64BitInstallMode, IsX64 and IsWin64. Nobody has an IA64 any more.
  if (has(/^(?!not\s)(?:.*[^am])?64/u)) return 5;
  if (has(/^not\s+(?:.*[^am])?64|ia64|x86|32/u)) return 1;
  return has(/arm64/u) ? 4 : 3;
}

/** The files by their place in small letters, since Windows makes no difference. */
function filesIn(entries: readonly Entry[], places: readonly Place[], { since }: Version): Map<string, InnoFile> {
  const [files, fits] = [new Map<string, InnoFile>(), new Map<string, number>()];
  const at = since('6.5.0') ? 53 : 20;
  for (const { texts, rest } of entries) {
    const index = rest.getInt32(at, true);
    // The uninstaller, and files that aren't in here.
    if (index < 0) continue;
    const [place, path] = [places[index], pathOf(texts[1]!)];
    if (!place) throw damaged();
    if (!path) continue;
    const conditions = texts.slice(4, 8).join(' ').trim();
    const [key, fit] = [path.toLowerCase(), fitOf(conditions, rest.getUint32(at - 6, true))];
    const other = fits.get(key) ?? -1;
    // What's always installed is written over what was there before it.
    if (fit < other || (fit === other && conditions)) continue;
    // Some files are meant to be changed inside of the finished installer, such as one with a licence key.
    const isLoose = (rest.getUint8(at + (since('7.0.0') ? 21 : 20)) & 0x80) !== 0;
    files.set(key, { path, ...place, sum: isLoose ? null : place.sum });
    fits.set(key, fit);
  }
  return files;
}

/** The programs of the app that get started: first the one that most shortcuts lead to. */
function startsIn({ icons, runs }: Entries, files: ReadonlyMap<string, InnoFile>): string[] {
  const starts = new Map<string, number>();
  const add = (place: string, counts: boolean) => {
    const path = /^\{app\}.*\.exe$/iu.test(place) ? files.get(pathOf(place)!.toLowerCase())?.path : undefined;
    if (path) starts.set(path, (starts.get(path) ?? 0) + (counts ? 1 : 0));
  };
  for (const { texts } of icons) add(texts[1]!, true);
  // What's offered at the end, or started and left alone, is the app too. What the installer waits for only sets something up.
  for (const { texts, rest } of runs) add(texts[0]!, rest.getUint8(24) === 1 || (rest.getUint8(rest.byteLength - 2) & 4) !== 0);
  return [...starts].sort((a, b) => b[1] - a[1]).map(([path]) => path);
}

const ROOTS: Readonly<Record<number, string>> = { 0x80000000: 'HKCR', 0x80000001: 'HKCU', 0x80000002: 'HKLM', 0x80000003: 'HKU', 0x80000005: 'HKCC' };
/** What it does besides copying files, on a Windows of today. Constants such as {app} stay as they are, and "{{" is a brace. */
function actsIn({ icons, values, runs, laterRuns, fixed }: Entries): InstallerAct[] {
  const plain = (text: string) => text.replaceAll('{{', '{');
  // Two of the texts name the parts of the app that it belongs to, and the boxes that have to be ticked for it.
  const choice = (parts = '', boxes = '') => (boxes || (parts && !parts.toLowerCase().split(/[\s(),]+/u).some((part) => fixed.has(part))) ? { isChoice: true as const } : {});
  const isNow = ({ rest }: Entry, at = 14) => !isPast(rest.getUint32(at, true));
  const marksOf = ({ rest }: Entry) => rest.getUint8(rest.byteLength - 2);
  const run = (r: Entry, when: 'installing' | 'removing'): InstallerAct => ({ act: 'runs', command: `"${plain(r.texts[0]!)}" ${plain(r.texts[1]!)}`.trim(), when, ...choice(r.texts[7], r.texts[8] || ((marksOf(r) & 4) !== 0 ? 'offered at the end' : '')) });
  return [
    // One without a type isn't written. It's there to be deleted, now or together with the app.
    ...values.filter((v) => isNow(v) && v.rest.getUint8(26) !== 0).map(({ texts: [key = '', name = '', value = '', parts, boxes], rest }): InstallerAct => ({ act: 'registry', key: `${ROOTS[rest.getUint32(20, true)] ?? 'HKA'}\\${plain(key)}`, name: plain(name), value: plain(value), ...choice(parts, boxes) })),
    // Some are only for when it installs without a window, such as an update.
    ...runs.filter((r) => isNow(r) && (marksOf(r) & 0x20) === 0).map((r) => run(r, 'installing')), ...laterRuns.filter((r) => isNow(r)).map((r) => run(r, 'removing')),
    ...icons.filter((i) => isNow(i, i.rest.byteLength - 18)).map(({ texts }): InstallerAct => ({ act: 'shortcut', at: plain(texts[0]!), to: plain(texts[1]!), ...choice(texts[6], texts[7]) })),
  ];
}

function listIn(first: Block, second: Block, version: Version, chunks: number): { entries: Entries; files: Map<string, InnoFile> } {
  // Every checksum was right. So what can't be followed isn't damaged, but something else than it says it is.
  try {
    const entries = entriesIn(new Reader(first, version), version);
    return { entries, files: filesIn(entries.files, placesIn(new Reader(second, version), entries, chunks, version), version) };
  } catch { throw new Unreadable('unknown'); }
}

/** Before packing, the places that calls and jumps lead to were counted from the start of the file, so that the same place looks the same everywhere. This puts them back. It was done to 64 KB at a time, and not to what lies across two of those. */
function unmixCalls(b: Uint8Array): Uint8Array {
  for (let from = 0; from < b.length; from += 0x10000) {
    const last = Math.min(b.length, from + 0x10000) - 5;
    for (let at = from; at <= last;) {
      if ((b[at]! & 0xfe) !== 0xe8) { at++; continue; }
      const high = b[at + 4]!;
      if (high === 0 || high === 0xff) {
        const to = (b[at + 1]! | (b[at + 2]! << 8) | (b[at + 3]! << 16)) - (at + 5);
        b[at + 1] = to; b[at + 2] = to >> 8; b[at + 3] = to >> 16;
        if (to & 0x800000) b[at + 4] = high ^ 0xff;
      }
      at += 5;
    }
  }
  return b;
}

/** One of the pieces that LZMA2 is made of: up to 2 MB in LZMA, or 64 KB as they are. Gives where the next one is. `unpackLzma2` can't be left off between them. */
function pieceOf(input: Uint8Array, at: number, to: Lzma): number {
  const control = input[at] ?? 0;
  if (control === 0 || (control > 2 && control < 0x80)) throw damaged();
  const count = ((input[at + 1]! << 8) | input[at + 2]!) + 1;
  const room = to.out.length - to.at;
  if (control < 0x80) {
    if (control === 1) to.forget();
    if (at + 3 + count > input.length) throw damaged();
    to.copy(input.subarray(at + 3, at + 3 + Math.min(count, room)));
    return at + 3 + count;
  }
  const renew = (control >> 5) & 3;
  if (renew === 3) to.forget();
  if (renew >= 2) to.setUp(input[at + 5] ?? 255); else if (renew === 1) to.reset();
  const start = at + (renew >= 2 ? 6 : 5);
  const next = start + ((input[at + 3]! << 8) | input[at + 4]!) + 1;
  const end = to.at + Math.min(((control & 0x1f) << 16) + count, room);
  to.begin(input, start);
  to.run(end);
  if (to.at < end || to.read > next) throw damaged();
  return next;
}

/** What each chunk begins with: "zlb" and a byte. */
const MARK = 0x1a626c7a;
/** How much is unpacked before somebody is told how far it is. */
const PIECE = 8 * 1024 * 1024;
/** Unpacks a chunk up to where somebody needs it. Whoever needs more goes on from there: in many installers all files are in one. */
type Unpack = (end: number, onShare?: OnShare) => Uint8Array;
async function openChunk(source: Source, { at, packed, way, size }: Chunk, onShare?: OnShare): Promise<Unpack> {
  const tightest = TIGHTEST[way];
  if (!tightest) throw new Unreadable('unknown');
  if (size > packed * tightest) throw damaged();
  const all = await exactly(source, at - 4, 4 + packed);
  if (viewOf(all).getUint32(0, true) !== MARK) throw damaged();
  const [input, room] = [all.subarray(4), Math.min(size, mostIn(packed))];
  if (way === ZLIB || way === BZIP2) {
    const out = way === ZLIB ? await inflated(input, room, 'deflate', onShare) : unpackBzip2(input, room);
    return () => out;
  }
  const to = new Lzma(blank(room));
  if (way === LZMA) { to.setUp(input[0] ?? 255); to.begin(input, 5); }
  let next = 1;
  return (end, onShare) => {
    for (const start = to.at; to.at < end;) {
      if (way === LZMA2) next = pieceOf(input, next, to); else to.run(Math.min(end, to.at + PIECE));
      if (to.isOver && to.at < end) throw damaged();
      onShare?.(Math.min(1, (to.at - start) / (end - start)));
    }
    return to.out;
  };
}

/** Whether they're the right bytes. A page that didn't come over a safe connection can't tell. */
async function hasSum(bytes: Uint8Array, sum: Uint8Array): Promise<boolean> {
  const { subtle } = crypto as { subtle?: typeof crypto.subtle };
  if (!subtle) return true;
  const got = new Uint8Array(await subtle.digest(sum.length === 20 ? 'SHA-1' : 'SHA-256', bytes as Uint8Array<ArrayBuffer>));
  return got.every((b, i) => b === sum[i]);
}

async function open(source: Source): Promise<Archive | null> {
  const table = await tableIn(source);
  if (!table) return null;
  const { version, next } = await versionAt(source, table.list);
  const first = await blockAt(source, next);
  const { entries, files } = listIn(first, await blockAt(source, first.end), version, table.chunks);

  let last: { chunk: Chunk; unpack: Unpack } | null = null;
  const bytesOf = async ({ chunk, from, size }: InnoFile, onShare?: OnShare): Promise<Uint8Array> => {
    if (size === 0) return new Uint8Array(0);
    const isPlain = chunk.way === PLAIN;
    if (isPlain ? size > MOST.unpacked : from + size > mostIn(chunk.packed)) throw new Unreadable('too-big');
    if (isPlain) return exactly(source, chunk.at + from, size);
    if (last?.chunk !== chunk) { last = null; last = { chunk, unpack: await openChunk(source, chunk, onShare) }; }
    const { unpack } = last;
    if (chunk.files === 1) last = null;
    return unpack(from + size, onShare).subarray(from, from + size);
  };
  const read = async (file: InnoFile, onShare?: OnShare): Promise<Uint8Array> => {
    if (file.chunk.isLocked) throw new Unreadable('locked');
    const packed = await bytesOf(file, onShare);
    // The chunk may still be needed the way it is, so a copy is changed.
    const bytes = file.isMixed ? unmixCalls(packed.slice()) : packed;
    if (file.sum && !await hasSum(bytes, file.sum)) throw damaged();
    return bytes;
  };

  // What has a constant in it is only known while it installs.
  const said = (text = '') => (text && !text.includes('{') ? text : undefined);
  const [name, title = '', , , maker, , , , , number] = entries.header;
  return {
    files: [...files.values()], isSolid: [...files.values()].some(({ chunk }) => chunk.files > 1), starts: startsIn(entries, files), installing: { rights: entries.rights, acts: actsIn(entries) },
    about: { name: said(name), version: said(number) ?? /\d+(?:\.\w+)+/u.exec(title.slice(0, 200))?.[0], maker: said(maker) },
    read: (file, onShare) => orDamaged(read(file as InnoFile, onShare)),
    async place(file) { const { chunk, from, size, isMixed } = file as InnoFile; return chunk.way !== PLAIN || chunk.isLocked || isMixed ? null : { source, at: chunk.at + from, bytes: size }; },
  };
}

/** Bytes that somebody made up can lead anywhere. That's their fault, unlike when they can't be read in the first place. */
async function orDamaged<T>(work: Promise<T>): Promise<T> { try { return await work; } catch (e) { throw e instanceof RangeError || e instanceof TypeError ? damaged() : e; } }

/** Null when it isn't one. Its list is read in no time, so there's no word of how far that is. */
export async function openInno(source: Source, _onShare?: OnShare): Promise<Archive | null> { return orDamaged(open(source)); }
