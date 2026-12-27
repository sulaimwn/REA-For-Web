// What a Mac's two file systems, HFS+ and APFS, have in common: files that lie in pieces, files that the Mac packed by
// itself, trees that jump all over the disk, and folders that become paths.
import { damaged, exactly, MOST, safePath, Unreadable, viewOf, within, type Archive, type Kept, type Source } from './archive.js';
import { inflateSync } from './inflate.js';
import { unpackLzfse, unpackLzvn } from './lzfse.js';

/**
 * Runs something on bytes that may be made up. Whatever it stumbles over, they're damaged. Only what a browser says about
 * the file itself is passed on: it can have been moved since somebody picked it.
 */
export async function careful<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (e) { throw e instanceof Unreadable || e instanceof DOMException ? e : damaged(); }
}

/** Of things that are sorted by where they begin, the last one that begins at a place or before it. */
export function indexAt(all: readonly { readonly from: number }[], place: number): number {
  let [low, high] = [0, all.length];
  while (high - low > 1) { const middle = (low + high) >> 1; if (all[middle]!.from <= place) low = middle; else high = middle; }
  return low;
}

/** A piece of a file: where it begins in the file and on the disk, and how long it is. One that isn't on the disk is empty. */
export interface Piece { readonly from: number; readonly at: number | null; readonly bytes: number }
/** A file that lies in pieces, as one. It ends where one of them is missing or off the disk. */
export function inPieces(disk: Source, pieces: Piece[], size: number): Source {
  const [first] = pieces;
  if (pieces.length === 1 && first!.from === 0 && first!.at !== null && first!.bytes >= size) return within(disk, first!.at, size);
  let isSorted = false;
  let there = 0;
  /** Most files are never read, and there may be a lot of pieces. */
  const sort = (): void => {
    pieces.sort((a, b) => a.from - b.from);
    for (const { from, at, bytes } of pieces) { if (from !== there || (at !== null && at + bytes > disk.size)) break; there += bytes; }
    isSorted = true;
  };
  return {
    size,
    async read(at, bytes) {
      if (!isSorted) sort();
      const end = Math.min(at + bytes, size, there);
      const out = new Uint8Array(Math.max(0, end - at));
      for (let i = indexAt(pieces, at); i < pieces.length && pieces[i]!.from < end; i++) {
        const piece = pieces[i]!;
        const [start, stop] = [Math.max(at, piece.from), Math.min(end, piece.from + piece.bytes)];
        if (piece.at !== null) out.set(await exactly(disk, piece.at + start - piece.from, stop - start), start - at);
      }
      return out;
    },
  };
}

/** The most that's read of a tree. The one of a disk with as many files as there may be isn't half as big. */
const MOST_OF_TREE = 8 * MOST.list;
/**
 * Goes through a tree, level by level, and through each level in the order in which it lies on the disk. So a chunk of the
 * disk is unpacked once for each level at most, wherever the tree jumps. `visit` gives the places of the nodes below.
 */
export async function eachNode(top: number, read: (place: number) => Promise<DataView>, visit: (node: DataView, place: number) => number[]): Promise<void> {
  const seen = new Set<number>();
  let bytes = 0;
  for (let level = [top]; level.length;) {
    const below: number[] = [];
    for (const place of level.sort((a, b) => a - b)) {
      if (seen.has(place)) throw damaged(); // It would never end.
      seen.add(place);
      const node = await read(place);
      bytes += node.byteLength;
      if (bytes > MOST_OF_TREE) throw new Unreadable('too-big');
      for (const n of visit(node, place)) below.push(n);
      // Each of them is a node too, and a small one can name thousands.
      if (below.length * node.byteLength > MOST_OF_TREE) throw new Unreadable('too-big');
    }
    level = below;
  }
}

/** What's known of a file besides its name. */
export interface Body extends Omit<Kept, 'path'> {
  readonly size: number;
  /** Its bytes. Of a file that the Mac packed by itself, that's its resource fork. */
  readonly data: Source;
  /** What the Mac noted about a file that it packed: how it did that, and all the bytes of a small one. */
  readonly note: Source | null;
}
/** The folders of a disk by their number. What's in one has a name, and is a file or the number of another folder. */
export class Folders {
  private readonly all = new Map<number, [name: string, what: Body | number][]>();
  private letters = 0;
  put(folder: number, name: string, what: Body | number): void {
    // On the disk, many records can be the same one. Here, each has a name of its own. Not even files with long names have 80 letters on average.
    this.letters += name.length;
    if (this.letters > 80 * MOST.files) throw new Unreadable('too-big');
    const inside = this.all.get(folder);
    if (inside) inside.push([name, what]); else this.all.set(folder, [[name, what]]);
  }
  in(folder: number): readonly (readonly [name: string, what: Body | number])[] { return this.all.get(folder) ?? []; }
}

/** The root folder has the same number on all of these disks. */
export const ROOT = 2;
/** What a disk has in its root for the Mac itself, or for the window that it opens in. */
const NOT_THE_APP = /^(?:\0|\.(?:background|fseventsd$|Trash|VolumeIcon\.icns$|Spotlight-V100$|TemporaryItems$|DocumentRevisions-V100$|HFS\+ Private|journal|metadata_|com\.apple\.)|Desktop D[BF]$)/u;
/** Longer than any path that a Mac opens. */
const LONGEST_PATH = 4_096;

/** On these disks a letter and its marks can be apart. Putting them together takes long when there are hundreds of marks, which only made up names have. */
const together = (name: string): string => (name.length > 64 && /(?:^|\P{M})\p{M}{31}/u.test(name) ? name : name.normalize('NFC'));

/** A disk by the name of its volume, with all files but those that are only there for the Mac itself. */
export function archiveOf(name: string, folders: Folders): Archive {
  const files = new Map<string, Kept & Body>();
  const seen = new Set<number>();
  let letters = 0;
  const walk = (folder: number, before: string): void => {
    if (seen.has(folder)) return; // It's in itself.
    seen.add(folder);
    for (const [title, what] of folders.in(folder)) {
      if (title === '.DS_Store' || title === 'Icon\r' || (folder === ROOT && NOT_THE_APP.test(title))) continue;
      const path = before + together(title);
      letters += path.length;
      if (path.length > LONGEST_PATH || letters > MOST.list) throw damaged();
      if (typeof what === 'number') { walk(what, `${path}/`); continue; }
      // Right at the start, a letter and a colon would be taken for a drive.
      const safe = safePath(`./${path}`);
      if (safe && !files.has(safe)) files.set(safe, { path: safe, ...what });
    }
  };
  walk(ROOT, '');
  if (files.size > MOST.files) throw new Unreadable('too-big');
  return {
    // What the Finder shows as a slash is a colon everywhere else.
    files: [...files.values()], isSolid: false, about: { name: name.normalize('NFC').replaceAll(':', '/') },
    async read(file, onShare) {
      const { size, data, note } = file as Kept & Body;
      if (size > MOST.unpacked) throw new Unreadable('too-big');
      return careful(() => (note ? unpackFile(size, note, data, onShare) : wholeOf(data, onShare)));
    },
    async place(file) { const { size, data, note } = file as Kept & Body; return note ? null : { source: data, at: 0, bytes: size }; },
  };
}

/** How much is read before somebody is told how far it is. */
const STEP = 8 * 1024 * 1024;
async function wholeOf(data: Source, onShare?: (share: number) => void): Promise<Uint8Array> {
  if (data.size <= STEP) return exactly(data, 0, data.size);
  // Only for what's there up to its end, room is made for all of it.
  await exactly(data, data.size - 1, 1);
  const out = new Uint8Array(data.size);
  for (let at = 0; at < out.length; at += STEP) {
    out.set(await exactly(data, at, Math.min(STEP, out.length - at)), at);
    onShare?.(Math.min(1, (at + STEP) / out.length));
  }
  return out;
}

/** The Mac packs its files in parts of this size, each by itself. */
const PART = 65_536;
/** Unpacks a file that the Mac packed. A small one is in the note, behind the first 16 bytes. Any other is in the resource fork. */
async function unpackFile(size: number, note: Source, fork: Source, onShare?: (share: number) => void): Promise<Uint8Array> {
  if (size === 0) return new Uint8Array(0);
  if (note.size > 2 * PART) throw damaged();
  const head = await exactly(note, 0, note.size);
  const kind = viewOf(head).getUint32(4, true);
  if (kind % 2 === 1) { if (size > PART) throw damaged(); return unpackPart(kind, head.subarray(16), size); }
  if (![4, 8, 12].includes(kind)) throw new Unreadable('unknown');
  // With zlib, there's a proper resource: its place comes first, then its length, how many parts it has, and where each of
  // them is and how long. The others only have where each part begins, and where the last one ends.
  const isZlib = kind === 4;
  const parts = Math.ceil(size / PART);
  const from = isZlib ? viewOf(await exactly(fork, 0, 4)).getUint32(0) + 4 : 0;
  const list = viewOf(await exactly(fork, from, 4 + parts * (isZlib ? 8 : 4)));
  const out = new Uint8Array(size);
  for (let i = 0; i < parts; i++) {
    const [at, start] = [i * PART, list.getUint32(isZlib ? 4 + i * 8 : i * 4, true)];
    const bytes = isZlib ? list.getUint32(8 + i * 8, true) : list.getUint32(4 + i * 4, true) - start;
    if (bytes > 2 * PART) throw damaged();
    out.set(unpackPart(kind, await exactly(fork, from + start, bytes), Math.min(PART, size - at)), at);
    if (i % 128 === 127) onShare?.(at / size);
  }
  return out;
}
/** One that didn't get any smaller is there as it is, behind a byte that nothing packed begins with. */
function unpackPart(kind: number, packed: Uint8Array, size: number): Uint8Array {
  const [first] = packed;
  if (first === undefined) throw damaged();
  const asItIs = packed.subarray(1);
  let out: Uint8Array;
  if (kind === 1) out = packed.subarray(0, size);
  else if (kind === 3 || kind === 4) out = (first & 15) === 15 ? asItIs : inflateSync(packed, size, true);
  else if (kind === 7 || kind === 8) out = first === 6 ? asItIs : unpackLzvn(packed, size);
  else if (kind === 11 || kind === 12) out = first === 0xff ? asItIs : unpackLzfse(packed, size);
  else throw new Unreadable('unknown');
  if (out.length !== size) throw damaged();
  return out;
}
