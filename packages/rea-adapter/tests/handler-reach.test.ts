// What a message handler leads to (`handler-reach`): from REA's function-level facts to one link per thing used.
//
// tiny-electron is the committed fixture with a hand-written ground truth. electron-shapes and electron-names are small
// apps written for these tests and recorded with REA 7.2.0; their source is next to the recording, and samples/trim.mjs
// says how they were made.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { StudioEdge, StudioNode, StudioProject } from '@rea-studio/schema';
import { AppCode } from '../src/app-code.js';
import { adaptReaResult, recoverDroppedRelationships } from '../src/index.js';
import { Names } from '../src/names.js';
import type { ReaResult } from '../src/rea-types.js';

const fixtures = new URL('../../../../fixtures/samples/', import.meta.url);
const samples = new URL('../../tests/samples/', import.meta.url);
const load = (name: string, from = fixtures) => JSON.parse(readFileSync(new URL(name, from), 'utf8')) as ReaResult;
const shapes = () => load('electron-shapes.trimmed.rea-7.2.0.json', samples);
const adapt = (raw: ReaResult) => adaptReaResult(raw, { reaVersion: '7.2.0' });

const reachEdges = (p: StudioProject) => p.edges.filter((e) => e.origin.source === 'studio-heuristic' && e.origin.heuristic === 'handler-reach');
const nameOf = (n: StudioNode | undefined) => (n?.kind === 'external-module' ? n.specifier : `[${n?.kind}] ${n?.kind === 'endpoint' ? n.value : n?.label}`);
function inWords(p: StudioProject, e: StudioEdge): string {
  const at = e.evidence.location;
  assert.ok(at?.kind === 'source-range');
  const via = (e.details.via ?? []).map((v) => v.name ?? '(no name)').join(' > ');
  const member = e.details.member === undefined ? '' : `.${e.details.member}`;
  return `${nameOf(p.nodes.find((n) => n.id === e.target))}${member} ${at.file}:${at.start.line}${via && ` via ${via}`}`;
}
/** By message, every link from its handler. */
function reached(p: StudioProject): Record<string, string[]> {
  const handlers = p.nodes.filter((n) => n.kind === 'ipc-handler' && n.side === 'main');
  return Object.fromEntries(handlers.map((h) => [h.label, reachEdges(p).filter((e) => e.source === h.id).map((e) => inWords(p, e))]));
}

describe('what a message leads to: tiny-electron', () => {
  const expected = {
    'notes:save': [
      'fs.writeFileSync src/main/notes-store.js:18 via saveNote',
      'fs.readFileSync src/main/notes-store.js:9 via saveNote > listNotes',
      'path.join src/main/notes-store.js:5 via saveNote > file',
      'electron.app.getPath src/main/notes-store.js:5 via saveNote > file',
    ],
    // Reading is all this one does with files.
    'notes:list': [
      'fs.readFileSync src/main/notes-store.js:9 via listNotes',
      'path.join src/main/notes-store.js:5 via listNotes > file',
      'electron.app.getPath src/main/notes-store.js:5 via listNotes > file',
    ],
    'app:quit': ['electron.app.quit src/main/main.js:19'],
  };
  for (const name of [
    'tiny-electron.rea-6.4.0.json', 'tiny-electron-asar.rea-6.4.0.json', 'tiny-electron.rea-6.5.0.json',
    'tiny-electron.asar.rea-6.7.0.json', 'tiny-electron.asar.rea-6.8.0.json', 'tiny-electron.asar.rea-7.2.0.json',
  ]) {
    it(`follows each handler to what it uses (${name})`, () => {
      const { project, report } = adapt(load(name));
      assert.deepEqual(reached(project), expected);
      assert.equal(report.heuristicEdges['handler-reach'], 8);
    });
  }

  it('says exactly where, through which functions, and that it is worked out by Studio', () => {
    const { project: p } = adapt(load('tiny-electron.asar.rea-7.2.0.json'));
    const read = reachEdges(p).find((e) => e.details.member === 'readFileSync' && e.details.via?.length === 2);
    assert.ok(read);
    assert.equal(read.relation, 'calls');
    assert.equal(p.nodes.find((n) => n.id === read.source)?.kind, 'ipc-handler');
    assert.equal(read.target, 'external-module:fs');
    assert.deepEqual(read.evidence.location, { kind: 'source-range', file: 'src/main/notes-store.js', start: { line: 9, column: 22 }, end: { line: 9, column: 53 } });
    assert.deepEqual(read.details.via, [
      { name: 'saveNote', file: 'src/main/notes-store.js', line: 15 },
      { name: 'listNotes', file: 'src/main/notes-store.js', line: 7 },
    ]);
    assert.deepEqual([read.evidence.state, read.evidence.confidence, read.evidence.authority], ['inferred', 'medium', 'studio-heuristic']);
    assert.ok(read.origin.source === 'studio-heuristic');
    assert.equal(read.origin.basis, 'Following the code that answers “notes:save” through saveNote, then listNotes leads to readFileSync from fs.');
    const quit = reachEdges(p).find((e) => e.details.member === 'app.quit');
    assert.deepEqual(quit?.details.via, [], 'nothing in between');
  });
});

describe('what a message leads to: the ways handlers are written', () => {
  const { project } = adapt(shapes());
  const found = reached(project);
  const expected: Record<string, string[]> = {
    // Where the handler's code is.
    'in-place': ['fs.writeFileSync main.js:38'],
    'by-name': ['fs.writeFileSync shared.js:5 via save'],
    callback: ['fs.readFile main.js:40', 'fs.appendFile main.js:40'],
    'one-time': ['electron.shell.beep main.js:41'],
    'one-answer': ['fs.mkdirSync main.js:42'],
    'right-away': ['electron.app.getName main.js:44'],
    // A handler set up inside another one answers for itself.
    outer: ['electron.ipcMain.once main.js:46'],
    inner: ['fs.truncateSync main.js:46'],
    closure: ['electron-store.get main.js:50'],
    'es-module': ['node:fs.existsSync modern.mjs:5', 'node:fs.statSync modern.mjs:5', 'node:os.homedir modern.mjs:5'],
    'es-dynamic': ['node:zlib modern.mjs:6'],
    // What it goes through. A seventh step (`renameSync`) is one too many.
    'six-steps': ['fs.copyFileSync main.js:59 via step1 > step2 > step3 > step4 > step5 > step6'],
    class: ['node:crypto.randomUUID typed/notes.js:21 via save', 'node:fs.promises.writeFile typed/notes.js:27 via save > flush'],
    'class-field': ['electron-store.get typed/notes.js:24 via theme'],
    'passed-on': ['archiver typed/export.js:10 via exportAll', 'node:fs.createWriteStream typed/export.js:11 via exportAll'],
    wrapped: ['fs.writeFileSync main.js:23 via (no name)'],
    'wrapped-export': ['fs.rmSync shared.js:8 via (no name)'],
    // What it ends in: a window, an address, a worker, a database or an add-on where the map has one.
    window: ['[window] BrowserWindow@70:8-70:94 main.js:70 via open', 'path.join main.js:70 via open'],
    'window-again': ['electron.BrowserWindow.focus main.js:75'],
    request: ['[endpoint] https://api.example.com/items main.js:76'],
    worker: ["[worker] new Worker('./job.js') main.js:77"],
    database: ['[storage] notes.db main.js:78'],
    program: ['child_process.kill main.js:79'],
    'add-on': ['[native-addon] native/hash.node.hash main.js:80'],
    'taken-apart': ['electron.shell.openExternal main.js:81'],
    // What the code doesn't settle.
    port: [],
    argument: [],
    text: [],
    'http-or-https-1': ['http.createServer main.js:94'],
    'http-or-https-2': ['https.createServer main.js:95'],
    either: [],
    'worked-out-earlier': [],
    'same-name': [],
    gone: [],
  };
  for (const [message, links] of Object.entries(expected)) it(message, () => assert.deepEqual(found[message], links));

  it('leaves no handler out', () => assert.deepEqual(Object.keys(found).sort(), [...Object.keys(expected), 'many'].sort()));

  it('keeps 40 things for one handler, in the order the code uses them', () => {
    assert.equal(found['many']?.length, 40);
    assert.equal(found['many'][0], 'fs.accessSync main.js:83');
    assert.equal(found['many'][39], 'fs.writeFileSync main.js:88');
  });

  it('goes through six functions at most, and lists each thing once', () => {
    const edges = reachEdges(project);
    assert.ok(edges.every((e) => (e.details.via?.length ?? 99) <= 6));
    assert.equal(new Set(edges.map((e) => `${e.source} ${e.target} ${e.details.member}`)).size, edges.length);
    assert.equal(new Set(project.edges.map((e) => e.id)).size, project.edges.length);
  });
});

describe('what a message leads to: names that are easy to mix up', () => {
  const { project } = adapt(load('electron-names.trimmed.rea-7.2.0.json', samples));
  // REA lists a handler that is registered by name inside a function twice: where it's named, and where it's written.
  const handlers = (message: string) => project.nodes.filter((n) => n.kind === 'ipc-handler' && n.label === message);
  const linksOf = (id: string) => reachEdges(project).filter((e) => e.source === id).map((e) => inWords(project, e));
  const expected: Record<string, string[]> = {
    // REA has the values of an exported object but not their keys: `{ get: cached, rawGet: get }` has no `get` called get.
    alone: ['fs.writeFileSync keys/alone.js:2 via save'],
    same: ['fs.writeFileSync keys/same.js:2 via save'],
    other: [],
    'other-raw': [],
    swapped: [],
    'mixed-list': ['fs.readdirSync keys/mixed.js:2 via list'],
    'mixed-save': [],
    inner: ['fs.fsyncSync keys/inner.js:6 via save'],
    tight: ['path.resolve keys/tight.js:1 via save'],
    'tight-last': [],
    // `{ utils: require('./utils') }` isn't `{ ...require('./utils') }`, and an object's own `get` isn't a getter.
    index: [],
    settings: [],
    // A package could have any name in it, so the app's own files are asked first. In an object the last one wins.
    spread: ['path.normalize modules/utils.js:2 via clean'],
    'spread-last-wins': ['path.basename modules/more.js:2 via both'],
    barrel: ['node:path.relative modules/mix.mjs:5 via mix'],
    twice: [],
    // Setting up a handler, or taking a listener away, doesn't run it.
    'sets-up-by-name': ['electron.ipcMain.handle main.js:49'],
    'sets-up-further-on': ['electron.ipcMain.handle main.js:46 via setUp'],
    stops: ['events.EventEmitter.off main.js:51'],
    starts: ['events.EventEmitter.on main.js:52', 'fs.rmSync main.js:45 via wipe'],
    'static-or-not': [],
    'this-of-another-object': [],
    'object-with-its-own-name': [],
    replaced: [],
    'loaded-twice': ['fs.mkdirSync main.js:62'],
    'plain-data': [],
    'from-a-call': ['child_process.kill main.js:68'],
  };
  for (const [message, links] of Object.entries(expected)) {
    it(message, () => {
      assert.equal(handlers(message).length, 1);
      assert.deepEqual(linksOf(handlers(message)[0]!.id), links);
    });
  }

  it('still follows the handlers that are set up in another one', () => {
    for (const message of ['late', 'through']) for (const h of handlers(message)) assert.match(linksOf(h.id).join(), /^fs\.rmSync main\.js:45/, message);
  });

  it('says that a method belongs to what a call gave back, not to the module', () => {
    const kill = reachEdges(project).find((e) => e.details.member === 'kill');
    assert.ok(kill?.origin.source === 'studio-heuristic');
    assert.equal(kill.origin.basis, 'Following the code that answers “from-a-call” leads to kill on what spawn from child_process gave back.');
  });
});

describe('what a message leads to: when REA’s function-level facts are missing or cut short', () => {
  const linksFrom = (change: (r: ReaResult['normalized_result']) => void) => {
    const raw = shapes();
    change(raw.normalized_result);
    return Object.entries(reached(adapt(raw).project)).filter(([, links]) => links.length > 0).map(([message]) => message).sort();
  };
  // How REA says it stopped (javaScriptSemanticCeilingCoverage in rea-agents/dist/domain/javascript/
  // javascriptAnalysisResourceControls.js): both limits are listed whichever one was reached. Run with
  // max_semantic_nodes_per_file 300, REA 7.2.0 keeps exactly 300 facts about main.js.
  const stopAt = (total: number, perFile: number) => (r: ReaResult['normalized_result']) => {
    r.semantic_graph!.coverage = { status: 'partial', truncated: true, limits: [
      { name: 'semantic_graph_file_node_ceiling', value: perFile, unit: 'items' }, { name: 'semantic_graph_node_ceiling', value: total, unit: 'items' },
    ] };
  };
  const facts = shapes().normalized_result.semantic_graph!.nodes!;
  const factsIn = (file: string) => facts.filter((n) => n.identity?.module_path === file).length;

  it('adds nothing to the trimmed fixtures', () => {
    for (const name of ['github-desktop-3.6.5.trimmed.rea-6.4.0.json', 'vscode-core-1.141.0.trimmed.rea-6.4.0.json', 'caprine-2.61.0.trimmed.rea-6.4.0.json']) {
      const { project, report } = adapt(load(name));
      assert.ok(project.nodes.some((n) => n.kind === 'ipc-handler'), name);
      assert.equal(reachEdges(project).length, 0, name);
      assert.equal(report.heuristicEdges['handler-reach'], 0);
    }
  });

  it('adds nothing without them, or when a fact points to one that is gone', () => {
    assert.deepEqual(linksFrom((r) => { delete r.semantic_graph; }), []);
    assert.deepEqual(linksFrom((r) => { r.semantic_graph = null; }), []);
    assert.deepEqual(linksFrom((r) => { delete r.semantic_graph!.relations; }), []);
    assert.deepEqual(linksFrom(({ semantic_graph: s }) => { s!.nodes = s!.nodes!.filter((n) => n.node_id !== s!.relations![0]!.target_node_id); }), []);
  });

  it('keeps the map when they are damaged', () => {
    const { nodes, edges } = adapt(shapes()).project;
    const without = edges.filter((e) => !(e.origin.source === 'studio-heuristic' && e.origin.heuristic === 'handler-reach'));
    const damage: ((s: Record<string, any>) => void)[] = [
      (s) => { s['relations'][3] = null; },
      (s) => { s['coverage'] = { limits: [null, { name: 'semantic_graph_node_ceiling', value: null }] }; },
      (s) => { s['coverage'] = { limits: 'none' }; },
      (s) => { for (const n of s['nodes']) n.identity.role_key = 7; },
      (s) => { for (const n of s['nodes']) n.identity.source_range = { start: null, end: {} }; },
      (s) => { for (const n of s['nodes']) n.properties = { property_path: [{}], operation_kind: 'read' }; },
    ];
    for (const change of damage) {
      const raw = shapes();
      change(raw.normalized_result.semantic_graph as Record<string, any>);
      const { project } = adapt(raw);
      assert.equal(project.nodes.length, nodes.length, String(change));
      assert.ok(without.every(({ id }) => id.startsWith('heuristic:bridge-member-read') || project.edges.some((e) => e.id === id)), String(change));
    }
  });

  it('adds nothing when REA stopped at its limit for the whole app, since any file can be the half-read one', () => {
    assert.deepEqual(linksFrom(stopAt(facts.length, 20_000)), []);
    assert.deepEqual(linksFrom(stopAt(facts.length + 1, 20_000)), linksFrom(() => {}), 'one below the limit is all there is');
  });

  it('leaves out only the files REA stopped in at its limit per file', () => {
    assert.deepEqual(linksFrom(stopAt(100_000, factsIn('main.js'))), ['es-dynamic', 'es-module']);
    const raw = shapes().normalized_result;
    stopAt(100_000, factsIn('shared.js'))(raw);
    const code = AppCode.from(raw.semantic_graph, raw.graph);
    assert.ok(code);
    const names = new Names(code);
    const [cut] = code.file('shared.js').fns;
    const [whole] = code.file('modern.mjs').fns;
    assert.ok(cut && whole);
    assert.equal(names.inside(cut), null);
    assert.notEqual(names.inside(whole), null);
  });
});

describe('what a message leads to: files REA analyzed on their own', () => {
  const file = 'src/main/main.js';
  const whole = adapt(load('tiny-electron.rea-6.4.0.json')).project;
  /** The whole-app run as it looks when REA dropped the file's relationships: the handlers lead nowhere. */
  const dropped = structuredClone(whole);
  dropped.edges = dropped.edges.filter((e) => !reachEdges(dropped).includes(e));
  const main = dropped.nodes.find((n) => n.kind === 'file' && n.path === file);
  assert.ok(main?.kind === 'file');
  main.analysisIssue = { code: 'resource_constraint', category: 'javascript', message: 'Dropped', retryable: true };

  it('brings back every link, two to the same module included, and none twice', () => {
    const { project, report } = recoverDroppedRelationships(dropped, [{ path: file, project: whole }]);
    assert.deepEqual(report.recoveredFiles, [file]);
    assert.deepEqual(reached(project), reached(whole));
    assert.equal(new Set(project.edges.map((e) => e.id)).size, project.edges.length);
    const again = recoverDroppedRelationships(project, [{ path: file, project: whole }]);
    assert.equal(again.report.addedEdges, 0);
    assert.deepEqual(again.project, project);
  });

  it('keeps the links the whole-app run already has', () => {
    const { project, report } = recoverDroppedRelationships(whole, [{ path: file, project: whole }]);
    assert.equal(report.addedEdges, 0);
    assert.deepEqual(reached(project), reached(whole));
  });
});
