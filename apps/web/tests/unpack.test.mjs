// The thread that opens installers, without a thread: what it's told, and what it says.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';
import { deflateRawSync } from 'node:zlib';

import { folderEntry, treeOf } from '../lib/folder-entry.ts';

const told = [];
let hear;
globalThis.postMessage = (what) => { told.push(what); };
globalThis.addEventListener = (type, listener) => { if (type === 'message') hear = listener; };
await import('../lib/unpack.worker.ts');

const numbers = (...n) => Buffer.from(Int32Array.from(n).buffer);
/** An NSIS installer that puts one packed file in many places. */
function installer(names, packed) {
  const texts = `\0${names.join('\0')}\0`;
  const at = names.map((_, i) => 1 + names.slice(0, i).reduce((n, name) => n + name.length + 1, 0));
  const steps = Buffer.concat(at.map((name) => numbers(20, 0, name, 0, 0, 0, 0)));
  const letters = Buffer.from(texts, 'utf16le');
  const [first, second, third] = [68 + steps.length, 68 + steps.length + letters.length, 68 + steps.length + letters.length + 22];
  const script = Buffer.concat([numbers(0, 0, 0, 0, 0, 68, names.length, first, 0, second, 1, third, 0, 0, 0, 0, 0), steps, letters, Buffer.alloc(22)]);
  const program = readFileSync(new URL('../../../fixtures/archives/zlib-each.nsis.exe', import.meta.url));
  const length = Buffer.from(Uint32Array.from([2 ** 31 + packed.length]).buffer);
  return Buffer.concat([program.subarray(0, program.indexOf('NullsoftInst') - 8), numbers(4, 0xdeadbeef | 0), Buffer.from('NullsoftInst'), numbers(script.length, 36 + script.length + packed.length, script.length), script, length, packed]);
}

it('a folder keeps its files, also when there’s a file with its name', () => {
  const body = { size: 1, lastModified: 0, file: async () => null };
  const folder = folderEntry('Notes', treeOf(['app', 'app/notes.exe', 'app'].map((path) => [path, body])));
  let found;
  folder.getFile('app/notes.exe', {}, (e) => { found = e.name; }, () => {});
  assert.equal(found, 'notes.exe');
});

it('a small installer that holds far more than it seems to is opened, and not all of it is unpacked to see how big that is', async () => {
  const [bytes, size] = [deflateRawSync(Buffer.alloc(100_000_000)), 100_000_000];
  const start = performance.now();
  hear({ data: { open: new File([installer(Array.from({ length: 200 }, (_, i) => `${i}.txt`), bytes)], 'Notes.exe') } });
  while (!told.some((x) => 'listed' in x || 'stuck' in x)) await new Promise((done) => setTimeout(done, 20));
  const { files } = told.find((x) => 'listed' in x).listed;
  assert.deepEqual([files.length, files[0][1], files.at(-1)[1]], [200, size, bytes.length]);
  assert.ok(performance.now() - start < 15_000);
});
