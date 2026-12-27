// What machine code inside an app borrows, and what the program around it says of itself. Nothing here reads its code.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { NativeAddonNode } from '@rea-studio/schema';
import { withMachineCode } from '../src/around.js';
import type { ListedFiles } from '../src/excerpts.js';
import { firstLook } from '../src/first-look.js';
import { borrowedBy, borrowsOf, detailsOf, electronBy, electronIn } from '../src/look/borrows.js';
import type { Source } from '../src/look/zip.js';
import { printOfBytes } from '../src/print.js';
import { smallElf, smallExe } from './helpers/small-program.js';

const sample = (path: string) => new Uint8Array(readFileSync(new URL(`../../../../fixtures/sample-apps/${path}`, import.meta.url)));
const source = (bytes: Uint8Array): Source => ({ size: bytes.length, read: async (at, n) => bytes.subarray(at, at + n) });

describe('machine code inside an app', () => {
  it('says what it borrows, and from which library', () => {
    const windows = borrowedBy(sample('tiny-native/tiny-notes.exe'))!;
    assert.ok(windows['KERNEL32.dll']!.includes('CreateFileW') && Object.keys(windows).length > 1, JSON.stringify(windows));
    const linux = Object.values(borrowedBy(sample('tiny-linux/tiny-notes'))!).flat();
    assert.ok(linux.includes('fopen') || linux.includes('connect'), linux.join());
    // A .NET program borrows in a way of its own, and other files not at all.
    for (const bytes of [sample('tiny-dotnet/TinyNotes.exe'), new TextEncoder().encode('no program'), new Uint8Array(0), sample('tiny-native/tiny-notes.exe').subarray(0, 300)]) assert.equal(Object.keys(borrowedBy(bytes) ?? {}).length, 0);
  });

  it('finds which Electron a program is, also where that lies between two pieces', async () => {
    const program = (at: number, size: number) => { const b = new Uint8Array(size); b.set(new TextEncoder().encode('Mozilla/5.0 (%s) Chrome/148.0.7778.97 Electron/42.0.1 Safari/537.36'), at); return source(b); };
    const step = 8 * 1024 * 1024;
    for (const at of [0, step - 30, step + 5]) assert.deepEqual(await electronIn(program(at, step + 200)), { electron: '42.0.1', chromium: '148.0.7778.97' }, String(at));
    assert.equal(await electronIn(source(new Uint8Array(100))), null);
  });

  it('works out the main version from the file that starts its JavaScript engine', async () => {
    const by = (text: string) => electronBy(source(new TextEncoder().encode(`\0\0\u0001\0At7${text}\0\0`)));
    assert.deepEqual(await by('15.0.245.23-electron.0'), { electron: '43', chromium: '150' });
    assert.deepEqual(await by('13.4.114.21-electron.0'), { electron: '35', chromium: '134' });
    for (const other of ['15.0.245.23', '13.5.1.2-electron.0', '8.0.1.2-electron.0', '']) assert.equal(await by(other), null, other);
  });

  it('reads a program’s details without the rest of it', async () => {
    const bytes = sample('tiny-dotnet/TinyNotes.exe');
    let read = 0;
    const said = await detailsOf({ size: bytes.length, read: async (at, n) => { read += n; return bytes.subarray(at, at + n); } });
    assert.equal(said['ProductVersion'] ?? said['FileVersion'], '1.2.3.0');
    assert.ok(read < 9_000 && read < bytes.length + 4_096, `${read} of ${bytes.length}`);
    assert.deepEqual(await detailsOf(source(new Uint8Array(5_000))), {});
  });

  it('adds what lies around an app to its map, and never what the app says itself', async () => {
    const files = (all: Record<string, string | Uint8Array>): ListedFiles => ({ list: () => Object.entries(all).map(([path, b]) => ({ path, bytes: b.length, beside: false })), read: async (f) => { const b = all[f]; return typeof b === 'string' ? b : null; }, source: (f) => { const b = all[f]; return b instanceof Uint8Array ? source(b) : null; } });
    const native = sample('tiny-native/tiny-notes.exe');
    /** The program's own details say 1.2.3. That Electron is in it stands at its end here. */
    const engine = Buffer.concat([sample('tiny-dotnet/TinyNotes.exe'), Buffer.from('Chrome/148.0.7778.97 Electron/42.0.1')]);
    const look = async (manifest: string, engines = [{ path: 'Notes.exe', source: source(engine) }], info: Source | null = null) => {
      const app = files({ 'package.json': manifest, 'main.js': 'require("electron").app.quit()', 'a.node': native });
      const made = (await firstLook(app, { name: 'app.asar', sha256: 'a', format: 'asar' }))!;
      return withMachineCode(made, app, { list: [{ path: 'Notes.exe', bytes: 9 }, { path: 'modules/b.node', bytes: native.length }], addons: [{ path: 'modules/b.node', source: source(native) }], engines, info, hushed: 2 }, 1);
    };
    const p = await look('{"name":"notes-core","main":"main.js"}');
    const addons = p.nodes.filter((n): n is NativeAddonNode => n.kind === 'native-addon');
    assert.deepEqual(addons.map((n) => [n.path, n.borrows!['KERNEL32.dll']!.includes('CreateFileW')]), [['a.node', true], ['../modules/b.node', true]]);
    assert.deepEqual([p.around!.map((f) => f.path), p.target.version, p.target.name], [['Notes.exe', 'modules/b.node'], '1.2.3', 'notes-core']);
    const told = await look('{"name":"notes","productName":"Notes","version":"9.0.0","main":"main.js"}');
    assert.deepEqual([told.target.version, told.target.about?.productName], ['9.0.0', 'Notes']);
    assert.deepEqual([p.target.runsOn, p.unlisted], [{ electron: '42.0.1', chromium: '148.0.7778.97', path: 'Notes.exe' }, { hushed: 3 }]);
    // Blind spots said that none were found, right beside a summary that named them.
    const found = p.findings.find((f) => f.category === 'native-addons')!;
    assert.deepEqual([found.status, found.count, found.notes], ['found', 2, []]);
    // A bigger program next to it that isn't Electron says nothing about this app, whatever it's called.
    const beside = await look('{"name":"notes-core","main":"main.js"}', [{ path: 'ffmpeg.exe', source: source(sample('tiny-dotnet/TinyNotes.exe')) }, { path: 'Notes.exe', source: source(engine) }]);
    assert.equal(beside.target.runsOn?.path, 'Notes.exe');
    const alone = await look('{"name":"notes-core","main":"main.js"}', [{ path: 'ffmpeg.exe', source: source(sample('tiny-dotnet/TinyNotes.exe')) }]);
    assert.deepEqual([alone.target.version, alone.target.about?.productName, alone.target.runsOn], [null, undefined, undefined]);
    const mac = await look('{"name":"notes-core","main":"main.js"}', [], source(new TextEncoder().encode('<plist><key>CFBundleName</key><string>Black &amp; White &#38; &amp;lt;</string><key>CFBundleShortVersionString</key> <string>7.1</string></plist>')));
    assert.deepEqual([mac.target.about?.productName, mac.target.version], ['Black & White & &lt;', '7.1']);
  });

  it('reads a module of any size, and keeps something of every library', async () => {
    const small = sample('tiny-native/tiny-notes.exe');
    const whole = (await borrowsOf(source(small)))!;
    assert.deepEqual([whole.borrows, whole.print], [borrowedBy(small), printOfBytes(small)]);
    // Over the size up to which a program is read whole, only its tables are.
    const big = new Uint8Array(50 * 1024 * 1024 + 3);
    big.set(small);
    const far = (await borrowsOf(source(big)))!;
    assert.deepEqual([far.borrows, far.print], [borrowedBy(small), printOfBytes(big)]);
    // Two files that nobody can read can still be told apart.
    const [one, other] = await Promise.all(['no program', 'no progrem'].map((t) => borrowsOf(source(new TextEncoder().encode(t)))));
    assert.ok(one!.borrows === undefined && one!.print !== other!.print);
  });

  it('gets nowhere with files made to trip it', () => {
    for (const make of [smallExe, smallElf]) {
      const bytes = new Uint8Array(make({ code: [0xc3] }));
      for (let i = 0; i < 400; i++) { const bad = bytes.slice(); for (let k = 0; k < 6; k++) bad[(i * 7919 + k * 104_729) % bad.length] = (i * 31 + k * 17) & 0xff; borrowedBy(bad); }
    }
  });
});
