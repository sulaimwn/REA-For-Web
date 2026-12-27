// From whatever an app came in to the app itself, through every layer in between.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { Unreadable } from '../src/unpack/archive.js';
import { isAppCode, mainProgram, openPackage } from '../src/unpack/package.js';
import { made } from './helpers/archives.js';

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

  it('leaves alone what is an app by itself', async () => {
    const app = async (path: string) => { const { readFileSync } = await import('node:fs'); const bytes = new Uint8Array(readFileSync(new URL(`../../../../fixtures/sample-apps/${path}`, import.meta.url))); return openPackage({ size: bytes.length, read: async (at, n) => bytes.subarray(at, at + n) }, path); };
    for (const path of ['tiny-native/tiny-notes.exe', 'tiny-dotnet/TinyNotes.exe', 'tiny-linux/tiny-notes', 'tiny-android/tiny-notes.apk', 'field-notes/field-notes.aab', 'tiny-electron.asar', 'tiny-native/tiny_notes.c']) assert.equal(await app(path), null, path);
  });

  it('knows the program that an app without Electron starts with', async () => {
    const files = (paths: Record<string, number>) => ({ root: '', starts: [] as string[], about: {}, archive: { isSolid: false, files: Object.entries(paths).map(([path, size]) => ({ path, size, changed: 0 })), read: async () => new Uint8Array(0) } });
    const main = async (paths: Record<string, number>, starts: string[] = [], name = '') => (await mainProgram({ ...files(paths), starts }, name))?.path;
    assert.equal(await main({ 'Uninstall.exe': 900, 'crashpad_handler.exe': 800, 'notes.exe': 500, 'tools/convert.exe': 400 }), 'notes.exe');
    assert.equal(await main({ 'vlc.exe': 100, 'plugins/big.exe': 900 }, ['vlc.exe']), 'vlc.exe');
    assert.equal(await main({ 'WiseUninstaller.exe': 100, 'monitor.exe': 900 }, ['unins000.exe', 'WiseUninstaller.exe']), 'WiseUninstaller.exe');
    assert.equal(await main({ 'bin/Zoom.exe': 100, 'bin/CptHost.exe': 900, 'bin/zo.exe': 5 }, [], 'ZoomInstaller-6.2.msi'), 'bin/Zoom.exe');
    assert.equal(await main({ 'Notes.app/Contents/MacOS/helper': 900, 'Notes.app/Contents/MacOS/Notes': 500, 'Notes.app/Contents/Frameworks/X.app/Contents/MacOS/X': 999 }), 'Notes.app/Contents/MacOS/Notes');
    assert.equal(await main({ 'readme.txt': 5, 'setup.exe': 10 }), undefined);
  });
});
