// From whatever an app came in to the app itself, through every layer in between.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { inMemory, safePath, Unreadable } from '../src/unpack/archive.js';
import { isAppCode, mainProgram, openPackage } from '../src/unpack/package.js';
import { made } from './helpers/archives.js';
import { zipOf } from './helpers/small-app.js';
import { lookAtProgram, whyUnread } from '../src/look/index.js';

const KINDS: [RegExp, string][] = [[/\.(?:nsis\.exe|msi)$|^(?:squirrel|sfx-7z|sfx-zip|burn)\.exe$/u, 'installer'], [/\.(?:deb|rpm|pkg|AppImage|squashfs|msix|msixbundle)$/u, 'package'], [/\.dmg$/u, 'image'], [/\.(?:7z|zip|cab|tar\.\w+)$/u, 'archive']];
const all = readdirSync(new URL('../../../../fixtures/archives/', import.meta.url)).filter((f) => KINDS.some(([name]) => name.test(f)));

describe('whatever an app comes in', () => {
  for (const name of all.filter((f) => !/^locked|^none\.cab$/u.test(f))) it(`${name} is opened up to the app`, async () => {
    const found = await openPackage(made(name), name);
    assert.ok(found, 'it’s known');
    assert.equal(found.kind, KINDS.find(([n]) => n.test(name))![1]);
    const code = found.archive.files.find((f) => isAppCode(f.path));
    assert.ok(code, `among ${found.archive.files.map((f) => f.path).slice(0, 8).join(', ')}`);
    assert.ok(code.path.startsWith(found.root));
    assert.equal((await found.archive.read(code)).length, 5241);
  });

  it('says so when it’s locked', async () => {
    for (const name of all.filter((f) => /^locked/u.test(f))) await assert.rejects(async () => { const { archive } = (await openPackage(made(name), name))!; await archive.read(archive.files.find((f) => f.size !== 0)!); }, (e: unknown) => e instanceof Unreadable && e.why === 'locked', name);
  });

  it('keeps names inside, and in one piece', async () => {
    assert.deepEqual(['a/b', '\\a\\..\\b\\', '/../../a', 'C:\\a', './a//b/.', '..', '', 'a\0/b\r', `${'a/'.repeat(5000)}b`].map(safePath), ['a/b', 'a/b', 'a', 'a', 'a/b', null, null, 'a\ufffd/b\ufffd', null]);
    // These packages write names the way that addresses on the web are written.
    const named = (name: string) => ({ name, data: Buffer.from('x') });
    const { archive } = (await openPackage(inMemory(new Uint8Array(zipOf(['[Content_Types].xml', 'AppxManifest.xml', 'a%20b.txt', 'a b.txt', '%2e%2e%2fup.txt', 'nul%00.txt', '100%.txt'].map(named))))))!;
    assert.deepEqual(archive.files.map((f) => f.path), ['[Content_Types].xml', 'AppxManifest.xml', 'a b.txt', 'up.txt', 'nul\ufffd.txt', '100%.txt']);
  });

  it('gives no place for what isn’t all there', async () => {
    const bytes = new Uint8Array(zipOf([{ name: 'notes.txt', data: Buffer.from('notes'), isStored: true }]));
    const place = async () => { const { archive } = (await openPackage(inMemory(bytes)))!; return archive.place!(archive.files[0]!); };
    assert.equal((await place())!.bytes, 5);
    const v = new DataView(bytes.buffer), entry = Buffer.from(bytes).indexOf('PK\x01\x02', 0, 'latin1');
    for (const at of [20, 24]) v.setUint32(entry + at, 50_000, true);
    await assert.rejects(place, Unreadable);
  });

  it('leaves alone what is an app by itself', async () => {
    const app = async (path: string) => { const { readFileSync } = await import('node:fs'); const bytes = new Uint8Array(readFileSync(new URL(`../../../../fixtures/sample-apps/${path}`, import.meta.url))); return openPackage({ size: bytes.length, read: async (at, n) => bytes.subarray(at, at + n) }, path); };
    for (const path of ['tiny-native/tiny-notes.exe', 'tiny-dotnet/TinyNotes.exe', 'tiny-linux/tiny-notes', 'tiny-android/tiny-notes.apk', 'field-notes/field-notes.aab', 'tiny-electron.asar', 'tiny-native/tiny_notes.c']) assert.equal(await app(path), null, path);
  });

  it('opens an iPhone app at its program, and says when Apple has encrypted that', async () => {
    const { deflateRawSync } = await import('node:zlib');
    /** A program for ARM with one command: that this much of it is encrypted, or not. */
    const program = (isLocked: boolean) => { const b = Buffer.alloc(64); [0xfeedfacf, 0x0100000c, 0, 2, 1, 24, 0, 0, 0x2c, 24, 0, 0, isLocked ? 1 : 0].forEach((n, i) => b.writeUInt32LE(n, i * 4)); return b; };
    const packed = deflateRawSync(program(true));
    const name = Buffer.from('Payload/Notes.app/Notes');
    const fields = Buffer.alloc(26); fields.writeUInt16LE(20, 0); fields.writeUInt16LE(8, 4); fields.writeUInt32LE(packed.length, 14); fields.writeUInt32LE(64, 18); fields.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), fields, name, packed]);
    const entry = Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), fields, Buffer.alloc(14), name]);
    const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(entry.length, 12); end.writeUInt32LE(local.length, 16);
    const found = (await openPackage(inMemory(new Uint8Array(Buffer.concat([local, entry, end]))), 'Notes.ipa'))!;
    const main = (await mainProgram(found))!;
    assert.deepEqual([found.kind, found.root, main.path], ['package', 'Payload/Notes.app/', 'Payload/Notes.app/Notes']);
    const bytes = await found.archive.read(main);
    assert.equal(await lookAtProgram(bytes, { name: 'Notes', sha256: 'a' }), null);
    assert.equal(await whyUnread(inMemory(bytes)), 'encrypted');
    assert.equal(await whyUnread(inMemory(new Uint8Array(program(false)))), 'no-code');
  });

  it('knows the program that an app without Electron starts with', async () => {
    // The app can be in an archive inside, and the shortcut to it in the installer around that.
    assert.deepEqual((await openPackage(made('electron-builder.nsis.exe')))!.starts, []);
    const files = (paths: Record<string, number>) => ({ root: '', starts: [] as string[], about: {}, archive: { isSolid: false, files: Object.entries(paths).map(([path, size]) => ({ path, size, changed: 0 })), read: async () => new Uint8Array(0) } });
    const main = async (paths: Record<string, number>, starts: string[] = [], name = '') => (await mainProgram({ ...files(paths), starts }, name))?.path;
    assert.equal(await main({ 'Uninstall.exe': 900, 'crashpad_handler.exe': 800, 'notes.exe': 500, 'tools/convert.exe': 400 }), 'notes.exe');
    assert.equal(await main({ 'vlc.exe': 100, 'plugins/big.exe': 900 }, ['vlc.exe']), 'vlc.exe');
    assert.equal(await main({ 'WiseUninstaller.exe': 100, 'monitor.exe': 900 }, ['unins000.exe', 'WiseUninstaller.exe']), 'WiseUninstaller.exe');
    assert.equal(await main({ 'bin/Zoom.exe': 100, 'bin/CptHost.exe': 900, 'bin/zo.exe': 5 }, [], 'ZoomInstaller-6.2.msi'), 'bin/Zoom.exe');
    assert.equal(await main({ 'Notes.app/Contents/MacOS/helper': 900, 'Notes.app/Contents/MacOS/Notes': 500, 'Notes.app/Contents/Frameworks/X.app/Contents/MacOS/X': 999 }), 'Notes.app/Contents/MacOS/Notes');
    assert.equal(await main({ 'readme.txt': 5, 'setup.exe': 10, 'Uninstall Tiny Notes.exe': 20 }), undefined);
  });
});
