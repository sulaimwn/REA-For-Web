// What this site's own reading of an app's code adds to the map REA made: everything REA left out, nothing twice.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { StudioNode, StudioNodeKind, StudioProject } from '@rea-studio/schema';
import { openApp, withAppCode } from '../src/app-files.js';
import { withCodeReading } from '../src/code-reading.js';
import { firstLook } from '../src/first-look.js';
import { toStudioProject } from '../src/index.js';

const TINY = fileURLToPath(new URL('../../../../fixtures/sample-apps/tiny-electron', import.meta.url));
const samples = new URL('../../tests/samples/', import.meta.url);
const projectOf = (file: URL) => toStudioProject(JSON.parse(readFileSync(file, 'utf8')), { reaVersion: '7.2.0' });
const tiny = () => projectOf(new URL('../../../../fixtures/samples/tiny-electron.asar.rea-7.2.0.json', import.meta.url));
const read = async (project: StudioProject, app: string) => {
  const files = await openApp(app);
  try { return await withCodeReading(project, files); } finally { await files.close(); }
};
const ofKind = <K extends StudioNodeKind>(p: StudioProject, kind: K) => p.nodes.filter((n): n is Extract<StudioNode, { kind: K }> => n.kind === kind);
/** Links as a reader would say them, whatever the ids. */
const links = (p: StudioProject) => {
  const name = new Map(p.nodes.map((n) => [n.id, 'path' in n && n.path ? n.path : n.kind === 'external-module' ? n.specifier.replace(/^node:/u, '') : n.kind === 'window' ? 'window' : `${n.kind} ${n.label}`]));
  return p.edges.map((e) => `${name.get(e.source)} ${e.relation} ${name.get(e.target)}${e.details.member ? ` ${e.details.member}` : ''}${e.details.mechanism ? ` ${e.details.mechanism}` : ''}`).sort();
};

describe('this site’s own reading of the code', () => {
  it('adds nothing to a map that has it all', async () => {
    const project = tiny();
    assert.equal(await read(project, TINY), project);
  });

  it('gives back what REA finds in small apps when REA gives up on a big one', async () => {
    const whole = tiny();
    const LOST = new Set<StudioNodeKind>(['ipc-channel', 'ipc-handler', 'bridge-api', 'window', 'external-module']);
    const lost = new Set(whole.nodes.filter((n) => LOST.has(n.kind)).map((n) => n.id));
    const bare: StudioProject = { ...whole, nodes: whole.nodes.filter((n) => !lost.has(n.id)), edges: whole.edges.filter((e) => !lost.has(e.source) && !lost.has(e.target)) };
    const back = await read(bare, TINY);
    assert.deepEqual(ofKind(back, 'ipc-channel').map((n) => n.channel).sort(), ofKind(whole, 'ipc-channel').map((n) => n.channel).sort());
    assert.deepEqual(ofKind(back, 'ipc-handler').map((n) => `${n.side} ${n.operation} ${n.channel}`).sort(), ofKind(whole, 'ipc-handler').map((n) => `${n.side} ${n.operation} ${n.channel}`).sort());
    assert.deepEqual(ofKind(back, 'bridge-api').map((n) => [n.apiKey, [...n.members].sort()]), ofKind(whole, 'bridge-api').map((n) => [n.apiKey, [...n.members].sort()]));
    assert.deepEqual(ofKind(back, 'window').map((n) => n.webPreferences.find((w) => w.name === 'contextIsolation')?.value), [true]);
    // Every link between those parts is back too, word for word. REA's own pairing of a sender with a handler isn't redone.
    const [had, has] = [links(whole), new Set(links(back))];
    assert.deepEqual(had.filter((l) => !has.has(l) && !/invokes ipc-handler|sends ipc-handler/u.test(l)), []);
    assert.ok(back.nodes.filter((n) => LOST.has(n.kind)).every((n) => n.origin.source === 'studio-heuristic' && n.origin.basis.length > 10 && n.evidence[0]!.location?.kind === 'source-range'));
    assert.equal(back.findings.find((f) => f.category === 'ipc')!.notes[0], '3 of 3 renderer messages paired with a main-process handler');
  });

  it('follows handlers where REA has to stop, and claims nothing that isn’t so', async () => {
    const project = projectOf(new URL('electron-names.trimmed.rea-7.2.0.json', samples));
    const known = new Set(project.edges.map((e) => e.id));
    const after = await read(project, fileURLToPath(new URL('electron-names', samples)));
    const label = new Map(after.nodes.map((n) => [n.id, n.label]));
    assert.deepEqual(after.edges.filter((e) => !known.has(e.id)).map((e) => `${label.get(e.source)}: ${e.details.member}`).sort(), [
      // `save: later(list)` runs `list` in the end.
      'index: normalize', 'main.js: child_process.spawn', 'mixed-save: readdirSync', 'other-raw: readFileSync', 'static-or-not: opendirSync', 'swapped: rmSync', 'twice: readFileSync',
    ]);
    // Which program that is says more than the function that starts it.
    assert.deepEqual(after.nodes.filter((n) => !project.nodes.includes(n)).map((n) => [n.kind, n.label]), [['external-module', 'a']]);
  });

  it('adds nothing twice to a map that it made before', async () => {
    const code = { 'package.json': '{"name":"notes","main":"main.js"}', 'main.js': "const { ipcMain } = require('electron'); const cp = require('child_process'); ipcMain.handle('log', () => { cp.exec('git log'); fetch('https://example.net/a'); }); cp.spawn(tool);" };
    const files = { list: () => Object.entries(code).map(([path, text]) => ({ path, bytes: text.length, beside: false })), read: async (f: string) => (code as Record<string, string>)[f] ?? null };
    const made = (await firstLook(files, { name: 'notes', sha256: 'x', format: 'directory' }))!;
    const again = await withCodeReading(made, files);
    for (const p of [made, again]) for (const all of [p.nodes, p.edges]) assert.equal(new Set(all.map((x) => x.id)).size, all.length);
    assert.deepEqual(ofKind(again, 'external-module').map((m) => m.label).sort(), ofKind(made, 'external-module').map((m) => m.label).sort());
  });

  it('marks a message without a name when its callers name it', async () => {
    const whole = tiny();
    const [file] = ofKind(whole, 'file').filter((n) => n.path === 'src/main/main.js');
    const code = `const { ipcMain } = require('electron');\nfunction answer(name, run) { ipcMain.handle(name, run); }\nanswer('one', () => {}); answer('two', () => {});\nipcMain.handle(process.argv[2], () => {});\n`;
    const unnamed = (line: number, column: number, end: number): StudioNode => ({
      id: `unnamed:${line}`, label: 'name', kind: 'ipc-channel', channel: null, channelExpression: 'name', resolution: 'dynamic', usages: [{ side: 'main', operation: 'handle' }], origin: { source: 'rea' },
      evidence: [{ state: 'observed', confidence: 'exact', authority: 'ast-static-analysis', extractor: 'x', limitations: [], location: { kind: 'source-range', file: file!.path, start: { line, column }, end: { line, column: end } } }],
    });
    const project: StudioProject = { ...whole, nodes: [file!, unnamed(2, 29, 54), unnamed(4, 0, 41)], edges: [] };
    const after = await withCodeReading(project, { read: async (f) => (f === file!.path ? code : null) });
    assert.deepEqual(ofKind(after, 'ipc-channel').map((n) => [n.channel, n.namedByCallers?.names]), [[null, 2], [null, undefined], ['one', undefined], ['two', undefined]]);
    assert.equal(after.findings.find((f) => f.category === 'ipc')!.unresolvedCount, 1);
  });

  it('keeps the map when an app is too big to read, or isn’t there', async () => {
    const project = tiny();
    const small = await withAppCode(project, TINY, { memoryMb: 4 });
    assert.deepEqual([small.nodes.length, small.excerpts!.length > 0], [project.nodes.length, true]);
    assert.equal(await withAppCode(project, `${TINY}-gone`), project);
  });
});
