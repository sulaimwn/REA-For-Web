// Telling what a picked file is before it's sent, so nobody spends one of a day's uploads on an installer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { dropped, nameOf, pickedFolder } from '../lib/dropped.ts';
import { fileInside, findInDroppedFolder, partsTogether } from '../lib/app-in-folder.ts';
import { identifyUpload, isReadableHere, openUp } from '../lib/identify-upload.ts';
import { readApp } from '../lib/read-app.ts';
import { asar, dotnetStarter, elf, file, folder, macho, readAsar, u32, universal, UNPACKED, zip } from './apps.ts';

const sample = (path) => readFileSync(new URL(`../../../fixtures/sample-apps/${path}`, import.meta.url));
const bytesOf = async (f) => Buffer.from(await f.arrayBuffer());
const PACKAGE = '{"name":"notes","main":"main.js"}';

describe('a picked file', () => {
  const cases = [
    ['our Electron sample', sample('tiny-electron.asar'), 'app.asar', 'asar', 'ok'],
    ['our .NET sample', sample('tiny-dotnet/TinyNotes.exe'), 'TinyNotes.exe', 'dotnet', 'ok'],
    ['our Windows sample', sample('tiny-native/tiny-notes.exe'), 'tiny-notes.exe', 'windows-program', 'ok'],
    ['our Android sample', sample('tiny-android/tiny-notes.apk'), 'tiny-notes.apk', 'apk', 'ok'],
    ['the same under another name', sample('tiny-android/tiny-notes.apk'), 'tiny-notes.zip', 'apk', 'ok'],
    ['a Linux program without an ending', elf(), 'ls', 'linux-program', 'ok'],
    ['a versioned Linux library', elf(), 'libnotes.so.1', 'linux-program', 'ok'],
    ['a Mac program', macho(), 'Notes', 'macos-program', 'ok'],
    ['an archive of pictures', asar({ 'icon.png': 'x' }), 'assets.asar', 'asar-no-scripts'],
    ['an AppImage', elf({ appimage: true }), 'Notes.AppImage', 'appimage'],
    ['a half-built Linux file', elf({ type: 1 }), 'notes.o', 'elf-object'],
    ['the starter of a Mac Electron app', macho('@rpath/Electron Framework.framework/Electron Framework'), 'Notes', 'electron-macos'],
    ['a Java class', Buffer.concat([u32(0xcafebabe, false), u32(65, false), Buffer.alloc(40)]), 'A.class', 'java-class'],
    ['part of an Android app', zip([['AndroidManifest.xml', Buffer.alloc(9)], ['lib/arm64-v8a/libx.so', Buffer.alloc(9)]]), 'split_config.arm64_v8a.apk', 'apk-split'],
    ['an app for the Play Store', zip([['BundleConfig.pb', Buffer.alloc(9)], ['base/manifest/AndroidManifest.xml', Buffer.alloc(9)], ['base/dex/classes.dex', Buffer.alloc(9)]]), 'app.aab', 'aab', 'ok'],
    ['an iPhone app', zip([['Payload/Notes.app/Notes', Buffer.alloc(9)]]), 'Notes.ipa', 'ipa'],
    ['a Java program', zip([['META-INF/MANIFEST.MF', Buffer.alloc(9)], ['a/B.class', Buffer.alloc(9)]]), 'notes.jar', 'jar'],
    ['any ZIP file', zip([['readme.txt', Buffer.alloc(9)]]), 'stuff.zip', 'zip'],
    ['an Android app cut short', sample('tiny-android/tiny-notes.apk').subarray(0, -400), 'notes.apk', 'zip-damaged'],
    ['a Debian package', Buffer.from('!<arch>\ndebian-binary   1700000000  0     0     100644  4         `\n2.0\n'), 'notes.deb', 'deb'],
    ['a Windows installer', Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(600)]), 'notes.msi', 'msi'],
    ['a Mac disk image', Buffer.concat([Buffer.alloc(5000, 1), Buffer.from('koly'), Buffer.alloc(508)]), 'Notes.dmg', 'dmg'],
    ['a Windows shortcut', Buffer.concat([Buffer.from('4c0000000114020000000000c000000000000046', 'hex'), Buffer.alloc(600)]), 'Discord.lnk', 'shortcut'],
    ['a 7-Zip archive', Buffer.concat([Buffer.from('377abcaf271c', 'hex'), Buffer.alloc(600)]), 'a.7z', 'archive'],
    ['anything else', Buffer.alloc(900, 7), 'notes.bin', 'unknown'],
    ['an empty file', Buffer.alloc(0), 'app.asar', 'empty'],
  ];
  for (const [what, bytes, name, id, verdict] of cases) {
    it(`is known as ${what}`, async () => {
      const found = await identifyUpload(file(bytes, name));
      assert.equal(found.id, id);
      if (verdict) assert.equal(found.verdict, verdict);
      else assert.notEqual(found.verdict, 'ok');
      assert.ok(found.title && found.message, 'it says what this is and what to do');
      assert.doesNotMatch(`${found.title} ${found.message}`, /undefined|NaN/u);
    });
  }

  it('gets the ending the server goes by, when it has none', async () => {
    assert.equal((await identifyUpload(file(elf(), 'ls'))).file.name, 'ls.elf');
    assert.equal((await identifyUpload(file(macho(), 'Notes'))).file.name, 'Notes.macho');
  });
});

describe('a file with the right one inside', () => {
  const apk = sample('tiny-android/tiny-notes.apk');
  const app = sample('tiny-electron.asar');
  for (const deflate of [false, true]) {
    for (const [what, bytes, name, id, inside, gives] of [
      ['a zipped Mac app', zip([['Notes.app/Contents/MacOS/Notes', Buffer.alloc(9)], ['Notes.app/Contents/Resources/app.asar', app, deflate]]), 'Notes.app.zip', 'zip-electron', app, 'Notes.app.asar'],
    ]) {
      it(`is taken out of ${what}${deflate ? ', compressed' : ''}`, async () => {
        const found = await identifyUpload(file(bytes, name));
        assert.equal(found.id, id);
        const out = await found.fixes[0].run();
        assert.equal(out.name, gives);
        assert.ok((await bytesOf(out)).equals(inside), 'byte for byte');
      });
    }
  }

  it('is one app when it’s an Android app in several parts, and goes to the reader whole', async () => {
    for (const [name, entries] of [['App.apkm', [['base.apk', apk], ['split_config.arm64_v8a.apk', Buffer.alloc(9)], ['info.json', Buffer.from('{}')]]], ['Notes.xapk', [['manifest.json', Buffer.from('{}')], ['com.example.notes.apk', apk], ['icon.png', Buffer.alloc(9)]]]]) {
      const whole = file(zip(entries), name);
      const { found, file: out, taken } = await openUp(whole);
      assert.deepEqual([found.id, found.verdict, isReadableHere(found), taken, out === whole], ['apk-parts', 'ok', true, false, true], name);
    }
  });

  it('that lies about its size is damaged, and never unpacked past what it says', async () => {
    const good = zip([['Notes/resources/app.asar', Buffer.alloc(3_000_000, 'x'), true]]);
    const sized = (size) => { const b = Buffer.from(good); for (let i = 0; i + 46 < b.length; i++) if (b.readUInt32LE(i) === 0x02014b50) b.writeUInt32LE(size, i + 24); return file(b, 'Notes.zip'); };
    for (const size of [900, 2_999_999, 3_000_001, 4_000_000_000]) await assert.rejects(async () => { const found = await identifyUpload(sized(size)); await found.fixes[0].run(); }, /This archive is damaged/u, String(size));
    assert.equal((await (await identifyUpload(sized(3_000_000))).fixes[0].run()).size, 3_000_000);
    const abort = new AbortController();
    const found = await identifyUpload(sized(3_000_000), { signal: abort.signal });
    abort.abort();
    await assert.rejects(found.fixes[0].run(), { name: 'AbortError' });
  });

  it('is offered for each processor of a universal Mac program', async () => {
    const [intel, arm] = [macho('/usr/lib/a.dylib', 0x01000007), macho('/usr/lib/b.dylib')];
    const found = await identifyUpload(file(universal(intel, arm), 'MyTool'));
    assert.deepEqual(found.fixes.map((f) => f.label), ['Use the Intel copy', 'Use the Apple silicon copy']);
    assert.ok((await bytesOf(await found.fixes[0].run())).equals(intel));
    assert.ok((await bytesOf(await found.fixes[1].run())).equals(arm));
  });
});

describe('a program inside a program', () => {
  const NOTES = sample('tiny-dotnet/TinyNotes.exe');
  it('is taken out by itself when it can be read here', async () => {
    const packed = dotnetStarter([{ name: 'System.Private.CoreLib.dll', data: Buffer.alloc(900), kind: 1 }, { name: 'Notes.dll', data: NOTES, kind: 1 }, { name: 'Notes.runtimeconfig.json', data: Buffer.from('{}'), kind: 4 }]);
    const { found, file: inner, taken } = await openUp(file(packed, 'Notes.exe'));
    assert.deepEqual([found.id, inner.name, taken, isReadableHere(found)], ['dotnet', 'Notes.dll', true, true]);
    assert.ok((await bytesOf(inner)).equals(NOTES));
    const zipped = await openUp(file(zip([['Notes/resources/app.asar', asar({ 'package.json': PACKAGE, 'main.js': 'one' }), true]]), 'Notes.zip'));
    assert.deepEqual([zipped.found.id, zipped.taken], ['asar', true]);
  });
  it('is left alone when its list is damaged', async () => {
    const packed = dotnetStarter([{ name: 'Notes.dll', data: NOTES, kind: 1 }]);
    const { found, taken } = await openUp(file(packed.subarray(0, -30), 'Other.exe'));
    assert.deepEqual([found.id, found.verdict, taken], ['dotnet-single-file', 'stop', false]);
  });
});

describe('a dropped folder', () => {
  it('without Electron in it gives its program, and not the one that removes it', async () => {
    const program = sample('tiny-native/tiny-notes.exe');
    const big = Buffer.alloc(200_000);
    assert.equal((await findInDroppedFolder(folder('Notes', { 'Uninstall.exe': big, 'other.exe': Buffer.concat([program, big]), 'Notes.exe': program, 'readme.txt': 'x' }))).file.name, 'Notes.exe', 'by the folder’s name');
    assert.equal((await findInDroppedFolder(folder('Some Program', { 'updater.exe': big, bin: { 'small.exe': program, 'big.exe': Buffer.concat([program, big]) } }))).file.name, 'big.exe', 'or else the biggest');
    assert.equal((await findInDroppedFolder(folder('Notes', { 'Notes.exe': dotnetStarter(), 'Notes.dll': sample('tiny-dotnet/TinyNotes.exe'), 'Newtonsoft.Json.dll': big }))).file.name, 'Notes.dll', 'and the code that a .NET starter starts');
    assert.equal(await findInDroppedFolder(folder('Pictures', { 'cat.png': 'x' })), null);
  });

  const find = async (root) => { const found = await findInDroppedFolder(root); return found && { ...found, inside: await readAsar(found.file) }; };

  it('gives its app.asar, with the files kept beside it put back in', async () => {
    const found = await find(folder('Notes', { 'Notes.exe': 'x', resources: {
      'app.asar': asar({ 'package.json': PACKAGE, 'main.js': 'one', node_modules: { n: { 'a.node': UNPACKED, 'gone.node': UNPACKED } } }),
      'app.asar.unpacked': { node_modules: { n: { 'a.node': 'native bytes' } } },
    } }));
    assert.deepEqual(found.inside, { 'package.json': PACKAGE, 'main.js': 'one', 'node_modules/n/a.node': 'native bytes' });
    assert.deepEqual(found.missing, ['node_modules/n/gone.node']);
    assert.equal((await identifyUpload(found.file)).verdict, 'ok');
  });

  it('picks the newest of several installed versions', async () => {
    const version = (text) => ({ resources: { 'app.asar': asar({ 'package.json': PACKAGE, 'main.js': text }) } });
    const slack = await find(folder('Slack', { 'app-4.9.0': version('old'), 'app-4.1.0': version('oldest'), 'app-4.40.1': version('new'), packages: {} }));
    assert.equal(slack.inside['main.js'], 'new');
    // The one before it is what an update changed.
    assert.equal(slack.older.version, '4.9.0');
    assert.equal((await readAsar((await slack.older.take()).file))['main.js'], 'old');
    for (const other of [{ 'app-4.40.1': version('new') }, { 'app-4.40.1': version('new'), 'also-4.40.1': version('the same') }, { one: version('no number'), two: version('neither') }]) assert.equal((await findInDroppedFolder(folder('Slack', other))).older, undefined);
    // Folders may be named after anything. What an app says of itself decides.
    const said = (v, text) => ({ resources: { app: { 'package.json': `{"name":"code","version":"${v}","main":"main.js"}`, 'main.js': text } } });
    assert.equal((await find(folder('Editor', { '2242ebbb54': said('1.139.0', 'old'), '2a59476c9b': said('1.141.0', 'new'), '1f00': said('1.99.10', 'older') }))).inside['main.js'], 'new');
  });

  it('knows what else is in the folder that an app is installed in, and nothing about anybody’s other folders', async () => {
    const code = asar({ 'package.json': PACKAGE, 'main.js': 'one' });
    const names = async (found) => [...(await found.around.rest()).files.keys()].sort();
    const installed = { 'Notes.exe': 'x', 'icudtl.dat': 'x', 'ffmpeg.dll': 'x', '.env': 'x', locales: { 'en.pak': 'x' }, modules: { voice: { 'voice.node': 'native' } }, resources: { 'app.asar': code, 'app.asar.unpacked': { 'a.node': 'x' }, 'icon.png': 'x' } };
    const all = ['Notes.exe', 'ffmpeg.dll', 'icudtl.dat', 'locales/en.pak', 'modules/voice/voice.node', 'resources/icon.png'];
    for (const root of [folder('app-1.2.0', installed), folder('Notes', { 'app-1.1.0': { resources: { 'app.asar': code } }, 'app-1.2.0': installed })]) {
      const found = await findInDroppedFolder(root);
      assert.deepEqual(await names(found), all);
      assert.equal(await (await fileInside(found, '../modules/voice/voice.node')).text(), 'native');
      assert.equal(await fileInside(found, '../.env'), null);
    }
    const mac = await findInDroppedFolder(folder('Notes.app', { Contents: { 'Info.plist': 'x', MacOS: { Notes: 'x' }, Resources: { 'app.asar': code } } }));
    assert.deepEqual(await names(mac), ['Contents/Info.plist', 'Contents/MacOS/Notes']);
    // The same file in a folder of somebody's own: whatever lies next to it belongs to nobody known, and isn't even looked at.
    for (const root of [folder('Downloads', { 'app.asar': code, 'taxes.pdf': 'x', 'tool.exe': 'x', letters: { 'to-anna.txt': 'x' } }), folder('Documents', { 'old laptop': { 'app.asar': code, 'bank.pdf': 'x', 'id_ed25519': 'x' } }), folder('home', { resources: { 'app.asar': code }, 'recovery codes.txt': 'x' })])
      assert.equal((await findInDroppedFolder(root)).around, undefined, root.name);
    // A copy of the resources folder alone is the app's, as the guide for Linux has it.
    assert.deepEqual(await names(await findInDroppedFolder(folder('resources', { 'app.asar': code, 'app.asar.unpacked': { 'a.node': 'x' }, 'hook.node': 'x' }))), ['hook.node']);
    const program = await findInDroppedFolder(folder('Tool', { 'Tool.exe': sample('tiny-native/tiny-notes.exe'), 'helper.dll': 'x', 'diary.txt': 'x' }));
    assert.deepEqual([program.file.name, await names(program)], ['Tool.exe', ['Tool.exe', 'helper.dll']]);
  });

  it('takes one file out of an app, wherever that keeps it', async () => {
    const text = async (found, path) => (await fileInside(found, path))?.text() ?? null;
    const archive = { file: file(asar({ 'package.json': PACKAGE, native: { 'a.node': 'inside', 'b.node': UNPACKED } }), 'app.asar'), missing: [] };
    assert.deepEqual([await text(archive, 'native/a.node'), await text(archive, 'native/b.node'), await text(archive, 'native/c.node'), await text(archive, '__proto__/x')], ['inside', null, null, null]);
    // An app that ships as a plain folder: programs in it stay out of what's read, and can still be opened.
    const packed = await findInDroppedFolder(folder('Notes', { resources: { app: { 'package.json': PACKAGE, 'main.js': 'one', git: { 'git.exe': 'a program' }, 'secrets.json': '{}' } } }));
    assert.deepEqual([await text(packed, 'git/git.exe'), await text(packed, 'secrets.json')], ['a program', null]);
    assert.deepEqual((await packed.beside.list()).map((f) => [f.path, f.bytes]), [['git/git.exe', 9]]);
    const part = zip([['AndroidManifest.xml', Buffer.from('x')], ['lib/arm64-v8a/libnotes.so', Buffer.from('machine code'), true]]);
    const phone = { file: file(zip([['base.apk', zip([['AndroidManifest.xml', Buffer.from('x')], ['classes.dex', Buffer.from('x')]])], ['split_config.arm64_v8a.apk', part]]), 'notes.apks'), missing: [] };
    for (const path of ['lib/arm64-v8a/libnotes.so', 'split_config.arm64_v8a.apk/lib/arm64-v8a/libnotes.so']) assert.equal(await text(phone, path), 'machine code', path);
    assert.equal(await text({ file: file(part, 'x.apk'), missing: [] }, 'lib/arm64-v8a/libnotes.so'), 'machine code');
  });

  it('gives all of Discord, not just its start-up screen', async () => {
    const starter = asar({ 'package.json': '{"name":"discord","main":"bundle.js"}', 'bundle.js': 'splash' });
    const core = asar({ 'package.json': '{"name":"discord_desktop_core"}', 'index.js': 'the app' });
    const app = { resources: { 'app.asar': starter }, modules: { 'discord_desktop_core-1': { discord_desktop_core: { 'core.asar': core } } } };
    for (const root of [folder('app-1.0.9275', app), folder('Discord', { 'app-1.0.9275': app })]) assert.equal((await find(root)).inside['index.js'], 'the app');
    assert.equal((await find(folder('app-1', { resources: { 'app.asar': starter } }))).inside['bundle.js'], 'splash', 'when there’s nothing else');
  });

  it('gives a Linux program, which has no ending to know it by', async () => {
    const big = Buffer.concat([elf(), Buffer.alloc(5_000)]);
    assert.equal((await findInDroppedFolder(folder('blender-4.2', { LICENSE: 'x'.repeat(50), helper: big, blender: elf(), 'blender.desktop': 'x' }))).file.name, 'helper', 'the biggest');
    assert.equal((await findInDroppedFolder(folder('blender', { LICENSE: 'x'.repeat(50), helper: big, blender: elf() }))).file.name, 'blender', 'or the one that goes by the folder’s name');
    assert.equal(await findInDroppedFolder(folder('notes', { LICENSE: 'x'.repeat(50), 'libnotes.o': elf({ type: 1 }) })), null);
  });

  it('with Android apps in it, such as a phone’s downloads, gives the only one, or all of them', async () => {
    const apk = sample('tiny-android/tiny-notes.apk');
    const one = await findInDroppedFolder(folder('Download', { 'notes.apk': apk, 'cat.png': 'x', 'setup.exe': 'x' }));
    assert.deepEqual([one.file.name, one.prepared], ['notes.apk', false]);
    const several = await findInDroppedFolder(folder('Download', { 'notes.apk': apk, 'Maps.apks': apk, 'cat.png': 'x' }));
    assert.deepEqual([several.of, several.apps.map((a) => a.label).sort()], ['android', ['Maps.apks', 'notes.apk']]);
    assert.equal((await several.apps.find((a) => a.label === 'notes.apk').take()).file.size, apk.length);
  });

  it('puts the parts of one Android app together, the way they come off a phone', async () => {
    const part = (path) => zip([['AndroidManifest.xml', Buffer.from('x')], [path, Buffer.from('x')]]);
    const parts = { 'base.apk': sample('field-notes/field-notes.apk'), 'split_config.arm64_v8a.apk': part('lib/arm64-v8a/libnotes.so'), 'split_config.en.apk': part('res/a.png') };
    const files = Object.entries(parts).map(([name, bytes]) => file(bytes, name));
    const [whole, found] = [partsTogether(files), await findInDroppedFolder(folder('pulled', parts))];
    assert.deepEqual([whole.name, found.file.name, whole.size, (await identifyUpload(whole)).id], ['base.apks', 'base.apks', found.file.size, 'apk-parts']);
    const { project } = await readApp({ app: whole }, () => {});
    assert.deepEqual([project.target.about.productName, project.target.appKind], ['Field Notes 🌿', 'android']);
    assert.ok(project.contents.some((f) => f.path.endsWith('libnotes.so')), 'what’s in the other parts is there too');
    // Two apps, a part without its app, an app without parts, and an app next to something else.
    for (const names of [['a.apk', 'b.apk'], ['split_config.en.apk', 'split_config.arm64_v8a.apk'], ['base.apk'], ['base.apk', 'notes.exe'], ['base.apk', 'split_x.apk', 'other.apk']]) assert.equal(partsTogether(names.map((n) => file(Buffer.from('x'), n))), null, names.join());
  });

  it('uses a real half of a universal Mac app instead of the file that picks one', async () => {
    const half = asar({ 'package.json': PACKAGE, 'main.js': 'the app'.repeat(20_000) });
    const found = await find(folder('Notes.app', { Contents: { Resources: { 'app.asar': asar({ 'package.json': PACKAGE, 'index.js': 'pick' }), 'app-x64.asar': half, 'app-arm64.asar': half }, MacOS: { Notes: 'x' } } }));
    assert.match(found.inside['main.js'], /^the app/u);
  });

  it('gives a Mac app’s own program when it isn’t Electron', async () => {
    const found = await findInDroppedFolder(folder('Notes.app', { Contents: { MacOS: { helper: macho(), Notes: macho('/usr/lib/main.dylib') }, Resources: {} } }));
    assert.equal(found.file.name, 'Notes');
  });

  it('packs a folder of source into the format the analyzer reads, the same way every time', async () => {
    const source = { 'package.json': PACKAGE, 'main.js': 'one', src: Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`f${i}.js`, `file ${i}`])) };
    const [a, b] = [await findInDroppedFolder(folder('notes', source)), await findInDroppedFolder(folder('notes', source))];
    assert.equal(a.file.name, 'notes.asar');
    assert.ok((await bytesOf(a.file)).equals(await bytesOf(b.file)));
    const inside = await readAsar(a.file);
    assert.equal(Object.keys(inside).length, 252);
    assert.equal(inside['src/f249.js'], 'file 249');
  });

  it('sends only what the analyzer reads: never hidden files, keys, data or a project’s tools', async () => {
    const found = await find(folder('notes', {
      'package.json': '{"name":"notes","main":"src/main.js","dependencies":{"both":"1"},"devDependencies":{"electron":"1","@types/node":"1","both":"1"}}',
      '.env': 'KEY=hunter2', '.git': { config: 'password' }, 'customers.csv': 'Ada', 'notes.db': 'x', 'logo.png': 'x', 'id_rsa': 'x', 'server.pem': 'x',
      'service-account.json': '{}', 'secrets.js': 'x', 'tokens.prod.json': '{}', 'styles.css': 'a{}', 'keys.json': '{}', 'config.json': '{"key":"hunter2"}', 'api-keys.js': 'x', 'keys.js': 'shortcuts',
      src: { 'main.js': 'one', '.secret.js': 'x', 'secretary.js': 'two', 'page.html': '<p>', 'main.js.map': '{}' },
      node_modules: { electron: { 'index.js': 'x' }, '@types': { node: { 'index.d.ts': 'x' } }, both: { 'index.js': 'three' }, used: { 'index.js': 'four', 'readme.md': 'x', build: { 'a.node': 'five', 'a.obj': 'x' } } },
      pictures: { 'a.png': 'x' },
    }));
    assert.deepEqual(Object.keys(found.inside), ['keys.js', 'node_modules/both/index.js', 'node_modules/used/build/a.node', 'node_modules/used/index.js', 'package.json', 'src/main.js', 'src/main.js.map', 'src/page.html', 'src/secretary.js', 'styles.css']);
    assert.deepEqual(found.packed.sent, Object.keys(found.inside), 'the list people see is the list that goes');
    assert.deepEqual(found.packed.kept, ['.env', '.git/', 'api-keys.js', 'config.json', 'customers.csv', 'id_rsa', 'keys.json', 'logo.png', 'node_modules/@types/node/', 'node_modules/electron/', 'node_modules/used/build/a.obj', 'node_modules/used/readme.md', 'notes.db', 'pictures/a.png', 'secrets.js', 'server.pem', 'service-account.json', 'src/.secret.js', 'tokens.prod.json']);
    const bytes = String(await bytesOf(found.file));
    for (const secret of ['hunter2', 'password', 'Ada']) assert.ok(!bytes.includes(secret), secret);
  });

  it('works the same when it was picked with a button', async () => {
    const files = { 'package.json': PACKAGE, 'main.js': 'one', '.env': 'KEY=1', lib: { deep: { 'a.js': 'two' } } };
    const flat = (tree, path) => Object.entries(tree).flatMap(([n, v]) => (typeof v === 'string' || Buffer.isBuffer(v) ? [Object.defineProperty(file(Buffer.from(v), n), 'webkitRelativePath', { value: `${path}/${n}` })] : flat(v, `${path}/${n}`)));
    const [picked, dropped] = [await find(pickedFolder(flat(files, 'notes'))), await find(folder('notes', files))];
    assert.deepEqual(picked.packed, dropped.packed);
    assert.ok((await bytesOf(picked.file)).equals(await bytesOf(dropped.file)));
    const installed = { 'Notes.exe': 'x', resources: { 'app.asar': asar({ 'package.json': PACKAGE, 'main.js': 'one', 'a.node': UNPACKED, 'gone.node': UNPACKED }), 'app.asar.unpacked': { 'a.node': 'native bytes' } } };
    const found = await find(pickedFolder(flat(installed, 'Notes')));
    assert.equal(found.inside['a.node'], 'native bytes');
    assert.deepEqual(found.missing, ['gone.node']);
    assert.equal(pickedFolder([]), null);
  });

  it('is nothing we can use when there’s no app in it', async () => {
    assert.equal(await findInDroppedFolder(folder('Photos', { 'a.png': 'x', 2026: { 'b.png': 'y' } })), null);
  });
});

describe('an archive that keeps files beside it', () => {
  const partial = file(asar({ 'package.json': PACKAGE, 'main.js': 'x', node_modules: { n: { 'a.node': UNPACKED } } }), 'app.asar');
  it('needs its folder where the server can’t read it alone', async () => {
    const found = await identifyUpload(partial);
    assert.deepEqual([found.id, found.verdict], ['asar-unpacked', 'stop']);
    assert.match(found.message, /Pick the whole resources folder/u);
  });
  it('is fine elsewhere, and says what the folder would add', async () => {
    const found = await identifyUpload(partial, { unpackedAsarSupported: true });
    assert.deepEqual([found.id, found.verdict], ['asar', 'ok']);
    assert.match(found.message, /^2 files, one of them a script\. The app keeps 1 more beside it/u);
  });
});

describe('what’s dropped on a page', () => {
  const item = (name, isDirectory) => ({ webkitGetAsEntry: () => ({ name, isDirectory }), getAsFile: () => file(Buffer.from('x'), name) });
  const given = (...items) => { const d = dropped({ dataTransfer: { items, files: items.map((i) => i.getAsFile()) } }); const say = ({ folder, files, other }) => [folder?.name ?? null, files.map((f) => f.name), ...(other ? [say(other)] : [])]; return [say(d), nameOf(d)]; };
  it('is one app, or two of them when there’s a folder', () => {
    assert.deepEqual(given(item('app-1.2', true)), [['app-1.2', []], 'app-1.2']);
    assert.deepEqual(given(item('app.asar', false)), [[null, ['app.asar']], 'app.asar']);
    assert.deepEqual(given(item('app-1.2', true), item('app-1.3', true)), [['app-1.2', [], ['app-1.3', []]], 'app-1.2 + app-1.3']);
    assert.deepEqual(given(item('app-1.2', true), item('old.asar', false)), [['app-1.2', [], [null, ['old.asar']]], 'app-1.2 + old.asar']);
    // An app and its map stay together, and a pile of things is no pair.
    assert.deepEqual(given(item('app.asar', false), item('app.studio.json', false)), [[null, ['app.asar', 'app.studio.json']], 'app.asar + app.studio.json']);
    assert.equal(given(item('a', true), item('b', true), item('c', true))[0][2], undefined);
  });
});
