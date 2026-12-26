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
  await expect(panel.getByText('something made up (not on this map)')).toBeVisible();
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

test('nothing about someone’s own app is sent before they agree to it', async ({ page }) => {
  await page.goto('/open');
  const sent: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET') sent.push(r.postData() ?? ''); });
  await page.route('**/api/ask/free', (route) => route.fulfill({ json: { response: 'In a file.', tool_calls: [] } }));
  await mapFile(page).setInputFiles(TINY_FILE);
  await ready(page);
  await page.getByRole('tab', { name: 'Ask' }).click();
  const panel = details(page);
  await expect(panel.locator('.asks__item').first()).toBeVisible();
  for (const q of await panel.locator('.asks__item').allInnerTexts()) {
    await button(page, 'Start over').click({ timeout: 500 }).catch(() => undefined);
    await button(page, q).click();
    await expect(panel.getByText('with no AI model involved')).toBeVisible();
  }
  await ask(page, 'Where are my notes kept?');
  await expect(panel.getByText('It needs to see your question', { exact: false }).or(panel.getByText('needs to see your question with names and lines of code', { exact: false }))).toBeVisible();
  // A second Enter, for whoever presses it twice, mustn't agree to anything.
  await page.keyboard.press('Enter');
  await button(page, 'Don’t send').click();
  await expect(panel.getByText('Nothing was sent.')).toBeVisible();
  expect(sent).toEqual([]);
  await button(page, 'Ask again').click();
  await button(page, 'Send them').click();
  await expect(panel.getByText('In a file.')).toBeVisible();
  expect(sent).toHaveLength(1);
  await ask(page, 'Is that file safe?');
  await expect(panel.getByText('In a file.')).toHaveCount(2);
  expect(sent).toHaveLength(2);
});

test('a question pressed while another is answered waits its turn', async ({ page }) => {
  let answer!: () => void;
  const held = new Promise<void>((resolve) => { answer = resolve; });
  await page.route('**/api/ask/free', async (route) => { await held; await route.fulfill({ json: { response: 'A long story.', tool_calls: [] } }); });
  await ask(page, 'Tell me a story about it');
  await page.getByRole('tab', { name: 'About' }).click();
  await button(page, 'How are its windows set up?').click();
  const panel = details(page);
  await expect(panel.getByText('Waiting for the answer above…').first()).toBeVisible();
  answer();
  await expect(panel.getByText('A long story.')).toBeVisible();
  await expect(panel.getByText('with no AI model involved')).toBeVisible();
});

test('an answer that comes late leaves alone what someone has moved on to, and Back leads to the answer', async ({ page }) => {
  let answer!: () => void;
  const held = new Promise<void>((resolve) => { answer = resolve; });
  await page.route('**/api/ask/free', async (route) => {
    const short = /\[notes:save\]\(node:(n\d+)\)/u.exec(route.request().postData()!)![1];
    await held;
    await route.fulfill({ json: { response: `Over [notes:save](node:${short}).`, tool_calls: [] } });
  });
  await ask(page, 'Tell me how saving travels');
  await page.getByRole('tab', { name: 'About' }).click();
  await button(page, 'notesApi.save()').click();
  await expect(page.locator('.hop')).toHaveCount(4);
  answer();
  await page.getByRole('tab', { name: 'Ask' }).click();
  const panel = details(page);
  await expect(panel.getByRole('link', { name: 'notes:save' })).toBeVisible();
  await expect(page.locator('.hop')).toHaveCount(4);
  await button(page, 'Show on the map').click();
  await expect(page.getByText('Showing what the answer cites.')).toBeVisible();
  await panel.getByRole('link', { name: 'notes:save' }).click();
  await expect(panel.locator('.part__name')).toHaveText('notes:save');
  await page.goBack();
  await expect(panel.getByRole('heading', { name: 'Tell me how saving travels' })).toBeVisible();
});
