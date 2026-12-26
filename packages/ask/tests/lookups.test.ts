// The lookups a model uses, on real analyses.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { plainText } from '@rea-studio/anatomy';
import { NODE_KINDS } from '@rea-studio/schema';
import { directAnswer } from '../src/direct.js';
import { ASK_TOOLS, idsFor, indexApp, runLookup, type AppIndex } from '../src/tools.js';
import { app, idOf, project } from './apps.js';

let tiny: AppIndex;
let desktop: AppIndex;
let android: AppIndex;
before(async () => {
  tiny = await app('tiny-electron.asar.rea-7.2.0.json');
  desktop = await app('github-desktop-3.6.5.trimmed.rea-6.4.0.json', 'GitHub Desktop');
  android = await app('binaryeye-1.75.5.rea-6.4.0.json', 'Binary Eye');
});
/** Runs a lookup with real ids, so results can be compared with the project. */
const real = { short: (id: string) => id, full: (id: string | null | undefined) => id ?? null };
const look = (a: AppIndex, name: string, input: object = {}) => JSON.parse(runLookup(a, name, input, real));

describe('the overview', () => {
  const read = (a: AppIndex) => runLookup(a, 'project_overview', {}, idsFor(a));

  it('tells the app in plain words, with links ready to copy', () => {
    const text = read(tiny);
    assert.match(text, /^tiny-electron 1\.0\.0 is a desktop app\..*\n\nSUMMARY\n- It’s made with Electron: web pages, plus a main process that can use the whole computer\./u);
    assert.match(text, /It starts in \[main\.js\]\(node:n\d+\)/u);
    assert.match(text, /notesApi\.save\(\): .*calls.*→.*sends.*→.*answers/u);
    assert.ok(!/jag_node_[0-9a-f]{64}/u.test(text), 'long ids waste a small model’s room');
  });

  it('names every permission an Android app asks for, also the ones the map folds away (T080)', () => {
    const text = read(android);
    const labels = android.anatomy.lanes.find((l) => l.id === 'asks')!.cards.flatMap((c) => c.rows.map((r) => r.label));
    // All but the one AndroidX adds to every app, which asks for nothing.
    assert.equal(labels.length, android.ix.byKind.get('android-permission')!.length - 1);
    for (const label of labels) assert.ok(text.includes(`[${label}]`), label);
  });

  it('says when the analysis is incomplete, and uses both of the app’s names', () => {
    assert.match(read(desktop), /^GitHub Desktop \(called \S+ in its own files\).*The analysis is incomplete.*don’t mean the app lacks something\./u);
    assert.doesNotMatch(read(tiny), /incomplete/u);
  });

  it('leads to GitHub Desktop’s real addresses (T078)', () => {
    const text = read(desktop);
    assert.ok(text.includes('[central.github.com/api/usage/desktop]'));
    assert.ok(!text.includes('POST /gists'), 'that one is a package’s');
  });
});

describe('searching', () => {
  it('needs every word, can stay within a kind, and puts exact names first', () => {
    const found = look(tiny, 'search_nodes', { query: 'notes:save', kind: 'ipc-channel' });
    assert.equal(found.total, 1);
    assert.equal(found.matches[0].name, 'notes:save');
    assert.match(found.matches[0].at, /:\d+$/u);
    assert.equal(look(tiny, 'search_nodes', { query: 'notes save nonexistent', kind: 'any' }).total, 0);
    assert.ok(look(desktop, 'search_nodes', { query: 'zoom', kind: 'storage' }).matches.some((m: { name: string }) => m.name === 'zoom-factor'));
  });

  it('offers the closest parts instead of nothing (T078)', () => {
    const miss = look(desktop, 'search_nodes', { query: 'external server', kind: 'endpoint' });
    assert.equal(miss.total, 0);
    assert.match(miss.note, /doesn’t mean the app lacks it/u);
    const likely = miss.closest.filter((n: { unlikelyAddress?: boolean }) => !n.unlikelyAddress).map((n: { name: string }) => n.name).sort();
    assert.deepEqual(likely, ['POST /gists', 'https://central.github.com/api/usage/desktop']);
  });

  it('finds bridge functions by their full name', () => {
    assert.equal(look(tiny, 'search_nodes', { query: 'window.notesApi.save', kind: 'bridge-api' }).matches[0].name, 'window.notesApi');
  });
});

describe('looking at one part', () => {
  it('treats a file, its module and its process as one, and gives where it was seen', () => {
    const file = tiny.ix.byKind.get('file')!.find((n) => n.kind === 'file' && n.path === 'src/main/main.js')!;
    const part = look(tiny, 'get_node', { id: file.id });
    assert.equal(part.type, 'Main process');
    assert.equal(part.id, tiny.parts.partOf.get(file.id)!.id);
    assert.ok(part.seen.length > 0);
    const save = look(tiny, 'get_node', { id: idOf(tiny, 'notes:save', 'Message') });
    assert.ok(save.seen.some((s: { at: string }) => /^src\/preload\.js:4/u.test(s.at)));
  });

  it('says in words what it’s joined to, and how sure that is', () => {
    const { links } = look(tiny, 'get_neighbors', { id: idOf(tiny, 'notes:save', 'Message'), direction: 'in' });
    assert.ok(links.some((l: { relation: string }) => l.relation === 'sent by'));
    assert.ok(links.some((l: { relation: string; certainty?: string }) => l.relation === 'answered by' && l.certainty === 'worked out from the code'));
  });

  it('marks this site’s own guesses', () => {
    const guess = android.ix.project.nodes.find((n) => n.origin.source === 'studio-heuristic');
    if (guess) assert.match(look(android, 'get_node', { id: guess.id }).guess, /not a finding by REA/u);
    const calls = look(tiny, 'get_neighbors', { id: idOf(tiny, 'window.notesApi'), direction: 'in' }).links;
    assert.ok(calls.some((l: { relation: string; certainty?: string }) => l.relation === 'called by' && l.certainty === 'this site’s guess'));
  });
});

it('says nothing in REA’s name about a map that was made without it', () => {
  const { project } = tiny.ix;
  const own = indexApp({ ...project, analysis: { ...project.analysis, engine: { package: 'rea-for-web', version: '1', operation: 'first-look' }, coverage: { ...project.analysis.coverage, status: 'partial' } } });
  assert.match(own.anatomy.summary.map(plainText).join(' '), /This site found the code that answers each one\./u);
  const answers = own.anatomy.questions.map((q) => directAnswer(own, q)?.answer ?? '');
  assert.ok(answers.some((a) => a.includes('This site could only read part of this app')));
  for (const text of [...answers, ...own.anatomy.summary.map(plainText), ...own.anatomy.checks.map((c) => plainText(c.text))]) assert.doesNotMatch(text, /\bREA\b/u);
});

describe('finding a path', () => {
  it('follows a message from the preload script to the code that answers', () => {
    const path = look(tiny, 'find_path', { from_id: idOf(tiny, 'preload.js'), to_id: idOf(tiny, 'notes:save', 'Message handler') });
    assert.equal(path.found, true);
    assert.ok(path.hops <= 3, `${path.hops} hops`);
  });

  it('doesn’t call two things connected because both use the same library, or sit in the same program', async () => {
    const program = project('tiny-dotnet.rea-7.2.0.json');
    program.edges = program.edges.filter((e) => e.relation === 'contains');
    const dotnet = await app(program);
    const method = (type: string) => program.nodes.find((n) => n.kind === 'managed-method' && n.declaringType === type)!.id;
    assert.equal(look(dotnet, 'find_path', { from_id: method('TinyNotes.Program'), to_id: method('TinyNotes.NoteStore') }).found, false);
  });
});

it('answers bad ids and unknown lookups instead of throwing', () => {
  assert.match(look(tiny, 'get_node', { id: 'nope' }).error, /Nothing has the id nope/u);
  assert.match(look(tiny, 'get_neighbors').error, /none given/u);
  assert.match(look(tiny, 'teleport').error, /Unknown tool/u);
  assert.match(look(tiny, 'search_nodes', { query: '', kind: 'any' }).error, /Empty query/u);
});

it('keeps results small, whatever the app’s own text says', () => {
  const huge = structuredClone(tiny.ix.project);
  huge.target.name = 'x'.repeat(100_000);
  for (const n of huge.nodes) if (n.kind === 'external-module') n.specifier = 'y'.repeat(50_000);
  const loud = indexApp(huge);
  for (const { name } of ASK_TOOLS) assert.ok(runLookup(loud, name, { query: 'y', kind: 'any', id: huge.nodes[1]!.id, direction: 'both' }, idsFor(loud)).length <= 32_000, name);
});

it('keeps the lookups’ names and inputs, which the upload site’s own copy of this page relies on', () => {
  assert.deepEqual(ASK_TOOLS.map((t) => [t.name, Object.keys(t.input_schema.properties as object)]), [
    ['project_overview', []], ['search_nodes', ['query', 'kind']], ['get_node', ['id']], ['get_neighbors', ['id', 'direction']], ['find_path', ['from_id', 'to_id']],
  ]);
  const kinds = (ASK_TOOLS[1]!.input_schema.properties as { kind: { enum: string[] } }).kind.enum;
  for (const kind of NODE_KINDS) assert.ok(kinds.includes(kind), kind);
});

describe('lookups on a big app', () => {
  it('refuse endless queries, and find a way through 10,000 parts quickly', async () => {
    assert.match(String(look(tiny, 'search_nodes', { query: 'a '.repeat(200), kind: 'any' }).error), /at most 200 characters/u);
    const base = tiny.ix.project;
    const file = base.nodes.find((n) => n.kind === 'module')!;
    const edge = base.edges.find((e) => e.relation === 'imports')!;
    const nodes = Array.from({ length: 10_000 }, (_, i) => ({ ...file, id: `m${i}`, label: `m${i}.js`, path: `src/m${i}.js` })) as typeof base.nodes;
    const edges = nodes.flatMap((_, i) => [1, 7, 131].filter((step) => i + step < nodes.length).map((step) => ({ ...edge, id: `e${i}-${step}`, source: `m${i}`, target: `m${i + step}` })));
    const big = indexApp({ ...base, nodes, edges });
    const t = performance.now();
    const found = JSON.parse(runLookup(big, 'find_path', { from_id: 'm0', to_id: 'm800' }, idsFor(big)));
    assert.equal(found.found, true);
    assert.equal(JSON.parse(runLookup(big, 'find_path', { from_id: 'm0', to_id: 'm9999' }, idsFor(big))).found, false);
    assert.ok(performance.now() - t < 2_500, `${(performance.now() - t).toFixed(0)} ms`);
  });
});
