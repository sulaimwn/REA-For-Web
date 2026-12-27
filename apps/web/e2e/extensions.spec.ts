// Extensions of a browser: from the folder they're kept in, or as the package that a store hands out. The one here is our
// own (fixtures/sample-apps/tiny-extension), so it's known what has to be said of it.
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { tgz, zip } from '../tests/apps';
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

const EDITORS = '../../fixtures/sample-apps/tiny-editor-extension';
const inFolder = (root: string) => readdirSync(root, { recursive: true }).map((p) => String(p).replaceAll('\\', '/')).filter((p) => statSync(join(root, p)).isFile()).sort();

test('an editor’s extension opens from its package, and says what each command does', async ({ page }) => {
  const clean = noErrors(page);
  await page.goto('/upload');
  const packed = zip([['extension.vsixmanifest', Buffer.from('<PackageManifest/>')], ...inFolder(EDITORS).map((p): [string, Buffer] => [`extension/${p}`, readFileSync(join(EDITORS, p))]), ['extension/bin/helper.exe', Buffer.alloc(9000, 1)]]);
  await appFile(page).setInputFiles({ name: 'tiny-notes-1.0.0.vsix', mimeType: '', buffer: packed });
  await ready(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Tiny Notes for VS Code' })).toBeVisible();
  await expect(page.getByText('1.0.0, VS Code extension')).toBeVisible();
  const about = details(page);
  await expect(about.getByRole('heading', { name: 'It can start other programs' })).toBeVisible();
  await expect(about.getByRole('heading', { name: 'It brings a compiled program along' })).toBeVisible();
  await button(about, 'Show the history of this note').click();
  await expect(about.getByText('run() starts git, and also asks you to pick something')).toBeVisible();
  await onMap(page, 'git').click();
  await expect(about.getByText('Its code starts this program.')).toBeVisible();
  await page.getByRole('tab', { name: 'Ask' }).click();
  await button(page, 'What can it do with my computer?').click();
  await expect(page.getByText('An extension of this editor is a program with all of your rights.')).toBeVisible();
  clean();
});

test('the folder where an editor keeps them shows all of them by when they run', async ({ page }) => {
  const root = mkdtempSync(join(tmpdir(), 'rea-editor-'));
  try {
    const kept = join(root, '.vscode', 'extensions');
    cpSync(EDITORS, join(kept, 'rea-for-web.tiny-notes-1.0.0'), { recursive: true });
    const add = (name: string, manifest: object, code?: string) => { mkdirSync(join(kept, name), { recursive: true }); writeFileSync(join(kept, name, 'package.json'), JSON.stringify({ publisher: 'me', version: '1.0.0', engines: { vscode: '*' }, ...manifest })); if (code) writeFileSync(join(kept, name, 'main.js'), code); };
    add('me.night-1.0.0', { name: 'night', displayName: 'Night colors', contributes: { themes: [{ label: 'Night' }] } });
    add('me.always-1.0.0', { name: 'always', displayName: 'Always there', activationEvents: ['*'], main: 'main.js' }, "require('vscode').workspace.onDidChangeTextDocument(() => {});");
    writeFileSync(join(kept, 'extensions.json'), '[]');
    await page.goto('/upload');
    await page.locator('input[webkitdirectory]').setInputFiles(join(root, '.vscode'));
    const about = (name: string) => page.getByRole('listitem').filter({ has: button(page, name) });
    for (const name of ['3 extensions are in .vscode', 'One starts with the editor', 'One starts when it’s needed', 'One has no code that runs']) await expect(page.getByRole('heading', { name })).toBeVisible();
    await expect(about('Tiny Notes for VS Code')).toContainText('Can start other programs (git and rm), contact a server while you work, see what you type and sign in with your GitHub account.');
    await expect(about('Always there')).toContainText('Can see what you type.');
    await expect(about('Night colors')).toContainText('Brings one color theme.');
    await expect(page.getByText('it has all of your rights')).toBeVisible();
    await button(page, 'Night colors').click();
    await ready(page);
    await expect(details(page).getByText('It has no code to run. It brings one color theme (Night).')).toBeVisible();
  } finally { rmSync(root, { recursive: true, force: true }); }
});

const PACKAGE = '../../fixtures/sample-apps/tiny-package';
test('a package for npm opens from npm’s own archive, and says what installing it does', async ({ page }) => {
  const clean = noErrors(page);
  await page.goto('/upload');
  await appFile(page).setInputFiles({ name: 'tiny-notes-1.0.0.tgz', mimeType: '', buffer: tgz(inFolder(PACKAGE).map((p) => [`package/${p}`, readFileSync(join(PACKAGE, p))])) });
  await ready(page);
  await expect(page.getByRole('heading', { level: 1, name: '@rea-for-web/tiny-notes' })).toBeVisible();
  await expect(page.getByText('1.0.0, npm package')).toBeVisible();
  const about = details(page);
  await expect(about.getByRole('heading', { name: 'It runs a script when it’s installed' })).toBeVisible();
  await button(about, 'Installing it').click();
  await expect(about.getByText('download() makes a web request to downloads.example.net/tiny-notes/helper-…, and also starts git and writes a file')).toBeVisible();
  await expect(about.getByText('"postinstall": "npm run setup"')).toBeVisible();
  await onMap(page, 'share()').click();
  await expect(about.getByText('Code that loads the package can call this.')).toBeVisible();
  await page.getByRole('tab', { name: 'Ask' }).click();
  await button(page, 'What happens when I install it?').click();
  await expect(page.getByText('This was read from its code, and nothing was run.')).toBeVisible();
  clean();
});

test('a project’s packages stand side by side, those that run something when they’re installed first', async ({ page }) => {
  const root = mkdtempSync(join(tmpdir(), 'rea-packages-'));
  try {
    const kept = join(root, 'node_modules');
    cpSync(PACKAGE, join(kept, '@rea-for-web', 'tiny-notes'), { recursive: true });
    const add = (name: string, code: string) => { mkdirSync(join(kept, name), { recursive: true }); writeFileSync(join(kept, name, 'package.json'), JSON.stringify({ name, version: '2.0.0', main: 'main.js' })); writeFileSync(join(kept, name, 'main.js'), code); };
    add('calm', 'exports.a = 1;');
    add('quiet', 'exports.a = 2;');
    add('runner', "require('child_process').exec('make x');");
    await page.goto('/upload');
    await page.locator('input[webkitdirectory]').setInputFiles(kept);
    const about = (name: string) => page.getByRole('listitem').filter({ has: button(page, name) });
    for (const name of ['4 packages are in node_modules', 'One runs something when it’s installed', 'Three run only when something uses them']) await expect(page.getByRole('heading', { name })).toBeVisible();
    await expect(about('@rea-for-web/tiny-notes')).toContainText('When it’s installed it runs node scripts/setup.js, and that makes a web request to downloads.example.net/tiny-notes/helper-…, starts git and writes a file.');
    await expect(about('runner')).toContainText('Can start other programs (make).');
    await expect(page.getByText('Nothing stands out in the other 2.')).toBeVisible();
    await expect(button(page, 'calm')).toHaveCount(0);
    await button(page, 'Show all').click();
    await button(page, 'calm').click();
    await ready(page);
    await expect(details(page).getByText('It has npm run nothing itself when it’s installed.')).toBeVisible();
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a project’s own folder leads on to its packages', async ({ page }) => {
  const root = mkdtempSync(join(tmpdir(), 'rea-project-'));
  try {
    const add = (at: string, manifest: object, code: string) => { mkdirSync(join(root, at), { recursive: true }); writeFileSync(join(root, at, 'package.json'), JSON.stringify({ version: '1.0.0', main: 'main.js', ...manifest })); writeFileSync(join(root, at, 'main.js'), code); };
    add('.', { name: 'my-project', private: true, dependencies: { a: '1', b: '1' } }, "require('a'); require('fs').readFileSync('x');");
    add('node_modules/a', { name: 'a', scripts: { postinstall: 'node main.js' } }, "require('child_process').exec('make x');");
    add('node_modules/b', { name: 'b' }, 'exports.a = 1;');
    await page.goto('/upload');
    await page.locator('input[webkitdirectory]').setInputFiles(root);
    await ready(page);
    await expect(page.getByRole('heading', { level: 1, name: 'my-project' })).toBeVisible();
    await button(page, 'See what its packages run when they’re installed').click();
    await expect(page.getByRole('heading', { name: '2 packages are in node_modules' })).toBeVisible();
    await expect(page.getByRole('listitem').filter({ has: button(page, 'a') })).toContainText('When it’s installed it runs node main.js, and that starts make.');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('well-known ones are among the examples, each with the license its code is under', async ({ page }) => {
  const clean = noErrors(page);
  await page.goto('/');
  for (const [title, kind, owner] of [['Dark Reader', 'browser extension', 'Dark Reader Ltd.'], ['Live Server', 'VS Code extension', 'Ritwick Dey']] as const) {
    await page.locator('#examples').getByRole('link', { name: new RegExp(`${title} ${kind}`, 'u') }).click();
    await ready(page);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    const credits = page.locator('.credits');
    await expect(credits).toContainText(`The code shown is ${title}’s own, © ${owner}, under the MIT license.`);
    const license = await page.request.get((await credits.getByRole('link', { name: 'MIT license' }).getAttribute('href'))!);
    expect(await license.text()).toContain(owner);
    await page.goBack();
  }
  clean();
});

test('the example fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/explore/tiny-extension');
  await ready(page);
  await expect(page.getByText('Worth a look:')).toBeVisible();
  await fits(page);
});
