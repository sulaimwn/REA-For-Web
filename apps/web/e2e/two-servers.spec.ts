// The site as it runs for real: these pages on one server, uploads on another. This server is started with only
// REA_UPLOAD_ORIGIN, as on Cloudflare. The upload server is played by the test; nothing here may reach the real one.
import { expect, test, type Page } from '@playwright/test';
import { asar, elf, UNPACKED } from '../tests/apps';
import { button, noErrors, pickForUpload, ready, tiny } from './site';

const UPLOADS = 'https://uploads.reaforweb.com';
const ID = '22222222-2222-4222-8222-222222222222';
const PACKAGE = '{"name":"notes","main":"main.js"}';
const APP = { name: 'notes.elf', mimeType: '', buffer: elf() };
const pick = (page: Page) => pickForUpload(page, APP);
test.use({ baseURL: 'http://127.0.0.1:3218' });
test.beforeEach(async ({ context }) => { await context.route(`${UPLOADS}/**`, (r) => r.abort()); });

test('a file goes straight to the upload server, and its map comes back from there', async ({ page, baseURL }) => {
  const clean = noErrors(page);
  const cors = { 'access-control-allow-origin': baseURL!, 'access-control-allow-headers': 'Content-Type, Authorization, X-REA-Turnstile-Token', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS' };
  const calls: string[] = [];
  await page.route(`${UPLOADS}/**`, (r) => {
    const [method, path] = [r.request().method(), new URL(r.request().url()).pathname.replace(ID, ':id')];
    if (method === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    calls.push(`${method} ${path}`);
    const answer: Record<string, object | null> = {
      'GET /api/uploads': { perDay: 3, left: 2, siteKey: null },
      'POST /api/uploads': { jobId: ID, jobToken: 't'.repeat(64), uploadUrl: `${UPLOADS}/api/uploads/${ID}/file?x=1`, headers: { 'Content-Type': 'application/octet-stream' }, expiresAt: '' },
      'PUT /api/uploads/:id/file': null, 'POST /api/uploads/:id/complete': {},
      'GET /api/jobs/:id': { jobId: ID, uploadName: 'app.asar', status: 'succeeded', projectId: 'x' }, 'GET /api/jobs/:id/project': tiny,
    };
    const body = answer[`${method} ${path}`];
    return body === undefined ? r.abort() : body === null ? r.fulfill({ status: 204, headers: cors }) : r.fulfill({ json: body, headers: cors });
  });
  await page.goto('/upload');
  await pick(page);
  await expect(page.getByText('2 are left', { exact: false })).toBeVisible();
  await button(page, 'Upload and map it').click();
  await ready(page);
  expect(new URL(page.url()).origin).toBe(baseURL);
  expect([...new Set(calls)]).toEqual(['GET /api/uploads', 'POST /api/uploads', 'PUT /api/uploads/:id/file', 'POST /api/uploads/:id/complete', 'GET /api/jobs/:id', 'GET /api/jobs/:id/project']);
  clean();
});

test('an upload server that doesn’t take files from here yet is handed the visitor, with the right file', async ({ page }) => {
  // An older release answers without letting this site read it, which the browser reports as a failed request.
  await page.goto('/upload');
  await pick(page);
  await expect(page.getByText('uploads go through another address, uploads.reaforweb.com', { exact: false })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Linux program' })).toBeVisible();
  const go = page.getByRole('link', { name: 'Continue on uploads.reaforweb.com' });
  await expect(go).toHaveAttribute('href', `${UPLOADS}/upload?here`);
  await expect(page.getByText('Pick the same one again on the next page.', { exact: false })).toBeVisible();
  await expect(button(page, 'Upload and map it')).toHaveCount(0);
});

test('a file put together from a dropped folder can be saved for the hand-over', async ({ page }) => {
  await page.goto('/upload');
  await expect(page.locator('.drop')).toBeVisible();
  const archive = asar({ 'package.json': PACKAGE, 'main.js': 'one', 'a.node': UNPACKED }).toString('base64');
  // A real drop can't be made from a test, so this hands the page what the browser would.
  await page.evaluate((base64) => {
    const file = (name: string, bytes: BlobPart) => ({ name, isFile: true, isDirectory: false, file: (ok: (f: File) => void) => ok(new File([bytes], name)) });
    const dir = (name: string, entries: { name: string }[]): object => ({
      name, isFile: false, isDirectory: true,
      createReader: () => { const all = [...entries]; return { readEntries: (ok: (e: object[]) => void) => ok(all.splice(0)) }; },
      getFile: (path: string, _o: object, ok: (e: object) => void, no: (e: Error) => void) => { const found = entries.find((e) => e.name === path); if (found) ok(found); else no(new Error('NotFound')); },
      getDirectory: (_p: string, _o: object, _ok: unknown, no: (e: Error) => void) => no(new Error('NotFound')),
    });
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const app = dir('Notes', [dir('resources', [file('app.asar', bytes), dir('app.asar.unpacked', [file('a.node', 'native')]) as { name: string }]) as { name: string }]);
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { types: ['Files'], items: [{ webkitGetAsEntry: () => app }], files: [] } });
    document.querySelector('.drop')!.dispatchEvent(drop);
  }, archive);
  // Its map is made right here. Only REA's reading needs the other server.
  await ready(page);
  await button(page, 'Upload it for REA to read').click();
  await expect(page.getByRole('heading', { name: 'Electron app' })).toBeVisible();
  const saved = page.waitForEvent('download');
  await button(page, 'Save app.asar').click();
  expect((await saved).suggestedFilename()).toBe('app.asar');
  await expect(page.getByText('pick the file you saved there', { exact: false })).toBeVisible();
});
