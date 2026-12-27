// The little app that every archive in fixtures/archives holds, and whether a reader gets all of it out. How they were
// made is in fixtures/archives/README.md.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inMemory, type Archive, type Kept, type Source } from '../../src/unpack/archive.js';
import { crc32 } from '../../src/unpack/crc.js';

const folder = new URL('../../../../../fixtures/archives/', import.meta.url);
/** Of some only what a reader looks at was kept. The rest is zeros. */
function whole(name: string): Uint8Array {
  const { size, parts } = JSON.parse(readFileSync(new URL(name, folder), 'utf8')) as { size: number; parts: { at: number; base64: string }[] };
  const bytes = new Uint8Array(size);
  for (const { at, base64 } of parts) bytes.set(Buffer.from(base64, 'base64'), at);
  return bytes;
}
export const bytesOf = (name: string): Uint8Array => (name.endsWith('.sparse.json') ? whole(name) : new Uint8Array(readFileSync(new URL(name, folder))));
export const made = (name: string): Source => inMemory(bytesOf(name));

/** Its files by their place, with their size and checksum. */
export const APP = JSON.parse(readFileSync(new URL('expected.json', folder), 'utf8')) as Record<string, { size: number; crc32: number }>;
/** The same files where a Mac app has them. */
export const MAC_APP: typeof APP = Object.fromEntries(Object.entries(APP).flatMap(([path, what]) => {
  const at = path === 'Tiny Notes.exe' ? 'MacOS/Tiny Notes' : path === 'icudtl.dat' ? 'Frameworks/Electron Framework.framework/Versions/A/Resources/icudtl.dat' : path === 'resources.pak' ? 'Frameworks/Electron Framework.framework/Versions/A/Electron Framework'
    : path.startsWith('resources/') ? `Resources/${path.slice(10)}` : path.startsWith('locales/') ? null : `Resources/${path}`;
  return at ? [[`Tiny Notes.app/Contents/${at}`, what]] : [];
}));

/** Every file of the app is in there under `root`, with the right bytes. Gives the files that aren't the app's. */
export async function hasApp(archive: Archive, root = '', app: typeof APP = APP): Promise<Kept[]> {
  const by = new Map(archive.files.map((f) => [f.path.normalize('NFC'), f]));
  assert.equal(by.size, archive.files.length, 'every path is there once');
  for (const [path, { size, crc32: sum }] of Object.entries(app)) {
    const file = by.get(`${root}${path}`);
    assert.ok(file, `${root}${path} is listed, among ${[...by.keys()].slice(0, 20).join(', ')}`);
    if (file.size !== null) assert.equal(file.size, size, `${path} has its size`);
    const bytes = await archive.read(file);
    assert.equal(bytes.length, size, `${path} is whole`);
    assert.equal(crc32(bytes), sum, `${path} has the right bytes`);
    by.delete(`${root}${path}`);
  }
  return [...by.values()];
}
