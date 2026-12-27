// ZIP and 7z archives, also inside and behind programs, made by Info-ZIP, 7-Zip, a Mac's ditto and a resource compiler.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { inMemory, Unreadable, within } from '../src/unpack/archive.js';
import { programIn } from '../src/unpack/program.js';
import { openSevenZip } from '../src/unpack/seven.js';
import { openZip } from '../src/unpack/zip.js';
import { bytesOf, hasApp, MAC_APP, made } from './helpers/archives.js';

const locked = (e: unknown) => e instanceof Unreadable && e.why === 'locked';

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
  it('open behind a program and in one', async () => {
    assert.deepEqual(await hasApp((await openZip(made('sfx-zip.exe')))!, 'Tiny Notes/'), []);
    const source = made('squirrel.exe');
    const [first] = await (await programIn(source))!.carried();
    const setup = await openZip(within(source, first!.at, first!.bytes));
    assert.deepEqual(setup!.files.map((f) => f.path).sort(), ['RELEASES', 'TinyNotes-1.0.0-full.nupkg', 'Update.exe']);
  });
});
