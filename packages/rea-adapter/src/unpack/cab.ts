// Windows' cabinets (.cab). Files lie one after another in folders, each folder is cut into blocks of 32 KB, and a block is
// packed so that it goes on from the ones before. Windows Installer packages have their files in cabinets.
import { damaged, exactly, MOST, mostIn, safePath, Unreadable, viewOf, type Archive, type Kept, type Source } from './archive.js';
import { inflateSync } from './inflate.js';
import { Lzx } from './lzx.js';

/** How much of a folder is read at once. */
const PIECE = 4 * 1024 * 1024;

/** Files that are packed together. */
interface Folder { at: number; blocks: number; kind: number; /** Up to the end of its last file. */ size: number; /** It begins in another cabinet. */ isRest: boolean }
interface CabFile extends Kept { readonly size: number; folder: Folder; /** Where in the folder. */ from: number; /** It goes on in another cabinet, or comes from one. */ isPart: boolean }
/** The folder that was unpacked last, and when it's the next one's turn. Cabinets of one package share this, so there's never more than one folder in memory. */
export interface Last { opened: Unpacking | null; turn: Promise<unknown> }
export const nothingYet = (): Last => ({ opened: null, turn: Promise.resolve() });

/** Null when it isn't one. `last`: shared with the other cabinets of a package. */
export async function openCab(source: Source, last = nothingYet()): Promise<Archive | null> {
  // The list of folders begins within this, however much is in front of it.
  const front = await source.read(0, 70_000);
  const v = viewOf(front);
  if (front.length < 4 || v.getUint32(0, true) !== 0x4643534d) return null;
  if (front.length < 44) throw damaged();
  const [list, folderCount, fileCount, flags] = [v.getUint32(16, true), v.getUint16(26, true), v.getUint16(28, true), v.getUint16(30, true)];
  let at = 36;
  // Room for others, such as for a signature: here, with each folder, and with each block.
  let [spareFolder, spareBlock] = [0, 0];
  if (flags & 4) { at += 4 + v.getUint16(36, true); [spareFolder, spareBlock] = [v.getUint8(38), v.getUint8(39)]; }
  // Of many that belong together, each says which one comes before it and which one after it, with two texts for each.
  for (let texts = (flags & 1) * 2 + (flags & 2); texts > 0; texts--) { at = front.indexOf(0, at) + 1; if (at === 0) throw damaged(); }
  const step = 8 + spareFolder;
  const f = viewOf(await exactly(source, at, folderCount * step));
  const folders = Array.from({ length: folderCount }, (_, i): Folder => ({ at: f.getUint32(i * step, true), blocks: f.getUint16(i * step + 4, true), kind: f.getUint16(i * step + 6, true), size: 0, isRest: false }));
  const files = filesIn(await source.read(list, fileCount * (16 + 256)), fileCount, folders);
  return {
    files, isSolid: new Set(files.map((x) => x.folder)).size < files.length,
    async read(file, onShare) {
      const { folder, from, size, isPart } = file as CabFile;
      if (isPart || folder.isRest) throw new Unreadable('unknown');
      // A block of 32 KB takes 40 bytes at the very least.
      if (from + size > source.size * 1_000) throw damaged();
      if (from + size > mostIn(source.size)) throw new Unreadable('too-big');
      if (size === 0) return new Uint8Array(0);
      const mine = last.turn.then(async () => {
        if (last.opened?.folder !== folder) last.opened = new Unpacking(source, folder, 8 + spareBlock);
        await last.opened.upTo(from + size, onShare);
        return last.opened.bytes.subarray(from, from + size);
      });
      // Each goes on where the one before stopped, so they wait for each other.
      last.turn = mine.catch(() => { last.opened = null; });
      return mine;
    },
  };
}

const [UTF_8, ANSI] = [new TextDecoder('utf-8', { fatal: true }), new TextDecoder('windows-1252')];
/** A name is in UTF-8, or in the letters of the computer that it was packed on. Often nothing says which. */
export const nameOf = (bytes: Uint8Array): string => { try { return UTF_8.decode(bytes); } catch { return ANSI.decode(bytes); } };

function filesIn(list: Uint8Array, count: number, folders: Folder[]): CabFile[] {
  const v = viewOf(list);
  const files = new Map<string, CabFile>();
  for (let at = 0; count > 0; count--) {
    const end = list.indexOf(0, at + 16);
    if (end < 0) throw damaged();
    const [size, from, number, day, time] = [v.getUint32(at, true), v.getUint32(at + 4, true), v.getUint16(at + 8, true), v.getUint16(at + 10, true), v.getUint16(at + 12, true)];
    const path = safePath(nameOf(list.subarray(at + 16, end)));
    at = end + 1;
    // The last three numbers aren't folders: it goes on in the next cabinet (0xfffe), comes from the one before, or both.
    const isPart = number >= 0xfffd;
    const folder = folders[!isPart ? number : number === 0xfffe ? folders.length - 1 : 0];
    if (!folder || (!isPart && from + size > folder.blocks * 0xffff)) throw damaged();
    if (!isPart) folder.size = Math.max(folder.size, from + size); else if (number !== 0xfffe) folder.isRest = true;
    // Of two with the same name, Windows leaves the first.
    if (path && !files.has(path)) files.set(path, { path, size, folder, from, isPart, changed: day === 0 ? 0 : Date.UTC(1980 + (day >> 9), ((day >> 5) & 15) - 1, day & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2) });
  }
  return [...files.values()];
}

/** A folder, unpacked as far as somebody needed it. */
class Unpacking {
  bytes: Uint8Array = new Uint8Array(0);
  private done = 0;
  /** What was read of its blocks, where that is in the cabinet, and where in it the next block begins. */
  private piece: Uint8Array = new Uint8Array(0);
  private at: number;
  private next = 0;
  private left: number;
  private readonly unpack: (block: Uint8Array, size: number) => Uint8Array;
  /** `head`: what comes before each block. */
  constructor(private readonly source: Source, readonly folder: Folder, private readonly head: number) {
    this.at = folder.at;
    this.left = folder.blocks;
    this.unpack = unpackerOf(folder.kind);
  }

  async upTo(end: number, onShare?: (share: number) => void): Promise<void> {
    const start = this.done;
    while (this.done < end) {
      if (this.left === 0) throw damaged();
      const { piece, next } = this;
      const v = viewOf(piece);
      const from = next + this.head;
      const to = from <= piece.length ? from + v.getUint16(next + 4, true) : Infinity;
      if (to > piece.length) {
        this.at += next;
        this.next = 0;
        // No block takes more than that.
        this.piece = await this.source.read(this.at, Math.min(PIECE, this.left * 66_000));
        if (this.piece.length <= piece.length - next) throw damaged();
        onShare?.((this.done - start) / (end - start));
        continue;
      }
      const [sum, size] = [v.getUint32(next, true), v.getUint16(next + 6, true)];
      const block = piece.subarray(from, to);
      // Not every tool writes a checksum.
      if (sum !== 0 && (sumOf(piece.subarray(next + 4, from)) ^ sumOf(block)) >>> 0 !== sum) throw damaged();
      // The rest of this block is in another cabinet.
      if (size === 0) throw new Unreadable('unknown');
      this.add(this.unpack(block, size));
      this.next = to;
      this.left--;
    }
  }

  private add(bytes: Uint8Array): void {
    const all = Math.min(this.folder.size, MOST.unpacked);
    const end = Math.min(all, this.done + bytes.length);
    if (end > this.bytes.length) {
      // How big it gets isn't taken for granted: there's room for what's likely, and more when more really comes.
      const more = roomFor(Math.min(all, Math.max(end, this.bytes.length * 2, this.source.size * 16)));
      more.set(this.bytes);
      this.bytes = more;
    }
    this.bytes.set(bytes.subarray(0, end - this.done), this.done);
    this.done += bytes.length;
  }
}
function roomFor(bytes: number): Uint8Array { try { return new Uint8Array(bytes); } catch { throw new Unreadable('too-big'); } }

/** What unpacks one block after another. What it gives is good until the next one. */
function unpackerOf(kind: number): (block: Uint8Array, size: number) => Uint8Array {
  const [how, bits] = [kind & 15, (kind >> 8) & 31];
  if (how === 0) return (block, size) => { if (block.length !== size) throw damaged(); return block; };
  if (how === 1) return mszip();
  if (how === 3 && bits >= 15 && bits <= 21) { const lzx = new Lzx(bits); return (block, size) => lzx.unpack(block, size); }
  throw new Unreadable('unknown');
}

/** MSZIP: each block is deflate that goes on from what came before. The last 32 KB of that are put in front of it, as a part that isn't packed. */
function mszip(): (block: Uint8Array, size: number) => Uint8Array {
  let past: Uint8Array = new Uint8Array(0);
  return (block, size) => {
    if (block[0] !== 0x43 || block[1] !== 0x4b) throw damaged();
    const n = past.length;
    const input = new Uint8Array(5 + n + block.length - 2);
    input.set([0, n, n >> 8, ~n, ~n >> 8]);
    input.set(past, 5);
    input.set(block.subarray(2), 5 + n);
    const all = inflateSync(input, n + size);
    if (all.length !== n + size) throw damaged();
    past = all.subarray(-32_768);
    return all.subarray(n);
  };
}

/** The checksum of a block: all of its words on top of each other, with XOR. What's left at the end goes in backwards. */
function sumOf(bytes: Uint8Array): number {
  let [sum, rest, at] = [0, 0, 0];
  for (const end = bytes.length - 3; at < end; at += 4) sum ^= bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16) | (bytes[at + 3]! << 24);
  for (; at < bytes.length; at++) rest = (rest << 8) | bytes[at]!;
  return sum ^ rest;
}
