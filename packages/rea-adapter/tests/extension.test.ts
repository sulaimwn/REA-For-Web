// Browser extensions: what the manifest says, the messages between the parts, and what the code behind them does. The
// small one in fixtures was written by hand, so it's known what has to be found in it.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { StudioNode, StudioNodeKind, StudioProject } from '@rea-studio/schema';
import { parseStudioProject } from '@rea-studio/schema/check';
import type { ListedFiles } from '../src/excerpts.js';
import { extensionLook, readManifest } from '../src/extension/index.js';

const TINY = new URL('../../../../fixtures/sample-apps/tiny-extension/', import.meta.url);
const tiny = (): Record<string, string> => Object.fromEntries(readdirSync(TINY, { recursive: true }).map((p) => String(p).replaceAll('\\', '/')).filter((p) => statSync(new URL(p, TINY)).isFile()).map((p) => [p, readFileSync(new URL(p, TINY), 'utf8')]));
const files = (all: Record<string, string>): ListedFiles => ({ list: () => Object.entries(all).map(([path, text]) => ({ path, bytes: text.length, beside: false })), read: async (f) => all[f] ?? null });
const look = (all: Record<string, string>, more: Record<string, unknown> = {}) => extensionLook(files({ 'manifest.json': JSON.stringify({ manifest_version: 3, name: 'x', version: '1', background: { service_worker: 'bg.js' }, content_scripts: [{ matches: ['<all_urls>'], js: ['page.js'] }], ...more }), 'bg.js': '', 'page.js': '', ...all }), { name: 'x', sha256: 'a'.repeat(64), format: 'directory' }) as Promise<StudioProject>;
const ofKind = <K extends StudioNodeKind>(p: StudioProject, kind: K) => p.nodes.filter((n): n is Extract<StudioNode, { kind: K }> => n.kind === kind);
/** Who sends what, who answers it, and what that leads to. */
function messages(p: StudioProject): string[] {
  const by = new Map(p.nodes.map((n) => [n.id, n]));
  const fileOf = (id: string) => { const holder = p.edges.find((e) => e.target === id && e.relation === 'contains'); return by.get(holder?.source ?? '')?.label; };
  return ofKind(p, 'ipc-channel').map((c) => {
    const into = p.edges.filter((e) => e.target === c.id);
    const answers = into.filter((e) => e.relation === 'handles').map((e) => `${fileOf(e.source)}${[...new Set(p.edges.filter((x) => x.source === e.source && x.relation === 'calls').map((x) => x.details.member))].map((m) => ` ${m}`).join('')}`);
    return `${into.filter((e) => e.relation === 'sends').map((e) => by.get(e.source)!.label).join('+') || '-'} > ${c.channel} > ${answers.join('+') || '-'}`;
  }).sort();
}

describe('the manifest of an extension', () => {
  const read = (m: unknown, more: Record<string, string> = {}) => readManifest(typeof m === 'string' ? m : JSON.stringify(m), async (p) => more[p] ?? null);

  it('says the same whichever way it’s written', async () => {
    const older = (await read({ manifest_version: 2, name: 'Notes', version: '1.0', background: { scripts: ['a.js', './b.js'] }, browser_action: { default_popup: 'popup.html#top' }, options_page: '/options.html', permissions: ['tabs', 'https://*.example.com/*', '<all_urls>'], optional_permissions: ['history', 'http://*/*'], content_security_policy: "script-src 'self'" }))!;
    const newer = (await read({ manifest_version: 3, name: 'Notes', version: '1.0', background: { service_worker: 'a.js' }, action: { default_popup: 'popup.html' }, options_ui: { page: 'options.html' }, permissions: ['tabs'], host_permissions: ['https://*.example.com/*', '<all_urls>'], optional_permissions: ['history'], optional_host_permissions: ['http://*/*'], content_security_policy: { extension_pages: "script-src 'self'" } }))!;
    assert.deepEqual([older.background, newer.background], [{ scripts: ['a.js', 'b.js'], page: null, stays: true }, { scripts: ['a.js'], page: null, stays: false }]);
    for (const m of [older, newer]) assert.deepEqual([m.pages, m.permissions, m.hosts, m.policy], [
      [{ role: 'popup', path: 'popup.html' }, { role: 'options', path: 'options.html' }], [{ name: 'tabs', isOptional: false }, { name: 'history', isOptional: true }],
      [{ name: 'https://*.example.com/*', isOptional: false }, { name: '<all_urls>', isOptional: false }, { name: 'http://*/*', isOptional: true }], "script-src 'self'",
    ]);
  });

  it('keeps nobody waiting, however much is in it', async () => {
    const start = performance.now();
    // Quotes, comments and escapes that never end; more websites and permissions than there are; one script for thousands of sites.
    assert.equal(await read(`{"manifest_version": 3, "name": "${'\\\\"/*'.repeat(100_000)}`), null);
    assert.equal(await read(`{${'/*'.repeat(200_000)}"manifest_version": 3}`), null);
    const many = Array.from({ length: 18_000 }, (_, i) => `p${i}`);
    assert.equal((await read({ manifest_version: 3, name: 'Notes', permissions: [...many, ...many] }))!.permissions.length, many.length);
    const p = await look({ 'manifest.json': JSON.stringify({ manifest_version: 3, name: 'Notes', content_scripts: many.slice(0, 6_000).map((x) => ({ matches: [`https://${x}.net/*`], js: ['a.js', 'b.js'] })) }), 'a.js': 'x()', 'b.js': 'y()' });
    assert.equal(ofKind(p, 'process').length, 6_000);
    assert.ok(performance.now() - start < 4_000, 'it took seconds');
  });

  it('may have comments, and names for each language', async () => {
    const said = '\ufeff{ // which one\n "manifest_version": 3, /* two\n lines */ "name": "__MSG_appName__", "version": "2.1", "homepage_url": "https://example.com//notes", "description": "__MSG_none__", "default_locale": "pt_BR" }';
    const m = (await read(said, { '_locales/pt_BR/messages.json': '{ "APPNAME": { "message": "Notas" } }' }))!;
    assert.deepEqual([m.name, m.version, m.homepage, m.description], ['Notas', '2.1', 'https://example.com//notes', null]);
  });

  it('is told from the manifests of other things', async () => {
    for (const other of ['', '{', '[]', 'null', '{"name":"A website","start_url":"/","icons":[]}', '{"manifest_version":3}', '{"manifest_version":"x","name":"y"}']) assert.equal(await read(other), null, other);
    assert.equal(await extensionLook(files({ 'package.json': '{}', 'main.js': '1' }), { name: 'x', sha256: 'x', format: 'directory' }), null);
    // Whatever stands in the wrong place is passed over.
    const odd = (await read({ manifest_version: 3, name: 'x', background: 'bg.js', permissions: { a: 1 }, content_scripts: [null, 7, { js: 'one.js', matches: [1, '<all_urls>'] }], action: [], externally_connectable: 'x', web_accessible_resources: [1, { resources: ['a'] }] }))!;
    assert.deepEqual([odd.background, odd.permissions, odd.content.map((c) => [c.scripts, c.matches]), odd.shared], [null, [], [[[], []], [[], []], [['one.js'], ['<all_urls>']]], ['a']]);
  });
});

describe('a map of an extension', () => {
  it('has all that’s in the small one', async () => {
    const p = (await extensionLook(files(tiny()), { name: 'tiny-extension', sha256: 'a'.repeat(64), format: 'directory' }))!;
    assert.deepEqual([p.target.name, p.target.version, p.target.appKind, p.target.about?.description?.slice(0, 12), p.analysis.engine.package, p.analysis.coverage.status], ['Tiny Notes for Browsers', '1.0.0', 'extension', 'Hand-written', 'rea-for-web', 'complete']);
    assert.deepEqual(ofKind(p, 'process').map((n) => `${n.role} ${n.path} ${n.mechanism}`), ['main background.js manifest:background', 'content-script mark.js manifest:content_scripts', 'renderer pages/popup.html manifest:popup', 'renderer pages/options.html manifest:options']);
    assert.deepEqual(ofKind(p, 'process')[1]!.runs, { on: ['https://*.example.com/*', 'https://example.org/articles/*'], except: [], when: 'start', isInFrames: false, isInPage: false });
    assert.deepEqual(messages(p), [
      'background.js > notes:saved > mark.js',
      'mark.js > notes:save > background.js tabs.query storage.local.set storage.local.get',
      'pages/popup.js > notes:list > background.js storage.local.get',
      'pages/popup.js > notes:share > background.js cookies.get fetch',
    ]);
    // What it does by itself, when the browser says that something happened.
    const leads = (id: string) => p.edges.filter((e) => e.source === id && e.relation === 'calls').map((e) => e.details.member);
    assert.deepEqual(ofKind(p, 'external-member').map((n) => [n.name, leads(n.id)]), [['runtime.onInstalled', ['contextMenus.create', 'alarms.create']], ['contextMenus.onClicked', ['tabs.query', 'storage.local.set', 'storage.local.get', 'tab.url']], ['alarms.onAlarm', ['storage.local.set', 'storage.local.get']]]);
    assert.deepEqual(ofKind(p, 'browser-permission').map((n) => `${n.name}${n.isHost ? ' (host)' : ''}${n.isOptional ? ' (later)' : ''}`), ['storage', 'contextMenus', 'alarms', 'cookies', 'history', 'notifications (later)', 'https://*.example.com/* (host)', 'https://notes.example.net/* (host)']);
    assert.deepEqual([ofKind(p, 'endpoint').map((n) => n.value), ofKind(p, 'storage').map((n) => `${n.name} ${n.mechanism}`).sort()], [['https://notes.example.net/api/notes'], ['notes call:storage.local', 'remind call:storage.sync']]);
    assert.deepEqual(p.extension, { manifest: 3, callers: ['https://notes.example.net/*'], policy: null, updates: null });
    // Nothing is lost when it's saved and opened again.
    const again = parseStudioProject(JSON.stringify(p));
    assert.deepEqual([again.nodes.length, again.edges.length, again.extension], [p.nodes.length, p.edges.length, p.extension]);
  });

  it('finds the name in a message, however it’s sent and looked at', async () => {
    const p = await look({
      'page.js': `const send = (message) => chrome.runtime.sendMessage(message); const tell = (command, data) => send({ command, data });
        chrome.runtime.sendMessage({ from: 'page', type: 'one' }); const second = { type: 'two', x: 1 }; chrome.runtime.sendMessage(second, () => {}); send({ type: 'three' }); tell('four'); chrome.runtime.sendMessage('five');
        const line = chrome.runtime.connect({ name: 'line' }); line.postMessage({ type: 'six' }); chrome.runtime.sendMessage({ ...second, type: on ? 'seven' : 'eight' }); browser.runtime.sendMessage({ action: 'nine' }); chrome.runtime.sendMessage({ type: whatever });`,
      'bg.js': `import { more } from './more.js'; const table = { four: () => chrome.tabs.create({ url: 'x' }), nine() { chrome.history.search({}); } };
        chrome.runtime.onMessage.addListener((m, sender, reply) => { if (m.type === 'one') { chrome.cookies.getAll({}); } else if (m.type === 'two' || 'three' === m.type) chrome.downloads.download({}); more(m); table[m.command ?? m.action]?.(m); if (m === 'five') chrome.bookmarks.getTree(); });
        chrome.runtime.onConnect.addListener((port) => { port.onMessage.addListener(({ type }) => { if (type !== 'six') return; chrome.management.getAll(); }); });`,
      'more.js': `export function more({ type, x }) { switch (type) { case 'seven': case 'eight': return chrome.debugger.attach({}); default: chrome.topSites.get(); } }`,
    }, { background: { service_worker: 'bg.js', type: 'module' } });
    assert.deepEqual(messages(p), [
      'page.js > eight > more.js debugger.attach', 'page.js > five > bg.js bookmarks.getTree', 'page.js > four > bg.js tabs.create', 'page.js > nine > bg.js history.search', 'page.js > one > bg.js cookies.getAll',
      'page.js > seven > more.js debugger.attach', 'page.js > six > bg.js management.getAll', 'page.js > three > bg.js downloads.download', 'page.js > two > bg.js downloads.download',
    ]);
    assert.equal(p.findings.find((f) => f.category === 'ipc')!.unresolvedCount, 1);
  });

  it('takes a function that’s kept under a message’s name for its answer, and says that it’s a guess', async () => {
    const p = await look({ 'page.js': `chrome.runtime.sendMessage({ type: 'notes.save' }); chrome.runtime.sendMessage({ type: 'notes.load' }); chrome.runtime.sendMessage({ type: 'start' })`, 'bg.js': `port.on('notes.save', () => chrome.downloads.download({})); port.on('start', () => chrome.tabs.create({})); emitter.emit('notes.load', () => {})` });
    assert.deepEqual(messages(p), ['page.js > notes.load > -', 'page.js > notes.save > bg.js downloads.download', 'page.js > start > -']);
    const { origin } = ofKind(p, 'ipc-handler')[0]!;
    assert.match(origin.source === 'studio-heuristic' ? origin.basis : '', /couldn’t be followed/u);
  });

  it('knows whose words are only its own, and which scripts its code brings', async () => {
    const p = await look({
      'bg.js': `chrome.scripting.executeScript({ target: { tabId: 1 }, files: ['late.js'] }); chrome.offscreen.createDocument({ url: 'hidden.html', reasons: ['BLOBS'] }); chrome.runtime.sendNativeMessage('com.example.helper', {}); chrome.runtime.sendMessage('${'a'.repeat(32)}', { type: 'hello' });
        importScripts('lib/one.js', '/two.js'); eval(got); Function('return this')(); const tabs = { create() {} }; tabs.create();`,
      'page.js': `const s = document.createElement('script'); s.src = chrome.runtime.getURL('inject.js'); document.addEventListener('keydown', () => {}); document.querySelector('input[type="password"]'); document.cookie;`,
      'late.js': 'fetch("https://api.example.com/late")', 'inject.js': '1', 'hidden.html': '<script src="hidden.js"></script>', 'hidden.js': '', 'lib/one.js': 'chrome.alarms.create("x", {})', 'two.js': 'chrome.idle.queryState(5, () => {})',
    }, { web_accessible_resources: [{ resources: ['inject*.js'], matches: ['<all_urls>'] }] });
    assert.deepEqual(ofKind(p, 'process').map((n) => `${n.role} ${n.path} ${n.mechanism} ${n.runs?.when ?? ''}`.trim()).sort(), ['content-script inject.js call:runtime.getURL asked', 'content-script late.js call:scripting.executeScript asked', 'content-script page.js manifest:content_scripts idle', 'main bg.js manifest:background', 'renderer hidden.html call:offscreen.createDocument']);
    const asks = (file: string) => { const by = new Map(p.nodes.map((n) => [n.id, n])); return p.edges.filter((e) => e.source === `file:${file}` && e.relation === 'calls').map((e) => e.details.member ?? by.get(e.target)!.label).sort(); };
    assert.deepEqual([asks('page.js'), asks('lib/one.js'), asks('two.js')], [['document.cookie', 'on keydown', 'password fields', 'runtime.getURL'], ['alarms.create'], ['idle.queryState']]);
    assert.ok(asks('bg.js').includes('com.example.helper') && asks('bg.js').includes('a'.repeat(32)) && asks('bg.js').includes('eval') && !asks('bg.js').includes('tabs.create'));
    assert.deepEqual(p.edges.filter((e) => e.relation === 'imports').map((e) => e.target).sort(), ['file:lib/one.js', 'file:two.js']);
  });

  it('holds up when files are missing, broken or made to be a nuisance', async () => {
    const p = await look({ 'bg.js': 'chrome.runtime.onMessage.addListener(function f(m) { f(m); g(m); }); function g(m) { f(m); if (m.type === ) }', 'page.js': `${'chrome.runtime.sendMessage({ type: "a" });'.repeat(3)}` }, { action: { default_popup: 'gone.html' }, content_scripts: [{ matches: ['<all_urls>'], js: ['gone.js', 'page.js', '../../up.js'] }] });
    assert.deepEqual([messages(p), p.analysis.coverage.status, ofKind(p, 'process').length], [['page.js > a > -'], 'partial', 2]);
    const start = performance.now();
    const deep = `${'if (m.type === "x") { '.repeat(400)}${'}'.repeat(400)}`;
    await look({ 'bg.js': `chrome.runtime.onMessage.addListener((m) => { ${deep} ${Array.from({ length: 3000 }, (_, i) => `if (m.type === 'n${i}') f${i % 50}(m);`).join('\n')} }); ${Array.from({ length: 50 }, (_, i) => `function f${i}(m) { f${(i + 1) % 50}(m); f${(i + 7) % 50}(m); }`).join('\n')}` });
    assert.ok(performance.now() - start < 15_000, `${Math.round(performance.now() - start)} ms`);
  });
});
