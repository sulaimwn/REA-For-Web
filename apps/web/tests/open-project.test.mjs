// Opening a map file from the visitor's own computer. It may be from another version, damaged, or not a map at all.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { buildAnatomy, prepareAnatomy } from '@rea-studio/anatomy';
import { toStudioProject } from '@rea-studio/rea-adapter';
import { parseStudioProject, ProjectFileError, readProjectFile } from '../lib/open-project.ts';
import { readApp } from '../lib/read-app.ts';
import { asar, elf } from './apps.ts';

const raw = (file) => JSON.parse(readFileSync(new URL(`../../../fixtures/samples/${file}`, import.meta.url), 'utf8'));
const project = (file) => toStudioProject(raw(file), { reaVersion: /rea-([\d.]+)\.json/u.exec(file)[1] });
const tiny = project('tiny-electron.asar.rea-7.2.0.json');
const open = (value) => parseStudioProject(typeof value === 'string' ? value : JSON.stringify(value));

it('opens every kind of map as it is', () => {
  for (const file of ['tiny-electron.asar.rea-7.2.0.json', 'tiny-dotnet.rea-7.2.0.json', 'tiny-native.rea-7.2.0.json', 'tiny-android.rea-7.2.0.json', 'tiny-linux.rea-7.2.0.json', 'reaforweb-dev-landing.web-bundle.rea-6.4.0.json', 'github-desktop-3.6.5.trimmed.rea-6.4.0.json']) {
    const made = JSON.parse(JSON.stringify(project(file)));
    const opened = open(made);
    assert.equal(opened.nodes.length, made.nodes.length, file);
    assert.deepEqual(opened.analysis.limitations, made.analysis.limitations, `${file}: nothing left out`);
  }
});

describe('a file that isn’t a map', () => {
  for (const [what, value, says] of [
    ['is cut short', '{', /isn’t valid JSON/u],
    ['is some other JSON', { hello: 1 }, /some other JSON file/u],
    ['is a list', '[1]', /isn’t a map file/u],
    ['is a piece of an analysis', raw('tiny-dotnet.rea-7.2.0.json'), /piece of REA’s output/u],
    ['is from a later version', { ...tiny, schemaVersion: '9.0.0' }, /version 9\.0\.0, and this site reads/u],
    ['has no target', { ...tiny, target: {} }, /damaged or incomplete/u],
    ['has no analysis', { ...tiny, analysis: {} }, /damaged or incomplete/u],
    ['has nothing readable in it', { ...tiny, nodes: [null, 1, { id: 'x' }] }, /damaged or incomplete/u],
  ]) it(`${what}: it says so`, () => assert.throws(() => open(value), (e) => e instanceof ProjectFileError && says.test(e.message)));
});

describe('the file REA’s own command writes', () => {
  const file = (value) => new File([JSON.stringify(value)], 'my-app.rea.json');
  const result = raw('tiny-electron.asar.rea-7.2.0.json');
  /** As `--evidence_output` saves it. */
  const bundle = { evidence_format: 2, artifacts: [], providers: [], records: [{ operation: 'something_else' }, result], unknowns: [] };

  it('becomes the same map as this project’s own tool makes', async () => {
    for (const value of [bundle, result]) {
      const opened = await readProjectFile(file(value));
      assert.equal(opened.nodes.length, tiny.nodes.length);
      assert.equal(opened.edges.length, tiny.edges.length);
      assert.equal(opened.target.name, 'tiny-electron');
      assert.equal(opened.analysis.engine.version, 'unknown', 'the file doesn’t say');
      assert.ok(!JSON.stringify(opened).includes('sample-apps'), 'no paths from the computer that made it');
    }
  });
  it('says so when there’s no app in it', async () => {
    for (const value of [{ evidence_format: 2, records: [] }, { normalized_result: {}, operation: 'inspect_artifact' }, { evidence_format: 2, records: [{ operation: 'analyze_javascript_application', normalized_result: {} }] }])
      await assert.rejects(readProjectFile(file(value)), (e) => e instanceof ProjectFileError && /REA wrote this file, but there’s no map to make from it/u.test(e.message));
    await assert.rejects(readProjectFile(file({ hello: 1 })), /some other JSON file/u);
  });
});

it('leaves out parts it can’t draw, says so, and keeps the rest', () => {
  const damaged = structuredClone(tiny);
  damaged.nodes[3].id = undefined;
  damaged.nodes.push({ id: 'x', kind: 'from-the-future', label: 'x', evidence: [], origin: { source: 'rea' } });
  damaged.findings.push(null);
  const opened = open(damaged);
  assert.equal(opened.nodes.length, tiny.nodes.length - 1);
  assert.ok(opened.edges.length < tiny.edges.length, 'links to missing parts go too');
  assert.match(opened.analysis.limitations[0], /^2 parts and \d+ links in this file couldn’t be read/u);
});

it('never lets a damaged file break the page', async () => {
  // Changes one value at a time to something it shouldn't be, then draws whatever the check let through.
  const odd = [null, undefined, 0, -1, '', 'x', true, [], {}, [null], { a: 1 }, 1e308];
  let seed = 11;
  const random = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  for (const file of ['tiny-electron.asar.rea-7.2.0.json', 'tiny-dotnet.rea-7.2.0.json', 'tiny-android.rea-7.2.0.json', 'tiny-native.rea-7.2.0.json']) {
    const good = JSON.stringify(project(file));
    await prepareAnatomy(JSON.parse(good).target.appKind);
    let drawn = 0;
    for (let i = 0; i < 400; i++) {
      const copy = JSON.parse(good);
      let at = copy;
      let key = ['nodes', 'edges', 'findings', 'analysis', 'target', 'nodes', 'edges'][random(7)];
      for (let depth = 0; depth < 1 + random(5) && at[key] && typeof at[key] === 'object' && Object.keys(at[key]).length; depth++) {
        at = at[key];
        const keys = Object.keys(at);
        key = keys[random(keys.length)];
      }
      at[key] = odd[random(odd.length)];
      let opened;
      try { opened = open(copy); } catch (e) { assert.ok(e instanceof ProjectFileError, String(e)); continue; }
      try { buildAnatomy(opened); } catch (e) { assert.fail(`${file}: ${key} = ${JSON.stringify(at[key])}: ${e.stack}`); }
      drawn++;
    }
    assert.ok(drawn > 100, `${file}: ${drawn} drawn`);
  }
});

describe('the app’s own code', () => {
  const bytes = readFileSync(new URL('../../../fixtures/sample-apps/tiny-electron.asar', import.meta.url));

  it('can be added from the app the map was made from', async () => {
    const { project: withCode } = await readApp({ app: new File([bytes], 'app.asar'), project: tiny }, () => {});
    const saves = withCode.excerpts.find((e) => e.file === 'src/main/notes-store.js' && e.text.includes('writeFileSync'));
    assert.match(saves.text, /function saveNote\(note\) \{/u);
    assert.equal(open(withCode).excerpts.length, withCode.excerpts.length, 'and is kept when the map is saved and opened again');
  });
  it('isn’t taken from any other file', async () => {
    const other = Buffer.from(bytes);
    other[other.length - 2] ^= 1;
    assert.deepEqual(await readApp({ app: new File([other], 'app.asar'), project: tiny }, () => {}), { problem: 'other-app' });
  });
  it('is left out when it’s damaged, and the map still opens', () => {
    for (const excerpts of ['x', [1], [{ file: 'a.js', line: '1', column: 0, text: 'a' }], [{ file: 'a.js', line: 1, column: 0 }]]) {
      const opened = open({ ...tiny, excerpts });
      assert.equal(opened.excerpts, undefined);
      assert.equal(opened.nodes.length, tiny.nodes.length);
    }
  });
});

describe('a map made in the browser alone', () => {
  const app = (files) => new File([asar(files)], 'app.asar');
  it('tells how far it is, says nothing in REA’s name, and opens again once saved', async () => {
    const shares = [];
    const { project: made } = await readApp({ app: new File([readFileSync(new URL('../../../fixtures/sample-apps/tiny-electron.asar', import.meta.url))], 'app.asar') }, (share) => shares.push(share));
    assert.equal(shares.at(-1), 1);
    assert.ok(shares.every((s, i) => s >= (shares[i - 1] ?? 0) && s <= 1));
    await prepareAnatomy('electron');
    const anatomy = buildAnatomy(made);
    const said = JSON.stringify([anatomy.summary, anatomy.checks, anatomy.lanes]);
    assert.match(said, /This site found the code that answers each one/u);
    assert.doesNotMatch(said, /\bREA (?:found|couldn|didn|ran)/u);
    const again = open(made);
    assert.deepEqual([again.nodes.length, again.edges.length, again.excerpts.length], [made.nodes.length, made.edges.length, made.excerpts.length]);
  });
  it('is made of an Android app too, and opens again once saved with nothing left out', async () => {
    const sample = (path) => new File([readFileSync(new URL(`../../../fixtures/sample-apps/${path}`, import.meta.url))], path.split('/').pop());
    for (const path of ['tiny-android/tiny-notes.apk', 'field-notes/field-notes.apk', 'field-notes/field-notes.cut.apk']) {
      const { project: made } = await readApp({ app: sample(path) }, () => {});
      assert.deepEqual([made.target.appKind, made.target.format, made.analysis.engine.package], ['android', 'apk', 'rea-for-web'], path);
      const again = open(JSON.stringify(made));
      assert.deepEqual([again.nodes.length, again.edges.length, again.findings.length], [made.nodes.length, made.edges.length, made.findings.length], path);
      await prepareAnatomy('android');
      assert.doesNotMatch(JSON.stringify(buildAnatomy(again)), /\bREA (?:found|couldn|didn|ran|hasn)/u);
    }
  });
  it('says what’s wrong with an app that can’t be read', async () => {
    const why = async (bytes, name = 'program') => (await readApp({ app: new File([bytes], name) }, () => {})).problem;
    assert.equal(await why('nonsense'), 'damaged');
    assert.equal(await why(new Uint8Array([4, 0, 0, 0, 9, 9, 9, 9])), 'damaged');
    const program = readFileSync(new URL('../../../fixtures/sample-apps/tiny-native/tiny-notes.exe', import.meta.url));
    assert.equal(await why(program.subarray(0, program.length * 0.55)), 'damaged', 'cut short');
    const changed = (change) => { const b = Buffer.from(program); change(b, b.readUInt32LE(0x3c)); return b; };
    assert.equal(await why(changed((b, pe) => b.writeUInt16LE(0x1c4, pe + 4))), 'processor', 'for 32-bit ARM');
    // Without a part that runs, such as a file of pictures for other programs.
    assert.equal(await why(changed((b, pe) => { const [n, at] = [b.readUInt16LE(pe + 6), pe + 24 + b.readUInt16LE(pe + 20)]; for (let i = 0; i < n; i++) b.writeUInt32LE(0x40000040, at + i * 40 + 36); })), 'no-code');
    assert.equal(await why(elf()), 'processor', 'an ELF program for no processor at all');
    assert.deepEqual(await readApp({ app: app({ 'package.json': '{}', 'a.txt': 'x' }) }, () => {}), { problem: 'no-code' });
  });
});
