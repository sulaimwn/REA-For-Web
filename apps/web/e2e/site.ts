// What the browser tests share.
import { readFileSync } from 'node:fs';
import { expect, type Locator, type Page } from '@playwright/test';
import type { StudioProject } from '@rea-studio/schema';
import type { DemoEntry } from '../lib/demos';

export const demos: DemoEntry[] = JSON.parse(readFileSync('public/projects/index.json', 'utf8'));
export const TINY = '/explore/tiny-electron';
export const TINY_FILE = 'public/projects/tiny-electron.json';
export const tiny: StudioProject = JSON.parse(readFileSync(TINY_FILE, 'utf8'));
export const idOf = (label: string, kind: string) => tiny.nodes.find((n) => n.label === label && n.kind === kind)!.id;

/** The map is drawn before its evidence arrives; wait for both. */
export async function ready(page: Page) {
  await expect(page.locator('.explorer:not([aria-busy])')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('region', { name: /^Map of / })).toBeVisible();
}
/** The file inputs lie over the green box, which names them with whatever it says at the time. */
export const appFile = (page: Page) => page.locator('#app-file');
export const mapFile = (page: Page) => page.locator('#map-file');
export const button = (page: Page | Locator, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
export const details = (page: Page) => page.getByRole('complementary', { name: 'Details' });
/** A row or card on the map. */
export const onMap = (page: Page, text: string) => page.getByRole('region', { name: /^Map of / }).getByRole('button')
  .filter({ has: page.locator('.pin__name, .label__title').filter({ hasText: new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}$`, 'u') }) });

/** Nothing may push the page wider than the screen. */
export const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

/** Picks a program for a processor nobody knows. The browser can't read it, says so, and offers to send it. */
export async function pickForUpload(page: Page, file: { name: string; mimeType: string; buffer: Buffer }) {
  await appFile(page).setInputFiles(file);
  await expect(page.getByRole('heading', { name: 'Your browser can’t read this one' })).toBeVisible();
}

/** Fails a test on any script error the page didn't handle. */
export function noErrors(page: Page): () => void {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/u.test(m.text())) errors.push(m.text()); });
  return () => expect(errors).toEqual([]);
}
