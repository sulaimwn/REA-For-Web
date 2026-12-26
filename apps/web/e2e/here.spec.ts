// Electron apps, read in the visitor's own browser. Nothing about them may leave it.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { asar, elf } from '../tests/apps';
import { appFile, button, details, mapFile, noErrors, onMap, ready, TINY_FILE } from './site';

const TINY_APP = { name: 'app.asar', mimeType: '', buffer: readFileSync('../../fixtures/sample-apps/tiny-electron.asar') };
const PROGRAM = { name: 'notes.elf', mimeType: '', buffer: elf() };
/** Everything a page sends, rather than asks for. */
const sent = (page: Page) => { const all: string[] = []; page.on('request', (r) => { if (r.method() !== 'GET') all.push(`${r.method()} ${r.url()}`); }); return all; };
/** Drops files on something, the way the browser tells a page about it. */
const drop = async (page: Page, on: string, name: string, bytes: Buffer) => {
  await page.locator(on).first().evaluate((el, { name, base64 }) => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name));
    for (const type of ['dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
  }, { name, base64: bytes.toString('base64') });
};

test('an Electron app becomes a map in this browser, and is sent nowhere until it’s asked for', async ({ page }) => {
  const clean = noErrors(page);
  const out = sent(page);
  /** What the browser lets the thread that reads the app do: load its own scripts, and nothing else. */
  const policy = page.waitForResponse(/\/turbopack-worker-/u).then((r) => r.headerValue('content-security-policy'));
  await page.route('**/api/uploads', (r) => r.fulfill({ json: { perDay: 3, left: 3, siteKey: null } }));
  await page.goto('/upload');
  await appFile(page).setInputFiles(TINY_APP);
  expect(await policy).toBe("default-src 'none'; script-src 'self'");
  await ready(page);
  await expect(page).toHaveURL(/\/open$/);
  await expect(page).toHaveTitle(/^tiny-electron \|/);
  await expect(page.getByText('Your browser read the app by itself, without uploading it', { exact: false })).toBeVisible();
  await expect(details(page).getByText('This site found the code that answers each one.', { exact: false })).toBeVisible();
  await button(page, 'notesApi.save()').click();
  await expect(details(page).locator('.source').last()).toContainText('fs.writeFileSync(file(), JSON.stringify(notes));');

  // It can be kept, and opened again.
  const saved = page.waitForEvent('download');
  await button(page, 'Save map').click();
  expect((await saved).suggestedFilename()).toBe('tiny-electron.studio.json');

  // Back leads through the map to the page it came from, and Forward to the map again.
  await onMap(page, 'window.notesApi').click();
  await button(page, 'Another app').click();
  await expect(page.getByRole('heading', { name: 'Open a map' })).toBeVisible();
  await page.goForward();
  await ready(page);
  await page.goBack();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Map an app' })).toBeVisible();
  expect(out).toEqual([]);
  clean();
});

test('REA can read the same app next, once the visitor says so', async ({ page }) => {
  const out = sent(page);
  await page.route('**/api/uploads', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { perDay: 3, left: 3, siteKey: null } }) : r.fulfill({ status: 502, body: '' })));
  await page.goto('/open');
  await mapFile(page).setInputFiles(TINY_APP);
  await ready(page);
  await button(page, 'Upload it for REA to read').click();
  await expect(page.getByRole('heading', { name: 'Electron app' })).toBeVisible();
  await expect(page.getByText('REA reads all of it, the packages inside too', { exact: false })).toBeVisible();
  expect(out).toEqual([]);
  await button(page, 'Upload and map it').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Uploads aren’t working right now.' })).toBeVisible();
  expect(out.length).toBe(1);
  await button(page, 'See the map my browser makes').click();
  await ready(page);
});

test('an app dropped anywhere on the front page is taken from there', async ({ page }) => {
  await page.goto('/');
  await drop(page, '.examples', 'app.asar', TINY_APP.buffer);
  await ready(page);
  await expect(page.getByRole('heading', { level: 1, name: 'tiny-electron' })).toBeVisible();
});

test('a finished map dropped where apps go is opened', async ({ page }) => {
  await page.goto('/upload');
  await drop(page, '.where', 'notes.studio.json', readFileSync(TINY_FILE));
  await ready(page);
  await expect(page.getByText('Opened from a file on this computer', { exact: false })).toBeVisible();
});

const SAMPLES = '../../fixtures/sample-apps/';
for (const [kind, path, said] of [
  ['a .NET program', 'tiny-dotnet/TinyNotes.exe', 'Its code names one web address'], ['a Windows program', 'tiny-native/tiny-notes.exe', 'sync_notes uses the network'], ['a Linux program', 'tiny-linux/tiny-notes', 'sync_notes uses the network'],
] as const) test(`${kind} is read here too`, async ({ page }) => {
  const clean = noErrors(page);
  const out = sent(page);
  await page.goto('/open');
  await mapFile(page).setInputFiles({ name: path.split('/').pop()!, mimeType: '', buffer: readFileSync(SAMPLES + path) });
  await ready(page);
  await expect(details(page).getByText(said, { exact: false })).toBeVisible();
  await expect(details(page)).not.toContainText('Upload it for REA');
  expect(out).toEqual([]);
  clean();
});

test('an Android app is told by its screens and what they use, here and nowhere else', async ({ page }) => {
  const clean = noErrors(page);
  const out = sent(page);
  await page.goto('/upload');
  await appFile(page).setInputFiles({ name: 'notes.apk', mimeType: '', buffer: readFileSync(`${SAMPLES}field-notes/field-notes.apk`) });
  await ready(page);
  await expect(page).toHaveTitle(/^Field Notes/);
  await expect(details(page).getByText('It brings along code for ads and tracking', { exact: false })).toBeVisible();
  await details(page).getByText('How it uses the camera').click();
  await expect(details(page).locator('.follow__item.is-open')).toContainText('Android asks the user first: camera');
  await onMap(page, 'SettingsActivity').click();
  await expect(details(page)).toContainText('“Your settings”');
  await onMap(page, 'Location').click();
  await expect(details(page)).toContainText('An app calls it when it finds out where the phone is.');
  await expect(details(page)).not.toContainText('Upload it for REA');
  expect(out).toEqual([]);
  clean();
});

test('a program that a browser can’t read is handed to the page that sends it', async ({ page }) => {
  await page.route('**/api/uploads', (r) => r.fulfill({ json: { perDay: 3, left: 3, siteKey: null } }));
  await page.goto('/open');
  await mapFile(page).setInputFiles(PROGRAM);
  await expect(page.getByRole('alert').filter({ hasText: 'Your browser can’t read this app by itself.' })).toBeVisible();
  await button(page, 'Upload it instead').click();
  await expect(page.getByRole('heading', { name: 'Linux program' })).toBeVisible();
  await expect(button(page, 'Upload and map it')).toBeEnabled();
});

test('an app without readable code says so, and a slow one can be stopped', async ({ page }) => {
  await page.goto('/open');
  await mapFile(page).setInputFiles({ name: 'app.asar', mimeType: '', buffer: asar({ 'package.json': '{"name":"x"}', 'data.bin': 'x' }) });
  await expect(page.getByRole('alert').filter({ hasText: 'There’s no app code in this archive' })).toBeVisible();
  // The reading thread's script never arrives.
  await page.route('**/*.js*', (r) => (r.request().resourceType() === 'script' || r.request().resourceType() === 'other' ? new Promise(() => {}) : r.continue()));
  await mapFile(page).setInputFiles(TINY_APP);
  await expect(page.getByRole('heading', { name: 'Reading your app' })).toBeVisible();
  await button(page, 'Stop').click();
  await expect(page.locator('.drop')).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: /./ })).toHaveCount(0);
});
