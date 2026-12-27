// Installers made with Inno Setup: real ones for each way of packing, and made-up ones for each version of the list in them.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { inMemory, Unreadable, type Archive } from '../src/unpack/archive.js';
import { crc32 } from '../src/unpack/crc.js';
import { openInno } from '../src/unpack/inno.js';
import { bytesOf, hasApp, made } from './helpers/archives.js';

const real = (name: string): Uint8Array => bytesOf(`inno-${name}.sparse.json`);
const words = (bytes: Uint8Array): string => Buffer.from(bytes).toString('latin1');
const open = async (bytes: Uint8Array): Promise<Archive> => { const archive = await openInno(inMemory(bytes)); assert.ok(archive); return archive; };

/** What a list is made of. Each part has so many texts, and then so many bytes. */
interface Sizes { header: [texts: number, before: number, after: number]; language: [number, number]; component: number; task: number; key: boolean; file: [texts: number, bytes: number, at: number]; icon: number; registry: number; run: [number, number]; place: [start: number, sum: number, marks: number] }
/** What changed in it with each version, by Inno Setup's own definition. */
const CHANGES: [id: string, change: Partial<Sizes>][] = [
  ['5.5.0 (u)', { header: [27, 77, 18], language: [10, 21], component: 42, task: 26, key: false, file: [10, 43, 20], icon: 32, registry: 29, run: [13, 27], place: [4, 20, 2] }],
  ['5.5.6 (u)', { header: [28, 77, 18] }], ['5.5.7 (u)', { header: [28, 74, 18] }], ['6.0.0 (u)', { header: [30, 84, 18] }], ['6.1.0 (u)', { icon: 48 }],
  ['6.3.0', { header: [32, 84, 17], place: [4, 20, 3] }], ['6.4.0.1', { header: [32, 96, 16], place: [4, 32, 3] }], ['6.4.2', { header: [33, 96, 16] }], ['6.4.3', { place: [4, 32, 1] }],
  ['6.5.0', { header: [34, 48, 16], key: true, file: [16, 77, 53] }], ['6.5.2', { header: [34, 56, 16], place: [8, 32, 1] }],
  ['6.6.0', { header: [34, 64, 16], language: [8, 19] }], ['6.6.1', { header: [34, 65, 16] }], ['6.7.0', { header: [39, 75, 18], component: 39, task: 23, file: [16, 80, 53] }],
  ['7.0.0.3', { header: [39, 79, 18], file: [16, 81, 53], registry: 30, run: [14, 28] }], ['7.1.1', { header: [38, 79, 18] }], ['7.2.0', {}],
];
/** Before 6.0 there was an Inno Setup without Unicode as well. */
const OLD = '5.5.7';

interface Put { to: string; text: string; check?: string; below?: number; /** Nobody checks it. */ isLoose?: boolean }
/** A call to a place 16 bytes on. It's packed as one to the 21st byte of the file. */
const CALL = 'è\x10\0\0\0';
const NOTES: Put[] = [{ to: '{app}\\Notes.exe', text: `${CALL} is a program` }, { to: '{app}\\lib\\Grüße.txt', text: 'x' }, { to: '{tmp}\\setup.dll', text: 'helps' }];
interface How { files?: Put[]; icons?: string[]; runs?: [place: string, waits: number, marks: number][]; isPacked?: boolean; isLocked?: boolean; isListLocked?: boolean; isElsewhere?: boolean; values?: { name: string; type?: number; part?: string; below?: number }[]; /** Changes the list before it gets its checksums. */ change?: (list: Buffer) => Buffer }

const number = (n: number, bytes = 4): Buffer => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(n)); return b.subarray(0, bytes); };
const withSum = (bytes: Buffer): Buffer => Buffer.concat([number(crc32(bytes)), bytes]);

/** An installer that has nothing in it but what a reader needs. */
function madeUp(id: string, { files = NOTES, icons = ['{uninstallexe}', '{app}\\notes.EXE'], runs = [['{app}\\Notes.exe', 0, 4]], isPacked = true, isLocked = false, isListLocked = false, isElsewhere = false, values = [], change = (list) => list }: How = {}): Uint8Array {
  const [isWide, last, [version, u]] = [id !== OLD, CHANGES.findIndex(([other]) => other.startsWith(id)), id.split(' ')];
  const s = Object.assign({}, ...CHANGES.slice(0, last + 1).map(([, change]) => change)) as Sizes;
  const since = (id: string) => last >= CHANGES.findIndex(([other]) => other === id);
  const text = (t = '') => { const b = Buffer.from(t, isWide ? 'utf16le' : 'latin1'); return Buffer.concat([number(b.length), b]); };
  /** What isn't given is filled up, so that a reader that's off by a byte comes upon nonsense. */
  const entry = ([texts, bytes]: readonly [number, number, ...unknown[]], said: Record<number, string> = {}, rest: [at: number, ...Buffer[]][] = []) => {
    const b = Buffer.alloc(bytes, 0x7f);
    for (const [at, ...parts] of rest) Buffer.concat(parts).copy(b, at);
    return Buffer.concat([...Array.from({ length: texts }, (_, i) => text(said[i])), b]);
  };

  const [chunks, places]: [Buffer[], Buffer[]] = [[], []];
  let start = 0;
  for (const { text: t, isLoose = false } of files) {
    const [bytes, isMixed, [long, sum, marks]] = [Buffer.from(t, 'latin1'), isPacked && t.startsWith(CALL), s.place];
    const mixed = Buffer.from(isMixed ? t.replace(CALL, 'è\x15\0\0\0') : t, 'latin1');
    // As they are, or as the one piece of LZMA2 that says so.
    const packed = isPacked ? Buffer.concat([Buffer.from([24, 1, 0, bytes.length - 1]), mixed, Buffer.alloc(1)]) : bytes;
    const [mixedMark, lockedMark, packedMark] = marks === 1 ? [4, 8, 16] : [16, 64, 128];
    const mark = (isMixed ? mixedMark! : 0) + (isLocked ? lockedMark! : 0) + (isPacked ? packedMark! : 0);
    chunks.push(Buffer.from('zlb\x1a'), packed);
    places.push(Buffer.concat([Buffer.alloc(8), number(start, long), number(0, 8), number(bytes.length, 8), number(packed.length, 8), createHash(sum === 20 ? 'sha1' : 'sha256').update(isLoose ? 'something else' : bytes).digest(), number(133_000_000_000_000_000, 8), Buffer.alloc(8), number(mark, marks)]));
    start += 4 + packed.length;
  }

  const [texts, before, after] = s.header;
  const at = s.file[2];
  const kinds: Buffer[][] = [
    [entry(isWide ? s.language : [s.language[0], s.language[1] + 4], { 0: 'english' })], [entry([2, 4])], [entry([1, 0])], [entry([4, 30])], [entry([5, s.component], { 0: 'Main' }, [[since('6.7.0') ? 30 : 33, number(1, 1)]])], [entry([6, s.task])], [entry([7, 27])], ...(s.key ? [[entry([3, 0])]] : []),
    [entry(s.file, {}, [[at, number(-1)]]), ...files.map(({ to, check = '', below = 0, isLoose = false }, i) => entry(s.file, { 1: to, 7: check }, [[at - 6, number(below)], [at, number(i)], ...(isLoose ? [[at + (since('7.0.0.3') ? 21 : 20), number(0x80, 1)] as [number, Buffer]] : [])]))], files.map(() => Buffer.alloc(0)),
    icons.map((to) => entry([13, s.icon], { 1: to })), [entry([10, 21])], [entry([9, s.registry]), ...values.map(({ name, type = 1, part = '', below = 0 }) => entry([9, s.registry], { 0: 'Software\\Notes', 1: name, 3: part }, [[14, number(below)], [20, number(0x80000001)], [26, number(type, 1)]]))], [entry([7, 21])], [entry([7, 21])],
    runs.map(([to, waits, marks]) => entry(s.run, { 0: to }, [[24, number(waits, 1)], [s.run[1] - 2, number(marks, 2)]])), [entry(s.run)],
  ];
  const list = Buffer.concat([entry([texts, 0], { 0: 'Notes', 4: 'Nobody', 9: '1.0' }), Buffer.alloc(isWide ? 16 : 48), ...kinds.map((all) => number(all.length)), Buffer.alloc(before, 0x7f), number(isPacked ? 4 : 0, 1), Buffer.alloc(after, 0x7f), ...kinds.flat()]);

  const is65 = since('6.5.0');
  const block = (bytes: Buffer) => { const all = Buffer.concat(Array.from({ length: Math.ceil(bytes.length / 4096) }, (_, i) => withSum(bytes.subarray(i * 4096, i * 4096 + 4096)))); return Buffer.concat([withSum(Buffer.concat([number(all.length, since('6.7.0') ? 8 : 4), Buffer.alloc(1)])), all]); };
  const lock = is65 ? withSum(Buffer.concat([Buffer.from([isListLocked ? 2 : 0]), Buffer.alloc(48)])) : Buffer.alloc(0);
  const behind = Buffer.concat([...chunks, Buffer.from(`Inno Setup Setup Data (${version})${u ? ` ${u}` : ''}`.padEnd(64, '\0')), lock, block(change(list)), block(Buffer.concat(places))]);
  // The table counts in 64 bits since 6.5.0.
  const [long, from] = [is65 ? 8 : 4, 0x400 + (is65 ? 64 : 44)];
  const said = Buffer.concat([Buffer.from('rDlPtS\xcd\xe6\xd7{\x0b*', 'latin1'), number(is65 ? 2 : 1), number(from + behind.length, long), Buffer.alloc(long + 8), number(from + start, long), number(isElsewhere ? 0 : from, long), Buffer.alloc(is65 ? 4 : 0)]);
  const table = Buffer.concat([said, number(crc32(said))]);
  // The least that a program for Windows can be: one section, and in it three folders in each other with one resource.
  const program = Buffer.alloc(0x400);
  const put = (at: number, ...numbers: number[]) => { for (const [i, n] of numbers.entries()) program.writeUInt32LE(n, at + i * 4); };
  program.write('MZ'); program.write('PE', 0x40); program.writeUInt16LE(1, 0x46); program.writeUInt16LE(0xe0, 0x54); program.writeUInt16LE(0x10b, 0x58);
  put(0x3c, 0x40); put(0xc8, 0x1000); put(0x140, 0x1000, 0x1000, 0x200 + table.length, 0x200);
  for (const [i, kind] of [10, 11_111, 0].entries()) { program.writeUInt16LE(1, 0x20e + i * 24); put(0x210 + i * 24, kind, i < 2 ? 0x80000000 + (i + 1) * 24 : 72); }
  put(0x248, 0x1200, table.length);
  return new Uint8Array(Buffer.concat([program, table, behind]));
}

describe('Inno Setup installers', () => {
  for (const name of ['solid-lzma2', 'lzma', 'zip', 'bzip']) it(`packed as ${name} open`, async () => {
    const archive = await open(real(name));
    assert.deepEqual((await hasApp(archive)).map((f) => f.path), ['{tmp}/helper.dat']);
    assert.equal(archive.isSolid, name === 'solid-lzma2' || name === 'lzma');
    assert.deepEqual(archive.starts, ['Tiny Notes.exe']);
    assert.deepEqual(archive.about, { name: 'Tiny Notes', version: '1.0.0', maker: 'Nobody' });
  });

  for (const id of [...CHANGES.map(([id]) => id), OLD]) it(`of version ${id} open`, async () => {
    const archive = await open(madeUp(id));
    assert.deepEqual(archive.files.map((f) => f.path), ['Notes.exe', 'lib/Grüße.txt', '{tmp}/setup.dll']);
    for (const [i, f] of archive.files.entries()) assert.equal(words(await archive.read(f)), NOTES[i]!.text);
    assert.equal(new Date(archive.files[0]!.changed).getUTCFullYear(), 2022);
    assert.deepEqual(archive.starts, ['Notes.exe']);
    assert.deepEqual(archive.about, { name: 'Notes', version: '1.0', maker: 'Nobody' });
  });

  it('from a changed Inno Setup that writes one byte more open too', async () => {
    const change = (list: Buffer) => { const at = list.indexOf(Buffer.from('english', 'utf16le')) - 4; return Buffer.concat([list.subarray(0, at), Buffer.alloc(1), list.subarray(at)]); };
    assert.equal((await open(madeUp('5.5.0 (u)', { change }))).files.length, 3);
  });

  it('have the file for most computers, where several go to one place', async () => {
    const chosen = async (...some: [text: string, check?: string, below?: number][]) => { const { files, read } = await open(madeUp('6.3.0', { files: some.map(([text, check = '', below = 0]) => ({ to: '{app}\\Notes.exe', text, check, below })) })); assert.equal(files.length, 1); return words(await read(files[0]!)); };
    assert.equal(await chosen(['x86', 'not  Is64BitInstallMode'], ['x86', 'IsIA64'], ['x64', 'IsX64']), 'x64');
    assert.equal(await chosen(['arm', 'IsArm64'], ['x64', 'Is64BitInstallMode and not IsArm64'], ['x86', 'not Is64BitInstallMode']), 'x64');
    assert.equal(await chosen(['any'], ['x64', 'InstallX64'], ['arm', 'InstallArm64']), 'x64');
    assert.equal(await chosen(['arm', 'InstallArm64'], ['other', 'InstallOtherArch']), 'other');
    assert.equal(await chosen(['any', 'IsAdmin'], ['other', 'not IsArm64']), 'other');
    assert.equal(await chosen(['x86', 'IsX86OS'], ['any', 'IsAdmin']), 'any');
    assert.equal(await chosen(['new', 'not IsWin7'], ['old', 'IsWin7']), 'new');
    assert.equal(await chosen(['XP', '', 0x06000000], ['new', 'IsAdmin']), 'new');
    // Both are always installed, so the second one is written over the first.
    assert.equal(await chosen(['first'], ['second']), 'second');
  });

  it('name the programs they start, the main one first', async () => {
    const files = ['Notes.exe', 'Settings.exe', 'service.exe', 'Welcome.exe'].map((name) => ({ to: `{app}\\${name}`, text: name }));
    const [icons, runs]: [string[], How['runs']] = [['{app}\\Settings.exe', '{app}\\notes.exe', '{app}\\Notes.exe', '{app}\\readme.txt', '{sys}\\cmd.exe'], [['{app}\\service.exe', 0, 0], ['{app}\\service.exe', 0, 0], ['{app}\\service.exe', 0, 0], ['{app}\\Welcome.exe', 1, 0], ['{app}\\Notes.exe', 0, 4]]];
    for (const id of ['5.5.7 (u)', '7.1.1']) assert.deepEqual((await open(madeUp(id, { files, icons, runs }))).starts, ['Notes.exe', 'Settings.exe', 'Welcome.exe', 'service.exe']);
  });

  it('only claim what they do: not what they delete, or what’s for an older Windows, and with a word on what can be left out', async () => {
    const values = [{ name: 'always', part: 'main other' }, { name: 'part', part: 'other' }, { name: 'gone', type: 0 }, { name: 'old', below: 0x06020000 }];
    for (const id of ['5.5.7 (u)', '6.6.1', '6.7.0', '7.1.1']) {
      const { acts } = (await open(madeUp(id, { values, icons: [], runs: [['{app}\\Notes.exe', 0, 4], ['{app}\\silent.exe', 0, 0x20], ['{app}\\now.exe', 0, 0]] }))).installing!;
      assert.deepEqual(acts.flatMap((a) => (a.act === 'registry' && a.name ? [`${a.name}${a.isChoice ? '?' : ''}`] : [])), ['always', 'part?'], id);
      assert.deepEqual(acts.flatMap((a) => (a.act === 'runs' && a.when === 'installing' ? [`${a.command}${a.isChoice ? '?' : ''}`] : [])), ['"{app}\\Notes.exe"?', '"{app}\\now.exe"'], id);
    }
  });

  it('say where a file lies that isn’t packed', async () => {
    const bytes = madeUp('6.1.0 (u)', { isPacked: false });
    const { files, read, place } = await open(bytes);
    const { at, bytes: length } = (await place!(files[0]!))!;
    assert.equal(words(bytes.subarray(at, at + length)), NOTES[0]!.text);
    assert.equal(words(await read(files[0]!)), NOTES[0]!.text);
    const packed = await open(madeUp('6.1.0 (u)'));
    assert.equal(await packed.place!(packed.files[0]!), null);
  });

  it('have files that were meant to be changed later the way they are now', async () => {
    for (const id of ['5.5.7 (u)', '6.5.0', '7.1.1']) { const { files, read } = await open(madeUp(id, { files: [{ to: '{app}\\licence.key', text: 'yours', isLoose: true }] })); assert.equal(words(await read(files[0]!)), 'yours'); }
  });

  it('say that they’re locked, or not known', async () => {
    const is = (why: Unreadable['why']) => (e: unknown) => e instanceof Unreadable && e.why === why;
    for (const id of ['5.5.7 (u)', '6.7.0']) { const { files, read } = await open(madeUp(id, { isLocked: true })); await assert.rejects(read(files[0]!), is('locked')); }
    await assert.rejects(open(madeUp('6.7.0', { isListLocked: true })), is('locked'));
    // With all of it in setup-1.bin next to it.
    await assert.rejects(open(madeUp('6.7.0', { isElsewhere: true })), is('unknown'));
    const later = madeUp('6.7.0');
    later.set(Buffer.from('6.9.0'), Buffer.from(later).indexOf('6.7.0'));
    await assert.rejects(open(later), is('unknown'));
    assert.equal(await openInno(made('lzma-solid.nsis.exe')), null);
  });

  it('are damaged at worst, whatever somebody did to them', async () => {
    let seed = 1;
    const random = (n: number) => (seed = (seed * 48_271) % 0x7fffffff) % n;
    const only = (e: unknown) => { if (!(e instanceof Unreadable)) throw e; };
    const readAll = async (bytes: Uint8Array) => { const archive = await openInno(inMemory(bytes)).catch(only); for (const f of archive?.files ?? []) await archive!.read(f).catch(only); };
    const whole = [real('lzma'), real('solid-lzma2'), real('zip')];
    for (let i = 0; i < 40; i++) await readAll(whole[i % 3]!.subarray(0, Math.floor((whole[0]!.length * i) / 40)));
    for (let i = 0; i < 200; i++) {
      const bytes = whole[i % 3]!.slice();
      let at: number;
      do at = random(bytes.length); while (bytes[at] === 0);
      bytes[at] = random(256);
      await readAll(bytes);
    }
    // Checksums keep most of that from the list. Whoever means harm would get them right.
    const change = (list: Buffer) => { for (let n = random(4); n >= 0; n--) list[random(list.length)] = random(2) ? random(256) : 0xff; return list; };
    for (let i = 0; i < 1_000; i++) await readAll(madeUp(CHANGES[i % CHANGES.length]![0], { change }));
  });
});
