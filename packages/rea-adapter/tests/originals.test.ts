// Places in packed code, taken back through its source map, against the same calls found in the files as they were
// written. The two have to agree to the letter.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { EvidenceLocation, StudioNode, StudioProject } from '@rea-studio/schema';
import { build, type BuildOptions } from 'esbuild';
import { withExcerpts } from '../src/excerpts.js';
import { toStudioProject } from '../src/index.js';
import { readApp } from '../src/js/app.js';
import { Doing } from '../src/js/doing.js';
import type { Range } from '../src/js/finder.js';
import { Originals, withOriginals } from '../src/originals.js';
import { locate, sourcePath } from '../src/source-map.js';

const SAMPLE = fileURLToPath(new URL('../../tests/samples/messages/', import.meta.url));
const SOURCES = ['main.js', 'preload.js', 'page.js', 'lib/ipc.js', 'lib/names.js'];
const STARTS = ['main.js', 'preload.js', 'page.js'];
type Files = Record<string, string>;
const reader = (files: Files) => ({ read: async (f: string) => files[f] ?? null });
const written: Files = Object.fromEntries(SOURCES.map((f) => [f, readFileSync(join(SAMPLE, f), 'utf8').replaceAll('\r\n', '\n')]));

async function pack(options: BuildOptions): Promise<Files> {
  const files: Files = {};
  for (const name of STARTS) {
    const { outputFiles } = await build({ entryPoints: [join(SAMPLE, name)], outdir: join(SAMPLE, 'out'), sourceRoot: '', bundle: true, write: false, format: 'cjs', platform: 'node', external: ['electron'], logLevel: 'silent', ...options });
    for (const f of outputFiles!) files[f.path.replaceAll('\\', '/').split('/out/')[1]!] = f.text;
  }
  return files;
}
const base = toStudioProject(JSON.parse(readFileSync(new URL('../../../../fixtures/samples/tiny-electron.asar.rea-7.2.0.json', import.meta.url), 'utf8')), { reaVersion: '7.2.0' });
/** A project that knows these places and nothing else. */
function projectWith(places: EvidenceLocation[]): StudioProject {
  const handler = base.nodes.find((n) => n.kind === 'ipc-handler')!;
  return { ...base, edges: [], nodes: places.map((location, i): StudioNode => ({ ...handler, id: `n${i}`, evidence: [{ ...handler.evidence[0]!, location }] })) };
}
const placesOf = (p: StudioProject) => p.nodes.map((n) => n.evidence[0]!.location as Extract<EvidenceLocation, { kind: 'source-range' }>);
const span = ({ file, start, end }: Pick<Range, 'file' | 'start' | 'end'>) => `${file}:${start.line}:${start.column}-${end.line}:${end.column}`;
const slice = (text: string, { start, end }: Pick<Range, 'start' | 'end'>) => { const lines = text.split('\n'); const at = (p: { line: number; column: number }) => lines.slice(0, p.line - 1).reduce((n, l) => n + l.length + 1, 0) + p.column; return text.slice(at(start), at(end)); };

/** Every place the reader finds in packed files, taken back to where it was written. */
async function back(files: Files) {
  const found = await readApp(reader(files), Object.keys(files).filter((f) => f.endsWith('.js')));
  const locations = found!.found.map((f): EvidenceLocation => ({ kind: 'source-range', ...f.at }));
  const bare = projectWith(locations);
  const project = await withOriginals(bare, new Originals(bare, reader(files)), new Set(locations));
  return { found: found!.found, places: placesOf(project), project };
}

describe('where packed code was written', () => {
  let truth: string[];
  before(async () => {
    const found = await readApp(reader(written), SOURCES);
    truth = [...new Set(found!.found.map((f) => `${f.text} ${span(f.at)}`))].sort();
    assert.ok(truth.length > 25);
  });
  const check = async (files: Files, strip: (file: string) => string = (f) => f) => {
    const { found, places } = await back(files);
    assert.deepEqual([...new Set(found.map((f, i) => { const o = places[i]!.original; return o ? `${f.text} ${span({ ...o, file: strip(o.file) })}` : `${f.text} nowhere`; }))].sort(), truth);
  };

  it('is the very same call, with a map next to the file', async () => check(await pack({ sourcemap: 'linked' })));
  it('is the same once the code is packed small', async () => check(await pack({ sourcemap: 'linked', minify: true })));
  it('is the same with the map written into the file', async () => check(await pack({ sourcemap: 'inline', minify: true })));
  it('is the same when nothing but the map’s name gives it away', async () => {
    const files = await pack({ sourcemap: 'external', minify: true });
    assert.ok(!files['main.js']!.includes('sourceMappingURL'));
    await check(files);
  });

  it('is the same in several bundles joined into one, each with its own map', async () => {
    const files = await pack({ sourcemap: 'external', minify: true });
    let code = '';
    const sections = STARTS.map((name) => {
      // Two on a line of their own, the last one further along a line.
      const wrapped = `(function(module,exports){${files[name]!.trimEnd()}\n})({exports:{}},{});`;
      const lines = code.split('\n');
      const offset = { line: lines.length - 1, column: lines.at(-1)!.length + '(function(module,exports){'.length };
      code += name === 'main.js' ? `${wrapped}\n` : wrapped;
      return { offset, map: JSON.parse(files[`${name}.map`]!) };
    });
    await check({ 'all.js': `${code}\n//# sourceMappingURL=all.js.map\n`, 'all.js.map': JSON.stringify({ version: 3, sections }) });
  });

  it('keeps the lines as they were written next to the ones that ship', async () => {
    const files = await pack({ sourcemap: 'linked', minify: true });
    const { found, project } = await back(files);
    const at = placesOf(project)[found.findIndex((f) => f.text === 'note:save' && f.at.file === 'main.js')]!;
    assert.equal(slice(written[at.original!.file]!, at.original!), 'answer(Names.Save, save)');
    const { excerpts } = await withExcerpts(project, reader(files));
    const [original, shipped] = [excerpts!.filter((e) => e.map !== undefined), excerpts!.filter((e) => e.map === undefined)];
    assert.ok(original.some((e) => e.file === 'main.js' && e.map === 'main.js.map' && e.text.includes('answer(Names.Save, save);')));
    assert.ok(shipped.some((e) => e.file === 'main.js' && e.column > 0));
    for (const e of original) assert.ok(written[e.file]!.includes(e.text), e.file);
  });

  it('has the names functions had before they were packed', async () => {
    const files = await pack({ sourcemap: 'linked', minify: true });
    const found = await readApp(reader(files), STARTS);
    const originals = new Originals(base, reader(files));
    const save = found!.found.find((f) => f.text === 'note:save' && f.at.file === 'main.js')!;
    assert.equal(save.helper!.name!.length, 1);
    assert.equal((await originals.names([save.at])).get(save.at), 'answer');
    const does = new Doing(found!.values).of(save.handler!, new Set());
    const calls = does.flatMap((d) => d.via.map((v) => v.calledAt));
    assert.deepEqual([...(await originals.names(calls)).values()], ['keep', 'tellAll']);
  });

  it('gives up on a map that’s broken, wrong or missing, and keeps the place itself', async () => {
    const files = await pack({ sourcemap: 'linked', minify: true });
    const good = JSON.parse(files['main.js.map']!) as { mappings: string; sourcesContent: string[]; sources: string[] };
    const broken: [string, string | undefined][] = [
      ['missing', undefined], ['not JSON', '{'], ['not a map', '[]'], ['another version', JSON.stringify({ ...good, version: 2 })], ['no sources', JSON.stringify({ ...good, sources: [] })],
      ['not base64', JSON.stringify({ ...good, mappings: 'A!A;' })], ['cut off', JSON.stringify({ ...good, mappings: good.mappings.slice(0, 41) + 'g' })], ['numbers without end', JSON.stringify({ ...good, mappings: 'g'.repeat(1_000_000) })],
      ['text of another file', JSON.stringify({ ...good, sourcesContent: good.sourcesContent.map(() => 'x') })],
    ];
    for (const [what, map] of broken) {
      const { [`main.js.map`]: _, ...rest } = files;
      const { places } = await back(map === undefined ? rest : { ...rest, 'main.js.map': map });
      const main = places.filter((p) => p.file === 'main.js');
      assert.ok(main.length > 5, what);
      assert.ok(main.every((p) => p.original === undefined), what);
      assert.ok(places.filter((p) => p.file === 'page.js').every((p) => p.original), what);
    }
  });

  it('reads the names bundlers give files', () => {
    assert.equal(sourcePath('webpack:///./app/src/menu.ts', '', 'main.js.map'), 'app/src/menu.ts');
    assert.equal(sourcePath('webpack://my-app/./src/menu.ts?1a2b', '', 'out/main.js.map'), 'src/menu.ts');
    assert.equal(sourcePath('../../src/menu.ts', '', 'dist/main/main.js.map'), 'src/menu.ts');
    assert.equal(sourcePath('menu.ts', '../src/', 'dist/main.js.map'), 'src/menu.ts');
    assert.equal(sourcePath('../../../../elsewhere/menu.ts', '', 'main.js.map'), 'elsewhere/menu.ts');
    assert.equal(sourcePath('file:///home/someone/app/src/menu.ts', '', 'main.js.map'), 'home/someone/app/src/menu.ts');
  });

  it('answers places in between with what they’re in', () => {
    // Columns 0 and 10 of the first line, nothing on the second, column 4 of the third without a source.
    const spots = locate('AAAA,UAAU;;I', [{ line: 1, column: 0 }, { line: 1, column: 4 }, { line: 1, column: 4, until: 20 }, { line: 1, column: 12 }, { line: 2, column: 0 }, { line: 3, column: 9 }, { line: 9, column: 0 }]);
    assert.deepEqual(spots.map((s) => s && [s.line, s.column]), [[1, 0], [1, 0], [1, 10], [1, 10], null, null, null]);
  });
});
