// Folders the way people have them: several apps in one, files that nobody can open, and names that are nobody's business.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileInside, findInDroppedFolder, findInPackage, packFolder } from '../lib/app-in-folder.ts';
import { folderEntry, treeOf } from '../lib/folder-entry.ts';
import { asar, folder, readAsar, UNPACKED } from './apps.ts';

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

describe('packages for npm', () => {
  const pack = (name, version = '1.0.0', more = {}, manifest = {}) => ({ 'package.json': JSON.stringify({ name, version, main: 'main.js', ...manifest }), 'main.js': `${name} ${version}`, ...more });

  it('are found wherever npm puts them, by the folder and not by what they say', async () => {
    const { of, apps } = await findInDroppedFolder(folder('node_modules', {
      '.bin': { x: 'x' }, '.package-lock.json': '{}', a: pack('a', '1.0.0', { node_modules: { b: pack('b', '1.0.0'), c: pack('c') } }), b: pack('b', '2.0.0', {}, { scripts: { postinstall: 'node main.js' } }),
      '@me': { d: pack('@me/d') }, 'no-package': { 'x.js': 'x' }, broken: { 'package.json': '{' }, liar: pack('a'),
    }));
    assert.deepEqual([of, apps.map((x) => x.label)], ['package', ['@me/d 1.0.0', 'a 1.0.0', 'b 2.0.0', 'b 1.0.0', 'broken', 'c 1.0.0', 'liar 1.0.0']]);
    assert.deepEqual(apps.map((x) => [x.manifest.installs.length, x.manifest.as]).filter(([n, as]) => n || as), [[1, undefined], [0, 'liar']]);
    // What's in the folder of one has a map of its own.
    const a = await apps[1].take();
    assert.deepEqual([a.isPackage, a.isExtension, a.installedAs, a.packed.sent, a.packed.kept], [true, true, 'a', ['main.js', 'package.json'], ['node_modules/']]);
    // pnpm has each in a folder of its own, next to links to those that it needs.
    const { apps: theirs } = await findInDroppedFolder(folder('node_modules', { '.pnpm': { 'e@1.0.0': { node_modules: { e: pack('e'), f: pack('f') } }, '@me+f@2.0.0(e@1.0.0)': { node_modules: { '@me': { f: pack('@me/f', '2.0.0') }, e: pack('e') } }, node_modules: { e: pack('e') } }, e: pack('e') }));
    assert.deepEqual(theirs.map((x) => x.label), ['@me/f 2.0.0', 'e 1.0.0']);
  });

  it('come out of npm’s archive whole, with commands that have no ending', async () => {
    const inside = folder('esbuild-1.0.0', { package: pack('esbuild', '1.0.0', { bin: { esbuild: '#!/usr/bin/env node', notes: 'x' }, 'token-store.js': 'x', 'helper.exe': 'x', 'binding.gyp': 'x', 'data.dat': 'x', 'other.dat': 'x' }, { bin: { esbuild: 'bin/esbuild' }, scripts: { postinstall: 'node ./data.dat' } }) });
    const found = await findInPackage({ folder: inside, main: null, isPublished: true });
    assert.deepEqual([found.isPackage, found.packed.sent, found.packed.kept], [true, ['bin/esbuild', 'bin/notes', 'binding.gyp', 'data.dat', 'main.js', 'package.json', 'token-store.js'], ['helper.exe', 'other.dat']]);
    // A project of somebody's own keeps what's private to itself.
    const own = await findInDroppedFolder(folder('notes', pack('notes', '1.0.0', { 'secrets.js': 'x', bin: { notes: 'x' } }, { bin: 'bin/notes' })));
    assert.deepEqual([own.isPackage, own.packed.sent, own.beside.hushed], [undefined, ['bin/notes', 'main.js', 'package.json'], 1]);
  });
});

describe('a browser extension', () => {
  const ID = ['abcdefghijklmnopabcdefghijklmnop', 'ponmlkjihgfedcbaponmlkjihgfedcba'];
  const one = (name, version, more = {}) => ({ 'manifest.json': JSON.stringify({ manifest_version: 3, name: '__MSG_name__', version, default_locale: 'en', background: { service_worker: 'bg.js' } }), 'bg.js': `${name} ${version}`, _locales: { en: { 'messages.json': JSON.stringify({ name: { message: name } }) } }, ...more });

  it('goes in whole, with its manifest, its names and all of its code', async () => {
    const found = await findInDroppedFolder(folder('build', one('Notes', '1.0', { 'package.json': '{"name":"notes"}', 'passwords.js': 'its own code', 'icon.png': 'x', '.env': 'KEY=1', data: { 'rules.json': '[]' } })));
    assert.deepEqual(Object.keys(await readAsar(found.file)).sort(), ['_locales/en/messages.json', 'bg.js', 'manifest.json', 'package.json', 'passwords.js']);
    assert.deepEqual([found.file.name, found.packed.kept, found.beside.hushed], ['Notes.asar', ['.env', 'data/rules.json', 'icon.png'], 1]);
    // A website can have a manifest.json, too.
    const site = await findInDroppedFolder(folder('site', { 'package.json': '{"name":"site"}', 'manifest.json': '{"name":"Site","start_url":"/"}', 'main.js': 'x' }));
    assert.deepEqual(Object.keys(await readAsar(site.file)).sort(), ['main.js', 'package.json']);
  });

  it('is found where a browser keeps it, in its newest version', async () => {
    const versions = { '1.9.0_0': one('Notes', '1.9.0'), '1.10.0_0': one('Notes', '1.10.0'), Temp: {} };
    const found = await findInDroppedFolder(folder(ID[0], versions));
    assert.deepEqual([(await readAsar(found.file))['bg.js'], found.older.version, (await readAsar((await found.older.take()).file))['bg.js']], ['Notes 1.10.0', '1.9.0', 'Notes 1.9.0']);
    const { of, apps } = await findInDroppedFolder(folder('Extensions', { [ID[1]]: { '2.0_0': one('Reader', '2.0') }, [ID[0]]: versions, Temp: { x: 'x' } }));
    assert.deepEqual([of, apps.map((a) => a.label)], ['extension', ['Notes 1.10.0', 'Reader 2.0']]);
    assert.equal((await readAsar((await apps[1].take()).file))['bg.js'], 'Reader 2.0');
    assert.deepEqual(apps.map((a) => a.manifest.version), ['1.10.0', '2.0']);
  });

  it('is found in the files that Firefox keeps, which are only open while they’re read', async () => {
    let open = 0;
    const packs = { 'notes@example.net.xpi': one('Notes', '1.0'), '{0a1b}.xpi': one('Reader', '2.0'), 'broken.xpi': null, 'words.xpi': { 'readme.txt': 'x' } };
    const unpack = async (file) => { const inside = packs[file.name]; if (!inside) throw new Error('damaged'); open++; return { folder: folder(file.name, inside), rest: () => { open--; } }; };
    const kept = folder('extensions', { ...Object.fromEntries(Object.keys(packs).map((name) => [name, 'x'])), staged: {} });
    const { of, apps } = await findInDroppedFolder(kept, { unpack });
    assert.deepEqual([of, apps.map((a) => [a.label, a.manifest.isForFirefox]), open], ['extension', [['Notes 1.0', true], ['Reader 2.0', true]], 0]);
    assert.equal((await readAsar((await apps[0].take()).file))['bg.js'], 'Notes 1.0');
    // Any other folder may have one of them lying around.
    assert.equal(await findInDroppedFolder(folder('Downloads', { 'notes@example.net.xpi': 'x', 'letter.txt': 'x' }), { unpack }), null);
    delete packs['{0a1b}.xpi'];
    assert.equal((await findInDroppedFolder(kept, { unpack })).file.name, 'Notes.asar');
  });
});

describe('an extension of a code editor', () => {
  const one = (name, version, more = {}) => ({ 'package.json': JSON.stringify({ name: name.toLowerCase(), publisher: 'me', displayName: '%name%', version, engines: { vscode: '^1.90.0' }, main: 'main.js' }), 'package.nls.json': JSON.stringify({ name }), 'main.js': `${name} ${version}`, ...more });
  const kept = { 'me.notes-1.9.0': one('Notes', '1.9.0'), 'me.notes-1.10.0': one('Notes', '1.10.0'), 'me.reader-2.0.0-win32-x64': one('Reader', '2.0.0', { bin: { 'reader.exe': 'x' } }), 'extensions.json': '[]', '.obsolete': '{}' };

  it('goes in with its names, and says what else came with it', async () => {
    const found = await findInDroppedFolder(folder('notes', one('Notes', '1.0.0', { bin: { 'notes.exe': 'x' }, 'icon.png': 'x' })));
    assert.deepEqual([found.file.name, found.isExtension, Object.keys(await readAsar(found.file)).sort()], ['Notes.asar', true, ['main.js', 'package.json', 'package.nls.json']]);
    assert.deepEqual((await found.beside.list()).map((f) => f.path).sort(), ['bin/notes.exe', 'icon.png']);
  });

  it('is found where an editor keeps it, in its newest version', async () => {
    // The folder itself, and the one that it's in.
    for (const where of [folder('extensions', kept), folder('.vscode', { extensions: kept, 'argv.json': '{}' })]) {
      const { of, apps } = await findInDroppedFolder(where);
      assert.deepEqual([of, apps.map((a) => [a.label, a.manifest.id])], ['extension', [['Notes 1.10.0', 'me.notes'], ['Reader 2.0.0', 'me.reader']]]);
      const notes = await apps[0].take();
      assert.deepEqual([(await readAsar(notes.file))['main.js'], notes.older.version, (await readAsar((await notes.older.take()).file))['main.js']], ['Notes 1.10.0', '1.9.0', 'Notes 1.9.0']);
    }
  });

  it('comes out of its package, and isn’t taken for the program it brings along', async () => {
    const inside = folder('notes.vsix', { 'extension.vsixmanifest': '<x/>', '[Content_Types].xml': '<x/>', extension: one('Notes', '1.0.0', { bin: { 'notes.exe': 'x' } }) });
    assert.equal((await findInDroppedFolder(inside)).file.name, 'Notes.asar');
    const packs = { 'a.vsix': inside, 'b.vsix': folder('b.vsix', { 'extension.vsixmanifest': '<x/>', extension: one('Reader', '2.0.0') }) };
    const { apps } = await findInDroppedFolder(folder('Downloads', { 'a.vsix': 'x', 'b.vsix': 'x' }), { unpack: async (file) => ({ folder: packs[file.name], rest: () => {} }) });
    assert.deepEqual(apps.map((a) => a.label), ['Notes 1.0.0', 'Reader 2.0.0']);
    // Any other project may be called the same as its folder.
    assert.equal((await findInDroppedFolder(folder('extensions', { 'package.json': '{"name":"x","engines":{"node":">=20"}}', 'x.js': '1' }))).isExtension, undefined);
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

describe('what an installer holds', () => {
  /** A package with these files. `read`: which of them were asked for. */
  const packed = (files) => {
    const read = [];
    const inside = Object.entries(files).map(([path, body]) => [path, { size: typeof body === 'number' ? body : body.length, lastModified: 1, file: async () => { read.push(path); if (typeof body === 'number') throw new Error(`${path} wasn’t needed`); return new File([body], path.split('/').at(-1), { lastModified: 1 }); } }]);
    return { folder: folderEntry('Notes-Setup-1.0.0', treeOf(inside)), read };
  };
  const code = asar({ 'package.json': '{"name":"notes","version":"1.0.0","main":"main.js"}', 'main.js': 'one', 'a.node': UNPACKED });

  it('is only unpacked where it’s needed: the app’s code, and nothing around it', async () => {
    const { folder, read } = packed({ 'Notes.exe': 200_000_000, 'icudtl.dat': 9_000_000, 'locales/en.pak': 5, 'resources/app.asar': code, 'resources/app.asar.unpacked/a.node': 'native', 'resources/tool.exe': 7 });
    const found = await findInPackage({ folder, main: null });
    assert.deepEqual(await readAsar(found.file), { 'package.json': '{"name":"notes","version":"1.0.0","main":"main.js"}', 'main.js': 'one', 'a.node': 'native' });
    const { files } = await found.around.rest();
    assert.deepEqual([...files].map(([path, { size }]) => [path, size]).sort(), [['Notes.exe', 200_000_000], ['icudtl.dat', 9_000_000], ['locales/en.pak', 5], ['resources/tool.exe', 7]]);
    assert.deepEqual([...new Set(read)].sort(), ['resources/app.asar', 'resources/app.asar.unpacked/a.node']);
  });

  it('can lie in one folder after another, and a Mac app stays whole', async () => {
    const deep = await findInPackage({ ...packed({ 'ProgramFiles64Folder/Notes/resources.pak': 'x', 'ProgramFiles64Folder/Notes/resources/app.asar': code }), main: null });
    assert.deepEqual([...(await deep.around.rest()).files.keys()], ['resources.pak']);
    const project = await findInPackage({ ...packed({ 'notes-main/package.json': '{"name":"notes"}', 'notes-main/index.js': 'x' }), main: null });
    assert.deepEqual(Object.keys(await readAsar(project.file)), ['index.js', 'package.json']);
    const mac = await findInPackage({ ...packed({ 'Notes.app/Contents/Info.plist': 'x', 'Notes.app/Contents/Resources/app.asar': code }), main: null });
    assert.deepEqual([...(await mac.around.rest()).files.keys()], ['Contents/Info.plist']);
  });

  it('has a program of its own when it’s no Electron app, with everything next to it', async () => {
    const windows = packed({ 'Notes/notes.exe': 'MZ', 'Notes/lib/a.dll': 5, '$TEMP/x.dll': 5 });
    const found = await findInPackage({ folder: windows.folder, main: 'Notes/notes.exe' });
    assert.deepEqual([found.file.name, [...(await found.around.rest()).files.keys()].sort()], ['notes.exe', ['lib/a.dll', 'notes.exe']]);
    // On Linux an app’s files are all over the place, and all of the package is the app’s.
    const linux = await findInPackage({ folder: packed({ 'usr/bin/notes': 'x', 'usr/share/notes/help.txt': 5 }).folder, main: 'usr/bin/notes' });
    assert.deepEqual([...(await linux.around.rest()).files.keys()].sort(), ['usr/bin/notes', 'usr/share/notes/help.txt']);
    const mac = await findInPackage({ folder: packed({ 'Notes.app/Contents/MacOS/Notes': 'x', 'Notes.app/Contents/Info.plist': 5, 'Read me.txt': 5 }).folder, main: 'Notes.app/Contents/MacOS/Notes' });
    assert.deepEqual([...(await mac.around.rest()).files.keys()].sort(), ['Contents/Info.plist', 'Contents/MacOS/Notes']);
  });
});
