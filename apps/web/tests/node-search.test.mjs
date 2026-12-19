import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';
import { adaptReaResult } from '@rea-studio/rea-adapter';
import { indexSearch, searchNodes } from '../lib/node-search.ts';

function load(file) {
  const fixture = new URL(`../../../fixtures/samples/${file}.rea-6.4.0.json`, import.meta.url);
  return adaptReaResult(JSON.parse(readFileSync(fixture, 'utf8')), { reaVersion: '6.4.0' }).project.nodes;
}

const tiny = indexSearch(load('tiny-electron'));

it('ranks exact names ahead of partial ones, and accepts IDs and multiple terms', () => {
  const channel = searchNodes(tiny, '  NOTES:save  ')[0];
  assert.equal(channel.kind, 'ipc-channel');
  assert.deepEqual(searchNodes(tiny, channel.id), [channel]);
  assert.deepEqual(searchNodes(tiny, channel.id.slice(0, -1)), []);
  assert.deepEqual(searchNodes(tiny, 'save  channel src/preload.js'), [channel]);
  assert.equal(searchNodes(tiny, 'save bridge')[0].kind, 'bridge-api');
  assert.deepEqual(searchNodes(tiny, 'save nonexistent'), []);
  assert.deepEqual(searchNodes(tiny, '  '), []);
});

it('keeps every matching function in a large real project', () => {
  const nodes = load('jq-1.8.2-windows');
  const functions = nodes.filter((node) => node.kind === 'native-function');
  assert.ok(functions.length > 300);
  const matches = searchNodes(indexSearch(nodes), 'native-function');
  assert.deepEqual(new Set(matches), new Set(functions));
});
