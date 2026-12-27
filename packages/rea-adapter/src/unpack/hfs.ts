// HFS+, the file system that most disk images for Macs have in them. Written after Apple's Technical Note 1150.
import { damaged, exactly, MOST, Unreadable, viewOf, within, type Archive, type Source } from './archive.js';
import { archiveOf, careful, eachNode, Folders, inPieces, ROOT, type Piece } from './mac-files.js';

const LETTERS = new TextDecoder('utf-16be');
/** A name, with its length in front of it. The slash and the colon have changed places on these disks. */
function nameAt(v: DataView, at: number): string {
  const length = v.getUint16(at);
  if (length > 255) throw damaged(); // There are no longer ones.
  return LETTERS.decode(new Uint8Array(v.buffer, v.byteOffset + at + 2, length * 2)).replaceAll('/', ':');
}
/** From seconds since 1904 to milliseconds since 1970. */
const timeOf = (seconds: number): number => Math.max(0, (seconds - 2_082_844_800) * 1_000);

/** Gets a node of a tree, where a record's key and what's behind that are in there, and where the node is in the tree. */
type Visit = (v: DataView, key: number, at: number, node: number) => void;
/** Goes through all records of a tree. It may have up to `most`. */
async function eachRecord(tree: Source, most: number, visit: Visit): Promise<void> {
  if (tree.size === 0) return;
  const head = viewOf(await exactly(tree, 0, 512));
  const [top, size] = [head.getUint32(16), head.getUint16(32)];
  if (size < 512 || (size & (size - 1)) !== 0) throw damaged();
  if (top === 0) return;
  let count = 0;
  await eachNode(top, async (n) => viewOf(await exactly(tree, n * size, size)), (v, n) => {
    const kind = v.getInt8(8);
    if (kind !== 0 && kind !== -1) throw damaged();
    const below: number[] = [];
    // The end of the node says where they are, the first one last.
    for (let i = 1; i <= v.getUint16(10); i++) {
      const key = v.getUint16(size - i * 2);
      const at = key + 2 + v.getUint16(key);
      if (kind === 0) { below.push(v.getUint32(at)); continue; }
      count++;
      if (count > most) throw new Unreadable('too-big');
      visit(v, key + 2, at, n * size);
    }
    return below;
  });
}

/** The folder that all hard links lead into. Nobody gets to see it. */
const LINKED = '\0\0\0\0HFS+ Private Data';

/** Null for anything but an HFS+ volume. */
export const openHfs = (source: Source): Promise<Archive | null> => careful(async () => {
  let disk = source;
  let head = viewOf(await disk.read(1024, 512));
  if (head.byteLength < 512) return null;
  // Some have a volume of an older kind around them, for Macs that don't know this one.
  if (head.getUint16(0) === 0x4244 && head.getUint16(124) === 0x482b) {
    const block = head.getUint32(20);
    disk = within(source, head.getUint16(28) * 512 + head.getUint16(126) * block, head.getUint16(128) * block);
    head = viewOf(await exactly(disk, 1024, 512));
  }
  // "H+" or "HX", each with its version.
  if (head.getUint32(0) !== 0x482b0004 && head.getUint32(0) !== 0x48580005) return null;
  const block = head.getUint32(40);
  if (block < 512 || (block & (block - 1)) !== 0) throw damaged();

  const piecesAt = (v: DataView, at: number, from: number): Piece[] => {
    const pieces: Piece[] = [];
    for (let p = at; p < at + 64; p += 8) { const bytes = v.getUint32(p + 4) * block; if (bytes) pieces.push({ from, at: v.getUint32(p) * block, bytes }); from += bytes; }
    return pieces;
  };
  /** The first eight pieces of a file are in its record. Those of files that have more are in a tree of their own. */
  const further = new Map<string, Piece[]>();
  const fileAt = (v: DataView, at: number, id: number, fork = 0): Source => {
    const file = `${id} ${fork}`;
    const pieces = piecesAt(v, at + 16, 0).concat(further.get(file) ?? []);
    further.delete(file); // No other file has them.
    return inPieces(disk, pieces, v.getUint32(at) * 2 ** 32 + v.getUint32(at + 4));
  };
  await eachRecord(fileAt(head, 192, 3), MOST.files, (v, key, at) => {
    const file = `${v.getUint32(key + 2)} ${v.getUint8(key)}`;
    const pieces = piecesAt(v, at, v.getUint32(key + 6) * block);
    const before = further.get(file);
    if (before) before.push(...pieces); else further.set(file, pieces);
  });

  /** Of files that the Mac packed: how big they are, and what it noted. */
  const notes = new Map<number, [size: number, note: Source]>();
  const attributes = fileAt(head, 352, 8);
  await eachRecord(attributes, 5 * MOST.files, (v, key, at, node) => {
    if (v.getUint32(at) !== 0x10 || nameAt(v, key + 10) !== 'com.apple.decmpfs') return;
    notes.set(v.getUint32(key + 2), [v.getUint32(at + 28, true) * 2 ** 32 + v.getUint32(at + 24, true), within(attributes, node + at + 16, v.getUint32(at + 12))]);
  });

  let name = '';
  const folders = new Folders();
  const links: [folder: number, name: string, to: number][] = [];
  await eachRecord(fileAt(head, 272, 4), 3 * MOST.files, (v, key, at) => {
    // For each there's a second record of another kind, which only leads to this one.
    const [kind, folder, id] = [v.getUint16(at), v.getUint32(key), v.getUint32(at + 8)];
    if (kind !== 1 && kind !== 2) return;
    const title = nameAt(v, key + 4);
    if (kind === 1) { if (id === ROOT) name = title; else folders.put(folder, title, id); return; }
    // Symbolic links, pipes and the like aren't files. Neither is an alias, which is how the Finder makes links.
    const mode = v.getUint16(at + 42) & 0xf000;
    if ((mode !== 0 && mode !== 0x8000) || v.getUint16(at + 56) & 0x8000) return;
    // "hlnk" and "hfs+" are for a hard link.
    if (v.getUint32(at + 48) === 0x686c6e6b && v.getUint32(at + 52) === 0x6866732b) { links.push([folder, title, v.getUint32(at + 44)]); return; }
    const packed = v.getUint8(at + 41) & 0x20 ? notes.get(id) : undefined;
    const data = packed ? fileAt(v, at + 168, id, 255) : fileAt(v, at + 88, id);
    folders.put(folder, title, { size: packed?.[0] ?? data.size, changed: timeOf(v.getUint32(at + 16)), data, note: packed?.[1] ?? null });
  });
  const hidden = folders.in(ROOT).find(([title]) => title === LINKED)?.[1];
  const linked = new Map(typeof hidden === 'number' ? folders.in(hidden) : []);
  for (const [folder, title, to] of links) { const file = linked.get(`iNode${to}`); if (file) folders.put(folder, title, file); }
  return archiveOf(name, folders);
});
