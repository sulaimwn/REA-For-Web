// The little app that every archive in here holds. usage: node app.mjs <folder to put it in>
// It writes the app to "<folder>/Tiny Notes", and what's in it to "<folder>/expected.json".
import { cpSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';

const out = process.argv[2];
if (!out) throw new Error('Say where to: node app.mjs <folder>');
const samples = join(dirname(fileURLToPath(import.meta.url)), '../../sample-apps');
const app = join(out, 'Tiny Notes');
const put = (path, body) => { const at = join(app, path); mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, body); };

// The same numbers every time.
let seed = 20261226;
const next = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed >>> 16; };
const bytes = (n) => Buffer.from(Array.from({ length: n }, () => next() & 0xff));
const WORDS = 'note page draft window table chart river stone cloud light paper green north seven quiet morning letter garden bridge winter'.split(' ');
const words = (n) => { let text = '<html><body>\n'; while (text.length < n) text += `<p>${Array.from({ length: 5 + (next() % 12) }, () => WORDS[next() % WORDS.length]).join(' ')}</p>\n`; return `${text}</body></html>\n`; };

mkdirSync(app, { recursive: true });
cpSync(join(samples, 'tiny-native/tiny-notes.exe'), join(app, 'Tiny Notes.exe'));
put('resources/app.asar', readFileSync(join(samples, 'tiny-electron.asar')));
put('icudtl.dat', bytes(3000));
put('resources.pak', bytes(1000));
put('locales/en-US.pak', bytes(200));
put('locales/fr.pak', bytes(201));
// Longer than the pieces that most formats pack things in.
put('LICENSES.chromium.html', words(300_000));
put('zeros.bin', Buffer.alloc(150_000));
put('empty.txt', '');
put('resources/Größe und Maß.txt', 'grün\n');
put(`resources/deep/${'a-rather-long-name-'.repeat(4)}/${'and-one-more-'.repeat(5)}.txt`, 'far down\n');

const expected = {};
const walk = (dir) => { for (const name of readdirSync(dir).sort()) { const at = join(dir, name); if (statSync(at).isDirectory()) walk(at); else { const body = readFileSync(at); expected[relative(app, at).split(sep).join('/').normalize('NFC')] = { size: body.length, crc32: crc32(body) }; } } };
walk(app);
writeFileSync(join(out, 'expected.json'), `${JSON.stringify(expected, null, 1)}\n`);
console.log(`${Object.keys(expected).length} files in ${app}`);
