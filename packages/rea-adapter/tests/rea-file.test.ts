import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { toStudioProject } from '../src/index.js';
import { isReaFile, projectFromReaFile, UNKNOWN_VERSION } from '../src/rea-file.js';

const raw = JSON.parse(readFileSync(new URL('../../../../fixtures/samples/tiny-electron.asar.rea-7.2.0.json', import.meta.url), 'utf8')) as Record<string, unknown>;

describe('a file REA’s own command wrote', () => {
  it('gives the same map as the analyze command, alone or in a bundle', () => {
    const { analysis: _a, ...expected } = toStudioProject(raw, { reaVersion: '7.2.0' });
    for (const file of [raw, { evidence_format: 2, records: [{ operation: 'inspect_artifact', normalized_result: {} }, raw] }]) {
      assert.ok(isReaFile(file));
      const { analysis, ...made } = projectFromReaFile(file);
      assert.deepEqual(made, expected);
      assert.equal(analysis.engine.version, UNKNOWN_VERSION);
    }
  });

  it('is named after the analyzed file when the app has no name of its own', () => {
    const nameless = structuredClone(raw);
    const graph = (nameless['normalized_result'] as { graph: { nodes: { kind: string }[] } }).graph;
    graph.nodes = graph.nodes.filter((n) => n.kind !== 'package');
    (nameless['subject'] as { name: string }).name = 'my-app.asar';
    assert.equal(projectFromReaFile(nameless).target.name, 'my-app.asar');
  });

  it('is told from other files, and turned down when it holds no app', () => {
    for (const other of [null, [], 'x', {}, { records: [] }, { schemaVersion: '0.1.0', nodes: [] }]) assert.equal(isReaFile(other), false);
    assert.throws(() => projectFromReaFile({ evidence_format: 2, records: [] }), /no analysis of a JavaScript or Electron app/);
  });
});
