// How a browser extension is told and drawn. The small one in fixtures was written by hand, so what's said of it can be checked.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, it } from 'node:test';
import { extensionLook } from '@rea-studio/rea-adapter/extension';
import type { StudioProject } from '@rea-studio/schema';
import { changesText, compareMaps, newIn, tellChanges } from '../src/compare.js';
import { doingOf, eventWords, featureOf, permissionMeaning, siteOf } from '../src/names/extension.js';
import { plainText } from '../src/words.js';
import { draw } from './apps.js';

const TINY = new URL('../../../../fixtures/sample-apps/tiny-extension/', import.meta.url);
const tiny = (): Record<string, string> => Object.fromEntries(readdirSync(TINY, { recursive: true }).map((p) => String(p).replaceAll('\\', '/')).filter((p) => statSync(new URL(p, TINY)).isFile()).map((p) => [p, readFileSync(new URL(p, TINY), 'utf8')]));
const look = async (all: Record<string, string>): Promise<StudioProject> => (await extensionLook({ list: () => Object.entries(all).map(([path, text]) => ({ path, bytes: text.length, beside: false })), read: async (f) => all[f] ?? null }, { name: 'x', sha256: JSON.stringify(all).length.toString(16).padStart(64, '0'), format: 'directory' }))!;
/** The small one with some of it changed: parts of its manifest, and whole files. */
const changed = (more: Record<string, unknown>, files: Record<string, string> = {}) => { const all = tiny(); const manifest = JSON.parse(all['manifest.json']!.replace(/^\s*\/\/.*$/gmu, '')) as Record<string, unknown>; return look({ ...all, ...files, 'manifest.json': JSON.stringify({ ...manifest, ...more }) }); };

describe('an extension', () => {
  it('is told in sentences', async () => {
    const { anatomy } = await draw(await look(tiny()));
    assert.deepEqual(anatomy.summary.map(plainText), [
      'In its authors’ words: “Hand-written ground-truth sample of a browser extension. Not in any store”.',
      'It’s an extension for Chrome, Edge and other browsers like them.',
      'It runs on example.com and example.org: mark.js is put into each page.',
      'Its button opens popup.html and its settings are in options.html.',
      'background.js works in the background. It acts when you pick it in the right-click menu or its timer goes off.',
      'Its parts send each other four named messages. For example, notes:share reads cookies and notes:save saves something.',
      'Its code can read and change cookies, open, close and follow tabs, keep settings, add to the right-click menu, wake up at set times and ask for more permissions.',
      'It asks one web address: notes.example.net/api/notes.',
    ]);
    assert.deepEqual(anatomy.checks.map((c) => c.title), ['It notices what you type in websites', 'It can read and change the cookies of the websites it may use', 'It can read and change everything in your browsing history', 'Websites can send it messages']);
    assert.equal(plainText(anatomy.checks[2]!.text), 'It asks for history. No code was found that uses it.');
    assert.deepEqual(anatomy.paths.map((p) => `${p.title}: ${p.steps.map((s) => plainText(s.text)).join(' > ')}`), [
      'notes:share: popup.js sends notes:share > background.js answers notes:share > share() reads cookies, and also asks notes.example.net/api/notes',
      'notes:save: mark.js sends notes:save > background.js answers notes:save > keep() saves something, and also looks up what it saved and looks up tabs',
      'When it’s installed or updated: The browser tells background.js when it’s installed or updated > That code changes the right-click menu',
      'When you pick it in the right-click menu: The browser tells background.js when you pick it in the right-click menu > keep() saves something, and also looks at the page’s address',
      'When its timer goes off: The browser tells background.js when its timer goes off > That code saves something',
      'notes:list: popup.js sends notes:list > background.js answers notes:list > all() looks up what it saved',
      'notes:saved: background.js sends notes:saved to the website > mark.js gets notes:saved',
    ]);
  });

  it('is drawn the way its messages travel, and every line has two ends', async () => {
    const { anatomy } = await draw(await look(tiny()));
    assert.deepEqual(anatomy.lanes.map((l) => `${l.title}: ${l.cards.map((c) => `${c.title} (${c.rows.map((r) => r.label).join(', ')})`).join('; ')}`), [
      'Websites: example.com and example.org (mark.js, mark.css)', 'Its own pages: popup.html (popup.js); options.html (options.js)', 'Messages: Four messages (notes:saved, notes:save, notes:list, notes:share)',
      'Background: background.js (notes:save, notes:list, notes:share); Also uses (store.js); Waits for (It’s installed or updated, You pick it in the right-click menu, Its timer goes off)',
      'What it uses: The browser (cookies, tabs, storage, contextMenus, alarms, permissions); Also asks for (history, notifications); The pages it’s in (Listens for keys); Web addresses (notes.example.net/api/notes); Saved settings (notes, remind)',
    ]);
    const anchors = new Set(anatomy.lanes.flatMap((l) => l.cards.flatMap((c) => [c.id, ...c.rows.map((r) => r.id)])));
    assert.equal(anchors.size, anatomy.lanes.flatMap((l) => l.cards.flatMap((c) => [c.id, ...c.rows])).length, 'every card and row has an id of its own');
    for (const w of anatomy.wires) assert.ok(anchors.has(w.from) && anchors.has(w.to), w.id);
    for (const s of anatomy.paths.flatMap((p) => p.steps)) for (const at of [s.from, s.at]) if (at !== null) assert.ok(anchors.has(at), at);
  });

  it('that works everywhere says so first', async () => {
    const { anatomy } = await draw(await changed({ host_permissions: ['<all_urls>'], content_scripts: [{ matches: ['http://*/*', 'https://*/*'], js: ['mark.js'] }], manifest_version: 2, background: { scripts: ['background.js'] }, update_url: 'https://example.com/updates.xml' }));
    assert.equal(anatomy.lanes[0]!.cards[0]!.title, 'Every website');
    assert.deepEqual([anatomy.checks[0]!.title, anatomy.checks.at(-2)!.title, anatomy.checks.at(-1)!.title], ['It can read and change every website', 'Chrome no longer runs it', 'It gets its updates from outside the store']);
    assert.match(anatomy.summary.map(plainText).join('\n'), /which Chrome no longer runs\.\nIt runs on every website that you open: mark\.js is put into each page\./u);
    const quiet = await draw(await changed({ content_scripts: [], permissions: ['activeTab'], host_permissions: [] }));
    assert.match(quiet.anatomy.summary.map(plainText).join('\n'), /It puts no script into websites by itself\. When you use it, it may read and change the page you’re on\./u);
  });

  it('that may tell a server where you go is said to, with what shows it', async () => {
    const watch = `${tiny()['background.js']}\nchrome.tabs.onUpdated.addListener((id, change, tab) => { if (change.status === 'complete') report(tab.url); });\nconst report = (page) => fetch('https://notes.example.net/seen', { method: 'POST', body: page });`;
    const { anatomy } = await draw(await changed({}, { 'background.js': watch }));
    const c = anatomy.checks.find((x) => x.id === 'visits')!;
    assert.deepEqual([c.title, plainText(c.text)], ['Opening a page can make it ask a server', 'When a tab loads something, background.js looks at the page’s address, and can get to code that asks notes.example.net/seen. What it sends along isn’t known here. Ad blockers fetch their lists that way, and an extension that reports where you go would do the same.']);
    const path = anatomy.paths.find((p) => p.title === 'When a tab loads something')!;
    assert.deepEqual(path.steps.map((s) => plainText(s.text)), ['The browser tells background.js when a tab loads something', 'report() asks notes.example.net/seen, and also looks at the page’s address']);
    // Its own timer asks nobody, and is no reason for a word.
    assert.equal((await draw(await look(tiny()))).anatomy.checks.some((x) => x.id === 'visits'), false);
  });

  it('that an update lets do more is told so', async () => {
    const [was, now] = [await look(tiny()), await changed({ version: '1.1.0', host_permissions: ['<all_urls>'], permissions: ['storage', 'contextMenus', 'alarms', 'cookies', 'webRequest'] }, { 'mark.js': `${tiny()['mark.js']}\ndocument.querySelector('input[type=password]');\nchrome.runtime.sendMessage({ type: 'notes:peek' });` })];
    await draw(was); await draw(now);
    const c = compareMaps(was, now);
    assert.deepEqual(tellChanges(c), ['It asks the user for one more thing: webRequest.', 'It no longer asks for history.', 'It may now also read and change every website.', 'It may no longer read and change notes.example.net.', 'In websites it now also does this: looks for password fields.']);
    assert.deepEqual([newIn(c, 'permissions'), newIn(c, 'sites'), newIn(c, 'in-sites'), newIn(c, 'letters')], [['webRequest'], ['every website'], ['looks for password fields'], ['notes:peek']]);
    assert.match(changesText(c), /\nWebsites it may read and change\n\+ every website\n- notes\.example\.net\n/u);
  });

  it('names what patterns, permissions, features and events mean', () => {
    assert.deepEqual(['<all_urls>', '*://*/*', 'https://*/*', 'https://*.example.com/*', 'https://www.example.com/a/*', 'http://localhost:*/*', 'file:///*', '*://*/*video*'].map((p) => siteOf(p).name), ['every website', 'every website', 'every website', 'example.com', 'example.com', 'localhost', 'files on the computer', 'Pages with video in their address']);
    for (const bad of ['constructor', '__proto__', 'toString', '', 'x.y']) assert.deepEqual([permissionMeaning(bad), featureOf(bad), eventWords(bad), doingOf(bad)], [null, null, null, null], bad);
    assert.equal(featureOf('management.getSelf'), null, 'looking at itself says nothing about others');
  });
});

it('calls files of the same name by as much of their path as it takes to tell them apart', async () => {
  const code = 'chrome.storage.local.get("a");';
  const { parts, anatomy } = await draw(await look({ 'manifest.json': JSON.stringify({ manifest_version: 3, name: 'x', version: '1', background: { service_worker: 'background/index.js' }, action: { default_popup: 'ui/popup/index.html' }, content_scripts: [{ matches: ['<all_urls>'], js: ['index.js'] }] }), 'index.js': code, 'background/index.js': code, 'ui/popup/index.html': '<script src="index.js"></script>', 'ui/popup/index.js': code, 'old/ui/popup/index.js': code, 'only.js': code }));
  assert.deepEqual(parts.parts.filter((p) => /\.js$/u.test(p.name)).map((p) => [p.name, p.short]).sort(), [['background/index.js', 'index.js'], ['index.js', undefined], ['old/ui/popup/index.js', 'index.js'], ['only.js', undefined], ['ui/popup/index.js', 'index.js']]);
  assert.ok(anatomy.summary.map(plainText).includes('background/index.js works in the background.'));
});
