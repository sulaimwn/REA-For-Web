// The app in a folder on this computer: every way that Electron apps lie on a disk, made here with small files.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { after, describe, it } from 'node:test';
import { openListed } from '../src/app-files.js';
import { aroundApp, findAppIn, SeveralApps } from '../src/app-folder.js';

const work = mkdtempSync(join(tmpdir(), 'app-folder-'));
after(() => rmSync(work, { recursive: true, force: true }));

/** An archive of these files. Those in `outside` are only listed: they lie next to it. */
function asar(files: Record<string, string>, outside: Record<string, string> = {}): Buffer {
  const tree: { files: Record<string, unknown> } = { files: {} };
  const bodies: Buffer[] = [];
  let offset = 0;
  const put = (path: string, entry: unknown) => {
    const parts = path.split('/');
    let at = tree;
    for (const p of parts.slice(0, -1)) at = (at.files[p] ??= { files: {} }) as typeof tree;
    at.files[parts.at(-1)!] = entry;
  };
  for (const [path, text] of Object.entries(files)) { const body = Buffer.from(text); put(path, { size: body.length, offset: String(offset) }); offset += body.length; bodies.push(body); }
  for (const [path, text] of Object.entries(outside)) put(path, { size: Buffer.byteLength(text), unpacked: true });
  const json = Buffer.from(JSON.stringify(tree));
  const padded = Math.ceil(json.length / 4) * 4;
  const head = Buffer.alloc(16 + padded);
  [4, 8 + padded, 4 + padded, json.length].forEach((v, i) => head.writeUInt32LE(v, i * 4));
  json.copy(head, 16);
  return Buffer.concat([head, ...bodies]);
}
const app = (name: string, version: string, more: Record<string, string> = {}) => asar({ 'package.json': JSON.stringify({ name, version, main: 'main.js' }), 'main.js': 'require("electron")', ...more });
let n = 0;
/** A folder with these files in it. */
function folder(files: Record<string, string | Buffer>): string {
  const root = join(work, `f${n++}`);
  for (const [path, body] of Object.entries(files)) { const at = join(root, path); mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, body); }
  return root;
}
const found = async (root: string) => { const a = await findAppIn(root); const short = (p: string | null) => p && relative(root, p).split(sep).join('/'); return a && [short(a.path), short(a.home?.folder.path ?? null), ...(a.home?.release ? [a.home.release.name] : [])]; };

describe('the app in a folder', () => {
  it('is the folder itself, or the archive under resources', async () => {
    assert.deepEqual(await found(folder({ 'package.json': '{"name":"a"}', 'main.js': '' })), ['', null]);
    assert.deepEqual(await found(folder({ 'A.exe': 'MZ', 'icudtl.dat': '', 'resources/app.asar': app('a', '1.0.0') })), ['resources/app.asar', '']);
    assert.deepEqual(await found(folder({ 'A.exe': 'MZ', 'resources.pak': '', 'resources/app/package.json': '{"name":"a","version":"1.0.0"}', 'resources/app/main.js': '' })), ['resources/app', '']);
    assert.equal(await findAppIn(folder({ 'notes.txt': 'nothing here', 'locales/app.asar': app('a', '1.0.0') })), null);
  });

  it('is the newest of several releases, by what they say of themselves', async () => {
    const releases = { 'app-1.9.0/resources/app.asar': app('a', '1.9.0'), 'app-1.10.0/resources/app.asar': app('a', '1.10.0'), 'app-1.10.0/icudtl.dat': '', 'app-1.2.0/resources/app.asar': app('a', '1.2.0') };
    assert.deepEqual(await found(folder({ 'Update.exe': 'MZ', ...releases })), ['app-1.10.0/resources/app.asar', 'app-1.10.0']);
    // One that doesn't say goes by the folder that it's in.
    assert.deepEqual(await found(folder({ 'app-2.0.1/resources/app/package.json': '{}', 'app-2.0.0/resources/app/package.json': '{}' })), ['app-2.0.1/resources/app', null]);
  });

  it('isn’t picked for anyone when there are several, and never taken for an older release of another', async () => {
    const root = folder({ 'Chat/resources/app.asar': app('chat', '5.2.0'), 'Painter/resources/app.asar': app('painter', '3.1.0'), 'Painter/old/x.txt': '' });
    await assert.rejects(findAppIn(root), (e: unknown) => e instanceof SeveralApps && /chat \(Chat\/resources\), painter \(Painter\/resources\)/u.test(e.message));
  });

  it('is the release in a folder of its own, where the program lies above', async () => {
    const release = (v: string) => ({ [`${v}/icudtl.dat`]: 'x', [`${v}/ffmpeg.dll`]: 'x', [`${v}/resources/app/package.json`]: `{"name":"code","version":"${v}"}` });
    const root = folder({ 'Code.exe': Buffer.alloc(41_000_000), 'bin/code.cmd': 'x', 'unins000.exe': 'x', ...release('1.140.0'), ...release('1.141.0') });
    assert.deepEqual(await found(root), ['1.141.0/resources/app', '', '1.141.0']);
    // The other release has the same files once more, and isn't this one's.
    assert.deepEqual((await aroundApp((await findAppIn(root))!))!.list.map((f) => f.path).sort(), ['1.141.0/ffmpeg.dll', '1.141.0/icudtl.dat', 'Code.exe', 'bin/code.cmd', 'unins000.exe']);
    assert.deepEqual((await aroundApp((await findAppIn(root))!))!.engines.map((e) => e.path), ['Code.exe']);
  });

  it('is one of the two in a universal Mac app, not the tiny one that picks', async () => {
    const root = folder({
      'A.app/Contents/Info.plist': '<plist/>', 'A.app/Contents/Resources/app.asar': asar({ 'package.json': '{"name":"a"}', 'index.js': 'process.arch' }),
      'A.app/Contents/Resources/app-x64.asar': app('a', '3.0.0'), 'A.app/Contents/Resources/app-arm64.asar': app('a', '3.0.0'),
    });
    const [path, home] = (await found(root))! as [string, string];
    assert.match(path!, /^A\.app\/Contents\/Resources\/app-(?:x64|arm64)\.asar$/u);
    assert.equal(home, 'A.app');
  });

  it('is the module with the code where the archive only shows a start-up screen', async () => {
    const root = folder({ 'app-1.0.9/resources/app.asar': app('discord', '0.0.1'), 'app-1.0.9/modules/discord_desktop_core-1/discord_desktop_core/core.asar': app('core', '0.0.2'), 'app-1.0.9/icudtl.dat': 'x', 'app-1.0.9/modules/voice/voice.node': 'x' });
    assert.deepEqual(await found(root), ['app-1.0.9/modules/discord_desktop_core-1/discord_desktop_core/core.asar', 'app-1.0.9']);
    assert.deepEqual((await aroundApp((await findAppIn(root))!))!.list.map((f) => f.path).sort(), ['icudtl.dat', 'modules/voice/voice.node'], 'and that isn’t among the rest of the folder');
  });

  it('is in the archive next to app.asar when that only starts it, under the starter’s name', async () => {
    const big = (name: string, version: string) => app(name, version, { 'app.js': 'x'.repeat(600_000) });
    const root = folder({ 'Notes.exe': 'MZ', 'icudtl.dat': 'x', 'resources/app.asar': app('notes', '1.2.0'), 'resources/notes.asar': big('notes-dev', '1.2.0') });
    assert.deepEqual(await found(root), ['resources/notes.asar', '']);
    assert.deepEqual((await aroundApp((await findAppIn(root))!))!.list.map((f) => f.path).sort(), ['Notes.exe', 'icudtl.dat']);
    // One without a package.json is some data of the app's, and one that isn't much bigger is another part of it.
    assert.deepEqual(await found(folder({ 'resources/app.asar': app('a', '1.0.0'), 'resources/pages.asar': asar({ 'all.js': 'x'.repeat(600_000) }), 'resources/more.asar': app('more', '1.0.0') })), ['resources/app.asar', null]);
  });

  it('reads the files that lie next to an archive as part of it', async () => {
    const root = folder({ 'app.asar': asar({ 'package.json': '{"name":"a"}' }, { 'lib/deep.js': 'let deep;', 'gone.js': 'x' }), 'app.asar.unpacked/lib/deep.js': 'let deep;' });
    const files = await openListed(join(root, 'app.asar'));
    try {
      assert.deepEqual(files.list().map((f) => f.path).sort(), ['gone.js', 'lib/deep.js', 'package.json']);
      assert.equal(await files.read('lib/deep.js'), 'let deep;');
      assert.equal(await files.read('gone.js'), null);
      assert.equal(files.source!('../../outside.js'), null);
    } finally { await files.close(); }
  });
});

describe('what else is in an app’s folder', () => {
  it('is listed for a folder with Electron in it, without the code and without what looks secret', async () => {
    const root = folder({
      'A.exe': 'MZ', 'icudtl.dat': 'x', 'locales/en-US.pak': 'x', 'resources/app.asar': app('a', '1.0.0'), 'resources/app.asar.unpacked/b.node': 'x', 'resources/tool.exe': 'MZ', 'resources/my-token.txt': 'x', '.env': 'x', 'plugins/credential-reader.node': 'x', 'data/server.key': 'x', 'data/prod.env': 'x', 'data/id_ed25519': 'x',
    });
    const around = (await aroundApp((await findAppIn(root))!))!;
    // A program's name hides nothing: those are the ones most worth a look.
    assert.deepEqual(around.list.map((f) => f.path).sort(), ['A.exe', 'icudtl.dat', 'locales/en-US.pak', 'plugins/credential-reader.node', 'resources/tool.exe']);
    assert.equal(around.hushed, 5);
    assert.ok(around.list.every((f) => f.bytes > 0));
  });

  it('is everything in a resources folder that was given by itself', async () => {
    const root = join(folder({ 'resources/app.asar': app('a', '1.0.0'), 'resources/app.asar.unpacked/a.node': 'x', 'resources/hook.node': 'x', 'resources/icon.png': 'x' }), 'resources');
    assert.deepEqual((await aroundApp((await findAppIn(root))!))!.list.map((f) => f.path).sort(), ['hook.node', 'icon.png']);
  });

  it('is nobody’s business in any other folder', async () => {
    const root = folder({ 'holiday.jpg': 'x', 'other.exe': 'MZ', 'resources/app.asar': app('a', '1.0.0') });
    assert.equal(await aroundApp((await findAppIn(root))!), null);
    assert.equal(await aroundApp({ path: join(root, 'resources/app.asar'), home: null }), null);
  });
});
