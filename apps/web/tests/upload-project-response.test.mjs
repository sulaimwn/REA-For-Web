import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { uploadProjectResponse } from '../lib/upload-project-response.ts';

test('stored gzip results stream as private JSON without relying on Content-Encoding', async () => {
  const project = { target: { name: 'tiny-electron' }, nodes: [] };
  const bytes = gzipSync(JSON.stringify(project));
  const response = uploadProjectResponse(Readable.from([bytes.subarray(0, 5), bytes.subarray(5)]));
  assert.equal(response.headers.get('content-encoding'), null);
  assert.equal(response.headers.get('content-type'), 'application/json');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(await response.json(), project);
});

test('truncated project results fail the read', async () => {
  const response = uploadProjectResponse(Readable.from([gzipSync('{}').subarray(0, -4)]));
  await assert.rejects(response.json());
});
