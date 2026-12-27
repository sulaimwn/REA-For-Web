// Tars and whatever they're packed with, and packages for Linux and the Mac, made by GNU tar, dpkg-deb, rpmbuild and pkgbuild.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { constants, deflateSync, gzipSync, zstdCompressSync } from 'node:zlib';
import { inMemory, Unreadable, type Archive, type Source } from '../src/unpack/archive.js';
import { unpackBzip2 } from '../src/unpack/bzip2.js';
import { crc32 } from '../src/unpack/crc.js';
import { openDeb } from '../src/unpack/deb.js';
import { openPkg } from '../src/unpack/pkg.js';
import { openRpm } from '../src/unpack/rpm.js';
import { unpackStream } from '../src/unpack/stream.js';
import { openTar } from '../src/unpack/tar.js';
import { unpackXz } from '../src/unpack/xz.js';
import { unpackZstd } from '../src/unpack/zstd.js';
import { bytesOf, hasApp, MAC_APP, made } from './helpers/archives.js';

const fails = (why: string) => (e: unknown) => e instanceof Unreadable && e.why === why;
const paths = (files: readonly { path: string }[]) => files.map((f) => f.path).sort();
const textOf = async (archive: Archive, path: string) => new TextDecoder().decode(await archive.read(archive.files.find((f) => f.path === path)!));

/** Two texts, one of them with a second name, a link, a long name and a file with a hole of 3 MB, packed by GNU tar in its own format and in the standard one. */
const ODD = {
  gnu: 'KLUv/WAAJ90IAHLLIhhwzQNEa8UGCMAHv3ne9ZSNIU07UMCQPynNo6POtIClX9X0y1VBAfs1N8fIU3+tu43n3b8cy9KmKpbe+mwtp1i68yalbOaXhttb++vmK90lUGe+kHxtBIgqd0LCJBR7lO69yPxCJF+JgS22+j3JHkoRVgqa10YMFbuDsZvhi84jdA02boZQNjMEqQEzoJG1AOEpSEkqjQGgjgQSiAzd9EC93SQoyGSA4noAphBg8gPPNP+8ZmxAqUz+B2h61nHwD4ga1BvkTavAqzjaLQwQctOW6jSApB42Lv8BCaJAqLImddl5Upe2CkxVARzQ8gMQ/wfEFF9ktc+GSU0bAAWrD5LtMuKJY6ilGDqgtdKhpuBULMmNWQA8lTM=',
  pax: 'KLUv/WAAJz0LAMKPLhxQbR1A/j+9+NjBh7+QABHZJm1SZjLjVUXVk5UM2xi/w0UUHzZJAt+TAAZfS5dzgZ+okYDRasr21duq29id1TOPcEi03XxtD37yIuPe2UbwJVR8pll0I4UP7cBpGM6hPjruERXCUEjMbfnGfxoYUIpTtsa9rTXgY1JTalvtpZroiTxKeYeDigI2jOK8o7jB4nGP1HojKXeb7fJaLKLqLfD4X1I1HfdESHpKppq+GDdzXt/UdG+agWVpAkCgYaFyEo3MFKaaMZDMyEggpW7zQh9jEijIVmAc5wE8QQDLDd51/1w7RlX2jgHIcT+bTOAf4KoNnqUsNAIFS2XkfgBODHsL27XfDiSeAACJUBVxNkfr2n8NXDOgSLqOqVZv7KLXppUOdA1oI8ZuRbLnmV7KasFUr/IBiBf0JzVziGqy3ZRzsBigkMBSQ2csmOkQG1vFikkGYMF5VIGeZg78IcsQa4DkKUAB',
};
/** A tar with these files. A text that starts with an arrow is a link, and one with a double arrow is another name for a file. Something else says itself what kind it is. */
function tarOf(files: Record<string, string> | [path: string, text: string, kind?: string][]): Buffer {
  return Buffer.concat([...(Array.isArray(files) ? files : Object.entries(files)).flatMap(([path, text, kind = '0']) => {
    const [head, body] = [Buffer.alloc(512), Buffer.from(/^[-=]> /u.test(text) ? '' : text, 'latin1')];
    head.write(path);
    head.write(body.length.toString(8).padStart(11, '0'), 124);
    head.write(' '.repeat(8), 148);
    head.write(/^[-=]> /u.test(text) ? `${text.startsWith('-') ? 2 : 1}${text.slice(3)}` : kind, 156);
    head.write(`${head.reduce((n, b) => n + b, 0).toString(8).padStart(6, '0')}\0`, 148);
    return [head, body, Buffer.alloc(-body.length & 511)];
  }), Buffer.alloc(1024)]);
}
/** A Debian package in which nothing is packed. */
const debOf = (files: Record<string, string>, scripts: Record<string, string> = {}): Buffer => Buffer.concat([Buffer.from('!<arch>\n'), ...Object.entries({ 'debian-binary': Buffer.from('2.0\n'), 'control.tar': tarOf({ './control': 'Package: notes\nDescription: Notes\n and more of them\n', ...scripts }), 'data.tar': tarOf(files) }).flatMap(([name, part]) => [Buffer.from(`${name.padEnd(48)}${String(part.length).padEnd(10)}\`\n`), part])]);
/** Gives a field in the header of an RPM another number, so that nobody finds it. `kind`: 4 for a number, 6 for a text. */
const without = (rpm: Uint8Array, tag: number, kind: 4 | 6): Buffer => { const now = Buffer.from(rpm); now.writeUInt32BE(9_999, now.indexOf(Buffer.from(Uint32Array.of(tag, kind).buffer).swap32())); return now; };
/** An RPM without the packing around its files, and without the kind of checksum they have. */
async function plainRpm(name: string): Promise<{ head: Buffer; files: Buffer }> {
  const bytes = Buffer.from(bytesOf(name));
  const at = bytes.indexOf(Buffer.from('fd377a585a', 'hex'));
  return { head: without(bytes.subarray(0, at), 5093, 4), files: Buffer.from((await unpackStream(bytes.subarray(at)))!) };
}

describe('tar archives', () => {
  for (const name of ['gnu.tar.gzip', 'pax.tar.gz', 'gnu.tar.bzip2', 'blocks.tar.xz', 'x86.tar.xz', 'old.tar.lzma', 'fast.tar.zst', 'long.tar.zst']) it(`${name} opens`, async () => {
    assert.deepEqual(await hasApp((await openTar(made(name)))!, 'Tiny Notes/'), []);
  });
  it('that aren’t packed are listed without reading what’s in them', async () => {
    const whole = inMemory(tarOf({ 'big.bin': 'x'.repeat(5_000_000), 'notes.txt': 'tiny' }));
    let read = 0;
    const archive = await openTar({ size: whole.size, read: (at, bytes) => { read += bytes; return whole.read(at, bytes); } });
    assert.deepEqual(paths(archive!.files), ['big.bin', 'notes.txt']);
    assert.ok(read < 200_000, `${read} bytes tell what's in it`);
    const { source, at, bytes } = (await archive!.place!(archive!.files[1]!))!;
    assert.equal(new TextDecoder().decode(await source.read(at, bytes)), 'tiny');
  });
  for (const [format, packed] of Object.entries(ODD)) it(`have links, long names, files with two names and files with holes: ${format}`, async () => {
    const archive = (await openTar(inMemory(Buffer.from(packed, 'base64'))))!;
    assert.deepEqual(archive.files.map((f) => [f.path, f.size]), [[`odd/deep/${'a-rather-long-name-'.repeat(6)}.txt`, 4], ['odd/holes.bin', 3_145_731], ['odd/notes.txt', 17], ['odd/same.txt', 17]]);
    assert.deepEqual([...archive.links], [['odd/deep/link.txt', '../notes.txt']]);
    assert.deepEqual([await textOf(archive, 'odd/notes.txt'), await textOf(archive, 'odd/same.txt')], ['Notes, tiny ones\n', 'Notes, tiny ones\n']);
    assert.equal(archive.files[2]!.changed, Date.UTC(2026, 0, 2, 3, 4, 5));
    // Python's tarfile gets the same.
    assert.equal(crc32(await archive.read(archive.files[1]!)), 1_546_951_392);
    assert.equal(await archive.place!(archive.files[1]!), null);
  });
  it('keep a file that was packed twice, and links to links', async () => {
    // `tar -cf notes.tar notes notes/a.txt` has a.txt twice, and the second time it's a link to itself.
    const archive = (await openTar(inMemory(tarOf([['notes/a.txt', 'one'], ['notes/a.txt', '=> notes/a.txt'], ['link', '-> notes/a.txt'], ['same link', '=> link'], ['b.txt', '=> notes/a.txt'], ['c.txt', '=> b.txt']]))))!;
    assert.deepEqual(await Promise.all(archive.files.map(async (f) => [f.path, await textOf(archive, f.path)])), [['notes/a.txt', 'one'], ['b.txt', 'one'], ['c.txt', 'one']]);
    assert.deepEqual([...archive.links], [['link', 'notes/a.txt'], ['same link', 'notes/a.txt']]);
  });
  it('can have nothing in them', async () => assert.deepEqual((await openTar(inMemory(gzipSync(Buffer.alloc(10_240)))))!.files, []));
  it('don’t fill the memory with names', async () => {
    // One note says for all files where they lead, and that's 1 MB long.
    const links = (count: number) => openTar(inMemory(tarOf([['note', `1000018 linkpath=${'a'.repeat(1_000_000)}\n`, 'g'], ...Array.from({ length: count }, (_, i): [string, string] => [`link ${i}`, '-> x'])])));
    assert.equal((await links(60))!.links.size, 60);
    await assert.rejects(links(80), fails('too-big'));
    // And here nobody is told anything 2,200,000 times.
    const lines: [string, string, string] = ['notes', '9 path=a\n'.repeat(110_000), 'x'];
    await assert.rejects(openTar(inMemory(tarOf([...Array<typeof lines>(20).fill(lines), ['a', '']]))), fails('too-big'));
  });
  it('keep what a file was at last, and nothing that a Mac notes about it', async () => {
    const archive = (await openTar(inMemory(tarOf({ './notes.txt': 'old', './._notes.txt': 'Mac', 'notes.txt': 'new', '../../etc/passwd': 'out' }))))!;
    assert.deepEqual(paths(archive.files), ['etc/passwd', 'notes.txt']);
    assert.equal(await textOf(archive, 'notes.txt'), 'new');
  });
  it('aren’t all that’s packed: notes.txt.gz has one file in it', async () => {
    const packed = inMemory(gzipSync('Notes, tiny ones'));
    const archive = (await openTar(packed, 'notes.txt.gz'))!;
    assert.equal(await textOf(archive, 'notes.txt'), 'Notes, tiny ones');
    assert.equal(await openTar(packed), null);
    assert.equal(await openTar(made('expected.json'), 'expected.json'), null);
  });
});

describe('packed streams', () => {
  /** Neither random nor all the same. */
  const some = (length: number): Buffer => { const b = Buffer.alloc(length); for (let i = 0, x = 7; i < length; i++) { x = (x * 1_103_515_245 + 12_345) & 0x7fffffff; b[i] = i > 900 && x & 0x30000 ? b[i - 900 + (x >> 28)]! : 97 + ((x >> 16) % 23); } return b; };

  it('can follow each other', async () => {
    const [a, b] = [some(300_000), some(70_000)];
    const skipped = Buffer.from('502a4d180300000001020300', 'hex').subarray(0, 11);
    for (const parts of [[gzipSync(a), gzipSync(''), gzipSync(b)], [zstdCompressSync(a), skipped, zstdCompressSync(b)]]) assert.deepEqual(Buffer.from((await unpackStream(Buffer.concat(parts)))!), Buffer.concat([a, b]));
  });
  it('of zstd are as node’s own zstd packed them', () => {
    for (const [length, data] of [0, 1, 300, 20_000, 400_000].flatMap((n) => [some(n), Buffer.alloc(n, 'a')]).entries()) for (const level of [-5, 1, 3, 9, 19]) {
      const packed = new Uint8Array(zstdCompressSync(data, { params: { [constants.ZSTD_c_compressionLevel]: level, [constants.ZSTD_c_contentSizeFlag]: length & 1, [constants.ZSTD_c_checksumFlag]: 1 } }));
      assert.ok(data.equals(unpackZstd(packed, null)), `${data.length} bytes at level ${level}`);
      assert.ok(data.subarray(0, 1_000).equals(unpackZstd(packed, Math.min(1_000, data.length))), 'the first ones do as well');
      assert.throws(() => unpackZstd(packed, data.length + 1), fails('damaged'));
    }
    // Its fifth byte says that there's a dictionary.
    assert.throws(() => unpackZstd(Uint8Array.of(0x28, 0xb5, 0x2f, 0xfd, 0x21, 9, 2, 17, 0, 0, 7, 8), null), fails('unknown'));
  });
});

describe('packed streams that somebody made up or broke', () => {
  let x = 20_261_227;
  const random = (n: number) => { x = (x * 1_103_515_245 + 12_345) & 0x7fffffff; return (x >> 8) % n; };
  for (const [name, open] of [['gnu.tar.gzip', openTar], ['gnu.tar.bzip2', openTar], ['blocks.tar.xz', openTar], ['long.tar.zst', openTar], ['zstd.deb', openDeb], ['zstdio.rpm', openRpm]] as const) it(`never give wrong bytes without a word: ${name}`, async () => {
    const sums = async (bytes: Uint8Array) => { const archive = (await open(inMemory(bytes)))!; return JSON.stringify(await Promise.all(archive.files.map(async (f) => [f.path, crc32(await archive.read(f))]))); };
    const bytes = bytesOf(name);
    const right = await sums(bytes);
    for (let i = 0; i < 25; i++) {
      const [at, bit] = [random(bytes.length), 1 << random(8)];
      bytes[at]! ^= bit;
      try { assert.equal(await sums(bytes), right, `bit ${bit} of byte ${at}`); } catch (e) { if (!(e instanceof Unreadable)) throw e; }
      bytes[at]! ^= bit;
    }
  });
  it('take no more room than they’re worth', async () => {
    // 10 MB of zeros, by Python.
    const zeros = Buffer.from('QlpoOTFBWSZTWdOl3HwATJfAEMAAAAgACCAAMMwFKaaqRFGwFEUeLuSKcKEhp0u4+A==', 'base64');
    assert.equal(unpackBzip2(zeros).length, 10_000_000);
    assert.throws(() => unpackBzip2(zeros, null, false, 5_000_000), fails('too-big'));
    assert.throws(() => unpackZstd(zstdCompressSync(Buffer.alloc(3_000_000)), null, undefined, 1_000_000), fails('too-big'));
    assert.throws(() => unpackXz(bytesOf('blocks.tar.xz'), undefined, 100_000), fails('too-big'));
    // An empty file, whose list now says that there's one block with 1.8 GB in it.
    const start = Buffer.from('fd377a585a000001 6922de36 0200210116000000 742fe5a3 00000000'.replaceAll(' ', ''), 'hex');
    const list = Buffer.from([0, 1, 17, ...[0, 1, 2, 3].map((i) => ((1_800_000_000 / 128 ** i) & 127) | 128), 6]);
    await assert.rejects(unpackStream(Buffer.concat([start, list, Buffer.alloc(4), Buffer.alloc(4), Buffer.from('020000000001595a', 'hex')])), fails('damaged'));
  });
  it('take no time for thousands of empty ones', async () => {
    const [none, start] = [Buffer.from('fd377a585a000001 6922de36 00000000 1cdf4421 9042990d 01000000 0001 595a'.replaceAll(' ', ''), 'hex'), performance.now()];
    assert.equal(none.length, 32);
    assert.equal((await unpackStream(Buffer.concat(Array<Buffer>(200_000).fill(none))))!.length, 0);
    assert.equal((await unpackStream(Buffer.concat(Array<Buffer>(30_000).fill(gzipSync('')))))!.length, 0);
    assert.ok(performance.now() - start < 3_000);
  });
});

describe('packages for Linux', () => {
  const about = { name: 'tiny-notes', version: '1.0.0', summary: 'Notes, tiny ones' };
  for (const name of ['gzip.deb', 'xz.deb', 'zstd.deb']) it(`${name} opens`, async () => {
    const archive = (await openDeb(made(name)))!;
    assert.deepEqual(paths(await hasApp(archive, 'opt/Tiny Notes/')), ['usr/share/applications/tiny-notes.desktop']);
    // In the menu it has a better name than the package.
    assert.deepEqual(archive.about, { ...about, name: 'Tiny Notes', maker: 'Nobody' });
    assert.deepEqual(archive.starts, ['opt/Tiny Notes/Tiny Notes.exe']);
  });
  for (const name of ['gzdio.rpm', 'bzdio.rpm', 'xzdio.rpm', 'zstdio.rpm']) it(`${name} opens`, async () => {
    const archive = (await openRpm(made(name)))!;
    assert.deepEqual(await hasApp(archive, 'opt/Tiny Notes/'), []);
    assert.deepEqual({ ...archive.about }, { ...about, maker: undefined });
  });
  it('with a file over 4 GB have only numbers before their files', async () => {
    const { head, files } = await plainRpm('xzdio.rpm');
    const parts: Buffer[] = [];
    for (let at = 0, i = 0; ; i++) {
      const number = (k: number) => parseInt(files.toString('latin1', at + 6 + k * 8, at + 14 + k * 8), 16);
      const from = (at + 113 + number(11)) & ~3;
      if (files.toString('latin1', at + 110, at + 120) === 'TRAILER!!!') { parts.push(files.subarray(at)); break; }
      at = (from + number(6) + 3) & ~3;
      parts.push(Buffer.from(`07070X${i.toString(16).padStart(8, '0')}\0\0`), files.subarray(from, at));
    }
    assert.deepEqual(await hasApp((await openRpm(inMemory(Buffer.concat([head, ...parts]))))!, 'opt/Tiny Notes/'), []);
  });
  it('say what their menu starts, also behind links and scripts, the app itself first', async () => {
    const program = '\x7fELF and so on';
    const archive = (await openDeb(inMemory(debOf({
      './usr/share/applications/away.desktop': '[Desktop Entry]\nExec=/usr/bin/nothing\n', './usr/share/applications/handler.desktop': '[Desktop Entry]\nNoDisplay=true\nExec=/opt/Notes/handler %u\n',
      './usr/share/applications/more.desktop': '[Desktop Entry]\nExec="/opt/Notes/more notes" --new %U\n[Desktop Action x]\nExec=/opt/Notes/handler\n', './usr/share/applications/notes.desktop': '[Desktop Entry]\nExec=env LANG=C notes %U\n',
      './usr/bin/notes': '-> ../lib/notes/start.sh', './usr/lib/notes': '-> /opt/Notes', './usr/bin/nothing': '-> nothing',
      './opt/Notes/start.sh': '#!/bin/sh\n# exec "$HERE/handler"\nHERE="`dirname "$0"`"\nexec -a "$0" "$HERE/notes-bin" "$@"\n', './opt/Notes/notes-bin': program, './opt/Notes/handler': program, './opt/Notes/more notes': program,
    }))))!;
    assert.deepEqual(archive.starts, ['opt/Notes/notes-bin', 'opt/Notes/more notes', 'opt/Notes/handler']);
    assert.equal(archive.about.summary, 'Notes');
  });
  it('open when their links go round in circles', async () => {
    const start = performance.now();
    // Each step in there leads to 40 more.
    const archive = await openDeb(inMemory(debOf({ './usr/share/applications/a.desktop': '[Desktop Entry]\nExec=/opt/run\n', './opt/run': `#!/bin/sh\n${'x/l '.repeat(1_000)}`, './opt/x/l': `-> ${'l/'.repeat(40)}` })));
    assert.deepEqual(archive!.starts, ['opt/run']);
    assert.ok(performance.now() - start < 1_000);
  });
  it('are no libraries for programmers, which are such archives too', async () => assert.equal(await openDeb(inMemory(Buffer.from(`!<arch>\n${'/'.padEnd(48)}${'0'.padEnd(10)}\`\n`))), null));
});

describe('packages for the Mac', () => {
  for (const name of ['component.pkg', 'component-latest.pkg', 'product.pkg']) it(`${name} opens`, async () => {
    const archive = (await openPkg(made(name)))!;
    assert.deepEqual(paths(await hasApp(archive, 'Applications/', MAC_APP)), ['Applications/Tiny Notes.app/Contents/Info.plist']);
    assert.deepEqual(archive.about, { name: 'Tiny Notes', version: '1.0.0' });
  });

  /** A cpio archive of the old kind, with its numbers in digits from 0 to 7. */
  const cpioOf = (files: Record<string, string>): Buffer => Buffer.concat(Object.entries({ ...files, 'TRAILER!!!': '' }).map(([path, text]) => {
    const digits = (n: number, length: number) => n.toString(8).padStart(length, '0');
    return Buffer.from(`070707${digits(0, 12)}${digits(0o100755, 6)}${digits(0, 12)}${digits(1, 6)}${digits(0, 17)}${digits(Buffer.byteLength(path) + 1, 6)}${digits(Buffer.byteLength(text), 11)}${path}\0${text}`);
  }));
  /** A package with these parts, none of them packed. `change`: something that happened to it on its way here. */
  const pkgOf = (parts: Record<string, string | Buffer>, change = (heap: Buffer) => heap): Source => {
    const heap = Buffer.concat(Object.values(parts).map((part) => Buffer.from(part)));
    let at = 0;
    const list = Buffer.from(`<xar><toc>${Object.entries(parts).map(([path, part]) => {
      const [bytes, steps] = [Buffer.from(part), path.split('/')];
      const data = `<data><archived-checksum style="sha1">${createHash('sha1').update(bytes).digest('hex')}</archived-checksum><offset>${at}</offset><size>${bytes.length}</size><length>${bytes.length}</length><encoding style="application/octet-stream"/></data>`;
      at += bytes.length;
      return `${steps.map((step) => `<file><name>${step}</name>`).join('')}${data}${'</file>'.repeat(steps.length)}`;
    }).join('')}</toc></xar>`);
    const [head, packed] = [Buffer.from('xar!\0\x1c\0\x01'.padEnd(28, '\0'), 'latin1'), deflateSync(list)];
    head.writeUInt32BE(packed.length, 12);
    head.writeUInt32BE(list.length, 20);
    return inMemory(Buffer.concat([head, packed, change(heap)]));
  };
  const info = (place: string, inside = '') => `<pkg-info version="1.5" install-location="${place}" auth="root">${inside}</pkg-info>`;

  it('say what they do, by what the package says of itself', async () => {
    const bundle = (path: string, version: string) => `<bundle path="./${path}" id="x" CFBundleShortVersionString="${version}"/>`;
    const parts = {
      Distribution: '<installer-gui-script><domains enable_anywhere="false" enable_currentUserHome="true" enable_localSystem="false"/></installer-gui-script>',
      'updater.pkg/PackageInfo': info('/', bundle('Library/Updater.app', '9.0')), 'updater.pkg/Payload': cpioOf({ './Library/Updater.app/Contents/MacOS/Updater': 'small' }),
      'app.pkg/PackageInfo': info('/Applications', `${bundle('Tiny.app', '2.0')}<scripts><postinstall file="./set-up"/></scripts>`), 'app.pkg/Payload': cpioOf({ './Tiny.app/Contents/MacOS/Tiny': 'the app itself'.repeat(9) }),
      'app.pkg/Scripts': cpioOf({ './set-up': 'echo set up', './postinstall': 'echo never run' }),
    };
    const archive = (await openPkg(pkgOf(parts)))!;
    assert.deepEqual(paths(archive.files), ['Applications/Tiny.app/Contents/MacOS/Tiny', 'Library/Updater.app/Contents/MacOS/Updater']);
    // Not what keeps the app up to date, though that comes first.
    assert.deepEqual(archive.about, { name: 'Tiny', version: '2.0' });
    assert.deepEqual(archive.installing!.acts, [{ act: 'script', name: 'set-up', text: 'echo set up', when: 'installing' }]);
    const scripts = cpioOf({ './preinstall': `#!/bin/sh\n${'# more\n'.repeat(80_000)}`, './postinstall': '\u00cf\0\0\x01 a program' });
    assert.deepEqual((await openPkg(pkgOf({ PackageInfo: info('/'), Scripts: scripts })))!.installing!.acts.map((a) => (a.act === 'script' ? [a.name, a.text.length] : a)), [['preinstall', 500_000], { act: 'runs', command: 'postinstall', when: 'installing' }]);
    // One that only installs into somebody's own folder does so with their rights.
    assert.equal(archive.installing!.rights, 'user');
    assert.equal((await openPkg(pkgOf({ ...parts, Distribution: parts.Distribution.replaceAll('false', 'true') })))!.installing!.rights, 'administrator');
  });
  it('say so when they’re not what they were', async () => {
    const parts = { PackageInfo: info('/'), Payload: cpioOf({ './notes.txt': 'notes' }) };
    assert.equal(await textOf((await openPkg(pkgOf(parts)))!, 'notes.txt'), 'notes');
    await assert.rejects(openPkg(pkgOf(parts, (heap) => { heap[heap.indexOf('notes', heap.indexOf('.txt'))]! ^= 1; return heap; })), fails('damaged'));
  });
  it('can’t fill up the memory with places that are longer than any path', async () => {
    const deep = await openPkg(pkgOf({ PackageInfo: info(`/${'x'.repeat(4_090)}`), Payload: cpioOf({ './a': 'short enough', './far too long': '' }) }));
    assert.deepEqual(deep!.files.map((f) => f.path.length), [4_092]);
    const many = cpioOf(Object.fromEntries(Array.from({ length: 20_000 }, (_, i) => [`./${i}`, ''])));
    await assert.rejects(openPkg(pkgOf({ PackageInfo: info(`/${'x'.repeat(4_000)}`), Payload: many })), fails('too-big'));
    await assert.rejects(openPkg(pkgOf(Object.fromEntries([[`${'x'.repeat(4_000)}/PackageInfo`, info('/')], ...Array.from({ length: 1_000 }, (_, i) => [`${'x'.repeat(4_000)}/${'y/'.repeat(20)}${i}`, ''])]))), fails('too-big'));
  });
});

describe('packages with scripts', () => {
  const scripts = (archive: Archive | null) => archive!.installing!.acts.map((a) => (a.act === 'script' ? `${a.when}: ${a.name}, ${a.text.trim().split('\n').at(-1)}` : `${a.act} ${JSON.stringify(a)}`));
  it('say what these do', async () => {
    const link = 'registers {"act":"registers","what":"link","name":"tinynotes"}';
    assert.deepEqual(scripts(await openDeb(made('acts.deb'))), ['installing: postinst, systemctl enable tiny-sync.service || true', 'removing: prerm, rm -f /usr/bin/tiny-notes', link]);
    assert.deepEqual(scripts(await openRpm(made('acts.rpm'))), ['installing: %post, systemctl enable tiny-sync.service || :', 'removing: %preun, systemctl disable tiny-sync.service || :', link]);
    const archive = await openPkg(made('acts.pkg'));
    assert.deepEqual(scripts(archive), ['installing: postinstall, exit 0', 'installing: preinstall, exit 0']);
    assert.ok(!paths(archive!.files).some((path) => path.endsWith('install')), 'and they’re no files of the app');
  });
  it('say so however long these are, and also when it’s only a program', async () => {
    const [act] = (await openDeb(inMemory(debOf({ './a.txt': '' }, { './postinst': `#!/bin/sh\n${'# more\n'.repeat(40_000)}` }))))!.installing!.acts;
    assert.ok(act?.act === 'script' && act.name === 'postinst' && act.text.length === 200_000);
    // Without its script, %post is what would have run that.
    assert.deepEqual((await openRpm(inMemory(without(bytesOf('acts.rpm'), 1024, 6))))!.installing!.acts[0], { act: 'runs', command: '/bin/sh', when: 'installing' });
  });
});

it('whatever is done to them, they open or are unreadable', async () => {
  const { head, files } = await plainRpm('acts.rpm');
  const subjects: [string, Uint8Array, (source: Source) => Promise<Archive | null>][] = [
    ...['acts.deb', 'acts.rpm', 'acts.pkg'].map((name): typeof subjects[number] => [name, bytesOf(name), name.endsWith('deb') ? openDeb : name.endsWith('rpm') ? openRpm : openPkg]),
    ['acts.rpm, plain', Buffer.concat([head, files]), openRpm], ['a plain deb', debOf({ './usr/share/applications/a.desktop': 'Exec=a', './usr/bin/a': '-> b' }), openDeb],
    ...Object.entries(ODD).map(([format, packed]): typeof subjects[number] => [`${format} tar`, unpackZstd(Buffer.from(packed, 'base64'), null), (source) => openTar(source)]),
    ['a tar in zstd', zstdCompressSync(tarOf({ 'notes.txt': 'Notes, tiny ones. '.repeat(400), 'more.txt': 'More of them, '.repeat(900) })), (source) => openTar(source, 'x')],
  ];
  let x = 20_261_226;
  const random = (n: number) => { x = (x * 1_103_515_245 + 12_345) & 0x7fffffff; return (x >> 8) % n; };
  for (const [name, bytes, open] of subjects) for (let i = 0; i < 240; i++) {
    const broken = bytes.slice(0, i < 40 ? Math.floor((bytes.length * i) / 40) : undefined);
    if (i >= 40) for (let n = 1 + random(3); n > 0; n--) broken[random(random(2) ? bytes.length : Math.min(bytes.length, 1_500))] = random(256);
    try {
      const archive = await open(inMemory(broken));
      for (const file of archive?.files ?? []) await archive!.read(file);
    } catch (e) { assert.ok(e instanceof Unreadable, `${name}, ${i}: ${e instanceof Error ? e.stack : String(e)}`); }
  }
});
