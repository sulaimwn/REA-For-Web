// What installers do besides copying files, read out of ones that really do it. See "installers that do more" in
// fixtures/archives/make.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { InstallerAct } from '@rea-studio/schema';
import { inMemory } from '../src/unpack/archive.js';
import { openPackage } from '../src/unpack/package.js';
import { made } from './helpers/archives.js';
import { zipOf } from './helpers/small-app.js';

const actsOf = async (name: string) => { const found = await openPackage(made(name), name); assert.ok(found?.installing, name); return found.installing; };
const of = <A extends InstallerAct['act']>(acts: InstallerAct[], act: A) => acts.filter((a): a is Extract<InstallerAct, { act: A }> => a.act === act);

describe('what an installer does', () => {
  it('is in the manifest of a Windows app package', async () => {
    const { acts } = await actsOf('acts.msix');
    assert.deepEqual(acts, [{ act: 'registers', what: 'link', name: 'tinynotes' }, { act: 'registers', what: 'file-type', name: '.tiny' }, { act: 'registers', what: 'start-up', name: 'TinyNotes' }]);
  });

  it('is read from a manifest however that’s written, and in no time', async () => {
    const manifest = (text: string) => openPackage(inMemory(new Uint8Array(zipOf([{ name: '[Content_Types].xml', data: Buffer.from('x') }, { name: 'AppxManifest.xml', data: Buffer.from(text) }]))));
    const found = (await manifest(`<Package><Identity Version='1.2.3.0' Name="x.Notes"/><Properties><DisplayName>Notes &amp; More</DisplayName></Properties>
      <Applications><Application Id="App" Executable="app\\Notes.exe"><Extensions>
      <desktop6:Extension Executable="sync.exe" Category="windows.service"><desktop6:Service StartupType="auto" Name="NotesSync"/></desktop6:Extension>
      <uap5:Extension Category="windows.startupTask"><uap5:StartupTask Enabled="true" TaskId="NotesStart"/></uap5:Extension></Extensions></Application></Applications></Package>`))!;
    assert.deepEqual([found.about, found.starts], [{ name: 'Notes & More', version: '1.2.3.0' }, ['app/Notes.exe']]);
    assert.deepEqual(found.installing!.acts, [{ act: 'registers', what: 'start-up', name: 'NotesStart' }, { act: 'service', name: 'NotesSync', command: 'sync.exe', isAutomatic: true }]);
    // Whoever writes thousands of tags without an end isn’t kept company for long.
    const start = performance.now();
    for (const tag of ['<Extension Category="windows.service" Executable="x">', '<Application ', '<Identity ', '<a:', '<FileType>\n']) await manifest(tag.repeat(Math.floor(990_000 / tag.length)));
    assert.ok(performance.now() - start < 3_000);
  });

  it('is in its script, its tables or its scripts, whatever it was made with', async () => {
    // Each of them makes the little app start by itself, and adds something that keeps running.
    const starts = { 'acts.nsis.exe': '"$INSTDIR\\Tiny Notes.exe" --hidden', 'acts.msi': '"[ProgramFiles64Folder]\\Tiny Notes\\Tiny Notes.exe" --hidden' };
    for (const [name, command] of Object.entries(starts)) assert.ok(of((await actsOf(name)).acts, 'registry').some((a) => /CurrentVersion\\Run$/u.test(a.key) && a.value === command), name);
    assert.deepEqual(of((await actsOf('acts.msi')).acts, 'service').map((a) => [a.name, a.isAutomatic]), [['TinySync', true]]);
    assert.ok(of((await actsOf('acts.nsis.exe')).acts, 'runs').some((a) => /^sc\.exe create TinySync /u.test(a.command)));
    const inno = await actsOf('inno-acts.sparse.json');
    assert.equal(inno.rights, 'administrator');
    assert.deepEqual(of(inno.acts, 'registry').map((a) => [a.key, a.name]), [['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', 'Tiny Notes'], ['HKCR\\tinynotes', 'URL Protocol'], ['HKCR\\.tiny', '']]);
    // The last step offers to start the app, and a box says whether it does.
    assert.deepEqual(of(inno.acts, 'runs').map((a) => [a.command, a.when, a.isChoice ?? false]), [['"{sys}\\sc.exe" create TinySync binPath= "{app}\\sync.exe" start= auto', 'installing', false], ['"{app}\\Tiny Notes.exe"', 'installing', true], ['"{sys}\\sc.exe" delete TinySync', 'removing', false]]);
    const scripts = async (name: string) => of((await actsOf(name)).acts, 'script').map((a) => `${a.name} ${a.when}`).sort();
    assert.deepEqual([await scripts('acts.deb'), await scripts('acts.rpm'), await scripts('acts.pkg')], [['postinst installing', 'prerm removing'], ['%post installing', '%preun removing'], ['postinstall installing', 'preinstall installing']]);
    const files = async (name: string) => of((await actsOf(name)).acts, 'file').map((a) => a.path).sort();
    assert.deepEqual([await files('acts.deb'), await files('acts.pkg')], [['etc/cron.daily/tiny-notes', 'lib/systemd/system/tiny-sync.service'], ['Library/LaunchAgents/com.example.tinynotes.plist', 'Library/LaunchDaemons/com.example.tinysync.plist']]);
  });

  it('says whose rights it asks for', async () => {
    assert.equal((await actsOf('acts.nsis.exe')).rights, 'administrator');
    assert.equal((await actsOf('lzma-each.nsis.exe')).rights, 'user');
    assert.deepEqual(await actsOf('squirrel.exe'), { rights: null, acts: [] });
    assert.deepEqual([(await actsOf('acts.msi')).rights, (await actsOf('burn.exe')).rights], ['administrator', null]);
  });

  it('is nothing for what isn’t installed', async () => {
    for (const name of ['plain.zip', 'solid-bcj2.7z']) assert.equal((await openPackage(made(name), name))!.installing, null, name);
  });
});
