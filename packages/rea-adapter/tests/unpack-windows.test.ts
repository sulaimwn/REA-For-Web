// Windows' own ways to install something: cabinets by makecab, packages by WiX and msitools, a bundle by WiX, and a few put
// together here for what none of those has.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { openAdvanced } from '../src/unpack/advanced.js';
import { inMemory, Unreadable, type Archive, type Source } from '../src/unpack/archive.js';
import { openBurn } from '../src/unpack/burn.js';
import { openCab } from '../src/unpack/cab.js';
import { openMsi } from '../src/unpack/msi.js';
import { programIn } from '../src/unpack/program.js';
import { APP, bytesOf, hasApp, made } from './helpers/archives.js';

const is = (why: Unreadable['why']) => (e: unknown) => e instanceof Unreadable && e.why === why;
const join = (...parts: Uint8Array[]): Uint8Array => new Uint8Array(Buffer.concat(parts));
const shorts = (...n: number[]): Uint8Array => new Uint8Array(Uint16Array.from(n).buffer);
const longs = (...n: number[]): Uint8Array => new Uint8Array(Uint32Array.from(n).buffer);
const letters = (text: string): Uint8Array => new Uint8Array(Buffer.from(text, 'latin1'));
const sample = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(`../../tests/samples/${name}`, import.meta.url)));
const textIn = async (archive: Archive, path: string) => Buffer.from(await archive.read(archive.files.find((f) => f.path === path)!)).toString('latin1');

type Block = [bytes: Uint8Array, unpacked: number];
/** A cabinet with one file. `kind`: 0 isn't packed, 1 is MSZIP, 2 is Quantum, 3 is LZX. `folder`: 0xfffe when it goes on in another cabinet. */
const cabOf = (name: string, size: number, blocks: Block[], kind = 0, folder = 0): Uint8Array => {
  const at = 36 + 8 + 16 + name.length + 1;
  return join(letters('MSCF'), longs(0, 0, 0, 44, 0), shorts(0x103, 1, 1, 0, 0, 0), longs(at), shorts(blocks.length, kind), longs(size, 0), shorts(folder, 0x5d9a, 0xb25d, 0x20), letters(`${name}\0`), ...blocks.flatMap(([bytes, unpacked]) => [longs(0), shorts(bytes.length, unpacked), bytes]));
};
const cabWith = (name: string, text: string): Uint8Array => cabOf(name, text.length, [[letters(text), text.length]]);

/** A compound file, with its small streams in the one that they share. */
function compound(streams: [string, Uint8Array][]): Uint8Array {
  const [none, end] = [0xffffffff, 0xfffffffe];
  const place = (size: number) => {
    const [sectors, next]: [Uint8Array[], number[]] = [[], []];
    return { sectors, next, put(bytes: Uint8Array): number {
      const [first, count] = [sectors.length, Math.ceil(bytes.length / size)];
      for (let i = 0; i < count; i++) { sectors.push(join(bytes.subarray(i * size, (i + 1) * size), new Uint8Array(size)).subarray(0, size)); next.push(i + 1 < count ? first + i + 1 : end); }
      return count ? first : end;
    } };
  };
  const [big, small] = [place(512), place(64)];
  const entry = (name: string, kind: number, after: number, inside: number, first: number, size: number) => join(new Uint8Array(Buffer.from(name.padEnd(32, '\0'), 'utf16le')), shorts(name.length * 2 + 2), new Uint8Array([kind, 1]), longs(none, after, inside), new Uint8Array(36), longs(first, size, 0));
  const entries = streams.map(([name, bytes], i) => entry(name, 2, i + 1 < streams.length ? i + 2 : none, none, bytes.length < 4096 ? small.put(bytes) : big.put(bytes), bytes.length));
  const shared = big.put(join(...small.sectors));
  const smallTable = big.put(longs(...small.next));
  const list = big.put(join(entry('Root Entry', 5, none, 1, shared, small.sectors.length * 64), ...entries));
  const table = big.put(longs(...big.next, ...Array.from({ length: 128 }, () => none)).subarray(0, 512));
  return join(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), new Uint8Array(16), shorts(0x3e, 3, 0xfffe, 9, 6, 0, 0, 0), longs(0, 1, list, 0, 4096, smallTable, Math.ceil(small.next.length / 128), end, 0, table), new Uint8Array(432).fill(0xff), ...big.sectors);
}

/** A package with these tables. The first row says what the columns are called, and those for numbers end in "#". */
function msiOf(tables: Record<string, (string | number)[][]>, cabinets: Record<string, Uint8Array> = {}): Source {
  const texts: string[] = [''];
  const textAt = (text: string) => { if (!texts.includes(text)) texts.push(text); return texts.indexOf(text); };
  const columns: number[][] = [];
  const streams = Object.entries(cabinets);
  for (const [table, [names, ...rows]] of Object.entries(tables)) {
    streams.push([`\u4840${table}`, shorts(...names!.flatMap((_, i) => rows.map((row) => { const x = row[i]!; return typeof x === 'number' ? x ^ 0x8000 : textAt(x); })))]);
    names!.forEach((name, i) => columns.push([textAt(table), (i + 1) ^ 0x8000, textAt(String(name).replace('#', '')), String(name).endsWith('#') ? 0x8502 : 0x8d48]));
  }
  streams.push(['\u4840_Columns', shorts(...[0, 1, 2, 3].flatMap((i) => columns.map((c) => c[i]!)))]);
  streams.push(['\u4840_StringPool', shorts(1252, 0, ...texts.slice(1).flatMap((t) => [t.length, 1]))], ['\u4840_StringData', letters(texts.join(''))]);
  return inMemory(compound(streams));
}
const FILES = ['File', 'Component_', 'FileName', 'FileSize#', 'Sequence#'], FOLDERS = ['Directory', 'Directory_Parent', 'DefaultDir'], COMPONENTS = ['Component', 'Directory_', 'KeyPath'], MEDIA = ['LastSequence#', 'Cabinet'];
/** One file for each of these folders, which is also what it's called. */
const inFolders = (folders: string[][], ...keys: string[]) => ({ Directory: [FOLDERS, ['TARGETDIR', '', 'SourceDir'], ...folders], Component: [COMPONENTS, ...keys.map((k) => [`C${k}`, k, k])], File: [FILES, ...keys.map((k, i) => [k, `C${k}`, 'a.exe', 3, i + 1])] });

describe('cabinets', () => {
  // makecab can't take empty files.
  const app = Object.fromEntries(Object.entries(APP).filter(([, { size }]) => size > 0));
  for (const name of ['mszip.cab', 'lzx15.cab', 'lzx21.cab']) it(`${name} has all of the app`, async () => {
    const archive = await openCab(made(name));
    assert.deepEqual(await hasApp(archive!, '', app), []);
    assert.equal(archive!.isSolid, true);
    assert.ok(archive!.files.every((f) => f.changed > Date.UTC(2026, 0)));
  });

  it('that aren’t packed open too', async () => {
    assert.deepEqual(await hasApp((await openCab(made('none.cab')))!, '', { 'en-US.pak': APP['locales/en-US.pak']!, 'fr.pak': APP['locales/fr.pak']! }), []);
  });

  it('give files in any order, and many at once', async () => {
    const archive = (await openCab(made('lzx21.cab')))!;
    const sizes = await Promise.all([...archive.files].reverse().map(async (f) => (await archive.read(f)).length));
    assert.deepEqual(sizes, archive.files.map((f) => f.size).reverse());
  });

  it('can have LZX in all of its forms', async () => {
    // By makecab, from rows of 16 bytes that come again and again: then the last bits of distances have codes too.
    const rows = await openCab(inMemory(sample('aligned.cab')));
    assert.deepEqual(await hasApp(rows!, '', { 'table.bin': { size: 33_600, crc32: 1_944_306_116 }, 'calls.bin': { size: 3_000, crc32: 12_980_316 } }), []);
    // Three stretches that aren't packed. The one that ends with the first block has an odd length, and Windows has the byte that makes it even in the next one.
    const data = Uint8Array.from({ length: 33_769 }, (_, i) => (i * i) >> 3);
    const plain = (first: string, bytes: Uint8Array) => { const bits = `${first}011${bytes.length.toString(2).padStart(24, '0')}`.padEnd(32, '0'); return join(shorts(parseInt(bits.slice(0, 16), 2), parseInt(bits.slice(16), 2)), longs(1, 1, 1), bytes); };
    const [one, zero] = [data.subarray(0, 1), new Uint8Array(1)];
    const blocks: Block[] = [[join(plain('0', one), zero, plain('', data.subarray(1, 32_768))), 32_768], [join(zero, plain('', data.subarray(32_768)), zero), 1_001]];
    const archive = await openCab(inMemory(cabOf('data.bin', data.length, blocks, 3 | (15 << 8))));
    assert.deepEqual(await archive!.read(archive!.files[0]!), data);
  });

  it('say so when they’re packed in another way, or when the rest is in another cabinet', async () => {
    const quantum = await openCab(inMemory(cabOf('a.txt', 5, [[letters('hello'), 5]], 2)));
    await assert.rejects(quantum!.read(quantum!.files[0]!), is('unknown'));
    const half = await openCab(inMemory(cabOf('a.txt', 9, [[letters('hello'), 5]], 0, 0xfffe)));
    await assert.rejects(half!.read(half!.files[0]!), is('unknown'));
  });

  it('that promise more than there is are damaged', async () => {
    const bomb = cabOf('a.txt', 1_800_000_000, [[letters('hello'), 5]]);
    await assert.rejects(openCab(inMemory(bomb)), is('damaged'));
    // Now it also says that there are 65,535 blocks.
    bomb.fill(0xff, 40, 42);
    const archive = await openCab(inMemory(bomb));
    await assert.rejects(archive!.read(archive!.files[0]!), is('damaged'));
    const bytes = bytesOf('mszip.cab');
    bytes[60_000]! ^= 1;
    const changed = await openCab(inMemory(bytes));
    await assert.rejects(changed!.read(changed!.files.at(-1)!), is('damaged'), 'by the checksum of the block');
  });
});

describe('Windows Installer packages', () => {
  for (const name of ['wix-lzx.msi', 'wix-mszip.msi']) it(`${name} has all of the app where it would be installed`, async () => {
    const archive = await openMsi(made(name));
    assert.deepEqual(await hasApp(archive!, 'ProgramFiles64Folder/Tiny Notes/'), []);
    assert.deepEqual([archive!.isSolid, archive!.about], [true, { name: 'Tiny Notes', version: '1.0.0', maker: 'Nobody' }]);
  });

  it('open when they were made on Linux', async () => {
    const some = Object.fromEntries(['Tiny Notes.exe', 'LICENSES.chromium.html', 'icudtl.dat', 'resources/app.asar'].map((path) => [path, APP[path]!]));
    assert.deepEqual(await hasApp((await openMsi(made('wixl.msi')))!, 'ProgramFilesFolder/Tiny Notes/', some), []);
  });

  it('say which program their shortcuts start', async () => {
    assert.deepEqual((await openMsi(made('acts.msi')))!.starts, ['ProgramFiles64Folder/Tiny Notes/Tiny Notes.exe']);
    const files = ['help.exe', 'notes.exe', 'sync.exe', 'tool.exe', 'readme.txt'];
    const archive = await openMsi(msiOf({
      Property: [['Property', 'Value'], ['ProductName', 'Tiny Notes 2']],
      CustomAction: [['Type#', 'Source', 'Target'], [51, 'SYNC', '[#sync.exe]'], [1, 'NOTES', 'Function']],
      Directory: [FOLDERS, ['TARGETDIR', '', 'SourceDir'], ['APP', 'TARGETDIR', 'App']],
      Component: [COMPONENTS, ['Main', 'APP', 'tool.exe']],
      File: [FILES, ...files.map((name, i) => [name, 'Main', name, 3, i + 1])],
      Media: [MEDIA, [5, '#a.cab']],
      Shortcut: [['Name', 'Component_', 'Target'], ['Readme', 'Main', '[#readme.txt]'], ['HELP~1|Help', 'Main', '[APP]HELP.exe'], ['Tool', 'Main', 'WholeFeature'], ['Sync', 'Main', '[SYNC]'], ['Prompt', 'Main', '[SystemFolder]cmd.exe'], ['TINYNO~1|Tiny Notes', 'Main', '[#notes.exe]']],
    }, { 'a.cab': cabWith('notes.exe', 'one') }));
    assert.deepEqual(archive!.starts, ['App/notes.exe', 'App/help.exe', 'App/tool.exe', 'App/sync.exe']);
  });

  it('say what else they do', async () => {
    const app = '[ProgramFiles64Folder]\\Tiny Notes\\';
    assert.deepEqual((await openMsi(made('acts.msi')))!.installing, { rights: 'administrator', acts: [
      { act: 'service', name: 'TinySync', command: `"${app}sync.exe"`, isAutomatic: true },
      { act: 'variable', name: 'PATH', value: app },
      { act: 'runs', command: `"${app}Tiny Notes.exe" --first-run`, when: 'installing' },
      { act: 'shortcut', at: '[ProgramMenuFolder]\\Tiny Notes', to: `${app}Tiny Notes.exe` },
      { act: 'registry', key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', name: 'Tiny Notes', value: `"${app}Tiny Notes.exe" --hidden` },
      { act: 'registry', key: 'HKCR\\tinynotes', name: 'URL Protocol', value: '' },
    ] });
    const archive = await openMsi(msiOf({
      ...inFolders([['APP', 'TARGETDIR', 'App']], 'APP'), Media: [MEDIA, [1, '#a.cab']],
      InstallExecuteSequence: [['Action', 'Condition'], ['first', 'NOT Installed'], ['last', 'REMOVE="ALL" AND NOT UPGRADINGPRODUCTCODE'], ['quiet', '(not REMOVE~="ALL")'], ['repair', 'Installed AND REINSTALL'], ['part', '$Main=2 AND NOT WIX'], ['undo', ''], ['script', '']],
      CustomAction: [['Action', 'Type#', 'Source', 'Target'], ['first', 2, 'Setup', '/S'], ['last', 34, 'APP', '[SystemFolder]taskkill.exe /im a.exe'], ['quiet', 1, 'WixCA', 'WixQuietExec'], ['set', 51, 'quiet', '"[APP]a.exe" --check'], ['repair', 18, 'APP', ''], ['part', 18, 'APP', '/bye'], ['undo', 18 + 0x500, 'APP', ''], ['script', 38, '', 'MsgBox 1'], ['never', 18, 'APP', '']],
      Registry: [['Root#', 'Key', 'Name', 'Value'], [2, 'Software\\Classes\\CLSID\\{1}', '', '[#APP]'], [-1, 'Software\\Notes', 'Count', '#5'], [1, 'Software\\Notes', '*', '']],
      Extension: [['Extension'], ['note']],
    }, { 'a.cab': cabWith('APP', 'one') }));
    assert.deepEqual(archive!.installing, { rights: null, acts: [
      { act: 'runs', command: 'Setup /S', when: 'installing' }, { act: 'runs', command: '[SystemFolder]\\taskkill.exe /im a.exe', when: 'removing' }, { act: 'runs', command: '"[TARGETDIR]\\App\\a.exe" --check', when: 'installing' }, { act: 'runs', command: '"[TARGETDIR]\\App\\a.exe" /bye', when: 'removing' }, { act: 'script', name: 'script', text: 'MsgBox 1', when: 'installing', asUser: true },
      { act: 'registers', what: 'file-type', name: '.note' }, { act: 'registry', key: 'HKCU\\Software\\Notes', name: 'Count', value: '5' }, { act: 'registry', key: 'HKLM\\Software\\Classes\\CLSID\\{1}', name: '', value: '[TARGETDIR]\\App\\a.exe' },
    ] });
  });

  it('say when an action happens, as its condition has it', async () => {
    // Windows Installer itself takes these the same way.
    const [now, later, never] = ['installing', 'removing', undefined];
    const times: [string, string | undefined][] = [
      ['', now], ['1', now], ['0', never], ['NOT Installed', now], ['NOT INSTALLED', now], ['Installed', later], ['Installed AND NOT REMOVE', never], ['Installed AND REINSTALL', never], ['REINSTALL="ALL"', never], ['PATCH', never],
      ['REMOVE', later], ['REMOVE~="all"', later], ['"ALL"=REMOVE', later], ['REMOVE><"AL"', later], ['NOT REMOVE', now], ['NOT (REMOVE="ALL")', now], ['REMOVE ~<> "ALL"', now], ['Installed=""', now], ['NOT (Installed OR REMOVE)', now], ['UPGRADINGPRODUCTCODE', later], ['REMOVE AND NOT UPGRADINGPRODUCTCODE', later],
      ['0 AND (REMOVE OR NOT Installed)', never], ['NOT Installed OR 1 AND 0', now], ['Installed AND 0 OR REMOVE', later], ['1 XOR 1 OR 1', never], ['0 IMP 1 EQV 0', now], ['VersionNT>=603 AND NOT Installed', now], ['(VersionNT64 = 603) AND (REMOVE="ALL") AND (BUILD<>1)', later], ['REMOVE="ALL"AND 1AND 1', later],
      ['$Main=3', now], ['$Main>2', now], ['$Main=2', later], ['&Main=2 AND !Main=3', later], ['(?Main = 3) AND ($Main = 2)', later], ['&Main=3 AND NOT !Main=3', now], ['NOT', now], [`${'('.repeat(5_000)}REMOVE`, now],
    ];
    const archive = await openMsi(msiOf({
      ...inFolders([], 'APP'), Media: [MEDIA, [1, '#a.cab']], CustomAction: [['Action', 'Type#', 'Source', 'Target'], ...times.map((_, i) => [`a${i}`, 34, 'APP', `run ${i}`])],
      InstallExecuteSequence: [['Action', 'Condition'], ...times.map(([condition], i) => [`a${i}`, condition])],
    }, { 'a.cab': cabWith('APP', 'one') }));
    const acts = new Map(archive!.installing!.acts.flatMap((a) => (a.act === 'runs' ? [[a.command, a.when]] : [])));
    assert.deepEqual(times.map(([condition], i) => [condition.slice(0, 60), acts.get(`run ${i}`)]), times.map(([condition, when]) => [condition.slice(0, 60), when]));
  });

  it('say what somebody has to choose, and nothing of what’s never installed', async () => {
    const parts = ['Always', 'Extra', 'Off', 'Inside', 'Both', 'Varied', 'Never', 'Ticked', 'Alone'];
    const archive = await openMsi(msiOf({
      ...inFolders([], 'APP'), Media: [MEDIA, [1, '#a.cab']], Property: [['Property', 'Value'], ['INSTALLLEVEL', '3']],
      Component: [['Component', 'Directory_', 'KeyPath', 'Condition'], ['CAPP', 'APP', 'APP', ''], ...parts.map((p) => [p, 'APP', 'APP', { Never: 'Installed', Ticked: 'AUTOSTART=1 AND VersionNT' }[p] ?? ''])],
      Feature: [['Feature', 'Feature_Parent', 'Level#'], ['Main', '', 1], ['More', 'Main', 4], ['Hidden', '', 0], ['Deep', 'Hidden', 1], ['Depends', '', 0]], Condition: [['Feature_', 'Level#', 'Condition'], ['Depends', 1, 'VersionNT64']],
      FeatureComponents: [['Feature_', 'Component_'], ['Main', 'Always'], ['More', 'Extra'], ['Hidden', 'Off'], ['Deep', 'Inside'], ['More', 'Both'], ['Main', 'Both'], ['Depends', 'Varied'], ['Main', 'Never'], ['Main', 'Ticked']],
      Control: [['Type', 'Property'], ['CheckBox', 'AUTOSTART'], ['CheckBox', 'OPEN'], ['PushButton', '']],
      Registry: [['Root#', 'Key', 'Name', 'Value', 'Component_'], ...parts.map((p) => [1, 'Software\\Microsoft\\Windows\\CurrentVersion\\Run', p, 'a.exe', p])],
      CustomAction: [['Action', 'Type#', 'Source', 'Target'], ['open', 34, 'APP', 'open'], ['check', 34, 'APP', 'check']], InstallExecuteSequence: [['Action', 'Condition'], ['open', 'NOT Installed AND OPEN'], ['check', 'NOT Installed AND NOT OPEN']],
    }, { 'a.cab': cabWith('APP', 'one') }));
    assert.deepEqual(archive!.installing!.acts.map((a) => [a.act === 'registry' ? a.name : a.act === 'runs' ? a.command : '', a.isChoice ?? false]), [['open', true], ['check', false], ['Always', false], ['Extra', true], ['Both', false], ['Varied', false], ['Ticked', true], ['Alone', false]]);
  });

  it('show scripts that only the package has, each once', async () => {
    const archive = await openMsi(msiOf({
      ...inFolders([], 'APP'), Media: [MEDIA, [1, '#a.cab']], InstallExecuteSequence: [['Action', 'Condition'], ['one', ''], ['two', 'NOT Installed'], ['bye', 'REMOVE'], ['none', '']],
      CustomAction: [['Action', 'Type#', 'Source', 'Target'], ['one', 6, 'Tools', 'One'], ['two', 6 + 0xc00, 'Tools', 'Two'], ['bye', 5, 'Tools', 'Bye'], ['none', 6, 'Missing', 'x']],
    }, { 'a.cab': cabWith('APP', 'one'), 'Binary.Tools': letters('Function One()') }));
    // One of them is said to run with all rights, and the others run as whoever installs it.
    const script = { act: 'script', name: 'Tools', text: 'Function One()' };
    assert.deepEqual(archive!.installing!.acts, [{ ...script, when: 'installing', asUser: true }, { ...script, when: 'installing' }, { ...script, when: 'removing', asUser: true }]);
  });

  it('don’t fill the memory with texts that name others, or with folders in folders', async () => {
    const rows = Array.from({ length: 40 }, (_, i) => [1, `${'[P]'.repeat(18)}${'[APP]'.repeat(100)}${i}`, 'x', 'y']);
    const tables = { ...inFolders([['APP', 'TARGETDIR', 'App']], 'APP'), Media: [MEDIA, [1, '#a.cab']], Property: [['Property', 'Value'], ['P', 'p'.repeat(1_500)]], Registry: [['Root#', 'Key', 'Name', 'Value'], ...rows] };
    const { acts } = (await openMsi(msiOf(tables, { 'a.cab': cabWith('APP', 'one') })))!.installing!;
    assert.equal(acts.length, 40);
    assert.ok(acts.every((a) => a.act === 'registry' && a.key.length < 2_100));
    const deep = Array.from({ length: 50 }, (_, i) => [`D${i}`, i ? `D${i - 1}` : 'TARGETDIR', 'n'.repeat(200)]);
    await assert.rejects(openMsi(msiOf({ ...tables, Directory: [FOLDERS, ['TARGETDIR', '', 'SourceDir'], ['APP', 'TARGETDIR', 'App'], ...deep], Registry: [['Root#', 'Key', 'Name', 'Value'], [1, '[D49]', 'x', 'y']] }, { 'a.cab': cabWith('APP', 'one') })), is('damaged'));
  });

  it('put files where their folders say', async () => {
    const folders = [['Own', 'TARGETDIR', 'OWN~1|My Own:SOURCE'], ['Same', 'Own', '.'], ['SystemFolder.3207D1B0_80E5_11D2_B95D_006097C4DE24', 'TARGETDIR', '.:System'], ['Round', 'About', 'round'], ['About', 'Round', 'about']];
    const archive = await openMsi(msiOf({ ...inFolders(folders, 'Own', 'Same', 'SystemFolder.3207D1B0_80E5_11D2_B95D_006097C4DE24', 'Nowhere'), Media: [MEDIA, [4, '#a.cab']] }, { 'a.cab': cabWith('Own', 'one') }));
    assert.deepEqual(archive!.files.map((f) => f.path), ['My Own/a.exe', 'SystemFolder/a.exe', 'a.exe']);
    const round = await openMsi(msiOf({ ...inFolders(folders, 'Round'), Media: [MEDIA, [1, '#a.cab']] }, { 'a.cab': cabWith('Round', 'one') }));
    assert.equal(round!.files.length, 1, 'also when these are in each other');
  });

  it('that only start another setup program have that one in them', async () => {
    const program = Uint8Array.from({ length: 5_000 }, (_, i) => i);
    const archive = await openMsi(msiOf({ CustomAction: [['Type#', 'Source', 'Target'], [2, 'WrappedSetup', '/S'], [1, 'Helper', 'Function']] }, { 'Binary.WrappedSetup': program, 'Binary.Helper': program }));
    assert.deepEqual(archive!.files.map((f) => f.path), ['WrappedSetup.exe']);
    assert.deepEqual(await archive!.read(archive!.files[0]!), program);
  });

  it('take a file from its own cabinet, not from one that’s older', async () => {
    const two = ['', 'b'].map((x, i) => ['File', 'Main', `${x}a.exe`, 3, i + 2]);
    const archive = await openMsi(msiOf({ File: [FILES, ...two], Media: [MEDIA, [3, '#new.cab'], [1, '#old.cab'], [2, '#now.cab']] }, { 'old.cab': cabWith('File', 'one'), 'now.cab': cabWith('File', 'two'), 'new.cab': cabWith('File', 'six') }));
    assert.deepEqual([await textIn(archive!, 'a.exe'), await textIn(archive!, 'ba.exe')], ['two', 'six']);
  });

  it('say so when their cabinets aren’t inside, and take them from beside', async () => {
    const tables = { ...inFolders([], 'exe'), Media: [MEDIA, [1, 'data1.cab']] };
    await assert.rejects(openMsi(msiOf(tables)), is('unknown'));
    const archive = await openMsi(msiOf(tables), (name) => (name === 'data1.cab' ? inMemory(cabWith('exe', 'one')) : null));
    assert.equal(await textIn(archive!, 'a.exe'), 'one');
    assert.equal(await openMsi(inMemory(compound([['WordDocument', new Uint8Array(5_000)]]))), null, 'an old Word document is none');
  });
});

describe('setup programs for Windows', () => {
  it('by WiX have packages in them', async () => {
    const bundle = await openBurn(made('burn.exe'));
    assert.deepEqual([bundle!.files.map((f) => f.path), bundle!.about], [['wix-lzx.msi'], { name: 'Tiny Notes', version: '1.0.0', maker: 'Nobody' }]);
    const inside = await openMsi(inMemory(await bundle!.read(bundle!.files[0]!)));
    assert.deepEqual(await hasApp(inside!, 'ProgramFiles64Folder/Tiny Notes/'), []);
    assert.equal(await openBurn(made('sfx-7z.exe')), null);
  });

  it('by WiX can be signed in the middle, and are damaged without their second half', async () => {
    const bytes = bytesOf('burn.exe');
    const v = new DataView(bytes.buffer);
    const { at } = (await programIn(inMemory(bytes)))!.sections.find((s) => s.name === '.wixburn')!;
    const middle = v.getUint32(at + 24, true) + v.getUint32(at + 48, true);
    await assert.rejects(openBurn(inMemory(bytes.slice(0, middle))), is('damaged'), 'as Windows keeps them for uninstalling');
    v.setUint32(at + 32, middle, true);
    v.setUint32(at + 36, 1_000, true);
    const signed = await openBurn(inMemory(join(bytes.subarray(0, middle), new Uint8Array(1_000), bytes.subarray(middle))));
    assert.equal((await signed!.read(signed!.files[0]!)).length, 118_784);
  });

  it('by WiX name what they fetch and run besides, which isn’t among their files', async () => {
    const list = `<BurnManifest><UX><Payload Id="u" FilePath="ui.dll" SourcePath="u0" /></UX><Container Id="C" AttachedIndex="1" /><Container Id="D" FilePath="far.cab" />
      <Payload Id="a" FilePath="R&amp;D\\notes.msi" SourcePath="a0" Container="C" /><Payload Id="b" FilePath="R&amp;D\\notes.msi" SourcePath="a0" Container="C" /><Payload Id="n" FilePath="net.exe" SourcePath="net.exe" Packaging="external" /><Payload Id="d" FilePath="d.exe" SourcePath="d" Container="D" />
      <Registration PerMachine="yes"><Arp DisplayName="Notes" /></Registration><Chain><ExePackage Id="x" InstallArguments="/install /quiet"><PayloadRef Id="n" /></ExePackage><MsiPackage Id="y"><PayloadRef Id="a" /></MsiPackage></Chain></BurnManifest>`;
    const bytes = bytesOf('burn.exe');
    const v = new DataView(bytes.buffer);
    const { at } = (await programIn(inMemory(bytes)))!.sections.find((s) => s.name === '.wixburn')!;
    const [front, packages] = [cabWith('0', list), cabWith('a0', 'package')];
    v.setUint32(at + 48, front.length, true);
    v.setUint32(at + 52, packages.length, true);
    const bundle = await openBurn(inMemory(join(bytes.subarray(0, v.getUint32(at + 24, true)), front, packages)));
    assert.deepEqual([bundle!.files.map((f) => f.path), await textIn(bundle!, 'R&D/notes.msi')], [['R&D/notes.msi'], 'package']);
    assert.deepEqual(bundle!.installing, { rights: 'administrator', acts: [{ act: 'runs', command: '"net.exe" /install /quiet', when: 'installing' }] });
  });

  it('by Advanced Installer have a package behind them, and its cabinet beside that', async () => {
    const other = bytesOf('sfx-7z.exe');
    const { after } = (await programIn(inMemory(other)))!;
    const old = msiOf({ ...inFolders([], 'exe'), Media: [MEDIA, [1, 'Data1.cab']] });
    const files: [string, Uint8Array][] = [['notes.msi', new Uint8Array(700)], ['notes.x64.msi', await old.read(0, old.size)], ['data1.cab', cabWith('exe', 'one')]];
    let [setup, list]: [Uint8Array, Uint8Array] = [other.subarray(0, after!.at), new Uint8Array(0)];
    for (const [name, bytes] of files) {
      list = join(list, longs(1, 0, 2, bytes.length, setup.length, name.length), new Uint8Array(Buffer.from(name, 'utf16le')));
      setup = join(setup, bytes.map((b, i) => (i < 512 ? ~b : b)));
    }
    const [from, end] = [setup.length, setup.length + list.length];
    const whole = join(setup, list, longs(0, end, files.length, 100, end, from, after!.at), letters('0'.repeat(32)), longs(0), letters('ADVINSTSFX\0'));
    assert.equal(await textIn((await openAdvanced(inMemory(whole)))!, 'a.exe'), 'one');
    assert.equal(await openAdvanced(inMemory(other)), null);
  });
});

it('whatever is broken in them, they open or say so', async () => {
  let seed = 20261226;
  const next = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  const tryAll = async (open: (source: Source) => Promise<Archive | null>, bytes: Uint8Array) => {
    try { const a = await open(inMemory(bytes)); for (const f of a?.files ?? []) await a!.read(f).catch((e: unknown) => assert.ok(e instanceof Unreadable, String(e))); } catch (e) { assert.ok(e instanceof Unreadable, String(e)); }
  };
  /** Without the checksums of its blocks, so that what's broken gets as far as what unpacks it. */
  const unchecked = (cab: Uint8Array) => { const v = new DataView(cab.buffer); let at = v.getUint32(36, true); for (let n = v.getUint16(40, true); n > 0; n--) { v.setUint32(at, 0, true); at += 8 + v.getUint16(at + 4, true); } return cab; };
  for (const [open, bytes] of [[openCab, unchecked(bytesOf('mszip.cab'))], [openCab, unchecked(sample('aligned.cab'))], [openMsi, bytesOf('wix-lzx.msi')], [openMsi, bytesOf('acts.msi')], [openBurn, bytesOf('burn.exe')]] as const) {
    for (let i = 0; i < 40; i++) await tryAll(open, bytes.slice(0, next(bytes.length)));
    for (let i = 0; i < 200; i++) { const changed = bytes.slice(); for (let k = 0; k <= i % 4; k++) changed[next(i % 2 ? bytes.length : 2_000)] = next(256); await tryAll(open, changed); }
  }
});
