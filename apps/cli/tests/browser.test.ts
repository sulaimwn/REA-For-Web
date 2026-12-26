import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';
import { findChrome, openPage } from '../src/browser.js';

test('browser startup errors reject promptly instead of crashing or hanging', { timeout: 10000 }, async () => {
  await assert.rejects(openPage(join(import.meta.dirname, 'missing-browser-binary'), 'http://localhost/'), /could not start/);
});
test('an early browser exit is handled without waiting for an already-delivered exit event', { timeout: 10000 }, async () => {
  await assert.rejects(openPage(process.execPath, 'http://localhost/'), /exited before/);
});

const chrome = findChrome();
const skip = process.env['REA_SKIP_BROWSER_CAPTURE'] === '1' ? 'REA_SKIP_BROWSER_CAPTURE is set' : chrome ? false : 'Chrome is not installed';
test('repeats a navigation Chrome dropped, and waits until a slow page has loaded', { skip, timeout: 60000 }, async () => {
  // Chrome drops a navigation answered with 204 (ERR_ABORTED), as it does when its network service restarts.
  let requests = 0;
  let answered = false;
  const server = createServer((req, res) => {
    if (req.url !== '/') res.writeHead(404).end();
    else if (++requests === 1) res.writeHead(204).end();
    else setTimeout(() => { answered = true; res.end('<!doctype html><title>slow</title>'); }, 1500);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    const page = await openPage(chrome as string, `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, 0);
    await page.close();
    assert.equal(requests, 2);
    assert.ok(answered);
  } finally { server.close(); }
});
