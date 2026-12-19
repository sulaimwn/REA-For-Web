import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { REA_VERSION, WORKER_IMAGE, NATIVE_WORKER_IMAGE } from '../src/limits.js';

const root = new URL('../../../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

test('the CLI, isolated runtime and images use the same REA release', () => {
  for (const path of ['apps/cli/package.json', 'apps/worker/rea-runtime/package.json']) {
    assert.equal(JSON.parse(read(path)).dependencies['rea-agents'], REA_VERSION, path);
  }
  for (const path of ['package-lock.json', 'apps/worker/rea-runtime/package-lock.json']) {
    assert.equal(JSON.parse(read(path)).packages['node_modules/rea-agents'].version, REA_VERSION, path);
  }
  for (const image of [WORKER_IMAGE, NATIVE_WORKER_IMAGE]) {
    assert.ok(image.endsWith(`:rea-${REA_VERSION}`));
    for (const path of ['scripts/dev-uploads.mjs', '.github/workflows/worker.yml']) {
      assert.ok(read(path).includes(image), path);
    }
  }
});
