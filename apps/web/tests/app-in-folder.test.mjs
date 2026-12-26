// Folders the way people have them: several apps in one, files that nobody can open, and names that are nobody's business.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileInside, findInDroppedFolder, packFolder } from '../lib/app-in-folder.ts';
import { asar, folder, readAsar } from './apps.ts';

const app = (name, version, more = {}) => ({ 'icudtl.dat': 'x', [`${name}.exe`]: 'x', resources: { 'app.asar': asar({ 'package.json': JSON.stringify({ name: name.toLowerCase(), productName: name, version, main: 'main.js' }), 'main.js': `${name} ${version}` }) }, ...more });
const says = async (found) => (await readAsar(found.file))['main.js'];
/** The same folder, where these can't be opened: `list` for folders, `file` for files. */
const locked = (dir, names) => {
  const wrap = (e) => (e.isDirectory ? { ...e, name: e.name, isDirectory: true, isFile: false, getFile: e.getFile, getDirectory: e.getDirectory, createReader: () => {
    if (names.includes(e.name)) return { readEntries: (_, no) => no(new DOMException('No.', 'NotReadableError')) };
    const reader = e.createReader();
    return { readEntries: (ok, no) => reader.readEntries((all) => ok(all.map(wrap)), no) };
  } } : { ...e, name: e.name, isDirectory: false, isFile: true, file: (ok, no) => (names.includes(e.name) ? no(new DOMException('Too long.', 'NotFoundError')) : e.file(ok, no)) });
  return wrap(dir);
};

describe('a folder with several apps in it', () => {
  const programs = folder('Programs', { Chat: app('Chat', '5.2.0'), Painter: app('Painter', '3.1.0', { plugins: { 'brush.node': 'x' } }) });

  it('asks which one is meant, and hands over all that belongs to it', async () => {
    const { of, apps } = await findInDroppedFolder(programs);
    assert.deepEqual([of, apps.map((a) => a.label)], ['desktop', ['Chat 5.2.0', 'Painter 3.1.0']]);
    const painter = await apps[1].take();
    assert.equal(await says(painter), 'Painter 3.1.0');
    assert.equal(painter.older, undefined, 'another app is no earlier version of it');
    assert.ok((await painter.around.rest()).files.has('plugins/brush.node'));
    assert.equal(await (await fileInside(painter, '../plugins/brush.node')).text(), 'x');
  });

  it('has each app’s own release before', async () => {
    const { apps } = await findInDroppedFolder(folder('Programs', { a: app('Chat', '5.2.0'), b: app('Chat', '5.1.0'), c: app('Painter', '3.1.0') }));
    const chat = await apps[0].take();
    assert.deepEqual([await says(chat), chat.older.version, await says(await chat.older.take())], ['Chat 5.2.0', '5.1.0', 'Chat 5.1.0']);
  });
});

describe('a folder with things in it that can’t be opened', () => {
  it('still gives its app', async () => {
    const found = await findInDroppedFolder(locked(folder('Notes', { 'System Volume Information': { x: 'x' }, app: app('Notes', '1.0.0') }), ['System Volume Information']));
    assert.equal(await says(found), 'Notes 1.0.0');
  });

  it('leaves those out of a project, and says which they are', async () => {
    const project = folder('notes', { 'package.json': '{"name":"notes","main":"main.js"}', 'main.js': 'one', src: { 'much-too-long.js': 'x', 'a.js': 'two' }, private: { 'b.js': 'x' } });
    const found = await packFolder(locked(project, ['much-too-long.js', 'private']), 'notes.asar');
    assert.deepEqual(await readAsar(found.file), { 'package.json': '{"name":"notes","main":"main.js"}', 'main.js': 'one', 'src/a.js': 'two' });
    assert.deepEqual([found.unread, found.missing, found.packed.sent], [['private/', 'src/much-too-long.js'], [], ['main.js', 'package.json', 'src/a.js']]);
  });

  it('says so when it’s the whole folder', async () => {
    await assert.rejects(findInDroppedFolder(locked(folder('Notes', { 'a.js': 'x' }), ['Notes'])), /couldn’t look into Notes\. .* picks a folder/u);
  });
});

describe('names in a folder', () => {
  it('are counted and not told when they sound private, unless they’re programs', async () => {
    const found = await findInDroppedFolder(folder('Notes', app('Notes', '1.0.0', { plugins: { 'credential-reader.node': 'x', 'token-broker.dll': 'x' }, secrets: { 'helper.exe': 'x', 'diary.txt': 'x' }, data: { 'prod.env': 'x', 'server.key': 'x', 'tokenizer.json': 'x' } })));
    const { files, hushed } = await found.around.rest();
    assert.deepEqual([...files.keys()].sort(), ['Notes.exe', 'data/tokenizer.json', 'icudtl.dat', 'plugins/credential-reader.node', 'plugins/token-broker.dll', 'secrets/helper.exe']);
    assert.equal(hushed, 3);
  });

  it('keep a project’s keys at home, and leave its code alone', async () => {
    const found = await packFolder(folder('notes', { 'package.json': '{}', 'aws-secrets.js': 'x', 'config.secret.ts': 'x', 'secrets.js': 'x', 'url-without-credentials.ts': 'x', 'reset-password.tsx': 'x', 'credential-helper.ts': 'x', 'secretary.js': 'x' }), 'notes.asar');
    assert.deepEqual(found.packed.kept, ['aws-secrets.js', 'config.secret.ts', 'secrets.js']);
    assert.equal(found.beside.hushed, 3);
  });
});

describe('a big folder', () => {
  const deep = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, { 'index.js': 'x', 'readme.md': 'x' }]));
  it('says how far the search is, and can be stopped', async () => {
    const seen = [];
    const root = () => folder('notes', { 'package.json': '{}', node_modules: deep(300) });
    await findInDroppedFolder(root(), { onSeen: (n) => seen.push(n) });
    assert.ok(seen.length > 5 && seen.at(-1) === 900 && seen.every((n, i) => i === 0 || n >= seen[i - 1]), seen.join());
    const abort = new AbortController();
    await assert.rejects(findInDroppedFolder(root(), { signal: abort.signal, onSeen: (n) => { if (n > 300) abort.abort(); } }), { name: 'AbortError' });
  });
});
