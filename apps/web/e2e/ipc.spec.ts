import { test, expect, type Page } from '@playwright/test';

async function verifyEvidence(page: Page) {
  await expect(page.locator('.topbar')).toContainText('7.2.0', { timeout: 90_000 });
  await page.getByRole('tab', { name: 'Ask' }).click();
  const ask = page.locator('.ask');
  const input = page.getByLabel('Question');
  await input.fill('Which IPC channel does window.notesApi.save invoke, and which file handles it? Cite the channel and handler from this map.');
  await input.press('Enter');
  await expect(ask).toContainText('Local IPC evidence');
  await expect(ask).toContainText('src/preload.js:4');
  await expect(ask).toContainText('src/main/main.js:17');
  await expect(ask.locator('.answer__node')).toHaveCount(3);
  await expect(ask.locator('.answer__missing')).toHaveCount(0);
  for (const [label, heading] of [['notes:save', 'notes:save'], ['main handle(notes:save)', 'handle(notes:save)']] as const) {
    await ask.getByRole('button', { name: label, exact: label === 'notes:save' }).click();
    await expect(page.locator('.inspector__title')).toHaveText(heading);
    await page.getByRole('tab', { name: 'Ask' }).click();
  }
  await input.fill('Search for notes:save. Which source file contains its IPC handler? Cite the matching handler and channel using their actual node IDs.');
  await input.press('Enter');
  await expect(ask.locator('.answer__node')).toHaveCount(2);
  await expect(ask).toContainText('src/main/main.js:17');
}

test('Tiny Electron answers cite distinct channel and handler evidence', async ({ page }) => {
  await page.goto('/explore/tiny-electron');
  await verifyEvidence(page);
});

test('picker retains a selection made before hydration', async ({ page, baseURL }) => {
  test.skip(!baseURL?.startsWith('http://127.0.0.1:'), 'Local upload form only');
  let resume!: () => void;
  const gate = new Promise<void>(resolve => { resume = resolve; });
  await page.route('**/*.js*', async route => { await gate; await route.continue(); });
  await page.goto('/upload', { waitUntil: 'commit' });
  const input = page.getByLabel('Choose an application file');
  try {
    await input.setInputFiles({ name: 'early.asar', mimeType: '', buffer: Buffer.from('test') });
    await expect(page.getByRole('button', { name: 'Analyze app' })).toBeDisabled();
  } finally { resume(); }
  await expect(page.getByText('early.asar')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Analyze app' })).toBeEnabled();
});
