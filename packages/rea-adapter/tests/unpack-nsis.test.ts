// Installers made with NSIS, by Debian's makensis, and a few that are put together here: for what other versions of NSIS do,
// and for scripts that go about things in another way.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { inMemory, Unreadable, within, type Source } from '../src/unpack/archive.js';
import { unpackNsis } from '../src/unpack/nsis-stream.js';
import { openNsis } from '../src/unpack/nsis.js';
import { openSevenZip } from '../src/unpack/seven.js';
import { bytesOf, hasApp, made } from './helpers/archives.js';

const isDamaged = (e: unknown) => e instanceof Unreadable && e.why === 'damaged';
const join = (...parts: Uint8Array[]): Uint8Array => new Uint8Array(Buffer.concat(parts));
const numbers = (...n: number[]): Uint8Array => new Uint8Array(Int32Array.from(n).buffer);
/** Where the program ends that's in front of everything. */
const endOfProgram = (bytes: Uint8Array): number => Buffer.from(bytes).indexOf('NullsoftInst') - 8;
/** What comes behind that program. The 4 says that there's no checksum. */
const headOf = (script: number, all: number): Uint8Array => join(numbers(4, 0xdeadbeef | 0), Buffer.from('NullsoftInst'), numbers(script, 28 + all));

/** How each version of NSIS writes a variable into a text. */
const VERSIONS = {
  now: { isWide: true, variable: (n: number) => `\x03${String.fromCharCode(0x8080 | (n & 127) | ((n >> 7) << 8))}` },
  fork: { isWide: true, variable: (n: number) => `\ue001${String.fromCharCode(0x8000 | n)}` },
  old: { isWide: false, variable: (n: number) => `\xfd${String.fromCharCode(0x80 | (n & 127), 0x80 | (n >> 7))}` },
};
interface How { version?: keyof typeof VERSIONS; is64?: boolean; /** What kind it is, and the steps for before it's shown, while it is, and when somebody goes on. */ pages?: number[][]; sections?: [name: string, marks: number, from: number, count: number][] }
type Step = (number | string | Uint8Array)[];
/** An installer with nothing packed, made from the steps of its script. A text goes to the other texts, with variables by their number: `{21}\\notes.exe`. Bytes are what's in a file. */
function installer(steps: Step[], { version = 'now', is64 = false, pages = [], sections = [] }: How = {}): Uint8Array {
  const { isWide, variable } = VERSIONS[version];
  let [texts, files]: [string, Uint8Array] = ['\0', new Uint8Array(0)];
  const text = (t: string) => { const at = texts.length; texts += `${t.replace(/\{(\d+)\}/gu, (_, n) => variable(Number(n)))}\0`; return at; };
  const file = (bytes: Uint8Array) => { const at = files.length; files = join(files, numbers(bytes.length), bytes); return at; };
  const list = numbers(...steps.flatMap((step) => Array.from({ length: 7 }, (_, i) => { const x = step[i] ?? 0; return typeof x === 'string' ? text(x) : typeof x === 'number' ? x : file(x); })));
  const names = sections.map(([name]) => (name ? text(name) : 0));
  // The name of the app, in French and in English.
  const languages = join(...([[1036, 'Petites notes'], [1033, 'Tiny Notes 1.0']] as const).map(([language, name]) => join(numbers(language).subarray(0, 2), new Uint8Array(8), numbers(0, 0, text(name)))));
  const letters = new Uint8Array(Buffer.from(texts, isWide ? 'utf16le' : 'latin1'));
  const rows = (of: number[][], size: number) => join(...of.map((row) => join(numbers(...row), new Uint8Array(size - row.length * 4))));
  const front = is64 ? 100 : 68;
  const before = join(rows(pages.map((page) => [0, ...page]), 64), rows(sections.map(([, marks, from, count], i) => [names[i]!, 0, marks, from, count]), 2072));
  const first = front + before.length;
  const parts = [[front, pages.length], [front + pages.length * 64, sections.length], [first, steps.length], [first + list.length, 0], [first + list.length + letters.length, 2], [first + list.length + letters.length + languages.length, 0], [0, 0], [0, 0]];
  const script = join(numbers(0, ...parts.flatMap(([at, count]) => (is64 ? [at!, 0, count!] : [at!, count!]))), before, list, letters, languages);
  const whole = bytesOf('zlib-each.nsis.exe');
  return join(whole.subarray(0, endOfProgram(whole)), headOf(script.length, 4 + script.length + files.length), numbers(script.length), script, files);
}
const opened = async (steps: Step[], how?: How) => (await openNsis(inMemory(installer(steps, how))))!;
const pathsIn = async (steps: Step[], how?: How) => (await opened(steps, how)).files.map((f) => f.path);
/** What's in a file here. */
const some = new Uint8Array(Buffer.from('something'));

describe('NSIS installers', () => {
  for (const name of ['zlib-each', 'zlib-solid', 'lzma-each', 'lzma-solid', 'bzip2-each', 'bzip2-solid', 'ansi-lzma']) it(`${name} has all of the app, and says which program it is`, async () => {
    const archive = await openNsis(made(`${name}.nsis.exe`));
    assert.ok(archive);
    assert.deepEqual((await hasApp(archive)).map((f) => f.path), ['$TEMP/helper-$0.dat']);
    assert.deepEqual([archive.isSolid, archive.starts, archive.about?.name], [!name.endsWith('each'), ['Tiny Notes.exe'], 'Tiny Notes']);
    assert.ok(archive.files.every((f) => f.changed > Date.UTC(2026, 0) && (f.size ?? f.packed) !== undefined));
  });

  it('from electron-builder have an archive in them that opens where it is', async () => {
    const archive = await openNsis(made('electron-builder.nsis.exe'));
    const [app, notes] = archive!.files;
    assert.deepEqual([app!.path, app!.size, notes!.path], ['$PLUGINSDIR/app-64.7z', 80_307, '$PLUGINSDIR/notes.txt']);
    const { source, at, bytes } = (await archive!.place!(app!))!;
    assert.deepEqual(await hasApp((await openSevenZip(within(source, at, bytes)))!), []);
  });

  it('say what else they do to a computer', async () => {
    const { installing } = (await openNsis(made('acts.nsis.exe')))!;
    assert.deepEqual(installing!.acts.map((a) => Object.values(a).join(' | ')), [
      'runs | taskkill /F /IM "Tiny Notes.exe" | installing',
      'registry | HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run | Tiny Notes | "$INSTDIR\\Tiny Notes.exe" --hidden',
      'registry | HKCU\\Software\\Classes\\tinynotes |  | URL:Tiny Notes',
      'registry | HKCU\\Software\\Classes\\tinynotes | URL Protocol | ',
      'registry | HKCU\\Software\\Classes\\tinynotes\\shell\\open\\command |  | "$INSTDIR\\Tiny Notes.exe" "%1"',
      'registry | HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Tiny Notes | DisplayName | Tiny Notes',
      'registry | HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Tiny Notes | NoModify | 1',
      'runs | sc.exe create TinySync binPath= "$INSTDIR\\sync.exe" start= auto | installing',
      'runs | "$SYSDIR\\netsh.exe" advfirewall firewall add rule name="Tiny Notes" dir=in action=allow program="$INSTDIR\\Tiny Notes.exe" | installing',
      'shortcut | $SMSTARTUP\\Tiny Notes.lnk | $INSTDIR\\Tiny Notes.exe',
      'shortcut | $DESKTOP\\Tiny Notes.lnk | $INSTDIR\\Tiny Notes.exe',
      'runs | "$INSTDIR\\Tiny Notes.exe" | installing',
    ]);
  });

  it('are told from other files that begin with a program', async () => {
    for (const name of ['sfx-7z.exe', 'squirrel.exe', 'plain.zip', 'none.cab']) assert.equal(await openNsis(made(name)), null, name);
  });
});

describe('the script of an NSIS installer', () => {
  it('says where each file goes, in any version', async () => {
    const steps: Step[] = [
      [11, '{21}\\bin', 1], [20, 0, 'notes.exe', some], [20, 0, '{26}\\help.dll', some], [20, 0, '{40}\\more.txt', some],
      // To a folder in that one and back: the way of newer versions, and then two ways to keep the first one on the pile.
      [25, 31, '{22}'], [11, '{31}\\deep', 1], [20, 0, 'a.txt', some], [11, '{31}', 1], [20, 0, 'b.txt', some],
      [31, '{22}', 0], [11, '{25}', 1], [20, 0, 'c.txt', some], [31, 10, 1], [11, '{10}', 1], [20, 0, 'd.txt', some],
      [31, '{22}', 0], [25, 22, '{22}\\old'], [11, '{22}', 1], [20, 0, 'e.txt', some], [31, 22, 1], [20, 0, 'f.txt', some],
    ];
    const paths = ['bin/notes.exe', '$PLUGINSDIR/help.dll', '$_40_/more.txt', 'bin/deep/a.txt', 'bin/b.txt', '$TEMP/c.txt', 'bin/d.txt', 'bin/old/e.txt', 'bin/f.txt'];
    for (const how of [{}, { is64: true }, { version: 'old' }, { version: 'fork' }] as const) assert.deepEqual(await pathsIn(steps, how), paths, JSON.stringify(how));
  });

  it('may have a variable of its own for the app’s folder, or move everything there in the end', async () => {
    const { files, starts } = await opened([[11, '{63}', 1], [20, 0, 'bin\\notes.exe', some], [20, 0, '{26}\\help.dll', some], [45, '{26}\\Notes.lnk', '{63}\\bin\\notes.exe']]);
    assert.deepEqual([files.map((f) => f.path), starts], [['bin/notes.exe', '$PLUGINSDIR/help.dll'], ['bin/notes.exe']]);
    assert.deepEqual(await pathsIn([[11, '{25}\\new', 1], [20, 0, 'notes.exe', some], [16, '{25}\\new', '{21}']]), ['notes.exe']);
  });

  it('can have two files for one place: the second stays, or the first if they’re for different computers', async () => {
    const sizes = async (...steps: Step[]) => (await opened(steps)).files.map((f) => f.size);
    const other = new Uint8Array(3);
    assert.deepEqual(await sizes([20, 0, 'notes.exe', some], [20, 0, 'Notes.exe', other]), [3]);
    assert.deepEqual(await sizes([20, 0, 'notes.exe', some], [20, 1, 'notes.exe', other]), [9], 'the second is only for when there’s none');
    assert.deepEqual(await sizes([26, '{10}', '64', 0, 4], [20, 0, 'notes.exe', some], [2, 5], [20, 0, 'notes.exe', other], [1]), [9], 'there’s a jump over the second');
  });

  it('knows the app’s program by its shortcuts, or else by what it starts', async () => {
    const files: Step[] = ['notes.exe', 'tool.exe', 'redist.exe', 'uninstall.exe'].map((name) => [20, 0, name, some]);
    const link = (to: string): Step => [45, `{26}\\${to}.lnk`, `{21}\\${to}`];
    const redist: Step = [41, '"{21}\\redist.exe" /quiet', 1, -1];
    const startsIn = async (steps: Step[], how?: How) => (await opened([...files, ...steps], how)).starts;
    assert.deepEqual(await startsIn([link('uninstall.exe'), link('tool.exe'), link('NOTES.exe'), link('notes.exe'), redist]), ['notes.exe', 'tool.exe']);
    assert.deepEqual(await startsIn([redist, [40, 'open', '{21}\\notes.exe']]), ['notes.exe'], 'and not what it waits for');
    assert.deepEqual(await startsIn([[46, '{26}\\System.dll', 'Call'], [47, '{26}\\Notes.lnk', '{21}\\notes.exe']], { version: 'fork' }), ['notes.exe'], 'where steps have other numbers');
    assert.deepEqual((await opened([[20, 0, '{26}\\app-64.7z', some], link('Notes.exe')])).starts, ['Notes.exe'], 'when it’s in an archive in there');
  });

  it('tells what’s done anyway from what somebody has to want, and leaves out what’s never done', async () => {
    const run = (name: string): Step => [41, `"{21}\\${name}.exe"`];
    const steps: Step[] = [
      run('always'), [1], run('extra'), [5, 10], [1],
      // The two texts are never the same. So it goes on two steps later.
      run('needed'), [26, 'no', 'yes', 0, 9], run('never'), [1], run('called by extra'), [1],
      // On the last page: a look at the box, and over the next step if it's not ticked. That one calls something by a place in a variable.
      [33, 10, '{30}', '0x00F0'], [28, '{10}', '1', 0, 15, 15], [25, 11, '19'], [41, '"{21}\\page.exe"'], [1], [1], [2, 20], run('app'), [1],
    ];
    const sections: How['sections'] = [['', 1, 0, 1], ['Extra', 1, 2, 2], ['Needed', 17, 5, 3]];
    const doneIn = async (pages: number[][]) => (await opened(steps, { pages, sections })).installing!.acts.map((a) => `${a.act === 'runs' && /(\w[\w ]*)\.exe/u.exec(a.command)![1]}${a.isChoice ? '?' : ''}`);
    assert.deepEqual(await doneIn([[1, -1, -1, -1], [6, -1, -1, 11]]), ['always', 'extra?', 'needed', 'called by extra?', 'page', 'app?']);
    assert.deepEqual(await doneIn([[3, -1, -1, -1]]), ['always', 'extra', 'needed', 'called by extra', 'page', 'app'], 'without a page where parts can be left out');
  });

  it('says what the app is called, and whose it is', async () => {
    const list = 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Notes';
    assert.deepEqual((await opened([[51, 0, list, 'DisplayVersion', '1.0'], [51, 0, list, 'Publisher', 'Nobody']])).about, { name: 'Tiny Notes', version: '1.0', maker: 'Nobody' });
    assert.deepEqual((await opened([[51, 0, list, 'DisplayVersion', '{40}']])).about, { name: 'Tiny Notes 1.0', version: undefined, maker: undefined });
  });
});

describe('what NSIS packs', () => {
  it('can be the deflate of old versions, where plain pieces have their length only once', () => {
    const data = Uint8Array.from({ length: 100 }, (_, i) => (i * 7919) >> 3);
    const packed = new Uint8Array(deflateRawSync(data, { level: 0 }));
    assert.deepEqual(unpackNsis(packed), data);
    assert.deepEqual(unpackNsis(join(packed.subarray(0, 3), packed.subarray(5))), data);
  });
  it('can be LZMA with the calls in programs rewritten first', () => {
    // 40 calls to one place, packed by Python with FILTER_X86 and FILTER_LZMA1, and with a 1 in front.
    const calls = join(...Array.from({ length: 40 }, (_, i) => join(new Uint8Array([0xe8]), numbers(1000 - i * 5))));
    assert.deepEqual(unpackNsis(new Uint8Array(Buffer.from('AV0AAAEAAHQ7PF0MCxjXeHn///j0YAA=', 'base64'))), calls);
  });
});

describe('damaged NSIS installers', () => {
  it('say so by their checksum', async () => {
    for (const name of ['lzma-solid', 'zlib-each']) {
      const bytes = bytesOf(`${name}.nsis.exe`);
      await assert.rejects(openNsis(inMemory(bytes.subarray(0, -100))), isDamaged);
      bytes[bytes.length - 5_000]! ^= 1;
      await assert.rejects(openNsis(inMemory(bytes)), isDamaged, name);
    }
  });

  it('open or say that they’re damaged, whatever is in them', async () => {
    let seed = 20261226;
    const next = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
    const isTold = (e: unknown) => { assert.ok(e instanceof Unreadable, String(e)); };
    const readAll = async (source: Source) => { const archive = await openNsis(source); for (const f of archive?.files ?? []) await archive!.read(f).catch(isTold); };
    // One with the script as it's read, so that changes to it aren't lost in unpacking, and three as they are. All say that they have no checksum: whoever means harm would get it right.
    const solid = bytesOf('zlib-solid.nsis.exe');
    const from = endOfProgram(solid);
    const unpacked = unpackNsis(solid.subarray(from + 28));
    const plain = join(solid.subarray(0, from), headOf(6_406, unpacked.length), unpacked);
    for (const [bytes, most] of [[plain, 6_500], ...['lzma-each', 'zlib-each', 'bzip2-each'].map((name) => [bytesOf(`${name}.nsis.exe`), 90_000] as const)] as const) {
      const [begin, room] = [endOfProgram(bytes), Math.min(most, bytes.length - endOfProgram(bytes))];
      for (let i = 0; i < 10; i++) await readAll(inMemory(bytes.subarray(0, begin + next(room)))).catch(isTold);
      for (let i = 0; i < 50; i++) { const changed = bytes.slice(); for (let k = 0; k < 3; k++) changed[begin + next(room)] = next(256); changed[begin] = 4; await readAll(inMemory(changed)).catch(isTold); }
    }
  });
});
