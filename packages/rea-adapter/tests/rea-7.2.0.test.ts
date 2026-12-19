import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';
import { adaptReaResult } from '../src/index.js';
import { reaOutputArgs } from '../src/file.js';

it('requests complete REA 7 evidence only where the CLI accepts detail', () => {
  for (const cmd of ['analyze-javascript-application', 'extract-artifact', 'analyze-web-bundle', 'inspect-managed-artifact', 'inspect-managed-members']) {
    assert.deepEqual(reaOutputArgs(cmd), ['--detail', 'complete', '--no-retain', '--format', 'json']);
  }
  for (const cmd of ['inspect-managed-native-boundaries', 'project-managed-application-graph']) {
    assert.deepEqual(reaOutputArgs(cmd), ['--no-retain', '--format', 'json']);
  }
});

it('reads a 7.2 ASAR identity and keeps all three Electron call paths', () => {
  const path = new URL('../../../../fixtures/samples/tiny-electron.asar.rea-7.2.0.json', import.meta.url);
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  const { project, report } = adaptReaResult(raw, { reaVersion: '7.2.0' });
  assert.equal(project.target.sha256, '6cdb3d8bdb43dbd18af75a646c0b5d7e9102b69c4b7f176fe9a76cba18a1c2d2');
  assert.equal(project.target.format, 'asar');
  assert.equal(project.analysis.coverage.status, 'complete');
  assert.equal(report.droppedEdgesDanglingEndpoint, 0);
  assert.deepEqual(report.unrecognizedNodeKinds, {});
  const channels = project.edges.filter(e => e.id.startsWith('call-path:')).map(e => {
    const target = project.nodes.find(n => n.id === e.target);
    assert.ok(target?.kind === 'ipc-channel');
    return target.channel;
  });
  assert.deepEqual(channels.sort(), ['app:quit', 'notes:list', 'notes:save']);
});

it('keeps the unavailable Android constructor body visible without inventing a failed tool', () => {
  const path = new URL('../../../../fixtures/samples/tiny-android.rea-7.2.0.json', import.meta.url);
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  const { project } = adaptReaResult(raw, { reaVersion: '7.2.0' });
  const gap = project.nodes.find(n => n.kind === 'analysis-gap' && n.operation === 'inspect_android_method');
  assert.ok(gap?.kind === 'analysis-gap');
  assert.equal(gap.failure, null);
  assert.equal(project.analysis.coverage.status, 'partial');
  assert.ok(project.edges.some(e => e.target === gap.id && project.nodes.some(n => n.id === e.source && n.kind === 'managed-method' && n.name === '<init>')));
  assert.ok(project.nodes.some(n => n.kind === 'bridge-api' && n.label === 'window.notesBridge'));
});

for (const [name, format, kind, count] of [
  ['tiny-dotnet', 'pe', 'managed-method', 10],
  ['tiny-native', 'pe', 'native-function', 49],
  ['tiny-linux', 'elf', 'native-function', 11],
] as const) {
  it(`reads the REA 7.2 ${name} identity and preserves the expected method or function count`, () => {
    const path = new URL(`../../../../fixtures/samples/${name}.rea-7.2.0.json`, import.meta.url);
    const raw = JSON.parse(readFileSync(path, 'utf8'));
    const { project } = adaptReaResult(raw, { reaVersion: '7.2.0' });
    assert.equal(project.target.format, format);
    assert.equal(project.target.sha256, (raw.binary_overview ?? raw.project_managed_application_graph).subject.identity.sha256);
    assert.equal(project.nodes.filter(n => n.kind === kind).length, count);
  });
}
