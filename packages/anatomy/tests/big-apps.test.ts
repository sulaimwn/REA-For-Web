// Big packed apps: hundreds of messages, bridges with hundreds of functions, and all of it on line 2 of one file.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Evidence, StudioEdge, StudioNode, StudioProject } from '@rea-studio/schema';
import { plainText, topicsOf, type Anatomy } from '../src/index.js';
import { draw, project, type App } from './apps.js';

const at = (file: string, column: number, original?: [file: string, line: number]): Evidence => ({
  state: 'inferred', confidence: 'high', authority: 'studio-heuristic', extractor: 'code-reading', limitations: [],
  location: { kind: 'source-range', file, start: { line: 2, column }, end: { line: 2, column: column + 9 }, ...(original ? { original: { file: original[0], start: { line: original[1], column: 0 }, end: { line: original[1], column: 9 }, map: `${file}.map` } } : {}) },
});
const origin = { source: 'studio-heuristic', heuristic: 'code-reading', basis: 'Read.' } as const;
type Made = { id: string; kind: StudioNode['kind'] } & Record<string, unknown>;
const link = (source: string, relation: StudioEdge['relation'], target: string, evidence: Evidence, details: StudioEdge['details'] = {}): StudioEdge => ({ id: `${source} ${relation} ${target} ${details.member ?? details.pairingBasis ?? ''}`, source, target, relation, details, origin, evidence });
async function app(nodes: Made[], edges: StudioEdge[], excerpts: StudioProject['excerpts'] = []): Promise<App> {
  const base = project('tiny-electron.asar.rea-7.2.0.json');
  return draw({ ...base, nodes: nodes.map((n) => ({ label: n.id, origin, evidence: [], ...n }) as unknown as StudioNode), edges, excerpts });
}
const file = (path: string, more: object = {}): Made => ({ id: path, kind: 'file', path, fileKind: 'javascript', bytes: 1, parseStatus: 'complete', analysisIssue: null, ...more });
const starts = (role: string, path: string): Made => ({ id: `${role} ${path}`, kind: 'process', role, path, declaredPath: path, mechanism: 'package.json:main' });
const cards = (a: Anatomy, lane: string) => a.lanes.find((l) => l.id === lane)!.cards.map((c) => [c.title, c.rows.length]);
const rows = (a: Anatomy, title: string) => a.lanes.flatMap((l) => l.cards).find((c) => c.title === title)!.rows;

/** Messages the page asks and the main process answers, with what the last of them does. */
const asked = (names: string[], original?: (i: number) => [string, number]) => ({
  nodes: names.flatMap((name, i): Made[] => [
    { id: `m:${name}`, kind: 'ipc-channel', channel: name, channelExpression: null, resolution: 'literal', usages: [{ side: 'renderer', operation: 'invoke' }, { side: 'main', operation: 'handle' }], evidence: [at('main.js', i * 10, original?.(i))] },
    { id: `h:${name}`, kind: 'ipc-handler', side: 'main', operation: 'handle', channel: name, channelExpression: null, handlerKind: 'inline-function', evidence: [at('main.js', i * 10, original?.(i))] },
  ]),
  edges: names.flatMap((name, i) => [
    link('page.js', 'invokes', `m:${name}`, at('page.js', i * 10), { channel: name, side: 'renderer', operation: 'invoke' }),
    link('main.js', 'contains', `h:${name}`, at('main.js', i * 10)), link(`h:${name}`, 'handles', `m:${name}`, at('main.js', i * 10, original?.(i)), { channel: name }),
    ...(i === names.length - 1 ? [link(`h:${name}`, 'calls', 'fs', at('main.js', i * 10 + 5), { member: 'writeFile', via: [] })] : []),
  ]),
});
const BASE: Made[] = [starts('main', 'main.js'), file('main.js'), file('page.js'), { id: 'fs', kind: 'external-module', specifier: 'fs', resolution: 'external' }];
const uses = link('main.js', 'imports', 'fs', at('main.js', 1), { specifier: 'fs' });

describe('names sorted into topics', () => {
  const told = (names: string[], least?: number) => { const { start, topics, rest } = topicsOf(names, (n) => n, least); return { start, topics: topics.map((t) => [t.title, t.items.length]), rest }; };
  it('leaves out what all of them start with', () => {
    assert.deepEqual(told(['APP_CLIP_COPY', 'APP_CLIP_CUT', 'APP_CLIP_PASTE', 'APP_WINDOW_OPEN', 'APP_WINDOW_CLOSE', 'APP_WINDOW_HIDE', 'APP_WINDOW_SHOW', 'APP_QUIT']), { start: 'APP_', topics: [['WINDOW_', 4], ['CLIP_', 3]], rest: ['APP_QUIT'] });
  });
  it('doesn’t take a verb for a topic', () => {
    const names = ['get-window-state', 'get-guid', 'get-path', 'is-focused', 'is-maximized', 'is-in-folder', 'updater-error', 'updater-ready', 'updater-done'];
    assert.deepEqual(told(names), { start: '', topics: [['updater-', 3]], rest: names.slice(0, 6) });
    // Before a dot it's a name: an object called `get` has its functions kept together.
    assert.deepEqual(told(['get.one', 'get.two', 'get.three']).topics, [['get.', 3]]);
  });
  it('has nothing to say about names of one word, or none at all', () => {
    assert.deepEqual(told(['save', 'load', 'quit', 'open', 'close', 'print', 'undo']), { start: '', topics: [], rest: ['save', 'load', 'quit', 'open', 'close', 'print', 'undo'] });
    assert.deepEqual(told([]), { start: '', topics: [], rest: [] });
    assert.deepEqual(told(['', '::', '-', 'a']).rest.length, 4);
  });
});

describe('an app with many messages', () => {
  it('is sorted by who speaks to whom, with one line between two cards and one for each message on demand', async () => {
    const names = Array.from({ length: 30 }, (_, i) => `do${i}`);
    const { nodes, edges } = asked(names);
    const { anatomy: a } = await app([...BASE, ...nodes], [uses, ...edges]);
    assert.deepEqual(cards(a, 'messages'), [['The page asks', 30]]);
    const between = a.wires.filter((w) => w.from === 'messages:asks' && w.to === 'main main.js');
    assert.equal(between.length, 1);
    assert.equal(a.wires.filter((w) => w.within === between[0]!.id).length, 30);
    assert.ok(between[0]!.through.includes('m:do7') && between[0]!.through.includes('h:do7'));
    // What does the most comes first: only seven rows are seen without asking for more.
    assert.equal(rows(a, 'main.js')[0]!.label, 'do29');
    assert.equal(rows(a, 'The page asks')[0]!.label, 'do29');
    assert.equal(a.paths[0]!.title, 'do29');
    assert.match(plainText(a.paths[0]!.steps.at(-1)!.text), /writes a file/u);
  });

  it('is sorted into topics when the names have them, each folded', async () => {
    const names = ['CLIP', 'WINDOW', 'TRAY', 'MENU', 'DISK', 'SOUND'].flatMap((t) => [1, 2, 3].map((i) => `APP_${t}_${i}`));
    const { nodes, edges } = asked(names);
    const { anatomy: a } = await app([...BASE, ...nodes], [uses, ...edges]);
    assert.deepEqual(cards(a, 'messages').slice(0, 2), [['…CLIP_', 3], ['…DISK_', 3]]);
    assert.ok(a.lanes.find((l) => l.id === 'messages')!.cards.every((c) => c.quiet));
    assert.deepEqual(rows(a, '…CLIP_').map((r) => [r.label, r.alone]), [['1', 'APP_CLIP_1'], ['2', 'APP_CLIP_2'], ['3', 'APP_CLIP_3']]);
  });

  it('is told by its biggest topics when a few names out of many would say nothing', async () => {
    const names = [['CLIP', 9], ['WINDOW', 12], ['TRAY', 3], ['MENU', 11], ['DISK', 8], ['SOUND', 5]].flatMap(([t, n]) => Array.from({ length: n as number }, (_, i) => `APP_${t}_${i}`));
    const { nodes, edges } = asked(names);
    const { anatomy: a } = await app([...BASE, ...nodes], [uses, ...edges]);
    assert.ok(a.summary.map(plainText).includes('48 named messages cross between the page and the main process. Going by how their names start, the biggest groups are WINDOW (12), MENU (11), CLIP (9), DISK (8) and SOUND (5). REA found the code that answers each one.'), a.summary.map(plainText).join('\n'));
  });

  it('leaves a long start that a tool wrote in front of every name out of sentences, and lists what’s inside a big topic', async () => {
    const start = '$ipc$_7dd813ba-e0f6-6ace-4e6e-1550193ff085_$_notes.';
    const names = [['web_$_Sessions_$_', 20], ['web_$_Files_$_', 16], ['web_$_Menu_$_', 8], ['settings_$_Look_$_', 9]].flatMap(([t, n]) => Array.from({ length: n as number }, (_, i) => `${start}${t}do${i}`));
    const { nodes, edges } = asked(names);
    const { anatomy: a } = await app([...BASE, ...nodes], [uses, ...edges]);
    const [web, settings] = a.lanes.find((l) => l.id === 'messages')!.cards;
    assert.deepEqual([web!.title, web!.note, web!.rows.map((r) => [r.label, r.alone, r.detail, r.ids.length])], ['…web', '44 messages', [['Sessions', '…web › Sessions', '20 messages', 20], ['Files', '…web › Files', '16 messages', 16], ['Menu', '…web › Menu', 'eight messages', 8]]]);
    assert.deepEqual([settings!.title, settings!.rows[0]!.label, settings!.rows[0]!.alone], ['…settings › Look', 'do8', '…settings › Look › do8']);
    // Following one of them still says its name, and lands on the row that stands for it.
    const path = a.paths.find((p) => p.id === `m:${start}web_$_Files_$_do3`)!;
    assert.equal(path.title, '…web › Files › do3');
    assert.equal(path.steps[0]!.at, web!.rows[1]!.id);
    assert.equal(a.places.get(path.id), web!.rows[1]!.id);
  });

  it('doesn’t list the call inside a helper function when its callers name every message', async () => {
    const { nodes, edges } = asked(['save']);
    const unnamed: Made = { id: 'u', kind: 'ipc-channel', channel: null, channelExpression: 'e', resolution: 'dynamic', usages: [{ side: 'main', operation: 'handle' }], evidence: [at('main.js', 900)] };
    const count = async (n: Made) => (await app([...BASE, ...nodes, n], [uses, ...edges])).anatomy.lanes.find((l) => l.id === 'messages')!.cards.length;
    assert.equal(await count(unnamed), 2);
    assert.equal(await count({ ...unnamed, namedByCallers: { heuristic: 'code-reading', basis: 'x', names: 1 } }), 1);
  });
});

it('shows what a big bridge is about, and still follows each of its functions', async () => {
  const functions = ['clip.copy', 'clip.cut', 'clip.paste', ...Array.from({ length: 9 }, (_, i) => `files.f${i}`), 'quit'];
  const { nodes, edges } = asked(['CUT']);
  const bridge: Made = { id: 'b', kind: 'bridge-api', apiKey: 'app', world: 'main', members: functions, unknownMemberCount: 0, evidence: [at('preload.js', 1)] };
  const { anatomy: a } = await app([...BASE, file('preload.js'), starts('preload', 'preload.js'), bridge, ...nodes], [uses, ...edges, link('preload.js', 'exposes', 'b', at('preload.js', 1)),
    link('b', 'invokes', 'm:CUT', at('preload.js', 5), { channel: 'CUT', operation: 'invoke', pairingBasis: 'electron-call-path app.clip.cut (read by this site)' }), link('page.js', 'calls', 'b', at('page.js', 3), { mechanism: 'window.app.clip.cut' })]);
  assert.deepEqual(rows(a, 'window.app').map((r) => [r.label, r.detail]).sort(), [['clip', 'three functions'], ['files', 'nine functions'], ['quit()', null]]);
  const cut = a.paths.find((p) => p.title === 'app.clip.cut()')!;
  assert.deepEqual(cut.steps.slice(0, 2).map((s) => [s.from, s.at]), [['page.js', 'b#clip.'], ['b#clip.', 'm:CUT']]);
  assert.match(a.summary.map(plainText).join('\n'), /window\.app, which offers clip\.cut\(\)|window\.app, which offers/u);
});

it('names the biggest of many bridges, and calls each what a page has to', async () => {
  const bridge = (key: string, n: number, unknown = 0): Made => ({ id: key, kind: 'bridge-api', apiKey: key, world: 'main', members: Array.from({ length: n }, (_, i) => `f${i}`), unknownMemberCount: unknown, evidence: [at('preload.js', 1)] });
  const all = [bridge('notes.web', 30), bridge('files', 7), bridge('menu', 2), bridge('tray', 9), bridge('flags', 0), bridge('odd', 0, 1)];
  const { anatomy: a } = await app([...BASE, file('preload.js'), starts('preload', 'preload.js'), ...all], [uses, ...all.map((b) => link('preload.js', 'exposes', b.id, at('preload.js', 1)))]);
  // `flags` is known to hold nothing to call. Of `odd`, that isn't known.
  assert.ok(a.summary.map(plainText).includes('The page asks the app for things through four objects on its window. The biggest are notes.web with 30 functions, tray with nine functions and files with seven functions. REA couldn’t read what’s in window.odd.'), a.summary.map(plainText).join('\n'));
  assert.deepEqual(rows(a, 'preload.js').filter((r) => r.label.startsWith('window')).map((r) => r.label), ['window["notes.web"]', 'window.files', 'window.menu', 'window.tray', 'window.flags', 'window.odd']);
});

describe('packed code that says where it was written', () => {
  it('is named by the file its authors wrote, not by line 2 of the bundle', async () => {
    const { nodes, edges } = asked(['save'], () => ['app/src/menu.ts', 84]);
    const { anatomy: a, ix } = await app([...BASE, ...nodes], [uses, ...edges], [
      { file: 'main.js', line: 2, column: 0, text: 'x("save",y)', cut: true }, { file: 'app/src/menu.ts', map: 'main.js.map', line: 84, column: 0, text: 'answer(\'save\', saveNote)' },
    ]);
    assert.equal(rows(a, 'main.js')[0]!.detail, 'menu.ts:84');
    const step = a.paths[0]!.steps.find((s) => /answers/u.test(plainText(s.text)))!;
    assert.equal(step.where, 'app/src/menu.ts:84');
    const { codeIn, codeText } = await import('../src/index.js');
    const find = codeIn(ix.project);
    assert.deepEqual([codeText(find(step.range)!), find(step.range)!.written], ['answer(\'save\', saveNote)', true]);
    assert.deepEqual([codeText(find(step.range, { shipped: true })!), find(step.range, { shipped: true })!.written], ['x("save", y)…', undefined]);
  });

  it('knows a package by where it was written, though it’s packed into one of the app’s own files', async () => {
    const setting = (name: string, from: [string, number]): Made => ({ id: name, kind: 'storage', storageKind: 'local-storage', name, mechanism: 'call:localStorage.getItem', evidence: [at('page.js', 5, from)] });
    const { anatomy: a } = await app([...BASE, setting('theme', ['app/src/theme.ts', 3]), setting('x-storagemutated-1', ['app/node_modules/dexie/dist/dexie.mjs', 9])], []);
    assert.deepEqual(rows(a, 'Saved settings').map((r) => r.label), ['theme']);
    assert.deepEqual(rows(a, 'Inside packages').map((r) => [r.label, r.detail]), [['x-storagemutated-1', 'dexie']]);
  });

  it('is one file, however many pieces were packed into it, and the pieces aren’t packages', async () => {
    const piece = (key: string): Made => ({ id: `piece ${key}`, kind: 'module', path: 'main.js', format: 'unknown', exportNames: [], bundler: { name: 'webpack', runtime: 'x', moduleKey: key } });
    const outside = (specifier: string): Made => ({ id: specifier, kind: 'external-module', specifier, resolution: 'external' });
    const { anatomy: a, parts } = await app([...BASE, piece('12'), piece('34'), { id: 'chunk', kind: 'bundle-chunk', path: 'main.js', bundler: 'webpack', runtime: 'x', chunkKeys: [], moduleCount: 2 }, outside('6560'), outside('chunk:mode/yaml'), outside('lodash')],
      ['6560', 'chunk:mode/yaml', 'lodash'].map((s) => link('piece 12', 'imports', s, at('main.js', 7), { specifier: s })));
    assert.equal(parts.parts.filter((p) => p.name === 'main.js').length, 1);
    assert.deepEqual(rows(a, 'Packages').map((r) => r.label), ['lodash']);
  });
});

it('says once what several windows have in common', async () => {
  const window = (id: string, line: number): Made => ({ id, kind: 'window', sourcePath: 'main.js', preloadPath: null, webPreferences: [['nodeIntegration', true], ['contextIsolation', false]].map(([name, value]) => ({ name, value, status: 'literal', expression: null })), evidence: [at('main.js', line, ['src/windows.ts', line])] });
  const { anatomy: a } = await app([...BASE, window('one', 10), window('two', 20)], []);
  assert.deepEqual(a.checks.map((c) => plainText(c.text)), ['The windows opened at windows.ts:10 and windows.ts:20 turn on nodeIntegration and turn off contextIsolation. Code on the page can then read files and start programs.']);
});
