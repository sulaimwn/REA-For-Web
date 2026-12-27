// Squashfs images. An AppImage for Linux is one behind a small program, and a snap is nothing but one. What lists the files
// is all at the end, and files are packed in blocks, so any of them comes out without a look at the others. Written after
// the format's public description.
import { damaged, exactly, MOST, mostIn, safePath, Unreadable, viewOf, within, type Archive, type Kept, type Source } from './archive.js';
import { inflateSync } from './inflate.js';
import { unpackLz4, unpackLzo } from './lz.js';
import { unpackLzma } from './lzma.js';
import { unpackXz } from './xz.js';
import { unpackZstd } from './zstd.js';

/** Gives all that's in there, but never more than `most`. */
type Unpack = (packed: Uint8Array, most: number) => Uint8Array;

/** In front of the LZMA there are five bytes of settings, and eight that say how much comes out. */
function fromLzma(packed: Uint8Array, most: number): Uint8Array {
  const size = packed.length < 13 ? Infinity : Number(viewOf(packed).getBigUint64(5, true));
  if (size > most) throw damaged();
  return unpackLzma(packed.subarray(13), packed, size);
}
/** An .xz file with a single block. The list at its end is looked at first, since room is made for as much as that says. */
function fromXz(packed: Uint8Array, most: number): Uint8Array {
  const v = viewOf(packed);
  const end = packed.length - 12;
  const list = end < 20 ? 0 : end - (v.getUint32(end + 4, true) + 1) * 4;
  if (list < 16) throw damaged();
  // How many blocks there are, how long this one is, and how much is in it, with seven bits to a byte.
  const numbers: [number, number, number] = [0, 0, 0];
  for (let i = 0, unit = 1, at = list + 1; i < 3 && at < end; at++) { numbers[i]! += (packed[at]! & 127) * unit; unit *= 128; if (packed[at]! < 128) { i++; unit = 1; } }
  if (numbers[0] !== 1 || numbers[2] > most) throw damaged();
  return unpackXz(packed);
}
/** How much there is only shows when it's unpacked. It tells how far it is every 8 MB, and that's more than any block has. */
const fromZstd: Unpack = (packed) => unpackZstd(packed, null, () => { throw damaged(); });
/** The ways to pack that there are, by the number that an image has for each. */
const UNPACK: readonly (Unpack | undefined)[] = [undefined, (packed, most) => inflateSync(packed, most, true), fromLzma, unpackLzo, fromXz, unpackLz4, fromZstd];

/** Where something is in a table: in which piece, and where in that. */
type Place = readonly [piece: number, at: number];
interface Piece { readonly bytes: Uint8Array; /** Where the one after it starts. */ readonly next: number }
/** The most that a piece holds. */
const PIECE = 8192;

/** All that's at the end of an image: tables, cut into pieces that are packed one by one. */
class Tables {
  private readonly pieces = new Map<number, Piece>();
  /** How many of the bytes were in a piece so far. */
  private used = 0;
  constructor(readonly packed: Uint8Array, private readonly unpack: Unpack) {}

  /** The piece that starts there. */
  piece(at: number): Piece {
    const known = this.pieces.get(at);
    if (known) return known;
    if (at < 0 || at + 2 > this.packed.length) throw damaged();
    if (this.pieces.size * PIECE > MOST.list) throw new Unreadable('too-big');
    const size = this.packed[at]! | (this.packed[at + 1]! << 8);
    const next = at + 2 + (size & 0x7fff);
    this.used += next - at;
    // They lie one after the other. If they lay in each other, a small image could have thousands that take long to unpack.
    if (next > this.packed.length || this.used > this.packed.length) throw damaged();
    const inside = this.packed.subarray(at + 2, next);
    // What's unpacked is copied, since it can be a small part of a lot of room.
    const bytes = size & 0x8000 ? inside : this.unpack(inside, PIECE).slice();
    if (bytes.length === 0 || bytes.length > PIECE) throw damaged();
    const piece = { bytes, next };
    this.pieces.set(at, piece);
    return piece;
  }
}
/** Reads a table from some place on. What's read can begin in one piece and end in another. */
class Reader {
  constructor(private readonly tables: Tables, public place: Place) {}
  view(n: number): DataView { return viewOf(this.bytes(n)); }
  bytes(n: number): Uint8Array {
    let [start, at] = this.place;
    let piece = this.tables.piece(start);
    if (at > piece.bytes.length || n > MOST.list) throw damaged();
    const first = piece.bytes.subarray(at, at + n);
    if (first.length === n) { this.place = [start, at + n]; return first; }
    const all = new Uint8Array(n);
    all.set(first);
    for (let have = first.length; have < n; have += at) {
      start = piece.next;
      piece = this.tables.piece(start);
      const some = piece.bytes.subarray(0, n - have);
      all.set(some, have);
      at = some.length;
    }
    this.place = [start, at];
    return all;
  }
}

interface Inside extends Kept {
  readonly size: number;
  /** Where its blocks begin, and where the list of their sizes is. */
  readonly at: number;
  readonly sizes: Place;
  /** Its end can be packed together with those of other files: in which block, and where in that. */
  readonly tail: Place | null;
  /** Somebody may run it. */
  readonly isProgram: boolean;
}
const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));

/** What's in an image. Links aren't listed, but whoever looks for the app's program has to follow them. */
class Contents {
  readonly files = new Map<string, Inside>();
  readonly links = new Map<string, string>();
  private steps = 0;

  /** The file at a place, also when links lead there. */
  find(path: string): Inside | undefined {
    let [here, turns] = ['', 0];
    const left = path.split('/').reverse();
    while (left.length) {
      // Links can lead to each other, or on for very long.
      if (turns > 40 || here.length > 4096 || ++this.steps > 100_000) return undefined;
      const step = left.pop()!;
      if (step === '' || step === '.') continue;
      const folder = here;
      here = step === '..' ? folderOf(here) : here ? `${here}/${step}` : step;
      const to = this.links.get(here);
      if (to === undefined) continue;
      turns++;
      here = to.startsWith('/') ? '' : folder;
      left.push(...to.split('/').reverse());
    }
    return this.files.get(here);
  }
}

/** Finds all files and links, folder by folder. `root`: where the first folder is described. `folders`: where the table starts that has the names in each. */
function contentsOf(tables: Tables, root: Place, folders: number): Contents {
  const contents = new Contents();
  const found: { path: string; names: Place; bytes: number }[] = [];
  const seen = new Set<number>();
  const letters = new TextDecoder();
  let [count, written] = [0, 0];
  /** Many names can be the same bytes in the image, but each takes room here. */
  const text = (bytes: Uint8Array, more = 0): string => { written += bytes.length + more; if (written > MOST.list) throw new Unreadable('too-big'); return letters.decode(bytes); };

  const add = (path: string, place: Place): void => {
    const reader = new Reader(tables, place);
    const head = reader.view(16);
    // 1 is a folder, 2 a file and 3 a link. 7 more than that means the same with more said about it. All others are devices and the like.
    const isLong = head.getUint16(0, true) > 7;
    const kind = head.getUint16(0, true) - (isLong ? 7 : 0);
    if (kind === 1) {
      // Folders that lead in a circle would go on forever.
      const key = place[0] * PIECE + place[1];
      if (seen.has(key)) throw damaged();
      seen.add(key);
      const v = reader.view(isLong ? 24 : 16);
      found.push(isLong ? { path, names: [v.getUint32(8, true), v.getUint16(18, true)], bytes: v.getUint32(4, true) - 3 } : { path, names: [v.getUint32(0, true), v.getUint16(10, true)], bytes: v.getUint16(8, true) - 3 });
    } else if (kind === 2 && !contents.files.has(path)) {
      const v = reader.view(isLong ? 40 : 16);
      const [at, size] = isLong ? [Number(v.getBigUint64(0, true)), Number(v.getBigUint64(8, true))] : [v.getUint32(0, true), v.getUint32(12, true)];
      const tail: Place = [v.getUint32(isLong ? 28 : 4, true), v.getUint32(isLong ? 32 : 8, true)];
      contents.files.set(path, { path, size, changed: head.getUint32(8, true) * 1000, at, sizes: reader.place, tail: tail[0] === 0xffffffff ? null : tail, isProgram: (head.getUint16(2, true) & 0o111) !== 0 });
    } else if (kind === 3) contents.links.set(path, text(reader.bytes(Math.min(4096, reader.view(8).getUint32(4, true)))));
  };

  add('', root);
  if (!found.length) throw damaged();
  // More folders are found while this goes through them.
  for (const { path, names, bytes } of found) {
    const reader = new Reader(tables, [folders + names[0], names[1]]);
    for (let left = bytes; left > 0;) {
      // Up to 256 names, and in which piece all of these are described.
      const head = reader.view(12);
      left -= 12;
      if (head.getUint32(0, true) > 255) throw damaged();
      for (let i = head.getUint32(0, true); i >= 0; i--) {
        const entry = reader.view(8);
        const length = entry.getUint16(6, true) + 1;
        const inner = safePath(`${path}/${text(reader.bytes(length), path.length)}`);
        left -= 8 + length;
        if (++count > MOST.files) throw new Unreadable('too-big');
        if (inner && inner !== path) add(inner, [head.getUint32(4, true), entry.getUint16(0, true)]);
      }
    }
  }
  return contents;
}

/** What the head of an image says about its blocks. */
interface Layout {
  unpack: Unpack;
  /** How much of a file is in each block, but for the last one. */
  block: number;
  /** Where the tables start. */
  start: number;
  /** Where it says which blocks have the ends of files, and how many of those there are. */
  tails: number;
  tailCount: number;
}
/** A block that isn't packed, since that made it no smaller, has this in its size. */
const PLAIN = 1 << 24;
const bytesIn = (size: number): number => size & (PLAIN - 1);
const allBytesIn = (sizes: readonly number[]): number => sizes.reduce((n, size) => n + bytesIn(size), 0);
/** How much of a big file is read at once. */
const AT_ONCE = 4 * 1024 * 1024;

/** Gets files out of the blocks that they're packed in. */
class Blocks {
  /** The last few blocks with the ends of files. Those that lie next to each other have theirs together. */
  private readonly kept = new Map<number, Promise<Uint8Array>>();
  constructor(private readonly source: Source, private readonly tables: Tables, private readonly layout: Layout) {}

  async read(f: Inside, onShare?: (share: number) => void): Promise<Uint8Array> {
    // A block with nothing but zeros takes no room, so there's no end to how big a file can say it is.
    if (f.size > mostIn(this.source.size)) throw new Unreadable('too-big');
    const { block } = this.layout;
    const sizes = this.sizesOf(f);
    if (f.at + allBytesIn(sizes) > this.source.size) throw damaged();
    const out = roomFor(f.size);
    for (let i = 0, at = f.at; i < sizes.length;) {
      const first = i;
      let bytes = 0;
      while (i < sizes.length && bytes < AT_ONCE) bytes += bytesIn(sizes[i++]!);
      const packed = await exactly(this.source, at, bytes);
      at += bytes;
      for (let k = first, from = 0; k < i; k++) {
        const to = from + bytesIn(sizes[k]!);
        // One that takes no bytes has nothing but zeros.
        if (to === from) continue;
        const got = this.unpacked(packed.subarray(from, to), sizes[k]!);
        if (got.length !== Math.min(block, f.size - k * block)) throw damaged();
        out.set(got, k * block);
        from = to;
      }
      onShare?.(i / sizes.length);
    }
    const start = sizes.length * block;
    if (f.tail && start < f.size) {
      const tail = (await this.tail(f.tail[0])).subarray(f.tail[1], f.tail[1] + f.size - start);
      if (tail.length !== f.size - start) throw damaged();
      out.set(tail, start);
    }
    return out;
  }

  /** Where it lies, if nothing of it is packed and all of it is together. */
  place(f: Inside): { source: Source; at: number; bytes: number } | null {
    if (f.size > this.source.size) return null;
    const sizes = this.sizesOf(f);
    let [at, isPlain] = [f.at, sizes.every((size) => size & PLAIN) && allBytesIn(sizes) === f.size];
    if (f.tail) {
      const [start, size] = this.tailAt(f.tail[0]);
      at = start + f.tail[1];
      isPlain = !sizes.length && (size & PLAIN) !== 0 && f.tail[1] + f.size <= bytesIn(size);
    }
    return isPlain && at + f.size <= this.source.size ? { source: this.source, at, bytes: f.size } : null;
  }

  /** How many bytes each of its blocks takes in the image. */
  private sizesOf(f: Inside): number[] {
    const all = f.size / this.layout.block;
    const count = f.tail ? Math.floor(all) : Math.ceil(all);
    const list = new Reader(this.tables, f.sizes).view(count * 4);
    return Array.from({ length: count }, (_, i) => list.getUint32(i * 4, true));
  }
  private unpacked(packed: Uint8Array, size: number): Uint8Array {
    const { unpack, block } = this.layout;
    if (packed.length > block) throw damaged();
    return size & PLAIN ? packed : unpack(packed, block);
  }
  /** Where a block with the ends of files is, and how many bytes it takes. */
  private tailAt(i: number): [at: number, size: number] {
    const { packed } = this.tables;
    const { start, tails, tailCount } = this.layout;
    // They're listed 512 to a piece, and where these pieces are is a list as well.
    const place = tails - start + Math.floor(i / 512) * 8;
    if (i >= tailCount || place < 0 || place + 8 > packed.length) throw damaged();
    const entry = new Reader(this.tables, [Number(viewOf(packed).getBigUint64(place, true)) - start, (i % 512) * 16]).view(16);
    return [Number(entry.getBigUint64(0, true)), entry.getUint32(8, true)];
  }
  private tail(i: number): Promise<Uint8Array> {
    const [at, size] = this.tailAt(i);
    const tail = this.kept.get(i) ?? exactly(this.source, at, bytesIn(size)).then((packed) => this.unpacked(packed, size));
    this.kept.delete(i);
    this.kept.set(i, tail);
    if (this.kept.size > 8) this.kept.delete(this.kept.keys().next().value!);
    return tail;
  }
}

function roomFor(size: number): Uint8Array { try { return new Uint8Array(size); } catch { throw new Unreadable('too-big'); } }
/** Whatever else goes wrong with bytes that somebody made up, they're damaged. */
async function guarded<T>(work: () => T | Promise<T>): Promise<T> { try { return await work(); } catch (e) { throw e instanceof RangeError || e instanceof TypeError ? damaged() : e; } }

/** Null when it isn't one. */
export async function openSquashfs(source: Source): Promise<Archive | null> {
  const head = await source.read(0, 96);
  const mark = head.length < 4 ? 0 : viewOf(head).getUint32(0);
  // The other way around, it's an old one from a computer that wrote its numbers that way.
  if (mark === 0x73717368) throw new Unreadable('unknown');
  if (mark !== 0x68737173) return null;
  return guarded(async () => {
    const v = viewOf(head);
    const long = (at: number) => Number(v.getBigUint64(at, true));
    const unpack = UNPACK[v.getUint16(20, true)];
    if (v.getUint16(28, true) !== 4 || !unpack) throw new Unreadable('unknown');
    const [block, end, start] = [v.getUint32(12, true), long(40), long(64)];
    if (block < 4096 || block > 1024 * 1024 || start > end) throw damaged();
    if (end - start > MOST.list) throw new Unreadable('too-big');
    const tables = new Tables(await exactly(source, start, end - start), unpack);
    const contents = contentsOf(tables, [Math.floor(long(32) / 0x10000), v.getUint16(32, true)], long(72) - start);
    const blocks = new Blocks(source, tables, { unpack, block, start, tails: long(80), tailCount: v.getUint32(16, true) });
    const read: Archive['read'] = (file, onShare) => guarded(() => blocks.read(file as Inside, onShare));
    return { files: [...contents.files.values()], isSolid: false, read, place: (file) => guarded(() => blocks.place(file as Inside)), ...await saidIn(contents, read) };
  });
}

/** What comes after a name and "=" or ":" at the start of a line. */
const said = (text: string, name: string): string | undefined => new RegExp(`^${name}[ \\t]*[=:][ \\t]*(.{1,1000})`, 'mu').exec(text)?.[1]?.trim().replace(/^(["'])([^"']*)\1$/u, '$2') || undefined;
/** The words of a command, the way a shell takes it apart: what's in quotes stays together. */
const wordsIn = (command: string): string[] => (command.match(/(?:"[^"\n]*"|'[^'\n]*'|\$\([^()\n]*\)|[^\s"'=;|&()<>])+/gu) ?? []).map((word) => word.replace(/["']/gu, ''));
/** The rest of a place whose first step only shows when it's run, such as `$APPDIR/…`, `$(dirname "$0")/…` or `./…`. */
function restOf(word: string): string | undefined {
  const at = word.indexOf('/');
  const first = word.slice(0, Math.max(0, at));
  return (first === '.' || /[$)]/u.test(first)) && word.slice(at + 1) || undefined;
}

/** One of the things that can be started in a snap. `name`: how it's called from outside. */
interface App { name: string; command: string; /** It runs in the background. */ isService: boolean }
/** They're listed in meta/snap.yaml, each with some lines of its own that are further in. */
function appsIn(yaml: string): App[] {
  const snap = said(yaml, 'name');
  const list = /^apps:[ \t]*\n((?:(?:[ \t].*)?\n)*)/mu.exec(`${yaml}\n`)?.[1] ?? '';
  const indent = /^([ \t]{1,99})[^\s#]/mu.exec(list)?.[1] ?? '';
  return list.split(new RegExp(`^${indent}(?=\\S)`, 'mu')).flatMap((lines) => {
    const name = /^[\w.+-]+/u.exec(lines)?.[0];
    const own = lines.replace(/^[ \t]+/gmu, '');
    const command = said(own, 'command');
    return name && command ? [{ name: name === snap ? name : `${snap}.${name}`, command, isService: said(own, 'daemon') !== undefined }] : [];
  });
}

/** The program that a command starts, and whether that's only a script. `textOf`: what's in a file that's small enough to be one. */
async function startedBy(command: string, contents: Contents, textOf: (file: Inside) => Promise<string>): Promise<[path: string, isScript: boolean] | null> {
  const filesIn = (words: string[], folders: string[]): Inside[] => words.flatMap((word) => folders.flatMap((folder) => contents.find(`${folder}/${word}`) ?? []));
  const words = wordsIn(command);
  const option = words.findIndex((word) => /^[-%]/u.test(word));
  const named = filesIn((option < 0 ? words : words.slice(0, option)).map((word) => restOf(word) ?? word), ['', 'bin', 'usr/bin']);
  // Of several, it's the last one. Those before that only get things ready.
  let program = named.filter((f) => f.isProgram).at(-1) ?? named[0];
  const scripts = new Set<Inside>();
  while (program && scripts.size < 5) {
    const text = await textOf(program);
    if (!text.startsWith('#!')) break;
    scripts.add(program);
    // It starts another one, which it finds by `$APPDIR/…` or `$SNAP/…`, or from where it lies itself.
    const folder = folderOf(program.path);
    const inner = wordsIn(text).flatMap((word) => restOf(word) ?? []);
    const next = filesIn(inner, ['', folder, `${folder}/..`]).filter((f) => f.isProgram && !scripts.has(f)).at(-1);
    if (!next) break;
    program = next;
  }
  return program ? [program.path, scripts.has(program)] : null;
}

/** What the app is called, and which programs start it. An AppImage has a .desktop file for menus at the top, and a snap has them in meta/gui. */
async function saidIn(contents: Contents, read: Archive['read']): Promise<Pick<Archive, 'starts' | 'about'>> {
  const textOf = async (file: Inside | undefined): Promise<string> => (file && file.size < 200_000 ? new TextDecoder().decode(await read(file).catch(() => new Uint8Array(0))) : '');
  const paths = [...contents.files.keys(), ...contents.links.keys()].filter((path) => /^(?:meta\/gui\/)?[^/]+\.desktop$/u.test(path)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  const menu: string[] = [];
  // Only the first part is about the app itself. Others are single things that it can do.
  for (const path of paths.slice(0, 20)) menu.push((await textOf(contents.find(path))).split(/^\[(?!Desktop Entry\])/mu)[0]!);
  const yaml = await textOf(contents.find('meta/snap.yaml'));

  const [snap, apps] = [said(yaml, 'name'), appsIn(yaml)];
  const commandsOf = (isIt: (app: App) => boolean): string[] => apps.filter(isIt).map((app) => app.command);
  /** In the menu entry of a snap, the command is one of its apps. */
  const appIn = (text: string): App | undefined => { const names = new Set(wordsIn(said(text, 'Exec') ?? '').map((word) => word.split('/').at(-1))); return apps.find(({ name }) => names.has(name)); };
  const inMenu = menu.flatMap((text) => appIn(text)?.command ?? said(text, 'Exec') ?? []);
  const own = commandsOf((app) => app.name === snap && !app.isService);
  // What's in menus, and the snap's own app before that. If it leads to nothing, any other command does, and in the end what every AppImage starts with.
  const inOrder = [[...own, ...inMenu], commandsOf((app) => !app.isService), commandsOf(() => true), ['AppRun']];
  const starts = new Map<string, boolean>();
  for (const commands of inOrder) {
    for (const command of commands.slice(0, 20)) { const found = await startedBy(command, contents, textOf); if (found) starts.set(...found); }
    if (starts.size) break;
  }
  const [first = ''] = menu;
  // A snap can have an entry for each of its parts. The one for its own app is about all of it.
  const main = snap === undefined || menu.length === 1 ? first : menu.find((text) => appIn(text)?.name === snap) ?? '';
  return {
    // A script that starts nothing in here may only wake up one of the others.
    starts: [...starts].sort(([, a], [, b]) => Number(a) - Number(b)).map(([path]) => path),
    about: { name: said(main, 'Name') ?? said(yaml, 'title') ?? snap, version: said(yaml, 'version') ?? said(first, 'X-AppImage-Version') },
  };
}

/** Where a program for Linux ends, by its own lists of segments and sections. Null when it isn't one. */
async function endOfProgram(source: Source): Promise<number | null> {
  const head = await source.read(0, 64);
  if (head.length < 64 || viewOf(head).getUint32(0) !== 0x7f454c46) return null;
  const [isLong, little] = [head[4] === 2, head[5] === 1];
  const number = (v: DataView, at: number): number => (isLong ? Number(v.getBigUint64(at, little)) : v.getUint32(at, little));
  // Of each list: where the head has its place and how many are on it, how long each of them is, and where that has its own place and size.
  const segments = isLong ? { list: 32, count: 56, each: 56, at: 8, size: 32 } : { list: 28, count: 44, each: 32, at: 4, size: 16 };
  const sections = isLong ? { list: 40, count: 60, each: 64, at: 24, size: 32 } : { list: 32, count: 48, each: 40, at: 16, size: 20 };
  let end = 0;
  for (const kind of [segments, sections]) {
    const [from, bytes] = [number(viewOf(head), kind.list), viewOf(head).getUint16(kind.count, little) * kind.each];
    end = Math.max(end, from + bytes);
    if (from >= source.size) continue;
    const all = await source.read(from, bytes);
    for (let p = 0; p + kind.each <= all.length; p += kind.each) {
      const v = viewOf(all.subarray(p, p + kind.each));
      // Sections of type 8 take no room in the file.
      if (kind === sections && v.getUint32(4, little) === 8) continue;
      end = Math.max(end, number(v, kind.at) + number(v, kind.size));
    }
  }
  return end;
}

/** Null when it isn't one, as with any other program for Linux. */
export async function openAppImage(source: Source): Promise<Archive | null> {
  const end = await endOfProgram(source);
  if (end === null) return null;
  const image = end < source.size ? await openSquashfs(within(source, end)) : null;
  if (image) return image;
  // It says that it's one, and of which kind. The first had an image as on a CD, with the program inside of that.
  const [a, b, kind] = await source.read(8, 3);
  if (a !== 0x41 || b !== 0x49 || (kind !== 1 && kind !== 2)) return null;
  throw kind === 2 && end >= source.size ? damaged() : new Unreadable('unknown');
}
