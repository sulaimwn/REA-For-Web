import { expect, test } from '@playwright/test';
import { button, details, idOf, mapFile, onMap, ready, TINY, TINY_FILE } from './site';

const ask = async (page: import('@playwright/test').Page, question: string) => {
  const input = page.getByLabel(/^(?:Follow-up question|Question)$/);
  await input.fill(question);
  await input.press('Enter');
};

test.beforeEach(async ({ page }) => {
  await page.goto(TINY);
  await ready(page);
  await page.getByRole('tab', { name: 'Ask' }).click();
});

test('common questions are answered from the map, at once and without a model', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/ask/free', (route) => { calls++; return route.abort(); });
  await button(page, 'How is this app put together?').click();
  const panel = details(page);
  await expect(panel.getByText('Read straight from the map, with no AI model involved')).toBeVisible();
  await expect(page.getByText('Showing what the answer cites.')).toBeVisible();
  await ask(page, 'Which file handles notes:save?');
  await expect(panel.getByText('src/main/main.js:17').last()).toBeVisible();
  expect(calls).toBe(0);
});

test('a free answer links its evidence, marks it on the map and can be kept', async ({ page }) => {
  const id = idOf('notes:save', 'ipc-channel');
  const seen: { messages: { role: string; content: string }[] }[] = [];
  await page.route('**/api/ask/free', async (route) => {
    const body = route.request().postDataJSON();
    seen.push(body);
    const short = /\[notes:save\]\(node:(n\d+)\)/u.exec(JSON.stringify(body))![1];
    await route.fulfill({ json: { response: `It goes over [notes:save](node:${short}) and [something made up](node:n999).`, tool_calls: [], cut: true } });
  });
  await ask(page, 'Tell me how saving travels');
  const panel = details(page);
  await expect(panel.getByRole('link', { name: 'notes:save' }).or(panel.getByRole('button', { name: 'notes:save' })).first()).toBeVisible();
  await expect(panel.getByText('something made up (not in this app)')).toBeVisible();
  await expect(panel.getByText('This answer hit its length limit and stops early.')).toBeVisible();
  expect(seen).toHaveLength(1);
  expect(JSON.stringify(seen[0])).not.toContain(id);
  await expect(page).toHaveURL(/cite=/);
  await button(page, 'Keep this answer').click();
  await page.reload();
  await expect(page.getByText('Showing one part together.')).toBeVisible();
  await expect(onMap(page, 'notes:save').first()).toHaveClass(/is-lit/);
  await page.getByRole('tab', { name: /^Notes/ }).click();
  await panel.getByText('Tell me how saving travels').click();
  await button(page, 'Delete').click();
  await expect(panel.getByText('Tell me how saving travels')).toHaveCount(0);
});

test('a question can be stopped, and asked again', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/ask/free', async (route) => {
    if (++calls === 1) return; // never answers
    await route.fulfill({ json: { response: 'Fine.', tool_calls: [] } });
  });
  await ask(page, 'Tell me a story about it');
  await button(page, 'Stop').click();
  await expect(details(page).getByText('Stopped.')).toBeVisible();
  await button(page, 'Ask again').click();
  await expect(details(page).getByText('Fine.')).toBeVisible();
  await expect(details(page).getByText(/doesn’t point to any evidence/)).toBeVisible();
});

test('when free questions run out, it says so and offers the visitor’s own key', async ({ page }) => {
  await page.route('**/api/ask/free', (route) => route.fulfill({ status: 429, json: { error: 'exhausted', message: 'Today’s free questions are used up.' } }));
  await ask(page, 'Tell me about saving');
  await expect(details(page).getByText('Today’s free questions are used up.')).toBeVisible();
  await expect(page.getByLabel('Use your own Claude key')).toBeVisible();
});

test('a Claude key goes to Anthropic and nowhere else', async ({ page }) => {
  const KEY = 'sk-ant-test-only';
  const carried: string[] = [];
  page.on('request', (r) => { if (JSON.stringify(r.headers()).includes(KEY) || (r.postData() ?? '').includes(KEY)) carried.push(new URL(r.url()).origin); });
  await page.route('https://api.anthropic.com/**', (route) => route.fulfill({ status: 401, headers: { 'access-control-allow-origin': '*' }, json: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } }));
  await button(page, 'Change').click();
  await page.getByLabel('Use your own Claude key').fill(KEY);
  await button(page, 'Use this key').click();
  await ask(page, 'Tell me about saving');
  await expect(details(page).getByText('Claude didn’t accept that key.', { exact: false })).toBeVisible();
  expect([...new Set(carried)]).toEqual(['https://api.anthropic.com']);
  expect(await page.evaluate((k) => JSON.stringify({ ...localStorage }).includes(k), KEY)).toBe(false);
});
