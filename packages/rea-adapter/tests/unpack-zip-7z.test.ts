// ZIP and 7z archives, also inside and behind programs, made by Info-ZIP, 7-Zip, a Mac's ditto and a resource compiler.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { inMemory, Unreadable, within } from '../src/unpack/archive.js';
import { crc32 } from '../src/unpack/crc.js';
import { programIn } from '../src/unpack/program.js';
import { openSevenZip } from '../src/unpack/seven.js';
import { openZip } from '../src/unpack/zip.js';
import { bytesOf, hasApp, MAC_APP, made } from './helpers/archives.js';
import { zipOf } from './helpers/small-app.js';

const is = (why: Unreadable['why']) => (e: unknown) => e instanceof Unreadable && e.why === why;
const locked = is('locked');
const u32 = (...n: number[]): Uint8Array => new Uint8Array(Uint32Array.from(n).buffer);
const letters = (text: string): number[] => [...Buffer.from(text, 'utf16le')];
/** A 7z archive from its list, byte by byte, and what's packed in front of that. The checksums are right. */
function seven(list: number[], packed = ''): ReturnType<typeof inMemory> {
  const start = Buffer.concat([u32(packed.length, 0, list.length, 0, crc32(Uint8Array.from(list)))]);
  return inMemory(new Uint8Array(Buffer.concat([Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4]), u32(crc32(start)), start, Buffer.from(packed), Buffer.from(list)])));
}

describe('7z archives', () => {
  for (const name of ['solid-bcj2.7z', 'solid-bcj.7z', 'each-lzma.7z']) it(`${name} opens`, async () => {
    const archive = await openSevenZip(made(name));
    assert.ok(archive);
    assert.deepEqual(await hasApp(archive), []);
    assert.equal(archive.isSolid, !name.startsWith('each'));
  });
  it('packed with deflate opens, and a password keeps it shut', async () => {
    const plain = await openSevenZip(made('deflate.7z'));
    assert.deepEqual(await hasApp(plain!), []);
    await assert.rejects(openSevenZip(made('locked-list.7z')), locked);
    const list = await openSevenZip(made('locked.7z'));
    await assert.rejects(list!.read(list!.files.find((f) => f.path === 'icudtl.dat')!), locked);
  });
  it('that are made to keep somebody busy are damaged at once', async () => {
    // One stretch with nothing in it, and what's in that said again and again. Then the same with which files are empty.
    await assert.rejects(openSevenZip(seven([1, 4, 7, 11, 1, 0, 1, 1, 0, 12, 0, 0, 8, 0, 8, 0, 0, 0])), is('damaged'));
    await assert.rejects(openSevenZip(seven([1, 5, 1, 14, 1, 0x80, 14, 1, 0x80, 17, 5, 0, ...letters('a\0'), 0, 0])), is('damaged'));
    // Of three steps, the second takes what it gives itself.
    await assert.rejects(openSevenZip(seven([1, 4, 6, 0, 1, 9, 1, 0, 7, 11, 1, 0, 3, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 12, 1, 1, 1, 0, 0, 5, 1, 17, 5, 0, ...letters('a\0'), 0, 0], 'x')), is('damaged'));
    // Ten bytes that say they're 1.8 GB.
    const list = await openSevenZip(seven([1, 4, 6, 0, 1, 9, 10, 0, 7, 11, 1, 0, 1, 0x23, 3, 1, 1, 5, 0x5d, 0, 0, 0x80, 0, 12, 0xf0, 0, 0xd2, 0x49, 0x6b, 0, 0, 5, 1, 17, 5, 0, ...letters('a\0'), 0, 0], '0123456789'));
    await assert.rejects(list!.read(list!.files[0]!), is('too-big'));
  });
  it('are damaged when their list has changed by a bit', async () => {
    const bytes = bytesOf('each-lzma.7z');
    const at = Buffer.from(bytes).indexOf(Buffer.from('icudtl', 'utf16le'));
    assert.ok(at > 0);
    bytes[at]! ^= 1;
    await assert.rejects(openSevenZip(inMemory(bytes)), is('damaged'));
  });
  it('from Linux and Mac have links in them, which are no files', async () => {
    // Two files as they are, with 2 and 5 bytes: one of its own, and one that says where the first is.
    const archive = await openSevenZip(seven([1, 4, 6, 0, 1, 9, 7, 0, 7, 11, 1, 0, 1, 1, 0, 12, 7, 0, 8, 13, 2, 9, 2, 0, 0, 5, 2, 17, 17, 0, ...letters('a.txt\0b\0'), 21, 10, 1, 0, ...u32(0x81a48020, 0xa1ff8020), 0, 0], 'hia.txt'));
    assert.deepEqual(archive!.files.map((f) => f.path), ['a.txt']);
    assert.equal(Buffer.from(await archive!.read(archive!.files[0]!)).toString(), 'hi');
  });
});

describe('ZIP archives', () => {
  it('open, whoever made them', async () => {
    assert.deepEqual(await hasApp((await openZip(made('plain.zip')))!, 'Tiny Notes/'), []);
    // A Mac adds notes about each file, which are no files of the app.
    const rest = await hasApp((await openZip(made('ditto.zip')))!, '', MAC_APP);
    assert.deepEqual(rest.map((f) => f.path), ['Tiny Notes.app/Contents/Info.plist']);
    const shut = await openZip(made('locked.zip'));
    await assert.rejects(shut!.read(shut!.files.find((f) => (f.size ?? 0) > 0)!), locked);
    assert.equal(await openZip(made('gzip.deb')), null);
  });
  it('that lie about a size are damaged, and are never unpacked past what they say', async () => {
    const bytes = bytesOf('plain.zip');
    const v = new DataView(bytes.buffer);
    let at = 0;
    while (!(v.getUint32(at, true) === 0x02014b50 && v.getUint32(at + 24, true) === 300_087)) at++;
    for (const size of [900, 300_086, 300_088, 4_000_000_000]) {
      v.setUint32(at + 24, size, true);
      const zip = await openZip(inMemory(bytes));
      await assert.rejects(zip!.read(zip!.files.find((f) => f.size === size)!), (e: unknown) => e instanceof Unreadable, String(size));
    }
  });
  it('with more in them than any app has are too big, and aren’t unpacked to find out', async () => {
    const zip = await openZip(inMemory(new Uint8Array(zipOf([{ name: 'a.bin', data: Buffer.alloc(1_300_000, 1), isStored: true }, { name: 'b.bin', data: new Uint8Array(0), like: 0, size: 1_200_000_000 }]))));
    await assert.rejects(zip!.read(zip!.files[1]!), is('too-big'));
  });
  it('say so when a part of their list or of themselves is missing', async () => {
    const bytes = new Uint8Array(zipOf(['a', 'b', 'c'].map((name) => ({ name, data: Buffer.from(name) }))));
    const [entry, end] = [Buffer.from(bytes).lastIndexOf('PK\x01\x02', undefined, 'latin1'), bytes.length - 22];
    const [lost, split] = [bytes.slice(), bytes.slice()];
    lost[entry] = 0;
    await assert.rejects(openZip(inMemory(lost)), is('damaged'));
    // The last of two files that it was cut into. What's missing here is in the first.
    split[end + 4] = 1; split[0] = 0;
    const zip = await openZip(inMemory(split));
    await assert.rejects(zip!.read(zip!.files[0]!), is('unknown'));
  });
  it('have the names that WinRAR and others write in UTF-8 as well, and files packed with bzip2', async () => {
    const [plain, real, packed] = [Buffer.from([0xaf, 0xe0, 0xa8]), Buffer.from('при'), Buffer.from('QlpoOTFBWSZTWdws96UAAACBgAIBjAAgADDNAMGgbHF3JFOFCQ3Cz3pQ', 'base64')];
    const extra = Buffer.concat([Buffer.from([0x75, 0x70, 5 + real.length, 0, 1]), u32(crc32(plain)), real]);
    const local = Buffer.concat([u32(0x04034b50), new Uint8Array(22), Buffer.from([plain.length, 0, 0, 0]), plain, packed]);
    const entry = Buffer.concat([u32(0x02014b50), Buffer.from([20, 0, 20, 0, 0, 0, 12, 0, 0, 0, 0, 0]), u32(crc32(Buffer.from('notes')), packed.length, 5), Buffer.from([plain.length, 0, extra.length, 0]), new Uint8Array(14), plain, extra]);
    const zip = await openZip(inMemory(new Uint8Array(Buffer.concat([local, entry, u32(0x06054b50, 0, 0x00010001, entry.length, local.length), new Uint8Array(2)]))));
    assert.deepEqual(zip!.files.map((f) => f.path), ['при']);
    assert.equal(Buffer.from(await zip!.read(zip!.files[0]!)).toString(), 'notes');
  });
  it('open behind a program and in one', async () => {
    assert.deepEqual(await hasApp((await openZip(made('sfx-zip.exe')))!, 'Tiny Notes/'), []);
    const source = made('squirrel.exe');
    const [first] = await (await programIn(source))!.carried();
    const setup = await openZip(within(source, first!.at, first!.bytes));
    assert.deepEqual(setup!.files.map((f) => f.path).sort(), ['RELEASES', 'TinyNotes-1.0.0-full.nupkg', 'Update.exe']);
  });
});
