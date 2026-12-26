// The maps that are open in a tab: Back and Forward between them, and what stays with each.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { asar } from '../tests/apps';
import { appFile, button, details, noErrors, onMap, ready } from './site';

const NATIVE = readFileSync('../../fixtures/sample-apps/tiny-native/tiny-notes.exe');
/** A small Electron app with a native module, a folder of scripts and a file that's no program, whatever its name says. */
const notes = (version: string, name = 'notes') => asar({
  'package.json': JSON.stringify({ name, version, main: 'main.js' }),
  'main.js': `const { app, BrowserWindow, ipcMain } = require('electron');\nconst fs = require('node:fs');\nrequire('./native.node');\napp.whenReady().then(() => new BrowserWindow({ webPreferences: { preload: __dirname + '/preload.js' } }).loadFile('index.html'));\nipcMain.handle('save', (_, note) => fs.writeFileSync('notes.txt', note));\n${version === '1.0.0' ? '' : "ipcMain.handle('share', () => fetch('https://share.example/v1'));\n"}`,
  'preload.js': "const { contextBridge, ipcRenderer } = require('electron');\ncontextBridge.exposeInMainWorld('notes', { save: (note) => ipcRenderer.invoke('save', note) });\n",
  'index.html': '<script src="page.js"></script>', 'page.js': 'notes.save("hello");\n',
  'native.node': NATIVE, 'broken.node': Buffer.from('no program at all'),
  tools: { deep: { 'a.js': 'module.exports = 1;', 'b.js': 'module.exports = 2;' }, other: { 'c.js': 'module.exports = 3;' } }, more: { 'd.js': 'module.exports = 4;' },
  ...Object.fromEntries(Array.from({ length: 45 }, (_, i) => [`x${i}.txt`, Buffer.from('x')])),
});
const file = (name: string, buffer: Buffer) => ({ name, mimeType: '', buffer });
const [OLD, NEW] = [file('notes-1.0.0.asar', notes('1.0.0')), file('notes-1.1.0.asar', notes('1.1.0'))];
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
const title = (page: Page) => page.locator('.bar__app h1');
const other = (page: Page) => page.locator('.changes .drop input');

test('into the map of a file and back finds the comparison, the conversation and the folders as they were', async ({ page }) => {
  const clean = noErrors(page);
  await page.goto('/upload');
  await appFile(page).setInputFiles([OLD, NEW]);
  await ready(page).catch(() => {});
  // Two versions that come together open where they're compared.
  await expect(tab(page, 'What changed')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'From 1.0.0 to 1.1.0' })).toBeVisible();

  await tab(page, 'Map').click();
  await page.getByRole('tab', { name: 'Ask' }).click();
  await details(page).locator('.asks__item').first().click();
  await expect(details(page).locator('.turn__question')).toHaveCount(1);
  await tab(page, 'Files').click();
  await page.locator('summary').filter({ hasText: /^tools/ }).click();
  await page.locator('summary').filter({ hasText: /^deep/ }).click();
  await expect(page.locator('.tree').getByText('a.js', { exact: true })).toBeVisible();

  const mapIt = page.getByRole('button', { name: 'Map it by itself: native.node' });
  await mapIt.click();
  // It goes by the name it was picked by, whatever its maker calls it.
  await expect(title(page)).toHaveText('native.node');
  await expect(page).toHaveTitle(/^notes \|/);
  await page.goBack();
  await expect(title(page)).toHaveText('notes');
  await expect(tab(page, 'Files')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('details[open] > summary').filter({ hasText: /^deep/ })).toBeVisible();
  await expect(details(page).locator('.turn__question')).toHaveCount(1);
  await tab(page, 'What changed').click();
  await expect(page.getByRole('heading', { name: 'From 1.0.0 to 1.1.0' })).toBeVisible();

  // The app's name above the file's leads to the same, as one step on. Back from there is the file's map again.
  await tab(page, 'Files').click();
  await mapIt.click();
  await expect(title(page)).toHaveText('native.node');
  await button(page, 'notes').click();
  await expect(tab(page, 'Files')).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(title(page)).toHaveText('native.node');
  clean();
});

test('however many steps were taken, another app is one press away, and Back leads to the map again', async ({ page }) => {
  await page.goto('/upload');
  await appFile(page).setInputFiles(NEW);
  await ready(page);
  // A browser keeps fifty places at the most.
  for (let i = 0; i < 28; i++) { await tab(page, 'Files').click(); await tab(page, 'Everything').click(); }
  await button(page, 'Another app').click();
  await expect(page.getByRole('heading', { name: 'Map an app' })).toBeVisible();
  await expect(appFile(page)).toBeFocused();
  await page.goBack();
  await expect(title(page)).toHaveText('notes');
  await expect(tab(page, 'Everything')).toHaveAttribute('aria-selected', 'true');
});

test('a link to a place on the page costs nobody their map', async ({ page }) => {
  await page.goto('/upload');
  await page.locator('a.skip').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main$/);
  await page.evaluate(() => { (window as { same?: true }).same = true; });
  await appFile(page).setInputFiles(NEW);
  await ready(page);
  await tab(page, 'Files').click();
  await tab(page, 'Everything').click();
  await page.goBack();
  await expect(tab(page, 'Files')).toHaveAttribute('aria-selected', 'true');
  expect(await page.evaluate(() => (window as { same?: true }).same), 'the page wasn’t loaded anew').toBe(true);
  // On the map the way past the bar is no link at all.
  await button(page, 'Skip to the map').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#view')).toBeFocused();
  await expect(tab(page, 'Files')).toHaveAttribute('aria-selected', 'true');
});

test('a reload says that the map is gone, and its places never show another one', async ({ page }) => {
  await page.goto('/upload');
  await appFile(page).setInputFiles(OLD);
  await ready(page);
  await tab(page, 'Files').click();
  await page.reload();
  await expect(page.getByText('The map that was open here is gone', { exact: false })).toBeVisible();
  await appFile(page).setInputFiles(file('painter.asar', notes('3.0.0', 'painter')));
  await ready(page);
  await expect(title(page)).toHaveText('painter');
  for (let i = 0; i < 2; i++) {
    await page.goBack();
    await expect(page.getByText('The map that was open here is gone', { exact: false })).toBeVisible();
  }
  await page.goForward();
  await page.goForward();
  await expect(title(page)).toHaveText('painter');
});

test('a file without a map is no reason to take the open one away', async ({ page }) => {
  await page.goto('/upload');
  await appFile(page).setInputFiles(NEW);
  await ready(page);
  await tab(page, 'Files').click();
  const mapIt = page.getByRole('button', { name: 'Map it by itself: broken.node' });
  await mapIt.press('Enter');
  const said = page.getByRole('dialog', { name: 'There’s no map of this file' });
  await expect(said.getByRole('alert')).toContainText('broken.node: ');
  await expect(page.locator('.explorer')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(said).toBeHidden();
  await expect(mapIt).toBeFocused();
  // On a small screen the details lie over the page, and so does what's said.
  await page.setViewportSize({ width: 390, height: 800 });
  await tab(page, 'Everything').click();
  await page.getByLabel('Search everything').fill('broken');
  await button(page, 'broken.node').click();
  await button(details(page), 'Map this file by itself').click();
  await expect(said.getByRole('alert')).toBeVisible();
});

test('Back calls off a reading, and nothing opens in the wrong place afterwards', async ({ page }) => {
  await page.goto('/upload');
  await appFile(page).setInputFiles(NEW);
  await ready(page);
  await tab(page, 'Files').click();
  // As if it were a big file: the thread that reads it doesn't answer.
  await page.evaluate(() => { window.Worker = class extends EventTarget { postMessage() {} terminate() {} } as unknown as typeof Worker; });
  await page.getByRole('button', { name: 'Map it by itself: native.node' }).click();
  await page.getByRole('button', { name: 'Map it by itself: native.node' }).waitFor();
  const reading = page.getByRole('dialog', { name: 'Reading a file of it' });
  await expect(reading.or(title(page).filter({ hasText: 'native.node' }))).toBeVisible();
  await page.goBack();
  await expect(reading).toBeHidden();
  await expect(tab(page, 'Map')).toHaveAttribute('aria-selected', 'true');
  await expect(title(page)).toHaveText('notes');
});

test('an upload goes on while the map from here is looked at', async ({ page }) => {
  let answer: (() => void) | undefined;
  await page.route('**/api/uploads', async (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: { perDay: 3, left: 3, siteKey: null } });
    await new Promise<void>((done) => { answer = done; });
    return r.fulfill({ status: 502, body: '' });
  });
  await page.goto('/upload');
  await appFile(page).setInputFiles(NEW);
  await ready(page);
  await button(page, 'Upload it for REA to read').click();
  await button(page, 'Upload and map it').click();
  await expect.poll(() => answer !== undefined).toBe(true);
  await page.goBack();
  await expect(title(page)).toHaveText('notes');
  await expect(details(page).getByText('It’s on its way to REA, while you look around here.')).toBeVisible();
  await button(page, 'See how far it is').click();
  await expect(page.getByRole('region', { name: 'Uploading notes-1.1.0.asar' })).toBeVisible();
  answer!();
  await expect(page.getByRole('alert').filter({ hasText: 'Uploads aren’t working right now.' })).toBeVisible();
});

test('whoever waits for a comparison is told, and goes on at it', async ({ page }) => {
  await page.goto('/upload');
  await appFile(page).setInputFiles(NEW);
  await ready(page);
  await tab(page, 'What changed').click();
  // The box that was used goes away while the other version is read.
  await other(page).focus();
  await other(page).setInputFiles(OLD);
  await expect(page.getByRole('heading', { name: 'From 1.0.0 to 1.1.0' })).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: 'Compared: from 1.0.0 to 1.1.0.' })).toBeAttached();
  await button(page, 'Compare with another').click();
  await expect(page.locator('#view')).toBeFocused();
  // Two builds that both say they're 1.1.0: their names tell them apart, and it says so.
  await other(page).setInputFiles(file('notes-1.1.0-build-7.asar', asar({ 'package.json': '{"name":"notes","version":"1.1.0","main":"main.js"}', 'main.js': 'require("electron").app.quit();' })));
  await expect(page.getByText('Both say they’re version 1.1.0.', { exact: false })).toBeVisible();
});

test('without a connection, comparing, lines and ready-made questions work too', async ({ page, context }) => {
  await page.goto('/upload');
  await expect(page.getByText('go offline now, and it still works', { exact: false })).toBeVisible({ timeout: 30_000 });
  await context.setOffline(true);
  await appFile(page).setInputFiles([OLD, NEW]);
  await expect(page.getByRole('heading', { name: 'From 1.0.0 to 1.1.0' })).toBeVisible();
  await page.getByRole('button', { name: 'Show lines of main.js' }).click();
  await expect(page.locator('.edits ins')).toContainText(["ipcMain.handle('share'"]);
  await page.getByRole('tab', { name: 'Ask' }).click();
  await details(page).locator('.asks__item').first().click();
  await expect(details(page).getByText('Read straight from the map', { exact: false })).toBeVisible();
  // What the comparison beside it says is known as well.
  await details(page).getByLabel('Follow-up question').fill('What changed since 1.0.0?');
  await page.keyboard.press('Enter');
  await expect(details(page).locator('.turn').last()).toContainText('From 1.0.0 to 1.1.0.');
  await expect(details(page).locator('.turn').last()).toContainText('share.example');
});

test('of several apps in a folder it asks which one is meant, also for the other version', async ({ page }) => {
  const root = mkdtempSync(join(tmpdir(), 'several-'));
  const put = (path: string, body: Buffer | string) => { const at = join(root, 'Programs', path); mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, body); };
  put('Notes/icudtl.dat', 'x'); put('Notes/resources/app.asar', notes('1.0.0')); put('Notes/plugins/extra.node', NATIVE);
  put('Painter/icudtl.dat', 'x'); put('Painter/resources/app.asar', notes('3.0.0', 'painter'));
  try {
    await page.goto('/upload');
    await page.locator('input[webkitdirectory]').setInputFiles(join(root, 'Programs'));
    await expect(page.getByRole('heading', { name: '2 apps are in Programs' })).toBeVisible();
    await button(page, 'notes 1.0.0').click();
    await ready(page);
    await expect(title(page)).toHaveText('notes');
    // All of its folder came along with it.
    await tab(page, 'Files').click();
    await expect(page.getByRole('heading', { name: 'The rest of its folder' })).toBeVisible();
    await tab(page, 'What changed').click();
    await page.locator('.changes input[webkitdirectory]').setInputFiles(join(root, 'Programs'));
    await button(page, 'painter 3.0.0').click();
    await expect(page.getByRole('heading', { name: 'From 1.0.0 to 3.0.0' })).toBeVisible();
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a map keeps to itself what its own file is called', async ({ page }) => {
  await page.goto('/upload');
  await appFile(page).setInputFiles(NEW);
  await ready(page);
  await onMap(page, 'save').first().click();
  // Names in sentences open what they name, and have no address to share: this app is nobody else's business.
  const name = details(page).locator('.ref').first();
  await expect(name).not.toHaveAttribute('href');
  await expect(page).toHaveURL(/\/upload$/);
});
