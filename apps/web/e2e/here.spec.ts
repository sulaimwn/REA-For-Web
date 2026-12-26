// Apps read in the visitor's own browser. Nothing about them may leave it.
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
  await expect(page).toHaveURL(/\/upload$/);
  await expect(page).toHaveTitle(/^tiny-electron \|/);
  await expect(page.getByText('Your browser read the app by itself, without uploading it', { exact: false })).toBeVisible();
  await expect(details(page).getByText('This site found the code that answers each one.', { exact: false })).toBeVisible();
  await button(page, 'notesApi.save()').click();
  await expect(details(page).locator('.source').last()).toContainText('fs.writeFileSync(file(), JSON.stringify(notes));');

  // It can be kept, and opened again.
  const saved = page.waitForEvent('download');
  await button(page, 'Save map').click();
  expect((await saved).suggestedFilename()).toBe('tiny-electron.studio.json');

  // Another app is one step on. Back leads to this one's map, and through it to the page it was dropped on.
  await onMap(page, 'window.notesApi').click();
  await button(page, 'Another app').click();
  await expect(page.getByRole('heading', { name: 'Map an app' })).toBeVisible();
  await page.goBack();
  await ready(page);
  await expect(details(page).getByRole('heading', { name: 'window.notesApi' })).toBeVisible();
  for (let i = 0; i < 3; i++) await page.goBack();
  await expect(page.getByRole('heading', { name: 'Map an app' })).toBeVisible();
  await page.goForward();
  await ready(page);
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
  await expect(page.getByRole('heading', { name: 'Have REA read it' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Electron app' })).toBeVisible();
  await expect(page.getByText('REA reads all of it, the packages inside too', { exact: false })).toBeVisible();
  await expect(page.getByText('It isn’t uploaded', { exact: false })).toHaveCount(0);
  expect(out).toEqual([]);
  await button(page, 'Upload and map it').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Uploads aren’t working right now.' })).toBeVisible();
  expect(out.length).toBe(1);
  await button(page, 'See the map my browser makes').click();
  await ready(page);
});

test('Back from the page that sends apps leads to the map that was open', async ({ page }) => {
  await page.route('**/api/uploads', (r) => r.fulfill({ json: { perDay: 3, left: 3, siteKey: null } }));
  await page.goto('/open');
  await mapFile(page).setInputFiles(TINY_APP);
  await ready(page);
  await button(page, 'Upload it for REA to read').click();
  await expect(page).toHaveURL(/\/upload$/);
  await expect(button(page, 'Upload and map it')).toBeEnabled();
  await page.goBack();
  await ready(page);
  await expect(page.getByRole('heading', { level: 1, name: 'tiny-electron' })).toBeVisible();
});

test('once the page is at rest, it works without a connection', async ({ page, context }) => {
  for (const [path, input] of [['/upload', appFile], ['/open', mapFile]] as const) {
    await context.setOffline(false);
    await page.goto(path);
    await expect(page.getByText('go offline now, and it still works', { exact: false })).toBeVisible({ timeout: 30_000 });
    await context.setOffline(true);
    await input(page).setInputFiles({ name: 'notes.apk', mimeType: '', buffer: readFileSync('../../fixtures/sample-apps/field-notes/field-notes.apk') });
    await ready(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Field Notes' })).toBeVisible();
  }
});

test('without a connection before that, it says what’s missing instead of blaming the file', async ({ page, context }) => {
  // As if the page were never at rest: nothing is fetched ahead.
  await page.addInitScript(() => { window.requestIdleCallback = () => 0; });
  await page.goto('/upload');
  await expect(page.locator('.drop')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await appFile(page).setInputFiles(TINY_APP);
  await expect(page.getByRole('alert').filter({ hasText: 'You’re offline, and the part of this page that reads apps hadn’t arrived yet.' })).toBeVisible();
});

test('an app that got lost on the way to a new release of the site is asked for again', async ({ page }) => {
  await page.goto('/');
  // The next page is loaded whole, as the browser does when the site has changed in the meantime. What was in memory is gone.
  await page.route('**/upload**', (r) => (r.request().headers()['rsc'] ? r.fulfill({ status: 404, body: '' }) : r.continue()));
  await drop(page, '.examples', 'app.asar', TINY_APP.buffer);
  await expect(page.getByRole('alert').filter({ hasText: 'The site was just updated, and app.asar got lost on the way here. Drop it once more.' })).toBeVisible();
  await page.reload();
  await expect(page.locator('.drop')).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: /./ })).toHaveCount(0);
});

test('on a phone it asks for an Android app, and helps with that first', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Mobile Safari/537.36', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto('/upload');
  await expect(page.locator('.drop__title')).toHaveText('Tap to pick an app');
  await expect(button(page, 'Pick a folder')).toHaveCount(0);
  await expect(page.locator('details.guide').first()).toHaveAttribute('id', 'find-android');
  await expect(page.locator('details.guide').first()).toHaveAttribute('open', '');
  await context.close();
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

/** A tiny app in some version, with a few things that later versions may change. */
const release = (version: string, { messages = ['save'], servers = ['https://notes.app/v1/sync'] } = {}) => ({
  name: `notes-${version}.asar`, mimeType: '', buffer: asar({
    'package.json': JSON.stringify({ name: 'notes', version, main: 'main.js' }), 'index.html': '<script src="page.js"></script>', 'page.js': `const { ipcRenderer } = require('electron');\n${messages.map((m) => `ipcRenderer.invoke('${m}');`).join('\n')}`,
    'main.js': `const { app, BrowserWindow, ipcMain, net } = require('electron');\napp.whenReady().then(() => new BrowserWindow({}).loadFile('index.html'));\n${messages.map((m) => `ipcMain.handle('${m}', () => {});`).join('\n')}\n${servers.map((s) => `net.fetch('${s}');`).join('\n')}`,
  }),
});
const OLDER = release('1.0.0', { messages: ['save', 'export-all'] });
const NEWER = release('1.1.0', { messages: ['save', 'share'], servers: ['https://notes.app/v1/sync', 'https://stats.example.org/seen'] });
const changes = (page: Page) => page.getByRole('region', { name: 'What changed' });
const changed = (page: Page, name: string) => changes(page).getByRole('listitem').filter({ hasText: name });

test('another version is held against the open map, and sent nowhere', async ({ page }) => {
  const clean = noErrors(page);
  const out = sent(page);
  await page.goto('/open');
  await mapFile(page).setInputFiles(NEWER);
  await ready(page);
  await page.getByRole('tab', { name: 'What changed' }).click();
  const box = changes(page).locator('label input');
  await box.setInputFiles({ name: 'holiday.png', mimeType: '', buffer: Buffer.from('nothing like an app') });
  await expect(changes(page).getByRole('alert')).toContainText('holiday.png: We don’t recognize this file');
  await box.setInputFiles(OLDER);
  await expect(changes(page).getByRole('heading', { name: 'From 1.0.0 to 1.1.0' })).toBeVisible();
  await expect(changed(page, 'New: share')).toBeVisible();
  await expect(changed(page, 'Gone: export-all')).toBeVisible();
  await expect(changed(page, 'New: stats.example.org/seen')).toBeVisible();
  await expect(changed(page, 'v1/sync')).toHaveCount(0);
  // What's on the open map can be looked at, and what's gone from it can't.
  await changed(page, 'New: share').getByRole('button').click();
  await expect(details(page).getByRole('heading', { name: 'share' })).toBeVisible();
  await expect(changed(page, 'Gone: export-all').getByRole('button')).toHaveCount(0);

  // Line by line, from the two files on this computer.
  const main = changed(page, 'main.js');
  await main.getByRole('button', { name: 'Show lines of main.js' }).click();
  await expect(main.locator('ins')).toHaveText(["ipcMain.handle('share', () => {});\n", "net.fetch('https://stats.example.org/seen');\n"]);
  await expect(main.locator('del')).toHaveText(["ipcMain.handle('export-all', () => {});\n"]);

  await button(page, 'Swap old and new').click();
  await expect(changes(page).getByRole('heading', { name: 'From 1.1.0 to 1.0.0' })).toBeVisible();
  await changed(page, 'main.js').getByRole('button', { name: 'Show lines of main.js' }).click();
  await expect(changed(page, 'main.js').locator('ins')).toHaveText(["ipcMain.handle('export-all', () => {});\n"]);
  await expect(changed(page, 'New: export-all')).toBeVisible();
  // Looking at something else doesn't lose it.
  await page.getByRole('tab', { name: 'Files' }).click();
  await page.getByRole('tab', { name: 'What changed' }).click();
  await expect(changed(page, 'New: export-all')).toBeVisible();
  await button(page, 'Compare with another').click();
  await expect(changes(page).getByText('Drop the other version here')).toBeVisible();
  // Dropped anywhere on the map, it's compared as well.
  await page.getByRole('tab', { name: 'Map', exact: true }).click();
  await drop(page, '.explorer__main', OLDER.name, OLDER.buffer);
  await expect(changes(page).getByRole('heading', { name: 'From 1.0.0 to 1.1.0' })).toBeVisible();
  expect(out).toEqual([]);
  clean();
});

test('a program inside an app opens as a map of its own, and Back leads out of it', async ({ page }) => {
  const clean = noErrors(page);
  const out = sent(page);
  const native = readFileSync('../../fixtures/sample-apps/tiny-native/tiny-notes.exe');
  await page.goto('/open');
  await mapFile(page).setInputFiles({ name: 'app.asar', mimeType: '', buffer: asar({ 'package.json': '{"name":"notes","version":"1.0.0","main":"main.js"}', 'main.js': "require('electron').app.quit()", 'native.node': native, bin: { 'helper.exe': native, 'broken.dll': 'nothing that runs' } }) });
  await ready(page);
  // What it can do is said by the functions it borrows, without its own map.
  await onMap(page, 'native.node').click();
  await expect(details(page).getByText('By the functions it borrows from the system, it can', { exact: false })).toBeVisible();
  await button(page, 'Map this file by itself').click();
  await expect(page.getByRole('heading', { level: 1, name: 'native.node' })).toBeVisible();
  await ready(page);
  await expect(page.getByRole('heading', { name: 'Its own code' })).toBeVisible();
  await onMap(page, 'sync_notes').first().click();
  await expect(details(page).getByRole('heading', { name: 'sync_notes', exact: true })).toBeVisible();

  // Back goes through this map first, and then to the part it was opened from.
  await page.goBack();
  await expect(details(page).getByRole('heading', { name: 'native.node, in short' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'notes' })).toBeVisible();
  await expect(details(page).getByRole('heading', { name: 'native.node' })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('heading', { level: 1, name: 'native.node' })).toBeVisible();
  await page.getByRole('banner').getByRole('button', { name: 'notes', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'notes' })).toBeVisible();

  // From the list of files as well. One that can't be read says why, and the app's map stays.
  await page.getByRole('tab', { name: 'Files' }).click();
  await button(page, 'Map it by itself: broken.dll').click();
  await expect(page.getByRole('dialog').getByRole('alert').filter({ hasText: 'broken.dll: ' })).toBeVisible();
  await button(page, 'Back to the map').click();
  await expect(page.getByRole('heading', { level: 1, name: 'notes' })).toBeVisible();
  await button(page, 'Map it by itself: helper.exe').click();
  await expect(page.getByRole('heading', { level: 1, name: 'helper.exe' })).toBeVisible();
  await button(page, 'Another app').click();
  await expect(page.getByRole('heading', { name: 'Open a map' })).toBeVisible();
  expect(out).toEqual([]);
  clean();
});

test('two versions picked at once open side by side, a saved map among them too', async ({ page }) => {
  await page.goto('/open');
  await mapFile(page).setInputFiles([NEWER, OLDER]);
  await expect(changes(page).getByRole('heading', { name: 'From 1.0.0 to 1.1.0' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'notes' })).toBeVisible();

  // The map kept from the last version, and the app after its update.
  await page.goto('/upload');
  await appFile(page).setInputFiles(OLDER);
  await ready(page);
  const saved = page.waitForEvent('download');
  await button(page, 'Save map').click();
  const map = { name: 'notes.studio.json', mimeType: '', buffer: readFileSync((await (await saved).path())!) };
  await page.goto('/upload');
  await appFile(page).setInputFiles([map, NEWER]);
  await expect(changes(page).getByRole('heading', { name: 'From 1.0.0 to 1.1.0' })).toBeVisible();
  await expect(changed(page, 'New: share')).toBeVisible();
  // With the app it was made from, a map is only that app's.
  await page.goto('/upload');
  await appFile(page).setInputFiles([map, OLDER]);
  await ready(page);
  await expect(changes(page)).toHaveCount(0);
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
  await expect(page.getByRole('heading', { name: 'Your browser can’t read this one' })).toBeVisible();
  await expect(page.getByText('It’s made for a processor that this site’s own reader doesn’t know.', { exact: false })).toBeVisible();
  await button(page, 'Upload it for REA to read').click();
  await expect(page).toHaveURL(/\/upload$/);
  await expect(page.getByRole('heading', { name: 'Linux program' })).toBeVisible();
  await expect(button(page, 'Upload and map it')).toBeEnabled();
});

test('an app without readable code says so, and a slow one can be stopped', async ({ page }) => {
  await page.goto('/open');
  await mapFile(page).setInputFiles({ name: 'app.asar', mimeType: '', buffer: asar({ 'package.json': '{"name":"x"}', 'data.bin': 'x' }) });
  await expect(page.getByRole('heading', { name: 'There’s no app code in this archive' })).toBeVisible();
  await expect(button(page, /Upload/u)).toHaveCount(0);
  // Half a program, as from a download that stopped. REA couldn't do anything with it either.
  const program = readFileSync(`${SAMPLES}tiny-native/tiny-notes.exe`);
  await mapFile(page).setInputFiles({ name: 'half.exe', mimeType: '', buffer: program.subarray(0, program.length / 2) });
  await expect(page.getByRole('heading', { name: 'This file is damaged or cut short' })).toBeVisible();
  await expect(button(page, /Upload/u)).toHaveCount(0);
  // A thread that never says anything.
  await page.addInitScript(() => { window.Worker = class { addEventListener() {} removeEventListener() {} postMessage() {} terminate() {} } as unknown as typeof Worker; });
  await page.reload();
  await mapFile(page).setInputFiles(TINY_APP);
  await expect(page.getByRole('heading', { name: 'Reading your app' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Reading your app' })).toBeFocused();
  await button(page, 'Stop').click();
  await expect(page.locator('.drop')).toBeVisible();
  await expect(mapFile(page)).toBeFocused();
  await expect(page.getByRole('alert').filter({ hasText: /./ })).toHaveCount(0);
});
