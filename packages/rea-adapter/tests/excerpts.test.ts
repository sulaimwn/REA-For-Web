import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { Evidence, StudioNode, StudioProject } from '@rea-studio/schema';
import { openApp, withAppCode } from '../src/app-files.js';
import { withExcerpts } from '../src/excerpts.js';
import { toStudioProject } from '../src/index.js';

const fixtures = new URL('../../../../fixtures/', import.meta.url);
const sample = (path: string) => decodeURIComponent(new URL(`sample-apps/${path}`, fixtures).pathname).replace(/^\/(?=[A-Z]:)/u, '');
const project = () => toStudioProject(JSON.parse(readFileSync(new URL('samples/tiny-electron.asar.rea-7.2.0.json', fixtures), 'utf8')), { reaVersion: '7.2.0' });

/** A project whose only facts are these places. */
const places = (...at: [file: string, line: number, column: number, endLine: number, endColumn: number][]): StudioProject => {
  const base = project();
  const node = base.nodes.find((n) => n.kind === 'ipc-handler')!;
  const evidence = at.map(([file, line, column, endLine, endColumn]): Evidence => ({ ...node.evidence[0]!, location: { kind: 'source-range', file, start: { line, column }, end: { line: endLine, column: endColumn } } }));
  return { ...base, nodes: [{ ...node, evidence }], edges: [] };
};
const text = (files: Record<string, string>) => ({ read: async (f: string) => files[f] ?? null });

describe('the code behind an app’s facts', () => {
  it('is the same from an archive and from its folder, and matches the source', async () => {
    const [archive, folder] = await Promise.all([sample('tiny-electron.asar'), sample('tiny-electron')].map(async (path) => {
      const files = await openApp(path);
      try { return (await withExcerpts(project(), files)).excerpts!; } finally { await files.close(); }
    }));
    assert.deepEqual(archive, folder);
    assert.ok(archive!.length >= 5);
    for (const e of archive!) {
      const source = readFileSync(sample(`tiny-electron/${e.file}`), 'utf8').split(/\r?\n/u);
      assert.deepEqual(e.text.split('\n'), source.slice(e.line - 1, e.line - 1 + e.text.split('\n').length), e.file);
    }
    assert.ok(archive!.some((e) => e.file === 'src/main/notes-store.js' && e.text.includes('fs.writeFileSync(file(), JSON.stringify(notes));')));
  });

  it('keeps a few lines around each place, and joins pieces that meet', async () => {
    const file = Array.from({ length: 60 }, (_, i) => `line${i + 1}();`).join('\n');
    const { excerpts } = await withExcerpts(places(['a.js', 10, 0, 10, 8], ['a.js', 15, 0, 15, 8], ['a.js', 40, 0, 40, 8]), text({ 'a.js': file }));
    assert.deepEqual(excerpts!.map((e) => [e.line, e.text.split('\n').length]), [[7, 12], [37, 7]]);
  });

  it('cuts minified code to what’s around the place, and says where it is cut', async () => {
    const file = `/* banner */\n${'a'.repeat(50_000)}ipcMain.handle("save",s)${'b'.repeat(50_000)}`;
    const { excerpts } = await withExcerpts(places(['main.js', 2, 50_000, 2, 50_024]), text({ 'main.js': file }));
    assert.equal(excerpts!.length, 1);
    const [e] = excerpts!;
    assert.deepEqual([e!.line, e!.column, e!.cut], [2, 49_840, true]);
    assert.equal(e!.text.slice(160, 184), 'ipcMain.handle("save",s)');
    assert.equal(e!.text.length, 160 + 24 + 160);
  });

  it('counts lines the way JavaScript does', async () => {
    const { excerpts } = await withExcerpts(places(['a.js', 4, 0, 4, 4]), text({ 'a.js': 'one\r\ntwo\rthree\u2028four\n' }));
    assert.equal(excerpts![0]!.text, 'one\ntwo\nthree\nfour');
  });

  it('keeps the most telling places when there’s too much', async () => {
    const app = project();
    const [handler, imported] = [app.nodes.find((n) => n.kind === 'ipc-handler')!, app.nodes.find((n) => n.kind === 'external-module')!];
    const at = (n: StudioNode, file: string) => ({ ...n, evidence: [{ ...n.evidence[0]!, location: { kind: 'source-range' as const, file, start: { line: 1, column: 0 }, end: { line: 1, column: 5 } } }] });
    const both = { ...app, nodes: [at(imported, 'import.js'), at(handler, 'handler.js')], edges: [] } as StudioProject;
    const { excerpts } = await withExcerpts(both, text({ 'import.js': 'x'.repeat(300), 'handler.js': 'y'.repeat(300) }), { total: 400 });
    assert.deepEqual(excerpts!.map((e) => e.file), ['handler.js']);
  });

  it('leaves a project alone when nothing can be read, and ignores places that aren’t in the file', async () => {
    const app = project();
    assert.equal(await withExcerpts(app, text({})), app);
    const odd = places(['a.js', 99, 0, 99, 5], ['a.js', 0, 0, 0, 0], ['a.js', 2, 0, 1, 0]);
    assert.equal((await withExcerpts(odd, text({ 'a.js': 'only line' }))).excerpts, undefined);
  });
});

describe('reading an app’s files', () => {
  let dir: string;
  before(async () => { dir = await mkdtemp(join(tmpdir(), 'rea-excerpts-')); });
  after(() => rm(dir, { recursive: true, force: true }));

  it('never leaves the app’s folder', async () => {
    await mkdir(join(dir, 'app', 'sub'), { recursive: true });
    await writeFile(join(dir, 'secret.txt'), 'secret');
    await writeFile(join(dir, 'app', 'sub', 'a.js'), 'inside');
    const links = await symlink(join(dir, 'secret.txt'), join(dir, 'app', 'link.js')).then(() => true, () => false);
    const files = await openApp(join(dir, 'app'));
    assert.equal(await files.read('sub/a.js'), 'inside');
    for (const path of ['../secret.txt', 'sub/../../secret.txt', join(dir, 'secret.txt'), '', '.', 'sub', 'missing.js', 'a\0b']) assert.equal(await files.read(path), null, path);
    if (links) assert.equal(await files.read('link.js'), null);
    await files.close();
  });

  /** An archive with this listing in front of these bytes. */
  const archive = async (name: string, listing: unknown, bytes = '') => {
    const json = Buffer.from(JSON.stringify(listing));
    const head = Buffer.alloc(16);
    head.writeUInt32LE(4, 0);
    head.writeUInt32LE(json.length + 8, 4);
    head.writeUInt32LE(json.length + 4, 8);
    head.writeUInt32LE(json.length, 12);
    await writeFile(join(dir, name), Buffer.concat([head, json, Buffer.from(bytes)]));
    return join(dir, name);
  };

  it('gives nothing for odd entries in an archive', async () => {
    const files = await openApp(await archive('odd.asar', { files: {
      'good.js': { size: 4, offset: '0' }, 'beside.js': { size: 4, unpacked: true }, 'huge.js': { size: 10 ** 12, offset: '0' }, 'short.js': { size: 400, offset: '0' },
      'negative.js': { size: -1, offset: '0' }, 'number.js': { size: 4, offset: 0 }, 'link.js': { link: 'good.js' }, folder: { files: { 'in.js': { size: 2, offset: '2' } } }, nothing: null,
    } }, 'abcd'));
    assert.equal(await files.read('good.js'), 'abcd');
    assert.equal(await files.read('folder/in.js'), 'cd');
    for (const path of ['beside.js', 'huge.js', 'short.js', 'negative.js', 'number.js', 'link.js', 'folder', 'nothing', 'nothing/x', '__proto__', 'constructor/name', 'good.js/x', '']) assert.equal(await files.read(path), null, path);
    await files.close();
  });

  it('leaves the map as it is when the app can’t be read', async () => {
    const app = project();
    assert.equal(await withAppCode(app, join(dir, 'gone.asar')), app);
    assert.ok((await withAppCode(app, sample('tiny-electron.asar'))).excerpts!.length > 0);
  });

  it('refuses a file that isn’t an archive', async () => {
    await writeFile(join(dir, 'plain.asar'), 'not an archive at all');
    await assert.rejects(openApp(join(dir, 'plain.asar')));
    await writeFile(join(dir, 'empty.asar'), '');
    await assert.rejects(openApp(join(dir, 'empty.asar')));
  });
});
