// Installers, packages and disk images, made by the real tools of three systems (see fixtures/archives). The browser takes
// the app out of them by itself.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { appFile, button, noErrors, ready } from './site';

const made = (name: string) => ({ name, mimeType: '', buffer: readFileSync(`../../fixtures/archives/${name}`) });
/** It's called what its installer calls it, where that has a name for it. */
const itsHeading = (page: Page) => page.getByRole('heading', { level: 1, name: /^(?:Tiny Notes(?: 1\.0\.0)?|tiny-electron)$/ });
/** Everything a page sends, rather than asks for. */
const sent = (page: Page) => { const all: string[] = []; page.on('request', (r) => { if (r.method() !== 'GET') all.push(`${r.method()} ${r.url()}`); }); return all; };

const APPS = [
  ['electron-builder.nsis.exe', 'the installer of an Electron app, with a 7z archive in it'], ['squirrel.exe', 'an installer made with Squirrel'], ['wix-lzx.msi', 'a Windows Installer package'],
  ['hfs-zlib.dmg', 'a Mac disk image'], ['apfs-lzfse.dmg', 'a newer Mac disk image'], ['zstd.deb', 'a Debian package'], ['gzip.AppImage', 'an AppImage'], ['plain.zip', 'a ZIP archive'],
] as const;

for (const [file, what] of APPS) test(`the app is taken out of ${what}`, async ({ page }) => {
  const clean = noErrors(page);
  const out = sent(page);
  await page.goto('/upload');
  await appFile(page).setInputFiles(made(file));
  await ready(page);
  await expect(itsHeading(page)).toBeVisible();
  await expect(page.getByText(`Your browser took the app out of ${file} and read it, without uploading it`, { exact: false })).toBeVisible();
  // What came with it is on the map's list of files, by its place next to the app's own code.
  await page.getByRole('tab', { name: 'Files' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Files' }).getByText('LICENSES.chromium.html').first()).toBeVisible();
  expect(out).toEqual([]);
  clean();
});

test('a program without Electron is found by the shortcut that its installer makes', async ({ page }) => {
  await page.goto('/upload');
  await appFile(page).setInputFiles(made('lzma-each.nsis.exe'));
  await ready(page);
  await expect(itsHeading(page)).toBeVisible();
});

test('two installers at once are two versions of an app', async ({ page }) => {
  await page.goto('/upload');
  await appFile(page).setInputFiles([made('squirrel.exe'), { ...made('zlib-each.nsis.exe'), name: 'other.exe' }]);
  // Both hold the very same app, so there's one map.
  await ready(page);
  await expect(itsHeading(page)).toBeVisible();
});

test('one that’s locked or has no app says so, and what helps', async ({ page }) => {
  await page.goto('/upload');
  await appFile(page).setInputFiles(made('locked-list.7z'));
  await expect(page.getByRole('heading', { name: 'This can’t be unpacked here' })).toBeVisible();
  await expect(page.getByText('This archive is locked with a password. Unpack it yourself, then drop the folder here.')).toBeVisible();
  await appFile(page).setInputFiles(made('component.pkg'));
  await ready(page);
  await page.goBack();
  await appFile(page).setInputFiles({ name: 'photos.zip', mimeType: '', buffer: Buffer.from('504b0506000000000000000000000000000000000000', 'hex') });
  await expect(page.getByRole('heading', { name: 'There’s no app in this archive' })).toBeVisible();
  await expect(button(page, 'Pick another file')).toBeVisible();
});
