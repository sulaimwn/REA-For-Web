import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, test, type Page, type Route } from '@playwright/test';
import { elf } from '../tests/apps.ts';
import { appFile, button, noErrors, pickForUpload, ready, tiny } from './site';

const ID = '11111111-1111-4111-8111-111111111111';
/** A program that no browser can read (here.spec.ts has the others). */
const APP = { name: 'notes.elf', mimeType: '', buffer: elf() };
const pick = (page: Page, file: { name: string; mimeType: string; buffer: Buffer }) => appFile(page).setInputFiles(file);
const ticket = { jobId: ID, jobToken: 't'.repeat(64), uploadUrl: '/bytes', headers: {}, expiresAt: '' };

/** The upload server, played by the test. `jobs` answers one status request after another; the last one repeats. */
async function server(page: Page, { left = 3, by = undefined as string | undefined, jobs = [{ status: 'queued' }] as (object | 'lost')[], create = (r: Route) => r.fulfill({ status: 201, json: ticket }) } = {}) {
  const calls: string[] = [];
  let asked = 0;
  await page.route('**/api/uploads', (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: { perDay: 3, left, by, siteKey: null } });
    calls.push('ticket');
    return create(r);
  });
  await page.route('**/bytes', (r) => { calls.push('bytes'); return r.fulfill({ status: 204 }); });
  await page.route(`**/api/uploads/${ID}/complete`, (r) => { calls.push('start'); return r.fulfill({ status: 202, json: {} }); });
  await page.route(`**/api/jobs/${ID}`, (r) => {
    const now = jobs[Math.min(asked++, jobs.length - 1)]!;
    return now === 'lost' ? r.abort() : r.fulfill({ json: { jobId: ID, uploadName: 'app.asar', ...now } });
  });
  await page.route(`**/api/jobs/${ID}/project`, (r) => r.fulfill({ json: tiny }));
  return calls;
}

test('an app goes from the picked file to its map, telling where it is on the way', async ({ page }) => {
  const clean = noErrors(page);
  const calls = await server(page, { jobs: [
    { status: 'queued', ahead: 2 }, { status: 'queued', ahead: 2 }, { status: 'running', progress: { phase: 'parse_javascript_source', message: 'Parsing and projecting main.js (2/276)' } },
    { status: 'running', progress: { phase: 'javascript_worker_parse', message: 'JavaScript worker parse: main.js' } }, { status: 'succeeded', projectId: 'x' },
  ] });
  await page.goto('/upload');
  await expect(page.getByText('Nothing is sent anywhere unless you ask for it.', { exact: false })).toBeVisible();
  await pickForUpload(page, APP);
  await expect(page.getByText('This network gets 3 uploads a day, and none are used yet.', { exact: false })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Linux program' })).toBeVisible();
  await button(page, 'Upload and map it').click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${ID}$`));
  await expect(page.getByText('2 apps are ahead of yours.', { exact: false })).toBeVisible();
  await expect(page.getByText('Reading the code… file 2 of 276')).toBeVisible();
  // Read out once per step, without the numbers.
  await expect(page.getByRole('status')).toHaveText('Reading the code…');
  await expect(page.getByRole('progressbar', { name: 'This step' })).toHaveAttribute('max', '276');
  await ready(page);
  await expect(page).toHaveTitle(/your map is ready/);
  await expect(page).toHaveURL(new RegExp(`/jobs/${ID}$`));
  expect(calls).toEqual(['ticket', 'bytes', 'start']);
  const saved = page.waitForEvent('download');
  await button(page, 'Save map').click();
  expect((await saved).suggestedFilename()).toBe('tiny-electron.studio.json');
  clean();
});

test('a wrong file is caught here, before it costs an upload', async ({ page }) => {
  const calls = await server(page);
  await page.goto('/upload');
  await pick(page, { name: 'setup.msi', mimeType: '', buffer: Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(600)]) });
  await expect(page.getByRole('heading', { name: /installer/ })).toBeVisible();
  await expect(page.getByText('Nothing was uploaded', { exact: false })).toBeVisible();
  await expect(button(page, 'Upload and map it')).toHaveCount(0);
  await button(page, 'Show me where to find it').click();
  await expect(page.locator('details[open] summary').first()).toBeFocused();
  await pick(page, { name: 'empty.apk', mimeType: '', buffer: Buffer.alloc(0) });
  await expect(page.getByRole('heading', { name: 'This file is empty' })).toBeVisible();
  expect(calls).toEqual([]);
});

test('a picked project folder sends its code and nothing private, and lists both first', async ({ page }) => {
  await server(page);
  let body = '';
  await page.unroute('**/bytes');
  await page.route('**/bytes', (r) => { body = String(r.request().postDataBuffer() ?? ''); return r.fulfill({ status: 204 }); });
  // Not among the test's own results: Windows can't list folders whose whole path gets long.
  const root = join(mkdtempSync(join(tmpdir(), 'rea-')), 'notes');
  for (const [path, text] of Object.entries({ 'package.json': '{"name":"notes","main":"src/main.js"}', 'src/main.js': 'require("electron")', '.env': 'KEY=hunter2', '.git/config': 'url = https://me:letmein@example.com', 'customers.csv': 'Ada Lovelace' })) {
    mkdirSync(dirname(`${root}/${path}`), { recursive: true });
    writeFileSync(`${root}/${path}`, text);
  }
  await page.goto('/upload');
  await expect(button(page, 'Pick a folder')).toBeVisible();
  await page.locator('input[webkitdirectory]').setInputFiles(root);
  // Its map is made right here first.
  await ready(page);
  await expect(page.locator('.credits')).toContainText('Your browser read the app by itself, without uploading it');
  await page.getByRole('tab', { name: 'Files' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Files' })).not.toContainText('customers.csv');
  await button(page, 'Upload it for REA to read').click();
  await expect(page.getByRole('heading', { name: 'Electron app' })).toBeVisible();
  await page.getByText('2 files from the folder go along').click();
  await expect(page.getByText('src/main.js')).toBeVisible();
  await page.getByText(/stay on your computer$/).click();
  for (const kept of ['.env', '.git/', 'customers.csv']) await expect(page.locator('.upload__files').getByText(kept, { exact: true })).toBeVisible();
  await button(page, 'Upload and map it').click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${ID}$`));
  expect(body).toContain('require("electron")');
  for (const secret of ['hunter2', 'letmein', 'Ada']) expect(body).not.toContain(secret);
});

test('once the file is there, nobody is asked whether to leave, even when the next page loads whole', async ({ page }) => {
  await server(page);
  const asked: string[] = [];
  page.on('dialog', (d) => { asked.push(d.type()); void d.dismiss(); });
  // A release went out during the upload: the small request for the next page fails, and the browser loads it whole.
  await page.route('**/jobs/**', (r) => (r.request().url().includes('_rsc') ? r.fulfill({ status: 404 }) : r.fallback()));
  await page.goto('/upload');
  await pickForUpload(page, APP);
  await button(page, 'Upload and map it').click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${ID}$`));
  await expect(page.getByRole('heading', { name: 'Reading your app' })).toBeVisible();
  expect(asked).toEqual([]);
});

test('a map that’s ready after the site was updated is shown, after loading the page again by itself', async ({ page }) => {
  await page.addInitScript((id) => sessionStorage.setItem(`rea-job:${id}`, 't'), ID);
  // A name that doesn't say what kind of app it is, or what its map needs would be fetched while it waits.
  const uploadName = 'notes';
  await server(page, { jobs: [{ status: 'running', uploadName }, { status: 'running', uploadName }, { status: 'succeeded', projectId: 'x', uploadName }] });
  let gone = true;
  let loads = 0;
  page.on('request', (r) => { if (r.isNavigationRequest() && ++loads === 2) gone = false; });
  await page.goto(`/jobs/${ID}`);
  await expect(page.getByRole('heading', { name: 'Reading your app' })).toBeVisible();
  await page.route('**/_next/static/**', (r) => (gone ? r.fulfill({ status: 404 }) : r.continue()));
  await ready(page);
  expect(loads).toBe(2);
});

test('a map that can’t be read is said to be damaged, not out of reach', async ({ page }) => {
  await page.addInitScript((id) => sessionStorage.setItem(`rea-job:${id}`, 't'), ID);
  await server(page, { jobs: [{ status: 'succeeded', projectId: 'x' }] });
  await page.unroute(`**/api/jobs/${ID}/project`);
  await page.route(`**/api/jobs/${ID}/project`, (r) => r.fulfill({ json: { nodes: null } }));
  await page.goto(`/jobs/${ID}`);
  await expect(page.getByRole('heading', { name: 'This map came out damaged' })).toBeVisible();
});

test('lost answers never send the file twice', async ({ page }) => {
  const calls = await server(page, { jobs: ['lost', 'lost', { status: 'running' }, { status: 'succeeded', projectId: 'x' }] });
  await page.unroute('**/bytes');
  await page.route('**/bytes', (r) => { calls.push('bytes'); return r.abort(); });
  await page.goto('/upload');
  await pickForUpload(page, APP);
  await button(page, 'Upload and map it').click();
  await ready(page);
  expect(calls).toEqual(['ticket', 'bytes', 'start']);
});

test('when the network’s uploads are used up, it says so before anyone waits', async ({ page }) => {
  await server(page, { left: 0, by: 'network' });
  await page.goto('/upload');
  await pickForUpload(page, APP);
  await expect(page.getByText('No uploads are left on this network today.', { exact: false })).toBeVisible();
  await expect(button(page, 'Upload and map it')).toBeDisabled();
});

test('a server in trouble is said in words', async ({ page }) => {
  await server(page, { create: (r) => r.fulfill({ status: 502, contentType: 'text/html', body: '<html>Bad gateway</html>' }) });
  await page.goto('/upload');
  await pickForUpload(page, APP);
  await button(page, 'Upload and map it').click();
  const alert = page.locator('.notice[role=alert]');
  await expect(alert).toContainText('Uploads aren’t working right now.');
  await expect(alert.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('a failed analysis says why and what helps', async ({ page }) => {
  await page.addInitScript((id) => sessionStorage.setItem(`rea-job:${id}`, 't'), ID);
  await server(page, { jobs: [{ status: 'failed', errorCode: 'timeout', error: 'This app exceeded the analysis time limit.', progress: { phase: 'native', message: 'call graph: 400/90000 functions' } }] });
  await page.goto(`/jobs/${ID}`);
  await expect(page.getByRole('heading', { name: 'This app took too long' })).toBeVisible();
  await expect(page.getByText('Following which function calls which, 400 of 90,000', { exact: false })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Analyze it on your own computer' })).toBeVisible();
});

test('someone else’s map can’t be opened', async ({ page }) => {
  await page.goto(`/jobs/${ID}`);
  await expect(page.getByRole('heading', { name: 'This map belongs to another tab' })).toBeVisible();
});

test('a file picked before the page has finished loading isn’t lost', async ({ page }) => {
  let go!: () => void;
  const gate = new Promise<void>((resolve) => { go = resolve; });
  await server(page);
  await page.route('**/*.js*', async (r) => { await gate; await r.continue(); });
  await page.goto('/upload', { waitUntil: 'commit' });
  await pick(page, { ...APP, name: 'early.elf' });
  go();
  await button(page, 'Upload it instead').click();
  await expect(page.locator('.drop__title')).toHaveText('early.elf');
  await expect(button(page, 'Upload and map it')).toBeEnabled();
});
