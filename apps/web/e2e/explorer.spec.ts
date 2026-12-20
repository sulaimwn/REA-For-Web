import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { StudioProject } from '@rea-studio/schema';
import type { DemoEntry } from '../lib/project';

const demos: DemoEntry[] = JSON.parse(readFileSync('public/projects/index.json', 'utf8'));
const tiny = '/explore/tiny-electron';
const file = 'public/projects/tiny-electron.json';
const project: StudioProject = JSON.parse(readFileSync(file, 'utf8'));
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

for (const demo of demos) {
  test('opens ' + demo.slug, async ({ page }) => {
    await page.goto('/explore/' + demo.slug);
    await expect(page.locator('.react-flow__node').first()).toBeVisible();
    if (demo.coverage !== 'complete') await expect(page.getByRole('note')).toContainText('fully analyze');
  });
}

test('keyboard commands, result selection, browser history and deep links', async ({ page }) => {
  await page.goto(tiny);
  await expect(page.locator('.react-flow__node').first()).toBeVisible();
  await page.keyboard.press('Control+k');
  const input = page.getByRole('combobox', { name: 'Find a command or node' });
  await input.fill('notes:save');
  await input.press('ArrowDown');
  await input.press('Enter');
  await expect(page.locator('.inspector__title')).toContainText('notes:save');
  const saved = page.url();
  await button(page, 'Architecture overview').click();
  await expect(page).not.toHaveURL(/focus=/);
  await button(page, 'Go back').click();
  await expect(page).toHaveURL(saved);
  await page.goBack();
  await expect(page.locator('.inspector__title')).toHaveCount(0);
  await button(page, 'Go forward').click();
  await expect(page).toHaveURL(saved);
  await page.reload();
  await expect(page.locator('.inspector__title')).toContainText('notes:save');
  await page.goBack();
  await expect(page.locator('.inspector__title')).toHaveCount(0);
  await page.goForward();
  await expect(page.locator('.inspector__title')).toContainText('notes:save');
  await page.keyboard.press('Meta+k');
  await input.fill('Open Ask');
  await input.press('Enter');
  await expect(page.getByLabel('Question')).toBeVisible();
});

test('filter combination, empty view and reset keep sidebar search available', async ({ page }) => {
  await page.goto(tiny);
  await button(page, 'Filters').click();
  await page.getByLabel('Node kind').selectOption('ipc-channel');
  await page.getByRole('combobox', { name: 'Evidence' }).selectOption('observed');
  await page.getByLabel('Confidence').selectOption('exact');
  await expect(page.locator('.react-flow__node')).toHaveCount(3);
  await page.getByRole('combobox', { name: 'Evidence' }).selectOption('inferred');
  await expect(page.getByText(/No nodes match/)).toBeVisible();
  await page.getByRole('searchbox').fill('notesApi');
  await page.locator('.node-list__item').first().click();
  await expect(page.getByText(/Filters hide the focused node/)).toBeVisible();
  await button(page, 'Clear filters').click();
  await expect(page.locator('.react-flow__node').first()).toBeVisible();
});

test('resize by pointer and keyboard, persist widths, reset', async ({ page }) => {
  await page.goto(tiny);
  const left = page.getByRole('separator', { name: 'Sidebar width' });
  const right = page.getByRole('separator', { name: 'Details width' });
  const box = (await left.boundingBox())!;
  await page.mouse.move(box.x + 5, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 45, box.y + 20);
  await page.mouse.up();
  await right.press('ArrowRight');
  await page.reload();
  await expect(left).toHaveAttribute('aria-valuenow', '330');
  await expect(right).toHaveAttribute('aria-valuenow', '354');
  await left.dblclick();
  await expect(left).toHaveAttribute('aria-valuenow', '290');
});

test('mobile local preview keeps navigation in memory', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/open');
  await page.locator('input[type=file]').setInputFiles(file);
  await expect(page.getByRole('separator', { name: 'Sidebar width' })).toBeHidden();
  await page.getByRole('searchbox').fill('notesApi');
  await page.locator('.node-list__item').first().click();
  await expect(page.locator('.inspector__title')).toContainText('notesApi');
  await expect(page).toHaveURL(/\/open$/);
  await button(page, 'Go back').click();
  await expect(page.locator('.inspector__title')).toHaveCount(0);
  await button(page, 'Filters').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('a cited answer opens evidence and restores the cited graph after reload', async ({ page }) => {
  const ids = project.nodes.filter(n => n.label === 'notes:save').map(n => n.id);
  await page.route('**/api/ask/free', route => route.fulfill({ json: {
    response: ids.map((id, i) => '[Citation ' + i + '](node:' + id + ')').join(' '), tool_calls: [],
  }}));
  await page.goto(tiny);
  await page.getByRole('tab', { name: 'Ask' }).click();
  await page.getByLabel('Question').fill('Show the save channel');
  await button(page, 'Ask').click();
  await button(page, 'Citation 0').click();
  await expect(page.locator('.inspector__title')).toContainText('notes:save');
  await page.reload();
  await expect(page.getByText('Nodes in the answer')).toBeVisible();
  await expect(page.locator('.react-flow__node')).toHaveCount(ids.length);
});

test('invalid files stay local and a lost status check can resume without re-upload', async ({ page }) => {
  let uploads = 0, checks = 0;
  await page.route('**/api/uploads', route => {
    uploads++;
    return route.fulfill({ json: { jobId: 'sample', jobToken: 'private', uploadUrl: '/bytes', headers: {} } });
  });
  await page.route('**/bytes', route => route.fulfill({ status: 204 }));
  await page.route('**/api/uploads/sample/complete', route => route.fulfill({ json: {} }));
  await page.route('**/api/jobs/sample', route => ++checks === 1 ? route.abort() :
    route.fulfill({ json: { status: 'failed', errorCode: 'timeout', error: 'Time limit reached.' } }));
  await page.goto('/upload');
  const input = page.getByLabel('Choose an application file');
  await input.setInputFiles({ name: 'empty.apk', mimeType: '', buffer: Buffer.alloc(0) });
  await expect(page.getByText(/file is empty/)).toBeVisible();
  await expect(button(page, 'Analyze app')).toBeDisabled();
  await input.setInputFiles({ name: 'sample.apk', mimeType: '', buffer: Buffer.from('test') });
  await button(page, 'Analyze app').click();
  await button(page, 'Retry status check').click();
  await expect(page.getByRole('heading', { name: 'Analysis timed out' })).toBeVisible();
  expect(uploads).toBe(1);
});
