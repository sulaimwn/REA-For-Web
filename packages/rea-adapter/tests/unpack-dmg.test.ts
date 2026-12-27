// Disk images for Macs. A Mac made the ones in fixtures/archives. They're small and tidy, so for all else that a disk can be,
// this writes disks of its own, by Apple's descriptions of HFS+ and APFS.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deflateSync } from 'node:zlib';
import { openApfs } from '../src/unpack/apfs.js';
import { inMemory, Unreadable, within, type Archive, type Source } from '../src/unpack/archive.js';
import { openDmg } from '../src/unpack/dmg.js';
import { openHfs } from '../src/unpack/hfs.js';
import { unpackLzfse, unpackLzvn } from '../src/unpack/lzfse.js';
import { archiveOf, eachNode, Folders } from '../src/unpack/mac-files.js';
import { bytesOf, hasApp, made, MAC_APP } from './helpers/archives.js';

const says = (why: Unreadable['why']) => (e: unknown) => e instanceof Unreadable && e.why === why;
const pathsIn = (archive: Archive | null) => archive!.files.map((f) => f.path).sort();
const read = (archive: Archive | null, path: string) => archive!.read(archive!.files.find((f) => f.path === path)!);
const textIn = async (archive: Archive | null, path: string) => new TextDecoder().decode(await read(archive, path));

const none = (bytes: number) => new Uint8Array(bytes);
const letters = (text: string) => new TextEncoder().encode(text);
const joined = (...parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts));
/** A number in so many bytes: one with the highest first, and one with the lowest first. */
const high = (bytes: number, value: number) => { const out = none(bytes); for (let i = bytes - 1; i >= 0; i--, value = Math.floor(value / 256)) out[i] = value % 256; return out; };
const low = (bytes: number, value: number) => high(bytes, value).reverse();
/** So many bytes, with something at a few places. */
const room = (bytes: number, things: Record<number, Uint8Array>) => { const out = none(bytes); for (const [at, what] of Object.entries(things)) out.set(what, Number(at)); return out; };

const BLOCK = 4096;
/** A disk of any size. Only what's written takes memory. */
class Disk implements Source {
  readonly blocks = new Map<number, Uint8Array>();
  constructor(readonly size: number) {}
  write(at: number, bytes: Uint8Array): this {
    for (let i = 0; i < bytes.length;) {
      const [n, from] = [Math.floor((at + i) / BLOCK), (at + i) % BLOCK];
      const block = this.blocks.get(n) ?? none(BLOCK);
      const some = bytes.subarray(i, i + BLOCK - from);
      block.set(some, from);
      this.blocks.set(n, block);
      i += some.length;
    }
    return this;
  }
  async read(at: number, bytes: number): Promise<Uint8Array> {
    const out = none(Math.max(0, Math.min(bytes, this.size - at)));
    for (let i = 0; i < out.length;) {
      const from = (at + i) % BLOCK;
      const some = Math.min(BLOCK - from, out.length - i);
      out.set(this.blocks.get(Math.floor((at + i) / BLOCK))?.subarray(from, from + some) ?? none(0), i);
      i += some;
    }
    return out;
  }
}

/** Where a file is: in which blocks, and how many from there on. Up to block 5,000, the disk is full of trees. */
type Stretches = [start: number, count: number][];
const countOf = (at: Stretches) => at.reduce((n, [, count]) => n + count, 0);
/** A file, or a folder if it has no size. Folder 2 is the root. */
interface Thing {
  id: number; in: number; name: string; size?: number; at?: Stretches; mode?: number; isAlias?: boolean;
  /** It's only another name for the file with this number. */
  link?: number;
  /** What's there when the Mac packed it. */
  note?: Uint8Array; fork?: { size: number; at: Stretches };
}
const isFolder = (t: Thing) => t.size === undefined && t.link === undefined;
interface Volume {
  size?: number;
  /** HFS+: how it begins, and where the list of all files is. */
  mark?: string; catalog?: Stretches;
  /** APFS: what each of its volumes is for, what's said about all of them, and whether the first block is an old one. */
  roles?: number[]; flags?: number; features?: number; isOld?: boolean;
}
type Entry = [key: Uint8Array, value: Uint8Array];

/** A tree of HFS+: a node about the tree, then its leaves, and then level by level the nodes that lead there. */
function hfsTree(records: Entry[], size = BLOCK): Uint8Array {
  const nodes = [none(size)];
  let [level, height] = [records, 0];
  for (; level.length > (height ? 1 : 0); height++) {
    const above: Entry[] = [];
    for (let i = 0; i < level.length;) {
      above.push([level[i]![0], high(4, nodes.length)]);
      const node = none(size);
      let [n, at] = [0, 14];
      for (; i < level.length; i++) {
        const record = joined(high(2, level[i]![0].length), ...level[i]!);
        if (at + record.length + 2 * n + 4 > size) break;
        node.set(record, at);
        node.set(high(2, at), size - 2 * ++n);
        at += record.length;
      }
      node.set([height ? 0 : 255, height + 1, ...high(2, n)], 8);
      nodes.push(node);
    }
    level = above;
  }
  nodes[0] = room(size, { 8: high(1, 1), 14: joined(high(2, height), level[0]?.[1] ?? none(4)), 32: high(2, size) });
  return joined(...nodes);
}
function hfsDisk(things: Thing[], more: Volume = {}): Disk {
  const disk = new Disk(more.size ?? 64 << 20);
  const wide = (text: string) => joined(high(2, text.length), Buffer.from(text, 'utf16le').swap16());
  const eight = (at: Stretches) => room(64, Object.fromEntries(at.map(([start, count], i) => [i * 8, joined(high(4, start), high(4, count))])));
  // A record has room for eight stretches of a file. All others are in a tree of their own.
  const further: Entry[] = [];
  const fork = (id: number, kind: number, size = 0, at: Stretches = []) => {
    for (let i = 8; i < at.length; i += 8) further.push([joined(high(2, kind * 256), high(4, id), high(4, countOf(at.slice(0, i)))), eight(at.slice(i, i + 8))]);
    return joined(high(8, size), none(4), high(4, countOf(at)), eight(at.slice(0, 8)));
  };
  const fileOf = (t: Thing) => room(248, {
    0: high(2, 2), 8: high(4, t.id), 16: high(4, 3_900_000_000), 41: high(1, t.note ? 32 : 0), 42: high(2, t.mode ?? 0o100644), 44: high(4, t.link ?? 1), 48: letters(t.link ? 'hlnkhfs+' : ''),
    56: high(2, t.isAlias ? 0x8000 : 0), 88: fork(t.id, 0, t.size, t.at), 168: fork(t.id, 255, t.fork?.size, t.fork?.at),
  });
  const catalog = [{ id: 2, in: 1, name: 'Made up' }, ...things].flatMap((t): Entry[] => [
    [joined(high(4, t.in), wide(t.name)), isFolder(t) ? room(88, { 0: high(2, 1), 8: high(4, t.id) }) : fileOf(t)],
    [joined(high(4, t.id), wide('')), joined(high(2, isFolder(t) ? 3 : 4), none(2), high(4, t.in), wide(t.name))],
  ]);
  const notes = things.filter((t) => t.note).map((t): Entry => [joined(none(2), high(4, t.id), none(4), wide('com.apple.decmpfs')), joined(high(4, 0x10), none(8), high(4, t.note!.length), t.note!)]);
  /** Puts a tree there, and says where it is. */
  const put = (id: number, tree: Uint8Array, at: Stretches) => {
    at.forEach(([start, count], i) => { const from = countOf(at.slice(0, i)) * BLOCK; disk.write(start * BLOCK, tree.subarray(from, from + count * BLOCK)); });
    return fork(id, 0, tree.length, at);
  };
  const trees = joined(put(4, hfsTree(catalog.sort((a, b) => Buffer.compare(a[0].subarray(0, 4), b[0].subarray(0, 4)))), more.catalog ?? [[1000, 4000]]), put(8, hfsTree(notes, 8192), [[500, 100]]));
  return disk.write(1024, room(512, { 0: letters(more.mark ?? 'H+\0\x04'), 40: high(4, BLOCK), 192: put(3, hfsTree(further), [[20, 400]]), 272: trees }));
}

/** Puts the checksum in front that each block of APFS has. */
function signed(block: Uint8Array): Uint8Array {
  const [v, most] = [new DataView(block.buffer, block.byteOffset, BLOCK), 0xffffffff];
  let [a, b] = [0, 0];
  for (let at = 8; at < BLOCK; at += 4) { a = (a + v.getUint32(at, true)) % most; b = (b + a) % most; }
  const c = most - ((a + b) % most);
  v.setUint32(0, c, true);
  v.setUint32(4, most - ((a + c) % most), true);
  return block;
}
const blockOf = (id: number, version: number, things: Record<number, Uint8Array>) => signed(room(BLOCK, { 8: joined(low(8, id), low(8, version)), ...things }));
/** The nodes of a tree of APFS by their numbers, the first one last. In one that's even, everything has the same length. */
function apfsTree(entries: Entry[], isEven: boolean, numberOf: (n: number) => number): [id: number, block: Uint8Array][] {
  const nodes: [number, Uint8Array][] = [];
  const [step, table] = isEven ? [4, 480] : [8, 960];
  for (let [level, height] = [entries, 0]; ; height++) {
    const above: Entry[] = [];
    for (let i = 0; i < level.length;) {
      const from = i;
      const isFirst = from === 0 && level.reduce((n, [key, value]) => n + key.length + value.length, table) < 3900 && level.length <= 120;
      const things: Record<number, Uint8Array> = {};
      // At first it says where everything is, for up to 120 entries. Then come the keys. The values begin at the other end.
      let [keys, values] = [0, 0];
      for (; i < level.length && i - from < 120 && table + keys + values + level[i]![0].length + level[i]![1].length < 3900; i++) {
        const [key, value] = level[i]!;
        values += value.length;
        things[56 + (i - from) * step] = isEven ? joined(low(2, keys), low(2, values)) : joined(low(2, keys), low(2, key.length), low(2, values), low(2, value.length));
        things[56 + table + keys] = key;
        things[(isFirst ? BLOCK - 40 : BLOCK) - values] = value;
        keys += key.length;
      }
      const id = numberOf(nodes.length);
      nodes.push([id, blockOf(id, 4, { 32: joined(low(2, (isFirst ? 1 : 0) + (height ? 0 : 2) + (isEven ? 4 : 0)), low(2, height), low(4, i - from), none(2), low(2, table)), ...things })]);
      if (isFirst) return nodes;
      above.push([level[from]![0], low(8, id)]);
    }
    level = above;
  }
}
function apfsDisk(things: Thing[], more: Volume = {}): Disk {
  const disk = new Disk(more.size ?? 64 << 20);
  const text = (s: string) => letters(`${s}\0`);
  const key = (id: number, kind: number, ...rest: Uint8Array[]) => { const out = joined(low(8, id), ...rest); out[7] = kind << 4; return out; };
  const stretches = (id: number, at: Stretches) => at.map(([start, count], i): Entry => [key(id, 8, low(8, countOf(at.slice(0, i)) * BLOCK)), joined(low(8, count * BLOCK), low(8, start), none(8))]);
  const entries = things.flatMap((t): Entry[] => {
    const name: Entry = [key(t.in, 9, low(4, text(t.name).length + 0x400), text(t.name)), joined(low(8, t.link ?? t.id), none(8), low(2, isFolder(t) ? 4 : (t.mode ?? 0o100644) >> 12))];
    if (t.link) return [name];
    // Three fields come last: the name once more, what the Finder knows, and how big it is.
    const fields: [kind: number, what: Uint8Array][] = [[4, text(t.name)], [7, room(32, { 8: high(2, t.isAlias ? 0x8000 : 0) })], [8, joined(low(8, t.size ?? 0), none(32))]];
    const last = joined(low(4, fields.length), ...fields.map(([kind, what]) => joined(low(2, kind), low(2, what.length))), ...fields.map(([, what]) => room(Math.ceil(what.length / 8) * 8, { 0: what })));
    const inode: Entry = [key(t.id, 3), room(92 + last.length, { 0: low(8, t.in), 8: low(8, t.id), 24: low(8, Date.UTC(2027, 7, 1, 21, 20) * 1e6), 68: low(4, t.note ? 32 : 0), 92: last })];
    const note: Entry[] = t.note ? [[key(t.id, 4, low(2, 18), text('com.apple.decmpfs')), joined(low(2, 2), low(2, t.note.length), t.note)]] : [];
    const forkId = t.id + 1_000_000;
    const fork: Entry[] = t.fork ? [[key(t.id, 4, low(2, 23), text('com.apple.ResourceFork')), joined(low(2, 1), low(2, 48), low(8, forkId), low(8, t.fork.size), none(32))], ...stretches(forkId, t.fork.at)] : [];
    return [name, inode, ...note, ...fork, ...stretches(t.id, t.at ?? [])];
  });
  // Where its nodes are has nothing to do with their order.
  const nodes = apfsTree(entries, false, (n) => 2000 + n).map(([id, block], n) => ({ id, block, at: 1000 + ((n * 7919) % 3989) }));
  for (const { block, at } of nodes) disk.write(at * BLOCK, block);
  /** Says which block has what, by the number of each. */
  const map = (at: number, places: [id: number, block: number][]) => {
    const tree = apfsTree(places.map(([id, block]) => [joined(low(8, id), low(8, 4)), joined(none(8), low(8, block))]), true, (n) => at + 1 + n);
    for (const [n, block] of tree) disk.write(n * BLOCK, block);
    disk.write(at * BLOCK, blockOf(at, 4, { 48: low(8, tree.at(-1)![0]) }));
  };
  map(300, nodes.map(({ id, at }) => [id, at]));
  const roles = more.roles ?? [0];
  map(150, roles.map((_, i) => [1026 + i, 200 + i]));
  roles.forEach((role, i) => disk.write((200 + i) * BLOCK, blockOf(1026 + i, 4, {
    32: letters('APSB'), 56: low(8, more.features ?? 1), 128: joined(low(8, 300), low(8, nodes.at(-1)!.id)), 264: low(8, more.flags ?? 1), 704: letters(`Made up${i || ''}`), 964: low(2, role),
  })));
  // The block that leads to all else is there in three versions. The first block of the disk is a copy of one of them.
  const container = (version: number) => blockOf(1, version, {
    32: joined(letters('NXSB'), low(4, BLOCK)), 104: low(4, 3), 112: low(8, 1), 160: low(8, version === 4 ? 150 : 151), 184: joined(...roles.map((_, i) => low(8, 1026 + i))),
  });
  [3, 4, 2].forEach((version, i) => disk.write((i + 1) * BLOCK, container(version)));
  return disk.write(0, container(more.isOld ? 2 : 4));
}

// What a Mac writes for a file that it packed: a note, and if it's too much for that, parts of 64 KB in the resource fork.
const note = (kind: number, size: number, packed: Uint8Array = none(0)) => joined(letters('fpmc'), low(4, kind), low(8, size), packed);
const partsOf = (bytes: Uint8Array) => Array.from({ length: Math.ceil(bytes.length / 65_536) }, (_, i) => bytes.subarray(i * 65_536, (i + 1) * 65_536));
const placesOf = (parts: Uint8Array[], first: number) => parts.map((_, i) => parts.slice(0, i).reduce((n, p) => n + p.length, first));
const zlibFork = (parts: Uint8Array[]) => joined(high(4, 256), none(256), low(4, parts.length), ...placesOf(parts, 4 + parts.length * 8).map((at, i) => joined(low(4, at), low(4, parts[i]!.length))), ...parts);
const otherFork = (parts: Uint8Array[]) => joined(...placesOf([...parts, none(0)], 4 + parts.length * 4).map((at) => low(4, at)), ...parts);
const abc = (bytes: number) => letters('abc'.repeat(Math.ceil(bytes / 3)).slice(0, bytes));
/** The same in LZVN: three bytes, and from then on what was three bytes before. */
function lzvn(bytes: Uint8Array): Uint8Array {
  const codes = [0xe3, ...bytes.subarray(0, 3), 0x38, 3];
  for (let left = bytes.length - 13, n = 0; left > 0; left -= n) { n = Math.min(271, left); codes.push(...(n > 15 ? [0xf0, n - 16] : [0xf0 + n])); }
  return Uint8Array.from([...codes, 6, 0, 0, 0, 0, 0, 0, 0]);
}
const lzfse = (bytes: Uint8Array) => joined(letters('bvxn'), low(4, bytes.length), low(4, lzvn(bytes).length), lzvn(bytes), letters('bvx$'));

let seed = 20261226;
const random = (n: number): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
/** Opens it and reads everything. Whatever it is by now, there's only one way to fail. */
async function survives(open: () => Promise<Archive | null>): Promise<void> {
  const fine = (e: unknown) => { if (!(e instanceof Unreadable)) throw e; return null; };
  const archive = await open().catch(fine);
  for (const file of archive?.files ?? []) if (file.size! < 1e8) await archive!.read(file).catch(fine);
}

describe('a disk image', () => {
  for (const name of ['hfs-zlib', 'hfs-bzip2', 'hfs-lzfse', 'hfs-lzma', 'hfs-journaled', 'hfs-files-packed', 'apfs-zlib', 'apfs-lzfse', 'apfs-lzma', 'apfs-files-packed']) it(`${name}.dmg opens`, async () => {
    const archive = (await openDmg(made(`${name}.dmg`)))!;
    assert.deepEqual((await hasApp(archive, '', MAC_APP)).map((f) => f.path), ['Tiny Notes.app/Contents/Info.plist']);
    assert.match(archive.about!.name!, /^Tiny Notes(?: 1\.0\.0)?$/u);
    assert.ok(archive.files.every((f) => f.changed > Date.UTC(2026, 0)));
  });

  it('lets somebody read a part of a file', async () => {
    const archive = (await openDmg(made('hfs-lzfse.dmg')))!;
    const file = archive.files.find((f) => f.path.endsWith('LICENSES.chromium.html'))!;
    const { source, at, bytes } = (await archive.place!(file))!;
    assert.deepEqual(await within(source, at, bytes).read(250_000, 1_000), (await archive.read(file)).slice(250_000, 251_000));
    const packed = (await openDmg(made('hfs-files-packed.dmg')))!;
    assert.equal(await packed.place!(packed.files.find((f) => f.path.endsWith('zeros.bin'))!), null);
  });

  /** The same image with something else in its tables, which are text. */
  const changed = (name: string, change: (table: Buffer) => void): Source => {
    const bytes = bytesOf(name).slice();
    for (const m of Buffer.from(bytes).toString('latin1').matchAll(/<data>([^<]*)<\/data>/gu)) {
      const table = Buffer.from(m[1]!, 'base64');
      if (table.toString('latin1', 0, 4) !== 'mish') continue;
      change(table);
      bytes.set(letters(table.toString('base64').padEnd(m[1]!.length)), m.index + 6);
    }
    return inMemory(bytes);
  };
  it('says so when it’s locked, or packed in a way that nobody uses any more', async () => {
    await assert.rejects(openDmg(made('locked.dmg')), says('locked'));
    await assert.rejects(openDmg(inMemory(joined(none(2000), letters('cdsaencr')))), says('locked'));
    const old = changed('hfs-zlib.dmg', (table) => { for (let p = 204; p < table.length; p += 40) if (table.readUInt32BE(p) === 0x80000005) table.writeUInt32BE(0x80000004, p); });
    await assert.rejects(openDmg(old), says('unknown'));
    await assert.rejects(openDmg(changed('hfs-zlib.dmg', (table) => table.fill(0, 204))), says('unknown'));
  });

  it('may be a disk as it is, whole or in partitions', async () => {
    const disk = hfsDisk([{ id: 20, in: 2, name: 'hello', size: 5, at: [[6000, 1]] }], { size: 32 << 20 }).write(6000 * BLOCK, letters('world'));
    const bytes = await disk.read(0, disk.size);
    const opens = async (source: Source) => assert.equal(await textIn(await openDmg(source), 'hello'), 'world');
    await opens(disk);
    const end = (list: Uint8Array) => room(512, { 0: letters('koly'), 32: high(8, bytes.length), 216: joined(high(8, bytes.length), high(8, list.length)) });
    await opens(inMemory(joined(bytes, end(none(0)))));
    // One chunk that isn't packed, behind an empty one.
    const chunk = (kind: number, first: number, size: number) => joined(high(4, kind), none(4), high(8, first / 512), high(8, size / 512), high(8, first), high(8, size));
    const table = joined(letters('mish'), none(196), high(4, 3), chunk(0, 0, 1024), chunk(1, 1024, bytes.length - 1024), chunk(0xffffffff, bytes.length, 0));
    const list = letters(`<key>blkx</key><array><dict><key>Data</key><data>${Buffer.from(table).toString('base64')}</data></dict></array>`);
    await opens(inMemory(joined(bytes, list, end(list))));
    // Apple's own map of partitions: first the map itself, then the volume.
    const mapOf = (start: number, count: number) => joined(letters('PM'), none(2), high(4, 2), high(4, start), high(4, count));
    await opens(new Disk(48 << 20).write(0, joined(letters('ER'), high(2, 512))).write(512, mapOf(1, 63)).write(1024, mapOf(64, bytes.length / 512)).write(64 * 512, bytes));
    // The way of PCs, which `hdiutil create -layout MBRSPUD` takes.
    await opens(new Disk(48 << 20).write(0, room(512, { [446 + 16]: joined(none(4), low(4, 0xaf), low(4, 63), low(4, bytes.length / 512)), 510: high(2, 0x55aa) })).write(63 * 512, bytes));
  });

  it('says so when one bit is wrong in what’s packed with a checksum', async () => {
    for (const name of ['hfs-zlib.dmg', 'hfs-bzip2.dmg']) for (let i = 0; i < 20; i++) {
      const bytes = bytesOf(name).slice();
      bytes[10_000 + i * 3_000]! ^= 1 << i % 8;
      const archive = await openDmg(inMemory(bytes));
      await assert.rejects(hasApp(archive!, '', MAC_APP), says('damaged'), `${name}, ${i}`);
    }
  });

  /** An image with these chunks: how each is packed, where it is on the disk, how much of that it is, where it is in the file, and how much of that it takes. */
  const imageOf = (packed: Uint8Array, chunks: [kind: number, from: number, size: number, at: number, bytes: number][]): Source => {
    const table = joined(letters('mish'), none(196), high(4, chunks.length), ...chunks.map(([kind, from, size, at, bytes]) => joined(high(4, kind), none(4), high(8, from / 512), high(8, size / 512), high(8, at), high(8, bytes))));
    const list = letters(`<key>blkx</key><array><dict><key>Data</key><data>${Buffer.from(table).toString('base64')}</data></dict></array>`);
    return inMemory(joined(packed, list, room(512, { 0: letters('koly'), 216: joined(high(8, packed.length), high(8, list.length)) })));
  };
  const ZLIB = 0x80000005, MB = 1 << 20;
  it('has chunks that hold what they say, no more and no less', async () => {
    const disk = await hfsDisk([{ id: 20, in: 2, name: 'hello', size: 5, at: [[6000, 1]] }], { size: 32 * MB }).write(6000 * BLOCK, letters('world')).read(0, 32 * MB);
    const packed = deflateSync(disk);
    assert.equal(await textIn(await openDmg(imageOf(packed, [[ZLIB, 0, 32 * MB, 0, packed.length]])), 'hello'), 'world');
    for (const size of [31 * MB, 33 * MB]) await assert.rejects(openDmg(imageOf(packed, [[ZLIB, 0, size, 0, packed.length]])), says('damaged'));
  });
  it('isn’t unpacked over and over, whoever made it up', async () => {
    const start = performance.now();
    // The same 16 KB for 3 GB.
    const zeros = deflateSync(none(16 * MB));
    await assert.rejects(openDmg(imageOf(zeros, Array.from({ length: 200 }, (_, i) => [ZLIB, i * 16 * MB, 16 * MB, 0, zeros.length]))), says('too-big'));
    // A tree with 300 levels, each with a single node, that goes back and forth between two chunks. Its first node is the head of the disk as well.
    const [size, half] = [BLOCK, 24 * MB];
    const disk = none(2 * half);
    const fork = joined(high(8, disk.length), none(4), high(4, disk.length / BLOCK), high(4, 0), high(4, disk.length / BLOCK), none(56));
    disk.set(room(1536, { 8: high(1, 1), 14: joined(high(2, 300), high(4, 16)), 32: high(2, size), 1024: letters('H+\0\x04'), 1064: high(4, BLOCK), 1296: fork }));
    const placeOf = (level: number) => 16 + level + (level % 2) * (half / size);
    for (let level = 0; level < 300; level++) disk.set(room(size, { 10: high(2, level < 299 ? 1 : 0), 14: joined(high(2, 0), high(4, placeOf(level + 1))), [size - 2]: high(2, 14) }), placeOf(level) * size);
    const [first, second] = [deflateSync(disk.subarray(0, half)), deflateSync(disk.subarray(half))];
    await assert.rejects(openDmg(imageOf(joined(first, second), [[ZLIB, 0, half, 0, first.length], [ZLIB, half, half, first.length, second.length]])), says('too-big'));
    const took = performance.now() - start;
    assert.ok(took < 5_000, `it took ${Math.round(took)} ms`);
  });
  it('gives all its files at once to whoever wants them', async () => {
    const archive = (await openDmg(made('hfs-zlib.dmg')))!;
    const all = await Promise.all([...archive.files, ...archive.files, ...archive.files].map((f) => archive.read(f)));
    assert.deepEqual(all.map((b) => b.length), [...archive.files, ...archive.files, ...archive.files].map((f) => f.size));
  });

  it('isn’t taken for one when it’s something else', async () => {
    for (const name of ['plain.zip', 'gzip.deb', 'product.pkg', 'wixl.msi']) assert.equal(await openDmg(made(name)), null, name);
    for (const text of ['', 'koly', 'ERROR: this is a text', `ER${'x'.repeat(5000)}`, `${'x'.repeat(512)}EFI PART${'x'.repeat(5000)}`]) assert.equal(await openDmg(inMemory(letters(text))), null, text.slice(0, 20));
  });

  it('can be cut short or changed anywhere without any harm', async () => {
    for (const name of ['hfs-files-packed.dmg', 'hfs-lzma.dmg', 'apfs-lzfse.dmg']) {
      const good = bytesOf(name);
      for (let i = 0; i < 40; i++) await survives(() => openDmg(inMemory(good.subarray(0, random(good.length)))));
      for (let i = 0; i < 100; i++) {
        const bytes = good.slice();
        bytes[i % 2 ? random(bytes.length) : bytes.length - 1 - random(9000)] = random(256);
        await survives(() => openDmg(inMemory(bytes)));
        await survives(() => openDmg(changed(name, (table) => { if (random(2)) table[random(2) ? random(table.length) : 200 + random(table.length - 200)] = random(256); })));
      }
    }
  });
});

const KINDS: [string, typeof hfsDisk, typeof openHfs][] = [['HFS+', hfsDisk, openHfs], ['APFS', apfsDisk, openApfs]];
for (const [kind, disk, open] of KINDS) describe(`a disk with ${kind}`, () => {
  it('shows every file of a big folder', async () => {
    const files = Array.from({ length: 3000 }, (_, i): Thing => ({ id: 100 + i, in: 20, name: `file ${i}`, size: 5, at: [[6000 + i, 1]] }));
    const made = disk([{ id: 20, in: 2, name: 'Notes.app' }, ...files]);
    for (const f of files) made.write((5900 + f.id) * BLOCK, letters(String(f.id).padStart(5)));
    const archive = (await open(made))!;
    assert.deepEqual(pathsIn(archive), files.map((f) => `Notes.app/${f.name}`).sort());
    for (const f of files.filter((_, i) => i % 100 === 7)) assert.equal(await textIn(archive, `Notes.app/${f.name}`), String(f.id).padStart(5));
    assert.equal(archive.about!.name, 'Made up');
    assert.equal(new Date(archive.files[0]!.changed).toISOString(), '2027-08-01T21:20:00.000Z');
  });

  it('puts files together, however many pieces they’re in', async () => {
    const bytes = Uint8Array.from({ length: 300 * BLOCK - 9 }, () => random(256));
    const at = Array.from({ length: 200 }, (_, i): [number, number] => [6000 + ((i * 7) % 200) * 3, 1 + (i % 2)]);
    const catalog = Array.from({ length: 20 }, (_, i): [number, number] => [1000 + ((i * 3) % 20) * 5, 1]);
    const made = disk([{ id: 20, in: 2, name: 'one', size: 5, at: [[9000, 1]] }, { id: 21, in: 2, name: 'many', size: bytes.length, at }], { catalog }).write(9000 * BLOCK, letters('whole'));
    at.forEach(([start, count], i) => { const from = countOf(at.slice(0, i)) * BLOCK; made.write(start * BLOCK, bytes.subarray(from, from + count * BLOCK)); });
    const archive = await open(made);
    assert.equal(await textIn(archive, 'one'), 'whole');
    assert.deepEqual(await read(archive, 'many'), bytes);
  });

  it('has no trouble with more than 4 GB', async () => {
    const size = 5 * 2 ** 30 + 5;
    const made = disk([{ id: 20, in: 2, name: 'far', size: 5, at: [[2_000_000, 1]] }, { id: 21, in: 2, name: 'big', size, at: [[6000, 1_100_000], [1_200_000, 300_000]] }], { size: 10 * 2 ** 30 });
    made.write(2_000_000 * BLOCK, letters('hello')).write((1_200_000 + 5 * 2 ** 18 - 1_100_000) * BLOCK, letters('world'));
    const archive = (await open(made))!;
    assert.equal(await textIn(archive, 'far'), 'hello');
    const big = archive.files.find((f) => f.path === 'big')!;
    assert.equal(big.size, size);
    await assert.rejects(archive.read(big), says('too-big'));
    assert.deepEqual(await (await archive.place!(big))!.source.read(size - 5, 99), letters('world'));
  });

  it('unpacks what the Mac packed by itself', async () => {
    const noise = Uint8Array.from({ length: 70_000 }, () => random(256));
    const as = (first: number) => (part: Uint8Array) => joined(high(1, first), part);
    const small: [name: string, bytes: Uint8Array, kind: number, packed: Uint8Array][] = [
      ['zlib', abc(9000), 3, deflateSync(abc(9000))], ['lzvn', abc(9000), 7, lzvn(abc(9000))], ['lzfse', abc(9000), 11, lzfse(abc(9000))], ['zlib as it is', abc(9), 3, as(255)(abc(9))], ['just there', abc(9), 1, abc(9)],
    ];
    const big: [name: string, bytes: Uint8Array, kind: number, pack: (part: Uint8Array) => Uint8Array][] = [
      ['zlib', abc(150_000), 4, deflateSync], ['lzvn', abc(150_000), 8, lzvn], ['lzfse', abc(150_000), 12, lzfse], ['zlib as it is', noise, 4, as(255)], ['lzvn as it is', noise, 8, as(6)], ['lzfse as it is', noise, 12, as(255)],
    ];
    const forks = big.map(([, bytes, kind, pack]) => (kind === 4 ? zlibFork : otherFork)(partsOf(bytes).map(pack)));
    const made = disk([
      { id: 20, in: 2, name: 'small' }, ...small.map(([name, bytes, kind, packed], i): Thing => ({ id: 30 + i, in: 20, name, size: 0, note: note(kind, bytes.length, packed) })),
      { id: 21, in: 2, name: 'big' }, ...big.map(([name, bytes, kind], i): Thing => ({ id: 40 + i, in: 21, name, size: 0, note: note(kind, bytes.length), fork: { size: forks[i]!.length, at: [[6000 + i * 100, 50]] } })),
      { id: 50, in: 2, name: 'another way', size: 0, note: note(13, 9, abc(9)) },
    ]);
    forks.forEach((fork, i) => made.write((6000 + i * 100) * BLOCK, fork));
    const archive = await open(made);
    for (const [folder, all] of [['small', small], ['big', big]] as const) for (const [name, bytes] of all) assert.deepEqual(await read(archive, `${folder}/${name}`), bytes, `${folder}/${name}`);
    await assert.rejects(read(archive, 'another way'), says('unknown'));
  });

  it('counts hard links as files, and leaves out other links and what’s there for the Finder', async () => {
    const file = (id: number, folder: number, name: string, more: Partial<Thing> = {}): Thing => ({ id, in: folder, name, size: 4, at: [[6000, 1]], ...more });
    const linked = kind === 'APFS' ? [file(40, 20, 'one'), { id: 41, in: 20, name: 'two', link: 40 }]
      : [{ id: 40, in: 2, name: '\0\0\0\0HFS+ Private Data' }, file(41, 40, 'iNode777'), { id: 42, in: 20, name: 'one', link: 777 }, { id: 43, in: 20, name: 'two', link: 777 }];
    const archive = await open(disk([
      { id: 20, in: 2, name: 'Notes.app' }, file(21, 20, 'main'), file(22, 20, 'Größe'.normalize('NFD')), file(23, 20, '.hidden'), file(24, 20, kind === 'APFS' ? 'CD:DVD' : 'CD/DVD'), ...linked,
      file(30, 2, 'Applications', { mode: 0o120755 }), file(31, 2, 'Alias', { isAlias: true }), file(32, 20, 'pipe', { mode: 0o010644 }),
      file(33, 2, '.DS_Store'), file(34, 20, '.DS_Store'), file(35, 20, 'Icon\r'), file(36, 2, '.VolumeIcon.icns'), { id: 50, in: 2, name: '.background' }, file(51, 50, 'arrow.png'), { id: 52, in: 2, name: '.Trashes' }, file(53, 52, 'old'),
    ]).write(6000 * BLOCK, letters('main')));
    assert.deepEqual(pathsIn(archive), ['.hidden', 'CD:DVD', 'Größe', 'main', 'one', 'two'].map((name) => `Notes.app/${name}`));
    assert.equal(await textIn(archive, 'Notes.app/two'), 'main');
  });

  it('still has its other files when one is damaged or a folder leads nowhere', async () => {
    const archive = await open(disk([
      { id: 20, in: 2, name: 'good', size: 4, at: [[6000, 1]] }, { id: 21, in: 2, name: 'cut off', size: 1_800_000_000, at: [[6000, 1]] }, { id: 22, in: 2, name: 'off the disk', size: 99_999, at: [[16_383, 90]] },
      { id: 30, in: 31, name: 'in b' }, { id: 31, in: 30, name: 'in a' }, { id: 32, in: 2, name: 'folder' }, { id: 32, in: 32, name: 'the same again' },
    ]).write(6000 * BLOCK, letters('fine')));
    assert.deepEqual(pathsIn(archive), ['cut off', 'good', 'off the disk']);
    assert.equal(await textIn(archive, 'good'), 'fine');
    for (const name of ['cut off', 'off the disk']) await assert.rejects(read(archive, name), says('damaged'));
  });

  it('can be changed anywhere in its trees without any harm', async () => {
    const at = Array.from({ length: 10 }, (_, i): [number, number] => [6000 + i * 2, 1]);
    const packed = { note: note(8, 9000), fork: { size: 100, at: [[7000, 1]] as Stretches } };
    const good = disk([{ id: 20, in: 2, name: 'folder' }, ...Array.from({ length: 50 }, (_, i): Thing => ({ id: 30 + i, in: i % 2 ? 20 : 2, name: `file ${i}`, size: 5000, at, ...(i % 5 ? {} : packed) }))]);
    const trees = [...good.blocks.keys()];
    for (let i = 0; i < 400; i++) {
      const bad = new Disk(good.size);
      for (const [n, block] of good.blocks) bad.blocks.set(n, block);
      const n = trees[random(trees.length)]!;
      const block = good.blocks.get(n)!.slice();
      const used = [...block.keys()].filter((at) => block[at]);
      for (let k = random(4); k >= 0; k--) block[used[random(used.length)]!] = [0, 255, random(256)][random(3)]!;
      bad.blocks.set(n, kind === 'APFS' ? signed(block) : block);
      await survives(() => open(bad));
    }
  });
});

describe('what both have in common', () => {
  it('ends when there’s more of it than a disk could have', async () => {
    // Every node names thousands of others, and a few names are there for hundreds of thousands of files.
    const node = new DataView(new ArrayBuffer(32_768));
    await assert.rejects(eachNode(1, async () => node, (_, place) => Array.from({ length: 16_000 }, (_, i) => place * 16_000 + i)), says('too-big'));
    const [folders, name] = [new Folders(), 'x'.repeat(255)];
    assert.throws(() => { for (let i = 0; i < 300_000; i++) folders.put(2, name, i); }, says('too-big'));
    // Letters with a hundred marks each take long to put together, and nobody writes any.
    const [marked, body, start] = [new Folders(), { size: 0, changed: 0, data: inMemory(none(0)), note: null }, performance.now()];
    for (let i = 0; i < 60_000; i++) marked.put(2, `a${'\u0301\u0316'.repeat(120)}`, body);
    marked.put(2, 'Gro\u0308\u00dfe', body);
    assert.equal(archiveOf('', marked).files.at(-1)!.path, 'Gr\u00f6\u00dfe');
    assert.ok(performance.now() - start < 2_000);
    await assert.rejects(openHfs(hfsDisk([{ id: 20, in: 2, name: 'x'.repeat(256), size: 5, at: [[6000, 1]] }])), says('damaged'));
    assert.equal((await openHfs(hfsDisk([{ id: 20, in: 2, name, size: 5, at: [[6000, 1]] }])))!.files[0]!.path, name);
  });
});

describe('what only one of the two can be', () => {
  const things: Thing[] = [{ id: 20, in: 2, name: 'hello', size: 5, at: [[6000, 1]] }];
  const world = (disk: Disk) => disk.write(6000 * BLOCK, letters('world'));
  it('HFS+ that tells A from a, or has a volume of an older kind around it', async () => {
    assert.equal(await textIn(await openHfs(world(hfsDisk(things, { mark: 'HX\0\x05' }))), 'hello'), 'world');
    const inner = world(hfsDisk(things, { size: 32 << 20 }));
    const around = (inner: Uint8Array) => new Disk(48 << 20).write(24 * 512 + 3 * 8192, inner).write(1024, room(162, { 0: letters('BD'), 20: high(4, 8192), 28: high(2, 24), 124: joined(letters('H+'), high(2, 3), high(2, 4096)) }));
    assert.equal(await textIn(await openHfs(around(await inner.read(0, inner.size))), 'hello'), 'world');
    assert.equal(await openHfs(around(none(0))), null);
  });
  it('APFS with a file that’s empty in the middle', async () => {
    const archive = await openApfs(world(apfsDisk([{ id: 20, in: 2, name: 'hollow', size: 3 * BLOCK + 5, at: [[6000, 1], [0, 2], [6000, 1]] }])));
    assert.deepEqual(await read(archive, 'hollow'), room(3 * BLOCK + 5, { 0: letters('world'), [3 * BLOCK]: letters('world') }));
  });
  it('APFS that wasn’t closed properly, or has several volumes', async () => {
    assert.equal(await textIn(await openApfs(world(apfsDisk(things, { isOld: true }))), 'hello'), 'world');
    const several = await openApfs(world(apfsDisk(things, { roles: [0x10, 4, 0] })));
    assert.deepEqual([several!.about!.name, await textIn(several, 'hello')], ['Made up2', 'world']);
  });
  it('APFS that’s damaged, locked, sealed, or not there for files', async () => {
    const torn = apfsDisk(things);
    torn.blocks.get(1000)![3000]! ^= 1;
    await assert.rejects(openApfs(torn), says('damaged'));
    await assert.rejects(openApfs(apfsDisk(things, { flags: 0 })), says('locked'));
    await assert.rejects(openApfs(apfsDisk(things, { features: 0x21 })), says('unknown'));
    await assert.rejects(openApfs(apfsDisk(things, { roles: [4] })), says('unknown'));
  });
});

describe('Apple’s own ways to pack', () => {
  const end = [6, 0, 0, 0, 0, 0, 0, 0];
  it('mean what they say with every code of LZVN', () => {
    // Each code, the bytes that come with it, and how many come again after them from how far back.
    const steps: [code: number[], bytes: number[], again: number, back: number][] = [
      [[0xe0, 200], [...abc(216)], 0, 0], [[0xe5], [1, 2, 3, 4, 5], 0, 0], [[0x10, 7], [], 5, 7], [[0xc8, 9], [6, 7, 8], 4, 9], [[0xbf, 0x15, 0], [9, 8, 7], 32, 5], [[0x47, 200, 0], [5], 3, 200],
      [[0x9e], [4, 4], 6, 200], [[0x0e], [], 0, 0], [[0xf9], [], 9, 200], [[0xf0, 255], [], 271, 200], [[0x16], [], 0, 0], [[0xe0, 4], [...abc(20)], 0, 0],
    ];
    const out: number[] = [];
    for (const [, bytes, again, back] of steps) { out.push(...bytes); for (let i = 0; i < again; i++) out.push(out[out.length - back]!); }
    assert.deepEqual(unpackLzvn(Uint8Array.from([...steps.flatMap(([code, bytes]) => [...code, ...bytes]), ...end]), out.length), Uint8Array.from(out));
    // Three that mean nothing, a distance to before the start, and an end that comes too early.
    for (const wrong of [[0x70], [0xd8], [0x1e], [0x00, 1], end]) assert.throws(() => unpackLzvn(Uint8Array.from([...wrong, ...none(20)]), 9), says('damaged'));
  });
  it('can take turns in one stream, and reach back over all of it', () => {
    const again = Uint8Array.from([0x07, 4, 0, ...end]);
    const stream = joined(letters('bvx-'), low(4, 4), letters('wxyz'), letters('bvxn'), low(4, 3), low(4, again.length), again, letters('bvx$'));
    assert.deepEqual(unpackLzfse(stream, 7), letters('wxyzwxy'));
    assert.throws(() => unpackLzfse(stream, 8), says('damaged'));
    assert.throws(() => unpackLzfse(joined(letters('bvx1'), none(800)), 8), says('unknown'));
  });
});
