import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { button, demos, details, fits, mapFile, noErrors, onMap, ready, TINY, tiny, TINY_FILE } from './site';

for (const demo of demos) {
  test(`${demo.slug} opens, with its summary, its map and nothing broken`, async ({ page }) => {
    const clean = noErrors(page);
    await page.goto(`/explore/${demo.slug}`);
    await expect(page.getByRole('heading', { level: 1, name: demo.title })).toBeVisible();
    await ready(page);
    await expect(details(page).getByRole('heading', { name: `${demo.title}, in short` })).toBeVisible();
    for (const tab of ['Everything', 'Files', /^Blind spots/]) {
      await page.getByRole('tab', { name: tab }).click();
      await expect(page.getByRole('tabpanel', { name: tab })).toBeVisible();
    }
    clean();
  });
}

test('Ctrl K finds a part, and the address, Back, Forward and a reload all keep it', async ({ page }) => {
  await page.goto(TINY);
  await ready(page);
  await page.keyboard.press('Control+k');
  const input = page.getByRole('combobox', { name: 'Find a part or action' });
  await input.fill('notes:save');
  await input.press('Enter');
  const heading = details(page).getByRole('heading', { level: 2 });
  await expect(heading).toHaveText('notes:save');
  await expect(page).toHaveURL(/[?&]part=/);
  const link = page.url();
  await button(page, 'Show what’s around it').click();
  await expect(page.getByRole('region', { name: 'What’s around notes:save' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(link);
  await page.goBack();
  await expect(heading).toHaveText(/in short$/);
  await page.goForward();
  await expect(heading).toHaveText('notes:save');
  await page.reload();
  await expect(heading).toHaveText('notes:save');
  await page.keyboard.press('Meta+k');
  await input.fill('Ask a question');
  await input.press('Enter');
  await expect(page.getByLabel('Question', { exact: true })).toBeVisible();
});

test('following a message numbers its steps and says how sure each one is', async ({ page }) => {
  await page.goto(TINY);
  await ready(page);
  await button(page, 'notesApi.save()').click();
  await expect(page.getByText('Following notesApi.save()')).toBeVisible();
  const steps = details(page).locator('.steps li');
  await expect(steps.nth(3)).toBeVisible();
  await expect(steps.nth(0)).toContainText('renderer.js calls notesApi.save()');
  await expect(steps.nth(1)).toContainText('src/preload.js:4');
  await expect(steps.nth(2)).toContainText('src/main/main.js:17');
  // Each step has the app's own line of code, and the function around it is one press away.
  await expect(steps.nth(3).locator('.source')).toContainText('fs.writeFileSync(file(), JSON.stringify(notes));');
  await expect(steps.nth(3).locator('.source')).not.toContainText('function saveNote');
  await button(steps.nth(3), /^Show more code/).click();
  await expect(steps.nth(3).locator('.source')).toContainText('function saveNote(note) {');
  await expect(page.locator('.hop')).toHaveCount(await steps.count());
  await button(page, 'Stop').click();
  await expect(page.locator('.hop')).toHaveCount(0);
});

test('an app that ships its source maps shows its code as it was written, and as it runs', async ({ page }) => {
  await page.goto('/explore/github-desktop');
  await ready(page);
  await button(details(page), 'open-external').click();
  const answers = details(page).locator('.steps li').filter({ hasText: 'main.js answers open-external' });
  await expect(answers).toContainText('app/src/main-process/main.ts:581');
  await expect(answers.locator('.source')).toContainText('ipcMain.handle(\'open-external\', async (_, path: string) => {');
  await button(answers, /^Show it as it runs/).click();
  await expect(answers).toContainText('main.js:2');
  await expect(answers.locator('.source')).toHaveText(/^ae\("open-external", async \(e, t\) => \{\n {2}const n = t\.toLowerCase\(\);\n/u);
  await expect(answers).toContainText('laid out for reading');
  await button(answers, /^Show it as written/).click();
  await expect(answers).toContainText('main.ts:581');
  // Of 29 lines between two cards only the picked one is drawn next to the one that stands for them all.
  await expect(page.locator('.hop:not(.hop--beside)')).not.toHaveCount(0);
});

test('an example says what its last update changed, and leads to the new parts', async ({ page }) => {
  const clean = noErrors(page);
  await page.goto('/explore/github-desktop');
  await ready(page);
  await button(page, 'What changed since 3.5.5?').click();
  await expect(page).toHaveURL(/view=changes/);
  const changes = page.getByRole('region', { name: 'What changed' });
  await expect(changes.getByRole('heading', { name: 'From 3.5.5 to 3.6.3' })).toBeVisible();
  await expect(changes.getByText('38 are new, 152 were changed and 3 are gone', { exact: false })).toBeVisible();
  await expect(changes.getByText('It grew from 462 MB to 719 MB.', { exact: false })).toBeVisible();
  // The table leads to each list, and the list to the map's parts.
  await changes.getByRole('row', { name: /^Messages between page and app/ }).getByRole('button').click();
  await expect(changes.getByRole('heading', { name: /^Messages between page and app/ })).toBeFocused();
  await changes.getByRole('listitem').filter({ hasText: 'New: get-exec-path' }).getByRole('button').click();
  await expect(details(page).getByRole('heading', { name: 'get-exec-path' })).toBeVisible();
  await expect(button(page, 'Compare with another')).toHaveCount(0);
  const store = changes.getByRole('listitem').filter({ hasText: 'app/src/lib/stores/app-store.ts' });
  await store.getByRole('button', { name: /^Show lines/ }).click();
  await expect(store.getByText('1,866 lines added, 97 removed')).toBeVisible();
  await expect(store.locator('ins').first()).toHaveText(/writeFile/);
  await store.getByRole('button', { name: /^Hide lines/ }).click();
  await expect(store.locator('ins')).toHaveCount(0);
  await page.reload();
  await expect(changes.getByRole('heading', { name: 'From 3.5.5 to 3.6.3' })).toBeVisible();
  // One that came alone has nothing to compare with, whatever its address says.
  await page.goto(`${TINY}?view=changes`);
  await ready(page);
  await expect(page.getByRole('tab', { name: 'What changed' })).toHaveCount(0);
  clean();
});

test('the list of everything can be searched and narrowed, and opens parts', async ({ page }) => {
  await page.goto(TINY);
  await ready(page);
  await page.getByRole('tab', { name: 'Everything' }).click();
  const rows = page.getByRole('tabpanel', { name: 'Everything' }).locator('tbody tr');
  // The list comes with its tab, a moment after the click.
  await expect(rows.first()).toBeVisible();
  const all = await rows.count();
  await page.getByRole('searchbox').fill('notes');
  await expect.poll(() => rows.count()).toBeLessThan(all);
  await rows.first().getByRole('button').click();
  await expect(details(page).locator('.part__name')).toBeVisible();
  await page.getByRole('searchbox').fill('nothing is called this');
  await expect(page.getByText(/^Nothing matches/)).toBeVisible();
});

test('the keyboard goes where the reading is, and Escape brings it back', async ({ page }) => {
  await page.goto(TINY);
  await ready(page);
  const row = onMap(page, 'notes:save').first();
  await row.focus();
  await page.keyboard.press('Enter');
  const heading = details(page).getByRole('heading', { level: 2 });
  await expect(heading).toBeFocused();
  await expect(heading).toHaveText('notes:save');
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
  // A link in the panel replaces what's there, so the focus moves to what came instead.
  await button(page, 'Close').click();
  await details(page).getByRole('link', { name: 'main.js' }).first().focus();
  await page.keyboard.press('Enter');
  await expect(heading).toHaveText('main.js');
  await expect(heading).toBeFocused();
  // Asking from the finder lands in the question box.
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('Ask a question');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Question', { exact: true })).toBeFocused();
});

test('each function of a bridge is its own step back, and has its own link', async ({ page }) => {
  await page.goto(TINY);
  await ready(page);
  const name = details(page).locator('.part__name');
  await onMap(page, 'notes:list').first().click();
  await onMap(page, 'list()').click();
  await expect(name).toHaveText('window.notesApi.list()');
  await onMap(page, 'save()').click();
  await expect(name).toHaveText('window.notesApi.save()');
  const link = page.url();
  await page.goBack();
  await expect(name).toHaveText('window.notesApi.list()');
  await page.goBack();
  await expect(name).toHaveText('notes:list');
  await page.goto(link);
  await ready(page);
  await expect(name).toHaveText('window.notesApi.save()');
});

test('a row that stands for several parts lists them all', async ({ page }) => {
  await page.goto('/explore/binary-eye');
  await ready(page);
  await onMap(page, 'start a part by its name').click();
  await expect(details(page).getByText('Three parts on one row')).toBeVisible();
  await expect(details(page).locator('.links__item')).toHaveCount(3);
});

test('screen readers get names as they’re written, and lists', async ({ page }) => {
  await page.goto(TINY);
  await ready(page);
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = await cdp.send('Accessibility.getFullAXTree') as { nodes: { role?: { value: string }; name?: { value: string } }[] };
  const named = (role: string) => nodes.filter((n) => n.role?.value === role).map((n) => n.name?.value ?? '');
  // Chrome reads a place where a line may break as a space, unless it's told not to.
  expect(named('button').some((n) => n.startsWith('window.notesApi set up by preload.js:3'))).toBe(true);
  expect(named('list')).toEqual(expect.arrayContaining(['Page', 'window.notesApi', 'Three messages']));
  expect(named('button').some((n) => n.startsWith('renderer.js') && n.includes('probably leads to save() and list(), by this site’s guess'))).toBe(true);
});

test('tabs work with the arrow keys', async ({ page }) => {
  await page.goto(TINY);
  await ready(page);
  await page.getByRole('tab', { name: 'Map' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Everything' })).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Everything' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: /^Blind spots/ })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.getByRole('tab', { name: 'Map' })).toBeFocused();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a followed message is shown by itself, in order, and the panel gives the map back', async ({ page }) => {
    await page.goto(TINY);
    await ready(page);
    await fits(page);
    await button(page, 'Read more about it').tap();
    const panel = details(page);
    await expect(panel).toBeInViewport();
    await panel.getByRole('button', { name: 'notesApi.save()', exact: true }).tap();
    await expect(panel).not.toBeInViewport();
    await expect(page.getByText('Following notesApi.save()')).toBeInViewport();
    await expect(onMap(page, 'save()').first()).toBeVisible();
    await expect(onMap(page, 'quit()').first()).toBeHidden();
    await button(page, 'Stop').tap();
    await expect(onMap(page, 'quit()').first()).toBeVisible();
    await fits(page);
  });

  test('picking a part moves the keyboard into its panel, and closing it brings it back', async ({ page }) => {
    await page.goto(TINY);
    await ready(page);
    const row = onMap(page, 'notes:save').first();
    await row.focus();
    await page.keyboard.press('Enter');
    await expect(details(page).getByRole('heading', { level: 2, name: 'notes:save' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(row).toBeFocused();
  });

  test('Back closes the panel instead of leaving, and what’s under it can’t be reached', async ({ page }) => {
    await page.goto(TINY);
    await ready(page);
    const panel = details(page);
    const row = onMap(page, 'notes:save').first();
    await row.tap();
    await expect(panel).toBeInViewport();
    await expect(page.locator('main')).toHaveAttribute('inert', '');
    await page.goBack();
    await expect(panel).not.toBeInViewport();
    await expect(page.locator('main')).not.toHaveAttribute('inert', '');
    await expect(page).toHaveURL(new RegExp(`${TINY}$`));
    await row.tap();
    await button(page, 'Close').tap();
    // The part is still picked. Pressing it again opens its details, not the app's.
    await row.tap();
    await expect(panel.locator('.part__name')).toHaveText('notes:save');
  });

  for (const path of ['/', '/upload', '/open', '/explore/jq', '/nowhere']) {
    test(`${path} fits the screen`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole('heading').first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await fits(page);
    });
  }
});

test('a map from this computer stays off the address bar, and Back still works', async ({ page }) => {
  const sent: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET') sent.push(r.url()); });
  await page.goto('/open');
  await mapFile(page).setInputFiles(TINY_FILE);
  await ready(page);
  await onMap(page, 'window.notesApi').click();
  await expect(details(page).locator('.part__name')).toHaveText('window.notesApi');
  await expect(page).toHaveURL(/\/open$/);
  await page.goBack();
  await expect(details(page).locator('.part__name')).toHaveCount(0);
  await expect(page).toHaveURL(/\/open$/);
  expect(sent).toEqual([]);
});

test('the file REA’s own command writes opens as a map, without leaving the browser', async ({ page }) => {
  const sent: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET') sent.push(r.url()); });
  await page.goto('/open');
  const result = readFileSync('../../fixtures/samples/tiny-electron.asar.rea-7.2.0.json', 'utf8');
  await mapFile(page).setInputFiles({ name: 'my-app.rea.json', mimeType: 'application/json', buffer: Buffer.from(`{"evidence_format":2,"records":[${result}]}`) });
  await ready(page);
  await expect(page.getByRole('heading', { level: 1, name: 'tiny-electron' })).toBeVisible();
  await expect(button(page, 'notesApi.save()')).toBeVisible();
  await button(page, 'notesApi.save()').click();
  await expect(page.locator('.source')).toHaveCount(0);

  // With the app beside it, the map can show its code.
  await button(page, 'Open another').click();
  const map = { name: 'my-app.rea.json', mimeType: 'application/json', buffer: Buffer.from(result) };
  const app = { name: 'app.asar', mimeType: 'application/octet-stream', buffer: readFileSync('../../fixtures/sample-apps/tiny-electron.asar') };
  await mapFile(page).setInputFiles([app, map]);
  await ready(page);
  await button(page, 'notesApi.save()').click();
  await expect(details(page).locator('.source').last()).toContainText('fs.writeFileSync(file(), JSON.stringify(notes));');
  // But only beside its own map.
  await button(page, 'Open another').click();
  const other = Buffer.from(app.buffer);
  other[other.length - 2]! ^= 1;
  await mapFile(page).setInputFiles([{ ...app, buffer: other }, map]);
  await expect(page.getByRole('alert').filter({ hasText: 'This map wasn’t made from this app.' })).toBeVisible();
  expect(sent).toEqual([]);
});

test('notes, the report and the list of apps are kept, and the app’s text stays text', async ({ page }) => {
  await page.goto(TINY);
  await ready(page);
  await onMap(page, 'window.notesApi').click();
  await button(page, 'Add a note').click();
  const note = 'Check this </pre><strong>here</strong>';
  await page.getByLabel('Your note').fill(note);
  await button(page, 'Save note').click();
  await page.reload();
  await ready(page);
  await page.getByRole('tab', { name: /^Notes/ }).click();
  const notes = details(page);
  await expect(notes.getByText(note, { exact: true })).toBeVisible();
  // Indented text is code in Markdown, so nothing in it is formatted.
  for (const [name, holds] of [['Markdown', `\n    ${note}`], ['Web page', '&lt;/pre&gt;&lt;strong&gt;here']] as const) {
    const pending = page.waitForEvent('download');
    await button(page, name).click();
    const text = readFileSync(await (await pending).path(), 'utf8');
    expect(text).toContain('window.notesApi');
    expect(text).toContain(holds);
  }
  await button(page, 'Add this app to the list').click();
  await page.goto('/explore/tiny-android');
  await ready(page);
  await page.getByRole('tab', { name: /^Notes/ }).click();
  await expect(notes.getByText(note)).toHaveCount(0);
  await notes.getByRole('link', { name: 'Tiny Notes for Electron' }).click();
  await ready(page);
  await page.getByRole('tab', { name: /^Notes/ }).click();
  await notes.getByRole('button', { name: 'Remove' }).click();
  await button(page, 'Clear the list').click();
  await expect(notes.getByText('None listed')).toBeVisible();
});

test('notes on an uploaded app leave nothing behind in the browser', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('rea-job:sample', 'test-token'));
  await page.route('**/api/jobs/sample', (route) => route.fulfill({ json: { status: 'succeeded' } }));
  await page.route('**/api/jobs/sample/project', (route) => route.fulfill({ json: tiny }));
  await page.goto('/jobs/sample');
  await ready(page);
  await onMap(page, 'window.notesApi').click();
  await button(page, 'Add a note').click();
  await page.getByLabel('Your note').fill('mine');
  await button(page, 'Save note').click();
  await page.reload();
  await ready(page);
  await page.getByRole('tab', { name: /^Notes/ }).click();
  await expect(details(page).getByText('mine', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('rea:workspace')))).toEqual([]);
});

test('the front page’s map follows what you pick, and its examples lead to maps', async ({ page }) => {
  const clean = noErrors(page);
  await page.goto('/');
  await button(page, 'reads the list again').click();
  await expect(button(page, 'reads the list again')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.hero-map__steps')).toContainText('notes:list');
  await expect(page.locator('.hero-map__steps .source').last()).toContainText('fs.readFileSync');
  await page.getByRole('link', { name: /^GitHub Desktop/ }).click();
  await expect(page).toHaveURL(/\/explore\/github-desktop$/);
  await ready(page);
  clean();
});

test('the theme is remembered', async ({ page }) => {
  await page.goto('/');
  const html = page.locator('html');
  const before = await html.getAttribute('data-theme');
  await page.getByRole('button', { name: /^Switch to / }).click();
  await expect(html).not.toHaveAttribute('data-theme', before ?? '');
  const after = await html.getAttribute('data-theme');
  await page.goto('/upload');
  await expect(html).toHaveAttribute('data-theme', after!);
});

test('going from page to page never makes React draw one again', async ({ browser, baseURL }) => {
  // Shared scripts are in the cache by the second page while its own are not, which is when it used to happen
  // (lib/theme.ts). A redrawn page loses the theme, so that gives it away even when the error isn't seen.
  for (let round = 0; round < 3; round++) for (const [from, to] of [['/open', '/'], ['/', '/upload'], ['/upload', '/open']] as const) {
    const context = await browser.newContext({ colorScheme: 'dark', baseURL: baseURL! });
    const page = await context.newPage();
    await page.goto(from);
    await page.waitForTimeout(300);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(to);
    await page.waitForTimeout(300);
    expect(errors, `${from} → ${to}`).toEqual([]);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await context.close();
  }
});
