// Extensions of a browser: from the folder they're kept in, or as the package that a store hands out. The one here is our
// own (fixtures/sample-apps/tiny-extension), so it's known what has to be said of it.
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { zip } from '../tests/apps';
import { appFile, button, details, fits, noErrors, onMap, ready } from './site';

const TINY = '../../fixtures/sample-apps/tiny-extension';
/** As a store hands it out: a ZIP with a signature in front. */
const crx = () => {
  const files = readdirSync(TINY, { recursive: true }).map((p) => String(p).replaceAll('\\', '/')).filter((p) => statSync(join(TINY, p)).isFile()).sort();
  const signature = Buffer.alloc(300, 7);
  const head = Buffer.alloc(12); head.write('Cr24'); head.writeUInt32LE(3, 4); head.writeUInt32LE(signature.length, 8);
  return Buffer.concat([head, signature, zip(files.map((p) => [p, readFileSync(join(TINY, p)), true]))]);
};
const heading = (page: Page) => page.getByRole('heading', { level: 1, name: 'Tiny Notes for Browsers' });

test('an extension’s package opens, says what it can see, and stays here', async ({ page }) => {
  const clean = noErrors(page);
  const sent: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET') sent.push(r.url()); });
  await page.goto('/upload');
  await appFile(page).setInputFiles({ name: 'notes.crx', mimeType: '', buffer: crx() });
  await ready(page);
  await expect(heading(page)).toBeVisible();
  await expect(page.getByText('1.0.0, Browser extension')).toBeVisible();
  const about = details(page);
  await expect(about.getByText('It runs on example.com and example.org: mark.js is put into each page.')).toBeVisible();
  await expect(about.getByRole('heading', { name: 'It notices what you type in websites' })).toBeVisible();
  // A message is followed from the page that sends it to what the code behind it does.
  await button(about, 'notes:share').click();
  await expect(about.getByText('share() reads cookies, and also asks notes.example.net/api/notes')).toBeVisible();
  await onMap(page, 'mark.js').click();
  await expect(about.getByText('Script for websites')).toBeVisible();
  await expect(about.getByText('https://*.example.com/*, https://example.org/articles/*')).toBeVisible();
  expect(sent).toEqual([]);
  clean();
});

test('the folder where a browser keeps them shows all of them, and one with an older version is compared with it', async ({ page }) => {
  const root = mkdtempSync(join(tmpdir(), 'rea-extensions-'));
  try {
    const at = (id: string, version: string) => join(root, 'Extensions', id.repeat(32), `${version}_0`);
    for (const version of ['1.0.0', '1.1.0']) {
      cpSync(TINY, at('a', version), { recursive: true });
      const manifest = join(at('a', version), 'manifest.json');
      writeFileSync(manifest, readFileSync(manifest, 'utf8').replace('"version": "1.0.0"', `"version": "${version}"`).replace('"alarms"', version === '1.1.0' ? '"alarms", "webRequest"' : '"alarms"'));
    }
    mkdirSync(at('b', '2.0'), { recursive: true });
    writeFileSync(join(at('b', '2.0'), 'manifest.json'), '{"manifest_version":3,"name":"Another one","version":"2.0"}');
    await page.goto('/upload');
    await page.locator('input[webkitdirectory]').setInputFiles(join(root, 'Extensions'));
    await expect(page.getByRole('heading', { name: '2 extensions are in this folder' })).toBeVisible();
    // What their manifests say is there at once, and what's in their code comes after that.
    const about = (name: string) => page.getByRole('listitem').filter({ has: button(page, name) });
    await expect(page.getByRole('heading', { name: 'One can read and change some websites' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'One can’t read any website' })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Their code was read as well: one notices what you type.' })).toBeVisible();
    await expect(about('Tiny Notes for Browsers')).toContainText('1.1.0On example.com, example.org and notes.example.net. Can notice what you type, read cookies, read your browsing history and watch what pages load.');
    await expect(about('Another one')).toContainText('Nothing else stands out.');
    await button(page, 'Another one').click();
    await ready(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Another one' })).toBeVisible();
    // The list is still there, for the next one, and so is what was found.
    await button(page, 'Back to the list').click();
    await expect(about('Tiny Notes for Browsers')).toContainText('Can notice what you type');
    await button(page, 'Tiny Notes for Browsers').click();
    await ready(page);
    await page.getByRole('tab', { name: 'What changed' }).click();
    await button(page, /1\.0\.0/).click();
    await expect(page.getByText('It asks the user for one more thing: webRequest.')).toBeVisible();
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('the front page leads to where a browser keeps them', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'See what all of your browser’s extensions can do' }).click();
  await expect(page.getByText('chrome://version')).toBeInViewport();
});

test('Firefox keeps them packed, and shows all of them just the same', async ({ page }) => {
  const root = mkdtempSync(join(tmpdir(), 'rea-xpi-'));
  try {
    const folder = join(root, 'extensions');
    mkdirSync(folder);
    const packed = (manifest: object, files: Record<string, string> = {}) => zip([['manifest.json', JSON.stringify(manifest)], ...Object.entries(files)].map(([name, text]): [string, Buffer] => [name!, Buffer.from(text!)]));
    writeFileSync(join(folder, 'one@example.net.xpi'), packed({ manifest_version: 2, name: 'Speaks up', version: '1.2', permissions: ['<all_urls>', 'tabs'], background: { scripts: ['back.js'] } }, { 'back.js': "browser.tabs.onUpdated.addListener((id, change, tab) => { if (change.url) fetch('https://example.net/seen?at=' + tab.url); });" }));
    writeFileSync(join(folder, 'two@example.net.xpi'), packed({ manifest_version: 2, name: 'Only a color', version: '3.0', theme: {} }));
    await page.goto('/upload');
    await page.locator('input[webkitdirectory]').setInputFiles(folder);
    await expect(page.getByRole('heading', { name: 'One can read and change every website you open' })).toBeVisible();
    // Firefox still runs the older kind.
    await expect(page.getByText('Chrome no longer runs it')).toHaveCount(0);
    await expect(page.getByRole('listitem').filter({ has: button(page, 'Speaks up') })).toContainText('Can contact a server when you open a page.');
    await page.setViewportSize({ width: 390, height: 844 });
    await fits(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await button(page, 'Speaks up').click();
    await ready(page);
    await expect(details(page).getByRole('heading', { name: 'Opening a page can make it ask a server' })).toBeVisible();
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('the example fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/explore/tiny-extension');
  await ready(page);
  await expect(page.getByText('Worth a look:')).toBeVisible();
  await fits(page);
});
