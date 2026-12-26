// Code inside Android apps that isn't Android's own. There's no such app among the fixtures, so these files are put
// together here by the formats' own rules: Hermes' BytecodeFileFormat.h, Unity's metadata as Il2CppDumper reads it, and
// .NET for Android's assembly stores.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import { assembliesIn, codeInside, hermesTexts, unityTexts, unpackLz4 } from '../src/look/android-inside.js';
import { lookAtApp } from '../src/look/index.js';
import { Zip } from '../src/look/zip.js';

const u32 = (...all: number[]) => { const b = Buffer.alloc(all.length * 4); all.forEach((n, i) => b.writeUInt32LE(n >>> 0, i * 4)); return b; };
const bytes = (b: Buffer) => new Uint8Array(b);
/** A ZIP whose files are kept as they are. */
function pack(files: Record<string, Buffer | string>): Buffer {
  const [parts, list] = [[] as Buffer[], [] as Buffer[]];
  let at = 0;
  for (const [name, given] of Object.entries(files)) {
    const [body, title] = [Buffer.from(given), Buffer.from(name)];
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50); head.writeUInt32LE(body.length, 18); head.writeUInt32LE(body.length, 22); head.writeUInt16LE(title.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50); head.copy(entry, 6, 4); entry.writeUInt32LE(at, 42);
    parts.push(head, title, body); list.push(entry, title);
    at += 30 + title.length + body.length;
  }
  const names = Buffer.concat(list);
  return Buffer.concat([...parts, names, u32(0x06054b50, 0, 0, names.length, at), Buffer.alloc(2)]);
}
const source = (all: Buffer) => ({ size: all.length, read: async (from: number, n: number) => bytes(all.subarray(from, from + n)) });
const zipOf = async (files: Record<string, Buffer | string>): Promise<Zip> => (await Zip.open(source(pack(files))))!;

/** What Hermes writes for these texts, with functions and kinds of text in front to step over. */
function hermes(texts: string[]): Buffer {
  const [small, long, storage] = [[] as number[], [] as number[], [] as Buffer[]];
  let at = 0;
  for (const t of texts) {
    const wide = [...t].some((c) => c.charCodeAt(0) > 0x7f);
    const body = Buffer.from(t, wide ? 'utf16le' : 'latin1');
    if (t.length >= 0xff) { small.push((0xff << 24) | ((long.length / 2) << 1) | Number(wide)); long.push(at, t.length); } else small.push((t.length << 24) | (at << 1) | Number(wide));
    storage.push(body);
    at += body.length;
  }
  const head = Buffer.alloc(128);
  u32(0x03bc1fc6, 0x1f1903c1, 96).copy(head);
  u32(4_096, 0, 3, 2, 1, texts.length, long.length / 2, at).copy(head, 32);
  const file = Buffer.concat([head, Buffer.alloc(3 * 16), u32(1, 2), u32(7), u32(...small), u32(...long), ...storage, Buffer.alloc(20)]);
  file.writeUInt32LE(file.length, 32);
  return file;
}
const unity = (texts: string[]) => { const [list, data] = [[] as number[], Buffer.from(texts.join(''))]; let at = 0; for (const t of texts) { list.push(Buffer.byteLength(t), at); at += Buffer.byteLength(t); } return Buffer.concat([u32(0xfab11baf, 29, 256, list.length * 4, 256 + list.length * 4, data.length), Buffer.alloc(256 - 24), u32(...list), data]); };
const NOTES = readFileSync(new URL('../../../../fixtures/sample-apps/tiny-dotnet/TinyNotes.exe', import.meta.url));
/** LZ4 without any repeats: allowed, if pointless. */
const lz4 = (b: Buffer) => { const more: number[] = []; for (let n = b.length - 15; ; n -= 255) { more.push(Math.min(255, n)); if (n < 255) break; } return Buffer.concat([Buffer.from([0xf0, ...more]), b]); };

describe('code inside an Android app that isn’t Android’s own', () => {
  it('of React Native is read by its list of texts, short, long and in any letters', () => {
    const texts = ['https://api.example.com/v1', 'Merhaba dünya 🌍', `https://example.com/${'x'.repeat(400)}`, 'fetchNotes'];
    assert.deepEqual(hermesTexts(bytes(hermes(texts))), texts);
    const good = hermes(texts);
    for (const spoil of [(b: Buffer) => b.writeUInt32LE(0xffffff, 52), (b: Buffer) => b.writeUInt32LE(3, 60), (b: Buffer) => b.writeUInt32LE(1, 0)]) { const b = Buffer.from(good); spoil(b); assert.equal(hermesTexts(bytes(b)), null); }
    assert.equal(hermesTexts(new Uint8Array(200)), null);
  });

  it('of a Unity game is read by the list its compiler keeps', () => {
    assert.deepEqual(unityTexts(bytes(unity(['https://scores.example.com', 'Level 1', 'Günaydın']))), ['https://scores.example.com', 'Level 1', 'Günaydın']);
    const newer = unity(['https://scores.example.com']);
    newer.writeInt32LE(39, 4);
    assert.equal(unityTexts(bytes(newer)), null, 'a layout nobody has checked');
  });

  it('of .NET is unpacked first', () => {
    // "abcd" as it is, then eight more from four back, then a last letter.
    assert.deepEqual(unpackLz4(Uint8Array.from([0x44, 0x61, 0x62, 0x63, 0x64, 4, 0, 0x10, 0x21]), 13), bytes(Buffer.from('abcdabcdabcd!')));
    for (const bad of [[0x44, 0x61, 0x62, 0x63, 0x64, 9, 0], [0x40, 0x61], [0x44, 0x61, 0x62, 0x63, 0x64, 0, 0]]) assert.equal(unpackLz4(Uint8Array.from(bad), 12), null);
    assert.deepEqual(unpackLz4(bytes(lz4(NOTES)), NOTES.length), bytes(NOTES));
    const first = Buffer.concat([u32(0x41424158, 1, 1, 1, 0), u32(44, NOTES.length, 0, 0, 0, 0), NOTES]);
    const second = Buffer.concat([Buffer.from('\x7fELF and so on'), u32(0x41424158, 0x80030002, 1, 2, 18), Buffer.alloc(18), u32(0, 66, NOTES.length, 0, 0, 0, 0), NOTES]);
    for (const store of [first, second]) assert.deepEqual([...assembliesIn(bytes(store))].map((a) => a.length), [NOTES.length]);
  });

  it('is found by where each tool keeps it, without the parts that the tools’ makers wrote', async () => {
    const inside = async (files: Record<string, Buffer | string>) => (await codeInside(await zipOf(files))).map(({ path, name, language, texts, libraries }) => [name ? `${path} ${name}` : path, language, texts.filter((t) => /https?:/u.test(t)), ...(libraries ? [libraries] : [])]);
    assert.deepEqual(await inside({ 'assets/index.android.bundle': hermes(['https://api.example.com/v1', 'nothing']) }), [['assets/index.android.bundle', 'JavaScript', ['https://api.example.com/v1']]]);
    assert.deepEqual(await inside({ 'assets/index.android.bundle': 'var a=1;fetch("https://api.example.com/v2/"+a,{b:\'https://two.example.com\'})' }), [['assets/index.android.bundle', 'JavaScript', ['https://api.example.com/v2/', 'https://two.example.com']]]);
    const notices = gzipSync(['http', 'http_parser', '', 'Copyright', 'and', 'so on', '-'.repeat(80), 'sqflite', '', 'BSD'].join('\n'));
    assert.deepEqual(await inside({ 'lib/arm64-v8a/libapp.so': Buffer.concat([Buffer.alloc(64, 0x81), Buffer.from('https://dart.example.com/a'), Buffer.from([0x90]), Buffer.from('next text'), Buffer.alloc(9, 0xff)]), 'assets/flutter_assets/NOTICES.Z': notices }), [['lib/arm64-v8a/libapp.so', 'Dart', ['https://dart.example.com/a'], ['http', 'http_parser', 'sqflite']]]);
    assert.deepEqual(await inside({ 'assets/bin/Data/Managed/Metadata/global-metadata.dat': unity(['https://scores.example.com']) }), [['assets/bin/Data/Managed/Metadata/global-metadata.dat', 'C#', ['https://scores.example.com']]]);
    const xalz = Buffer.concat([u32(0x5a4c4158, 0, NOTES.length), lz4(NOTES)]);
    assert.deepEqual(await inside({ 'assemblies/TinyNotes.dll': xalz, 'assemblies/System.Private.CoreLib.dll': xalz, 'assemblies/broken.dll': 'MZ' }), [['assemblies/TinyNotes.dll', 'C#', ['https://api.example.com/notes']]]);
    assert.deepEqual(await inside({ 'assemblies/assemblies.blob': Buffer.concat([u32(0x41424158, 1, 1, 1, 0), u32(44, NOTES.length, 0, 0, 0, 0), NOTES]) }), [['assemblies/assemblies.blob TinyNotes.dll', 'C#', ['https://api.example.com/notes']]]);
    assert.deepEqual(await inside({ 'classes.dex': 'x', 'assets/data.bundle': 'not code' }), []);
  });

  it('is on the map with the addresses it names', async () => {
    const app = readFileSync(new URL('../../../../fixtures/sample-apps/field-notes/field-notes.apk', import.meta.url));
    const zip = (await Zip.open(source(app)))!;
    const files: Record<string, Buffer> = {};
    for (const name of zip.files.keys()) files[name] = Buffer.from((await zip.read(name))!);
    const made = (await lookAtApp(source(pack({ ...files, 'assets/index.android.bundle': hermes(['https://api.example.com/v1', 'https://sync.example.com/v1/', 'http://www.w3.org/2000/svg', 'https://']) })), { name: 'x.apk', sha256: 'a'.repeat(64) }))!;
    const code = made.nodes.find((n) => n.kind === 'file' && n.ownCode)!;
    assert.deepEqual([code.label, code.kind === 'file' && code.ownCode, made.target.madeWith], ['index.android.bundle', 'JavaScript', 'React Native']);
    assert.deepEqual(made.edges.filter((e) => e.source === code.id).map((e) => made.nodes.find((n) => n.id === e.target)!.label), ['https://api.example.com/v1', 'https://sync.example.com/v1/']);
    assert.equal(made.nodes.filter((n) => n.label === 'https://sync.example.com/v1/').length, 1, 'one address, named in two places');
  });
});
