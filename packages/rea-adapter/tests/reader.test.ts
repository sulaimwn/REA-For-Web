// Two maps of one app say whether the same reader made them, and that only works when the reader's version goes up with
// what it finds. This notices when it finds something else in our sample apps than it did when the version was set.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';
import type { StudioProject } from '@rea-studio/schema';
import { asarFiles, firstLook } from '../src/first-look.js';
import { lookAtApp } from '../src/look/index.js';
import { READER } from '../src/reader.js';

const WHEN_SET = { version: '3', facts: '184983f874ebb7ff' };

const APPS = ['tiny-electron.asar', 'tiny-dotnet/TinyNotes.exe', 'tiny-native/tiny-notes.exe', 'tiny-linux/tiny-notes', 'tiny-android/tiny-notes.apk', 'field-notes/field-notes.aab'];
async function read(path: string): Promise<StudioProject> {
  const bytes = new Uint8Array(readFileSync(new URL(`../../../../fixtures/sample-apps/${path}`, import.meta.url)));
  const at = async (from: number, n: number) => bytes.slice(from, from + n);
  const app = { name: path.split('/').at(-1)!, sha256: 'x' };
  const project = path.endsWith('.asar') ? await firstLook(await asarFiles(async (from, n) => (from + n > bytes.length ? null : at(from, n))), { ...app, format: 'asar' }) : await lookAtApp({ size: bytes.length, read: at }, app);
  assert.ok(project, path);
  return project;
}
/** What the map says is there. How it words things, and the lines it quotes, may change without being a find. */
const facts = ({ nodes, edges }: StudioProject) => {
  const plain = JSON.stringify([nodes, edges], (key, value: unknown) => (/^(?:evidence|origin|basis|limitations|assessment)$/u.test(key) ? undefined : value));
  const [n, e] = JSON.parse(plain) as [object[], object[]];
  return [n, e].map((all) => all.map((x) => JSON.stringify(x)).sort());
};

it('finds what it did when its version was set', async () => {
  const all = createHash('sha256');
  for (const path of APPS) all.update(JSON.stringify(facts(await read(path))));
  const now = { version: READER.version, facts: all.digest('hex').slice(0, 16) };
  assert.deepEqual(now, WHEN_SET, 'The reader finds something else in the sample apps than before. If that’s more or less than it found, raise the version in src/reader.ts and the number in packages/pipeline/src/storage.ts. Then write down here what it finds now.');
});
