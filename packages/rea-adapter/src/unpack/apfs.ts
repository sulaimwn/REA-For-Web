// APFS, what Macs have on their disks since 2017, and newer disk images too. Written after Apple's "Apple File System
// Reference". Only what's there now is read: no snapshots.
import { damaged, exactly, MOST, Unreadable, viewOf, within, type Archive, type Source } from './archive.js';
import { archiveOf, careful, eachNode, Folders, inPieces, type Piece } from './mac-files.js';

const CONTAINER = 0x4253584e, VOLUME = 0x42535041; // "NXSB" and "APSB"
/** The kinds of volumes that people put files on: any, the system's, and two for users. The others help a Mac to start or to repair itself. */
const FOR_FILES = [0, 1, 2, 0x40];
// Kinds of records in the tree of a volume.
const INODE = 3, ATTRIBUTE = 4, EXTENT = 8, NAME = 9;

const longAt = (v: DataView, at: number): number => v.getUint32(at + 4, true) * 2 ** 32 + v.getUint32(at, true);
/** The number of something, or a place. One that's too big for a number here is made up. */
function numberAt(v: DataView, at: number): number { const n = longAt(v, at); if (!Number.isSafeInteger(n)) throw damaged(); return n; }
const LETTERS = new TextDecoder();
/** A text that ends with a zero, or after `most` bytes. */
function textAt(v: DataView, at: number, most: number): string {
  if (most > 1023) throw damaged(); // No name is longer.
  const bytes = new Uint8Array(v.buffer, v.byteOffset + at, most);
  const end = bytes.indexOf(0);
  return LETTERS.decode(end < 0 ? bytes : bytes.subarray(0, end));
}
/** Every block that isn't a file's begins with a checksum of the rest of it. */
function isWhole(v: DataView): boolean {
  let [a, b] = [0, 0];
  for (let at = 8; at < v.byteLength;) {
    // The sums of that many are still exact.
    for (const end = Math.min(v.byteLength, at + 4096); at < end; at += 4) { a += v.getUint32(at, true); b += a; }
    a %= 0xffffffff;
    b %= 0xffffffff;
  }
  const low = 0xffffffff - ((a + b) % 0xffffffff);
  return v.getUint32(0, true) === low && v.getUint32(4, true) === 0xffffffff - ((a + low) % 0xffffffff);
}

/** The bytes of a file or of a big attribute. They go by a number, and the tree says where they are. */
interface Stream { id: number; size: number }
interface Inode { stream: Stream; changed: number; isAlias: boolean; isPacked: boolean }
/** Gets a block with an entry of a tree, where the entry's key and its value are in there, and which block it is. */
type Visit = (v: DataView, key: number, value: number, block: number) => void;

/** Null for anything but an APFS container. */
export const openApfs = (source: Source): Promise<Archive | null> => careful(async () => {
  const first = viewOf(await source.read(0, 4096));
  if (first.byteLength < 4096 || first.getUint32(32, true) !== CONTAINER) return null;
  const size = first.getUint32(36, true);
  if (size < 4096 || size > 65_536 || (size & (size - 1)) !== 0) throw damaged();
  const blockAt = async (n: number): Promise<DataView> => { const v = viewOf(await exactly(source, n * size, size)); if (!isWhole(v)) throw damaged(); return v; };

  let entries = 0;
  /** Goes through all entries of a tree. `placeOf` says which block a node is in: most go by a number. */
  const eachEntry = (top: number, placeOf: (id: number) => number, visit: Visit): Promise<void> => eachNode(placeOf(top), blockAt, (v, block) => {
    const flags = v.getUint16(32, true);
    const [isLeaf, isEven] = [(flags & 2) !== 0, (flags & 4) !== 0];
    const table = 56 + v.getUint16(40, true);
    const keys = table + v.getUint16(42, true);
    // Values count from the end. In the first node, that's where it says something about the tree.
    const end = size - (flags & 1 ? 40 : 0);
    const below: number[] = [];
    entries += v.getUint32(36, true);
    // A file has about ten. In a tree that somebody made up, all of them can be the same few bytes.
    if (entries > 25 * MOST.files) throw new Unreadable('too-big');
    for (let i = 0; i < v.getUint32(36, true); i++) {
      // Where all have the same length, it isn't said for each.
      const at = table + i * (isEven ? 4 : 8);
      const [key, value] = [keys + v.getUint16(at, true), end - v.getUint16(at + (isEven ? 2 : 4), true)];
      if (isLeaf) visit(v, key, value, block); else below.push(placeOf(numberAt(v, value)));
    }
    return below;
  });
  /** Which block has the latest version of what goes by a number. */
  const placesIn = async (map: number): Promise<(id: number) => number> => {
    const places = new Map<number, [version: number, block: number]>();
    await eachEntry(numberAt(await blockAt(map), 48), (id) => id, (v, key, value) => {
      const [id, version] = [numberAt(v, key), numberAt(v, key + 8)];
      if (version >= (places.get(id)?.[0] ?? 0)) places.set(id, [version, numberAt(v, value + 8)]);
      if (places.size > MOST.files) throw new Unreadable('too-big');
    });
    return (id) => { const place = places.get(id); if (!place) throw damaged(); return place[1]; };
  };

  // The first block may be from some time ago. The latest version of it is in one of a few that take turns.
  const [turns, ring] = [first.getUint32(104, true), numberAt(first, 112)];
  let container: DataView | null = null;
  for (let i = 0; i < turns && turns <= 4_096; i++) {
    const v = viewOf(await exactly(source, (ring + i) * size, size));
    if (v.getUint32(32, true) === CONTAINER && isWhole(v) && longAt(v, 16) > (container ? longAt(container, 16) : 0)) container = v;
  }
  container ??= await blockAt(0);
  const volumeAt = await placesIn(numberAt(container, 160));
  let volume: DataView | null = null;
  for (let i = 0; i < 100 && !volume; i++) {
    const id = numberAt(container, 184 + i * 8);
    const v = id ? await blockAt(volumeAt(id)) : null;
    if (v?.getUint32(32, true) === VOLUME && FOR_FILES.includes(v.getUint16(964, true))) volume = v;
  }
  if (!volume) throw new Unreadable('unknown');
  if (!(volume.getUint32(264, true) & 1)) throw new Unreadable('locked');
  // What a Mac starts from is sealed, and has trees of another kind.
  const features = volume.getUint32(56, true);
  if (features & 0x20) throw new Unreadable('unknown');

  const names: [folder: number, name: string, id: number, isFolder: boolean][] = [];
  const inodes = new Map<number, Inode>();
  const extents = new Map<number, Piece[]>();
  /** Of files that the Mac packed: how big they are, and what it noted. */
  const notes = new Map<number, [size: number, note: Source]>();
  const forks = new Map<number, Stream | Source>();
  let kept = 0;
  await eachEntry(numberAt(volume, 136), await placesIn(numberAt(volume, 128)), (v, key, value, block) => {
    const high = v.getUint32(key + 4, true);
    const [kind, id] = [high >>> 28, (high & 0xfffffff) * 2 ** 32 + v.getUint32(key, true)];
    if (kind === NAME) {
      const what = v.getUint16(value + 16, true) & 15;
      // In front of the name is its length and, on most disks, a number to find it by.
      const name = features & 9 ? textAt(v, key + 12, v.getUint32(key + 8, true) & 1023) : textAt(v, key + 10, v.getUint16(key + 8, true));
      if (what === 4 || what === 8) names.push([id, name, numberAt(v, value), what === 4]);
      kept += name.length / 64; // A long one takes more room.
    } else if (kind === INODE) {
      const inode: Inode = { stream: { id: numberAt(v, value + 8), size: 0 }, changed: Math.round(longAt(v, value + 24) / 1e6), isAlias: false, isPacked: (v.getUint32(value + 68, true) & 0x20) !== 0 };
      // At the end is what not every file has: first the kind and the length of each, and then all of them.
      const count = v.getUint16(value + 92, true);
      for (let i = 0, at = value + 96 + count * 4; i < count; i++) {
        const field = v.getUint8(value + 96 + i * 4);
        if (field === 8) inode.stream.size = numberAt(v, at); else if (field === 7) inode.isAlias = (v.getUint8(at + 8) & 0x80) !== 0;
        at += (v.getUint16(value + 98 + i * 4, true) + 7) & ~7;
      }
      inodes.set(id, inode);
    } else if (kind === EXTENT) {
      const block = numberAt(v, value + 8);
      const piece: Piece = { from: numberAt(v, key + 8), at: block ? block * size : null, bytes: (v.getUint32(value + 4, true) & 0xffffff) * 2 ** 32 + v.getUint32(value, true) };
      const before = extents.get(id);
      if (before) before.push(piece); else extents.set(id, [piece]);
    } else if (kind === ATTRIBUTE) {
      const length = v.getUint16(key + 8, true);
      const title = length < 32 ? textAt(v, key + 10, length) : ''; // Those that matter here are short.
      const here = within(source, block * size + value + 4, v.getUint16(value + 2, true));
      if (title === 'com.apple.decmpfs') notes.set(id, [numberAt(v, value + 12), here]);
      else if (title === 'com.apple.ResourceFork') forks.set(id, v.getUint16(value, true) & 1 ? { id: numberAt(v, value + 4), size: numberAt(v, value + 12) } : here);
      else return;
    } else return;
    if (++kept > 6 * MOST.files) throw new Unreadable('too-big');
  });

  const bytesOf = ({ id, size }: Stream): Source => inPieces(source, extents.get(id) ?? [], size);
  const folders = new Folders();
  for (const [folder, name, id, isFolder] of names) {
    const inode = inodes.get(id);
    if (isFolder) { folders.put(folder, name, id); continue; }
    if (!inode || inode.isAlias) continue;
    const [size, note] = (inode.isPacked && notes.get(id)) || [inode.stream.size, null];
    const fork = forks.get(id) ?? { id: 0, size: 0 };
    folders.put(folder, name, { size, changed: inode.changed, data: !note ? bytesOf(inode.stream) : 'read' in fork ? fork : bytesOf(fork), note });
  }
  return archiveOf(textAt(volume, 704, 256), folders);
});
