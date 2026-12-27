// Squashfs images made by mksquashfs, in every way it has to pack, and what AppImages and snaps say about the app in them.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deflateRawSync, deflateSync } from 'node:zlib';
import { inMemory, Unreadable, type Archive, type Source } from '../src/unpack/archive.js';
import { inflateSync } from '../src/unpack/inflate.js';
import { openPackage } from '../src/unpack/package.js';
import { openAppImage, openSquashfs } from '../src/unpack/squashfs.js';
import { bytesOf, hasApp, made } from './helpers/archives.js';

/** What mksquashfs makes of three small files with `-comp lzma -b 4K -tailends -nopad`: a text, another name for it, and 10,000 zeros. */
const TINY = 'aHNxcwMAAAAAAAAAABAAAAEAAAACAAwAYAICAAQAAACEAAAAAAAAAMgBAAAAAAAAwAEAAAAAAAD//////////wcBAAAAAAAAXAEAAAAAAACuAQAAAAAAAP//////////XQAQAAAAEAAAAAAAAAA6Gkogwsf/Ct1rptDOc8xeyM8Y5tDD6hXmytAjhs7r53zqemvWjf/6ugAAXQAQAAAAEAAAAAAAAAAQG4nnd4ykTzKzYRTfpQN2CcweRiIK/3EdEThZ86iiCW0nLXyYMf/7c8AAXQAQAAD4CgAAAAAAAAAynMAGQcAWfBFqOkOlQrgEMqbC7A+8Vt1VQtInGD1xkLv//6FEAABTAF0AIAAApAAAAAAAAAAABIATPBadHy4snlZG+phQV8asjJVUnkbLlkyyMzD+RLzRukTSHj8TLlW75GVGanRFQ3pHZ/+NBGK4FiiQKxPh//+t5AAAPgBdACAAAD8AAAAAAAAAAAEAOcFG5AcQnRCU2nyiZvDZE1OBwJYqqVA6v8FZesJg8wj9Xri/4xt1Q///bsgAABCA0gAAAAAAAAA1AAAAAAAAAJwBAAAAAAAACIAAAAAA6AMAALYBAAAAAAAA';

const fails = (why: string) => (e: unknown) => e instanceof Unreadable && e.why === why;
const ELF = '\x7fELF';

const number = (n: number, bytes: number): Buffer => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt.asUintN(64, BigInt(n))); return b.subarray(0, bytes); };
/** An image with nothing in it packed. A text that starts with an arrow is a link, and what starts like a program may be run. */
function imageOf(files: Record<string, string>): Buffer {
  const [inodes, names, data]: [Buffer[], Buffer[], Buffer[]] = [[], [], []];
  const sizeOf = (parts: Buffer[]) => parts.reduce((n, b) => n + b.length, 0);
  let count = 0;
  const inode = (kind: number, mode: number, ...more: Buffer[]): [kind: number, at: number] => { const at = sizeOf(inodes); inodes.push(number(kind, 2), number(mode, 2), number(0, 4), number(1_600_000_000, 4), number(++count, 4), ...more); return [kind, at]; };
  const folder = (path: string): [kind: number, at: number] => {
    const inside = [...new Set(Object.keys(files).filter((p) => p.startsWith(path)).map((p) => p.slice(path.length).split('/')[0]!))].sort();
    const entries = inside.flatMap((name) => {
      const text = files[path + name];
      const bytes = Buffer.from(text?.replace(/^-> /u, '') ?? '', 'latin1');
      const [kind, at] = text === undefined ? folder(`${path}${name}/`) : text.startsWith('-> ') ? inode(3, 0o777, number(1, 4), number(bytes.length, 4), bytes)
        : inode(2, /^(?:#!|\x7fELF)/u.test(text) ? 0o755 : 0o644, number(96 + sizeOf(data), 4), number(-1, 4), number(0, 4), number(bytes.length, 4), number(bytes.length + 0x1000000, bytes.length ? 4 : 0));
      if (kind === 2) data.push(bytes);
      return [number(at, 2), number(0, 2), number(kind, 2), number(name.length - 1, 2), Buffer.from(name)];
    });
    const at = sizeOf(names);
    names.push(number(inside.length - 1, 4), number(0, 4), number(1, 4), ...entries);
    return inode(1, 0o755, number(0, 4), number(2, 4), number(sizeOf(names) - at + 3, 2), number(at, 2), number(1, 4));
  };
  const [, root] = folder('');
  return imageWith(Buffer.concat(data), piece(...inodes), piece(...names), root, count);
}
/** Bytes of a table, not packed. */
const piece = (...parts: Buffer[]): Buffer => { const all = Buffer.concat(parts); return Buffer.concat([number(all.length + 0x8000, 2), all]); };
/** An image with these tables. */
function imageWith(data: Buffer, first: Buffer, second: Buffer, root: number, count: number): Buffer {
  const users = piece(number(0, 4));
  const start = 96 + data.length;
  const list = start + first.length + second.length + users.length;
  return Buffer.concat([Buffer.from('hsqs'), number(count, 4), number(0, 4), number(131_072, 4), number(0, 4), number(1, 2), number(17, 2), number(0x21b, 2), number(1, 2), number(4, 2), number(0, 2), number(root, 8),
    number(list + 8, 8), number(list, 8), number(-1, 8), number(start, 8), number(start + first.length, 8), number(-1, 8), number(-1, 8), data, first, second, users, number(list - users.length, 8)]);
}
/** The same behind a program that does nothing. */
const appImageOf = (files: Record<string, string>): Buffer => { const program = Buffer.alloc(64); program.write(`${ELF}\x02\x01\x01\0AI\x02`, 'latin1'); program[32] = 64; return Buffer.concat([program, imageOf(files)]); };
const opened = async (open: (source: Source) => Promise<Archive | null>, bytes: Uint8Array): Promise<Archive> => { const archive = await open(inMemory(bytes)); assert.ok(archive); return archive; };

describe('Squashfs images', () => {
  for (const kind of ['gzip', 'xz', 'zstd', 'lz4', 'lzo']) it(`packed with ${kind} open`, async () => {
    const archive = await openSquashfs(made(`${kind}.squashfs`));
    assert.deepEqual(await hasApp(archive!), []);
    assert.equal(archive!.isSolid, false);
  });
  it('packed with LZMA open, with two names for one file and holes in another', async () => {
    const archive = await openSquashfs(inMemory(Buffer.from(TINY, 'base64')));
    const bytes = await Promise.all(archive!.files.map((f) => archive!.read(f)));
    assert.deepEqual(archive!.files.map((f) => f.path), ['again.txt', 'notes.txt', 'zeros.bin']);
    assert.deepEqual(bytes.map((b) => Buffer.from(b).toString()), ['tiny notes '.repeat(1_000), 'tiny notes '.repeat(1_000), '\0'.repeat(10_000)]);
  });
  it('give one file without a look at the others', async () => {
    const whole = made('lzo.squashfs');
    let [read, times] = [0, 0];
    const archive = await openSquashfs({ size: whole.size, read: async (at, bytes) => { read += bytes; times++; return whole.read(at, bytes); } });
    assert.ok(times <= 3 && read < 2_000, `${read} bytes list what's in it`);
    const file = archive!.files.find((f) => f.path === 'Tiny Notes.exe')!;
    assert.equal((await archive!.read(file)).length, file.size);
    assert.ok(read * 2 < whole.size, `${read} of ${whole.size} bytes are enough for one`);
  });
  it('say where a file lies that isn’t packed', async () => {
    const image = inMemory(imageOf({ 'a.txt': 'one', 'b/c.txt': 'two' }));
    const archive = await openSquashfs(image);
    assert.deepEqual(archive!.files.map((f) => f.path), ['a.txt', 'b/c.txt']);
    const place = await archive!.place!(archive!.files[1]!);
    assert.equal(Buffer.from(await image.read(place!.at, place!.bytes)).toString(), 'two');
  });
  it('that are too old, cut short or go in circles say so', async () => {
    const [image, folders] = [bytesOf('gzip.squashfs'), imageOf({ 'a/b/c.txt': 'far down' })];
    const changed = (at: number, value: number, bytes: Uint8Array = image) => { const b = bytes.slice(); b[at] = value; return inMemory(b); };
    await assert.rejects(openSquashfs(changed(28, 3)), fails('unknown'));
    await assert.rejects(openSquashfs(changed(20, 9)), fails('unknown'));
    await assert.rejects(openSquashfs(inMemory(image.subarray(0, 90_000))), fails('damaged'));
    // The folder "a" gets the inode of the one that it's in.
    const at = folders.lastIndexOf(Buffer.from('a')) - 8;
    await assert.rejects(openSquashfs(changed(at, folders[32]!, folders)), fails('damaged'));
    assert.equal(await openSquashfs(made('plain.zip')), null);
  });
});

describe('AppImages', () => {
  it('don’t get away with a size that no file can have', async () => {
    const head = (kind: number, id: number) => [number(kind, 2), number(0o644, 2), number(0, 4), number(0, 4), number(id, 4)];
    const imageOfOne = (size: number): Uint8Array => {
      const file = Buffer.concat([...head(9, 2), number(96, 8), number(size, 8), number(0, 8), number(1, 4), number(-1, 4), number(0, 4), number(-1, 4)]);
      const names = Buffer.concat([number(0, 4), number(0, 4), number(1, 4), number(0, 2), number(0, 2), number(2, 2), number(0, 2), Buffer.from('a')]);
      return imageWith(Buffer.alloc(0), piece(file, ...head(1, 1), number(0, 4), number(2, 4), number(names.length + 3, 2), number(0, 2), number(1, 4)), piece(names), file.length, 2);
    };
    const opening = (size: number) => openPackage(inMemory(imageOfOne(size)), 'notes.squashfs');
    assert.deepEqual((await opening(5_000_000_000))!.archive.files.map((f) => [f.path, f.size]), [['a', 5_000_000_000]]);
    await assert.rejects(opening(2 ** 62), fails('damaged'));
  });
  it('open, and say what they start', async () => {
    const archive = await openAppImage(made('gzip.AppImage'));
    assert.deepEqual((await hasApp(archive!)).map((f) => f.path), ['tiny-notes.desktop']);
    assert.deepEqual(archive!.starts, ['Tiny Notes.exe']);
    assert.equal(archive!.about!.name, 'Tiny Notes');
  });
  it('lead to the program behind their scripts and links', async () => {
    // The way electron-builder makes them, with a script.
    const script = '#!/bin/bash\nif [ -z "$APPDIR" ] ; then APPDIR="$(dirname "$(readlink -f "$0")")"; fi\nexport PATH="${APPDIR}:${APPDIR}/usr/sbin:${PATH}"\nBIN="$APPDIR/tiny notes"\nexec "$BIN" "$@"\n[ -x /usr/bin/zenity ] || APPIMAGE="$APPDIR/AppRun"\n';
    const electron = await opened(openAppImage, appImageOf({ AppRun: script, 'tiny notes': ELF, 'chrome-sandbox': ELF, 'usr/bin/zenity': ELF, 'tiny.desktop': '[Desktop Entry]\nName=Tiny Notes\nExec=AppRun --no-sandbox %U\nX-AppImage-Version=1.2.3\n[Desktop Action new]\nName=New note\nExec=other\n' }));
    assert.deepEqual(electron.starts, ['tiny notes']);
    assert.deepEqual(electron.about, { name: 'Tiny Notes', version: '1.2.3' });
    // The way linuxdeploy does, with links that lead on to where the app lies.
    const linked = await opened(openAppImage, appImageOf({ AppRun: '-> usr/bin/tiny', 'tiny.desktop': '-> usr/share/applications/tiny.desktop', 'usr/share/applications/tiny.desktop': '[Desktop Entry]\nExec=tiny %F\n', 'usr/bin/tiny': '-> ../lib/tiny/run.sh', 'usr/lib/tiny/run.sh': '#!/bin/sh\nexec "$(dirname "$0")"/tiny "$@"\n', 'usr/lib/tiny/tiny': ELF }));
    assert.deepEqual(linked.starts, ['usr/lib/tiny/tiny']);
    const circle = await opened(openAppImage, appImageOf({ AppRun: '-> b', b: '-> AppRun', 'notes.txt': 'nothing to start' }));
    assert.deepEqual(circle.starts, []);
  });
  it('are told from other programs, and from those of an older kind', async () => {
    const image = appImageOf({ 'a.txt': 'one' });
    assert.equal(await openAppImage(inMemory(Buffer.concat([Buffer.from(ELF, 'latin1'), Buffer.alloc(200)]))), null);
    assert.equal(await openAppImage(made('squirrel.exe')), null);
    await assert.rejects(openAppImage(inMemory(image.subarray(0, 64))), fails('damaged'));
    image[10] = 1; image[64] = 0;
    await assert.rejects(openAppImage(inMemory(image)), fails('unknown'));
  });
});

describe('Snaps', () => {
  it('say which program is the app, and not only what gets it ready', async () => {
    const yaml = 'name: tiny\nversion: \'2.0\'\nsummary: Notes\napps:\n  helper:\n    command: bin/helper\n  tiny:\n    command: bin/launch $SNAP/usr/share/tiny/bin/tiny\n    plugs:\n    - home\n  service:\n    daemon: simple\n    command: bin/service\nconfinement: strict\n';
    const files = { 'meta/snap.yaml': yaml, 'bin/launch': '#!/bin/sh\nexec "$@"\n', 'bin/helper': ELF, 'bin/service': ELF, 'usr/share/tiny/bin/tiny': '#!/bin/sh\nHERE="$(dirname "$0")/.."\nexec "$HERE/tiny" "$@"\n', 'usr/share/tiny/tiny': ELF };
    const snap = await opened(openSquashfs, imageOf({ ...files, 'meta/gui/tiny.desktop': '[Desktop Entry]\nName=Tiny Notes\nExec=tiny %U\n', 'meta/gui/tiny-tray.desktop': '[Desktop Entry]\nName=Tray\nExec=tiny.service\n' }));
    assert.deepEqual(snap.starts, ['usr/share/tiny/tiny', 'bin/service']);
    assert.deepEqual(snap.about, { name: 'Tiny Notes', version: '2.0' });
    // Without an app of the snap's own name, and without a menu, there are only commands.
    const commands = await opened(openSquashfs, imageOf({ ...files, 'meta/snap.yaml': yaml.replace('  tiny:', '  other:') }));
    assert.deepEqual(commands.starts, ['bin/helper', 'usr/share/tiny/tiny']);
    assert.equal(commands.about!.name, 'tiny');
  });
  it('are called what they are, and not what one of their parts is', async () => {
    const entry = (name: string, app: string) => `[Desktop Entry]\nName=${name}\nExec=${app} %U\n`;
    const files = { 'meta/snap.yaml': 'name: office\nversion: 7\napps:\n\n  # Each of them\n  base:\n    command: bin/base\n  office:\n    command: bin/office\n', 'bin/base': ELF, 'bin/office': ELF, 'meta/gui/base.desktop': entry('Office Base', 'office.base') };
    const office = await opened(openSquashfs, imageOf({ ...files, 'meta/gui/start-center.desktop': entry('Office', 'office') }));
    assert.deepEqual([office.about!.name, office.starts], ['Office', ['bin/office', 'bin/base']]);
    const parts = { ...files, 'meta/gui/calc.desktop': entry('Office Calc', 'office.calc') };
    assert.equal((await opened(openSquashfs, imageOf(parts))).about!.name, 'office');
    assert.equal((await opened(openSquashfs, imageOf({ ...parts, 'meta/snap.yaml': `title: The Office\n${files['meta/snap.yaml']}` }))).about!.name, 'The Office');
  });
});

describe('Deflate, without the browser’s help', () => {
  it('gives the same as zlib, stops when told to, and notices damage', () => {
    const texts = [Buffer.from('notes '.repeat(9_000)), Buffer.alloc(70_000), Buffer.from(bytesOf('xz.squashfs')), Buffer.concat([bytesOf('gzip.AppImage').subarray(0, 9_000), Buffer.from('end')]), Buffer.alloc(0)];
    for (const text of texts) for (const level of [0, 1, 9]) for (const strategy of [0, 2, 4]) {
      const [bare, zlib] = [deflateRawSync(text, { level, strategy }), deflateSync(text, { level, strategy })];
      assert.deepEqual(Buffer.from(inflateSync(bare, text.length)), text);
      assert.deepEqual(Buffer.from(inflateSync(zlib, text.length + 100, true)), text);
      assert.deepEqual(Buffer.from(inflateSync(bare, text.length >> 1)), text.subarray(0, text.length >> 1));
      // With a checksum it's all or nothing. What's damaged can give more than there was, and looks fine up to there.
      if (text.length) assert.throws(() => inflateSync(zlib, text.length - 1, true), fails('damaged'));
      assert.throws(() => inflateSync(bare.subarray(0, bare.length - 2), text.length), fails('damaged'));
      zlib[zlib.length - 1]! ^= 1;
      assert.throws(() => inflateSync(zlib, text.length, true), fails('damaged'));
    }
  });
});

describe('Images that somebody made up', () => {
  it('don’t keep anybody waiting, whatever is in their scripts, settings and lists', async () => {
    const start = performance.now();
    // A word that could lead anywhere, apps that are further in than any screen is wide, and many entries for many apps.
    await opened(openAppImage, appImageOf({ AppRun: `#!/bin/sh\n${'$'.repeat(130_000)}\n` }));
    assert.equal((await opened(openSquashfs, imageOf({ 'meta/snap.yaml': `name: x\napps:\n${' '.repeat(130_000)}x:\n` }))).files.length, 1);
    const entries = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`meta/gui/${i}.desktop`, `[Desktop Entry]\nExec=${'b '.repeat(490)}\n`]));
    await opened(openSquashfs, imageOf({ 'meta/snap.yaml': `name: x\napps:\n${' a:\n  command: x\n'.repeat(7_000)}`, ...entries }));
    // Lists that lie in each other: every second byte starts one of 4,000 bytes, and each name leads to another one of them.
    const lists = Buffer.alloc(6_000, Buffer.from([0xa0, 0x8f]));
    const names = piece(...Array.from({ length: 300 }, (_, i) => Buffer.concat([number(0, 4), number(i * 2, 4), number(1, 4), number(0, 4), number(2, 2), number(2, 2), Buffer.from(String(i).padStart(3, '0'))])));
    const folder = piece(Buffer.concat([number(1, 2), number(0o755, 2), number(0, 8), number(0, 4), number(0, 4), number(2, 4), number(names.length + 1, 2), number(0, 2), number(1, 4)]));
    await assert.rejects(openSquashfs(inMemory(imageWith(Buffer.alloc(0), Buffer.concat([lists, folder]), names, lists.length * 0x10000, 1))), fails('damaged'));
    // Deflate has blocks of 10 bits with nothing in them. Four of them are five bytes.
    assert.throws(() => inflateSync(Buffer.alloc(500_000, Buffer.from([0x02, 0x08, 0x20, 0x80, 0x00])), 100), fails('damaged'));
    const took = performance.now() - start;
    assert.ok(took < 2_500, `all of that took ${Math.round(took)} ms`);
  });
  it('open, or say that they’re damaged, and nothing else happens', async () => {
    let seed = 1;
    const next = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
    const tried = async (open: typeof openSquashfs, bytes: Uint8Array) => {
      try {
        const archive = await open(inMemory(bytes));
        for (const f of archive?.files ?? []) await archive!.read(f).catch((e: unknown) => { if (!(e instanceof Unreadable)) throw e; });
      } catch (e) { if (!(e instanceof Unreadable)) throw e; }
    };
    const plain = imageOf({ AppRun: '-> a/b', 'a/b': '#!/bin/sh\n"$APPDIR/a/c"\n', 'a/c': ELF, 'x.desktop': '[Desktop Entry]\nExec=AppRun', 'meta/snap.yaml': 'name: x\napps:\n  x:\n    command: a/b\n' });
    for (const [open, whole] of [[openSquashfs, bytesOf('gzip.squashfs')], [openSquashfs, bytesOf('xz.squashfs')], [openSquashfs, bytesOf('lz4.squashfs')], [openSquashfs, bytesOf('lzo.squashfs')], [openAppImage, bytesOf('gzip.AppImage')], [openSquashfs, plain]] as const) {
      for (let i = 0; i < 40; i++) await tried(open, whole.subarray(0, Math.floor((whole.length * i) / 40)));
      for (let i = 0; i < 200; i++) {
        const b = whole.slice();
        // Most of them in the head and at the end, which all else depends on.
        for (let n = 1 + next(3); n > 0; n--) b[i % 4 === 0 ? next(b.length) : i % 4 === 1 ? next(96) : b.length - 1 - next(Math.min(b.length, 4_000))] = next(256);
        await tried(open, b);
      }
    }
  });
});
