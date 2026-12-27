// Installers made with NSIS, by Debian's makensis, and a few put together here for what that one doesn't do.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { inMemory, Unreadable, within, type Source } from '../src/unpack/archive.js';
import { unpackStream } from '../src/unpack/nsis-stream.js';
import { openNsis } from '../src/unpack/nsis.js';
import { openSevenZip } from '../src/unpack/seven.js';
import { bytesOf, hasApp, made } from './helpers/archives.js';

const isDamaged = (e: unknown) => e instanceof Unreadable && e.why === 'damaged';
/** Where the script begins, behind the program. */
const scriptOf = (bytes: Uint8Array): number => Buffer.from(bytes).indexOf('NullsoftInst') - 8;
const join = (...parts: Uint8Array[]): Uint8Array => new Uint8Array(Buffer.concat(parts));
const numbers = (...n: number[]): Uint8Array => new Uint8Array(Int32Array.from(n).buffer);

const kinds = {
  now: { wide: true, variable: (n: number) => `\x03${String.fromCharCode(0x8080 | (n & 127) | ((n >> 7) << 8))}` },
  fork: { wide: true, variable: (n: number) => `\ue001${String.fromCharCode(0x8000 | n)}` },
  old: { wide: false, variable: (n: number) => `\xfd${String.fromCharCode(0x80 | (n & 127), 0x80 | (n >> 7))}` },
};
type Step = (number | string | Uint8Array)[];
/** An installer with nothing packed, from its steps. A text is put among the others, with variables by their numbers: `{21}\\notes.exe`. Bytes are put among the files. */
function installer(steps: Step[], kind: keyof typeof kinds = 'now', is64 = false): Uint8Array {
  const { wide, variable } = kinds[kind];
  let [texts, files, at]: [string, Uint8Array, number] = ['\0', new Uint8Array(0), 0];
  const textAt = (text: string) => { const from = texts.length; texts += `${text.replace(/\{(\d+)\}/gu, (_, n) => variable(Number(n)))}\0`; return from; };
  const fileAt = (bytes: Uint8Array) => { at = files.length; files = join(files, numbers(bytes.length), bytes); return at; };
  const list = numbers(...steps.flatMap((step) => Array.from({ length: 7 }, (_, i) => { const x = step[i] ?? 0; return typeof x === 'string' ? textAt(x) : typeof x === 'number' ? x : fileAt(x); })));
  const name = textAt('Tiny Notes 1.0');
  const letters = new Uint8Array(Buffer.from(texts, wide ? 'utf16le' : 'latin1'));
  const [first, language] = [is64 ? 100 : 68, join(new Uint8Array(10), numbers(0, 0, name))];
  const places = [0, 0, first, first + list.length, first + list.length + letters.length, 0, 0, 0].flatMap((place, i) => [place, ...(is64 ? [0] : []), i === 2 ? steps.length : 0]);
  const script = join(numbers(0, ...places), list, letters, language);
  const whole = bytesOf('zlib-each.nsis.exe');
  // The 4 says that there's no checksum.
  return join(whole.subarray(0, scriptOf(whole)), numbers(4, 0xdeadbeef | 0), Buffer.from('NullsoftInst'), numbers(script.length, 32 + script.length + files.length, script.length), script, files);
}
const some = new Uint8Array(Buffer.from('something'));
const pathsIn = async (steps: Step[], ...how: [kind?: keyof typeof kinds, is64?: boolean]) => { const a = await openNsis(inMemory(installer(steps, ...how))); return { files: a!.files.map((f) => f.path), starts: a!.starts, about: a!.about }; };

describe('NSIS installers', () => {
  for (const name of ['zlib-each', 'zlib-solid', 'lzma-each', 'lzma-solid', 'bzip2-each', 'bzip2-solid', 'ansi-lzma']) it(`${name} has all of the app, and knows its program`, async () => {
    const archive = await openNsis(made(`${name}.nsis.exe`));
    assert.ok(archive);
    assert.deepEqual((await hasApp(archive)).map((f) => f.path), ['$TEMP/helper-$0.dat']);
    assert.deepEqual([archive.isSolid, archive.starts, archive.about?.name], [!name.endsWith('each'), ['Tiny Notes.exe'], 'Tiny Notes']);
    assert.ok(archive.files.every((f) => f.changed > Date.UTC(2026, 0) && (f.size ?? f.packed) !== undefined));
  });

  it('one from electron-builder has an archive that opens where it is', async () => {
    const archive = await openNsis(made('electron-builder.nsis.exe'));
    const [app, notes] = archive!.files;
    assert.deepEqual([app!.path, app!.size, notes!.path], ['$PLUGINSDIR/app-64.7z', 80307, '$PLUGINSDIR/notes.txt']);
    const { source, at, bytes } = (await archive!.place!(app!))!;
    assert.deepEqual(await hasApp((await openSevenZip(within(source, at, bytes)))!), []);
  });

  it('is nothing else that has a program in front', async () => {
    for (const name of ['sfx-7z.exe', 'squirrel.exe', 'plain.zip', 'none.cab']) assert.equal(await openNsis(made(name)), null);
  });
});

describe('the script of an NSIS installer', () => {
  it('says where everything goes', async () => {
    const steps: Step[] = [
      [11, '{21}\\bin', 1], [20, 0, 'notes.exe', some], [20, 0, '{26}\\help.dll', some], [20, 0, '{40}\\more.txt', some],
      // A folder that it goes back to, once by a variable and once by a register that kept it.
      [25, 31, '{22}'], [11, '{31}\\deep', 1], [20, 0, 'a.txt', some], [11, '{31}', 1], [20, 0, 'b.txt', some],
      [31, '{22}', 0], [11, '{25}', 1], [20, 0, 'c.txt', some], [31, 10, 1], [11, '{10}', 1], [20, 0, 'd.txt', some],
    ];
    const files = ['bin/notes.exe', '$PLUGINSDIR/help.dll', '$_40_/more.txt', 'bin/deep/a.txt', 'bin/b.txt', '$TEMP/c.txt', 'bin/d.txt'];
    assert.deepEqual((await pathsIn(steps)).files, files);
    assert.deepEqual((await pathsIn(steps, 'now', true)).files, files, 'also for 64 bits');
    assert.deepEqual((await pathsIn(steps, 'old')).files, files, 'also from NSIS 2');
    assert.deepEqual((await pathsIn(steps, 'fork')).files, files, 'also from the first one for Unicode');
  });

  it('may have a variable of its own for the app’s folder, or move everything there in the end', async () => {
    assert.deepEqual(await pathsIn([[11, '{63}', 1], [20, 0, 'bin\\notes.exe', some], [20, 0, '{26}\\help.dll', some], [45, '{26}\\Notes.lnk', '{63}\\bin\\notes.exe']]), { files: ['bin/notes.exe', '$PLUGINSDIR/help.dll'], starts: ['bin/notes.exe'], about: { name: 'Tiny Notes 1.0', version: undefined, maker: undefined } });
    assert.deepEqual((await pathsIn([[11, '{25}\\new', 1], [20, 0, 'notes.exe', some], [16, '{25}\\new', '{21}']])).files, ['notes.exe']);
  });

  it('leaves the last of two files in one place, or the first if they’re for different computers', async () => {
    const [first, second] = [some, new Uint8Array(3)];
    const sizeOf = async (...steps: Step[]) => { const a = await openNsis(inMemory(installer(steps))); assert.equal(a!.files.length, 1); return a!.files[0]!.size; };
    assert.equal(await sizeOf([20, 0, 'notes.exe', first], [20, 0, 'Notes.exe', second]), 3);
    assert.equal(await sizeOf([20, 0, 'notes.exe', first], [20, 1, 'notes.exe', second]), 9, 'it says to leave what’s there');
    // If this, the first, and then on after the second. Else, the second.
    assert.equal(await sizeOf([26, '{10}', '64', 0, 4], [20, 0, 'notes.exe', first], [2, 5], [20, 0, 'notes.exe', second], [1]), 9);
  });

  it('knows the app’s program by its shortcuts, or else by what it starts', async () => {
    const files: Step[] = ['notes.exe', 'tool.exe', 'redist.exe', 'uninstall.exe'].map((name) => [20, 0, name, some]);
    const link = (to: string): Step => [45, `{26}\\${to}.lnk`, `{21}\\${to}`];
    const uninstall = 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Notes';
    const { starts, about } = await pathsIn([...files, link('uninstall.exe'), link('tool.exe'), link('NOTES.exe'), link('notes.exe'), [41, '"{21}\\redist.exe" /quiet', 1, -1], [51, 0, uninstall, 'DisplayVersion', '1.0'], [51, 0, uninstall, 'Publisher', 'Nobody']]);
    assert.deepEqual(starts, ['notes.exe', 'tool.exe']);
    assert.deepEqual(about, { name: 'Tiny Notes', version: '1.0', maker: 'Nobody' });
    assert.deepEqual((await pathsIn([...files, [41, '"{21}\\redist.exe" /quiet', 1, -1], [40, 'open', '{21}\\notes.exe']])).starts, ['notes.exe']);
    assert.deepEqual((await pathsIn([[20, 0, '{26}\\app-64.7z', some], link('Notes.exe')])).starts, ['Notes.exe'], 'it may be in an archive in there');
    // The first version for Unicode has other numbers for some steps.
    assert.deepEqual((await pathsIn([...files, [46, '{26}\\System.dll', 'Call'], [47, '{26}\\Notes.lnk', '{21}\\notes.exe']], 'fork')).starts, ['notes.exe']);
  });
});

describe('what NSIS packs', () => {
  it('can be deflate without the second length, as in old versions', () => {
    // Nothing makes this any smaller, so it's all in plain pieces.
    const data = Uint8Array.from({ length: 100 }, (_, i) => (i * 7919) >> 3);
    const packed = new Uint8Array(deflateRawSync(data, { level: 0 }));
    assert.deepEqual(unpackStream(packed), data);
    assert.deepEqual(unpackStream(join(packed.subarray(0, 3), packed.subarray(5))), data);
  });
  it('can be LZMA with programs rewritten first', () => {
    // From Python: a call to the same place, 40 times, with FILTER_X86 and FILTER_LZMA1.
    const calls = Uint8Array.from({ length: 200 }, (_, i) => (i % 5 === 0 ? 0xe8 : ((1000 - i + (i % 5)) >> (8 * ((i % 5) - 1))) & 255));
    assert.deepEqual(unpackStream(new Uint8Array(Buffer.from('AV0AAAEAAHQ7PF0MCxjXeHn///j0YAA=', 'base64'))), calls);
  });
});

describe('damaged NSIS installers', () => {
  it('say so when they have a checksum over everything that’s read', async () => {
    const bytes = bytesOf('lzma-solid.nsis.exe');
    await assert.rejects(openNsis(inMemory(bytes.subarray(0, -100))), isDamaged);
    bytes[bytes.length - 5_000]! ^= 1;
    await assert.rejects(openNsis(inMemory(bytes)), isDamaged);
  });

  it('never do anything but open or say so', async () => {
    let seed = 20261226;
    const next = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
    const tryAll = async (source: Source) => { try { const a = await openNsis(source); for (const f of a?.files ?? []) await a!.read(f).catch((e: unknown) => assert.ok(e instanceof Unreadable, String(e))); } catch (e) { assert.ok(e instanceof Unreadable, String(e)); } };
    // Once with the script as it's read, where every change counts, and with the checksum left out.
    const solid = bytesOf('zlib-solid.nsis.exe');
    const from = scriptOf(solid);
    const unpacked = unpackStream(solid.subarray(from + 28));
    const plain = join(solid.subarray(0, from), numbers(4, 0xdeadbeef | 0), solid.subarray(from + 8, from + 24), numbers(28 + unpacked.length), unpacked);
    for (const [bytes, end] of [[plain, from + 28 + 6_410], [bytesOf('lzma-each.nsis.exe'), Infinity], [bytesOf('zlib-each.nsis.exe'), Infinity], [bytesOf('bzip2-each.nsis.exe'), Infinity]] as const) {
      const most = Math.min(end, bytes.length) - scriptOf(bytes);
      for (let i = 0; i < 10; i++) await tryAll(inMemory(bytes.subarray(0, scriptOf(bytes) + next(most))));
      for (let i = 0; i < 50; i++) { const changed = bytes.slice(); for (let k = 0; k < 3; k++) changed[scriptOf(bytes) + next(most)] = next(256); await tryAll(inMemory(changed)); }
    }
  });
});
