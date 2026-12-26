// What the map may not say: small made-up apps that once got a sentence their code doesn't support.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Evidence, StudioEdge, StudioNode, StudioProject } from '@rea-studio/schema';
import { plainText, type Anatomy } from '../src/index.js';
import { draw, project } from './apps.js';

const evidence = (file = 'main.js', line = 1): Evidence => ({ state: 'observed', confidence: 'exact', authority: 'test', extractor: 'test', limitations: [], location: { kind: 'source-range', file, start: { line, column: 0 }, end: { line, column: 9 } } });
type Made = { id: string; kind: StudioNode['kind'] } & Record<string, unknown>;
const link = (source: string, relation: StudioEdge['relation'], target: string, details: StudioEdge['details'] = {}): StudioEdge => ({ id: `${source} ${relation} ${target}`, source, target, relation, details, origin: { source: 'rea' }, evidence: evidence() });

/** An app with only these parts in it. */
async function app(kind: StudioProject['target']['appKind'], nodes: Made[], edges: StudioEdge[] = []): Promise<Anatomy> {
  const base = project('tiny-electron.asar.rea-7.2.0.json');
  const made = nodes.map((n) => ({ label: n.id, origin: { source: 'rea' }, evidence: [evidence((n['at'] as string | undefined) ?? 'main.js')], ...n }) as unknown as StudioNode);
  return (await draw({ ...base, target: { ...base.target, appKind: kind, format: kind === 'native' ? 'pe' : base.target.format }, nodes: made, edges })).anatomy;
}
const words = (a: Anatomy) => a.summary.map(plainText).join('\n');
const card = (a: Anatomy, title: string) => a.lanes.flatMap((l) => l.cards).find((c) => c.title === title)?.rows.map((r) => r.label) ?? null;
const checks = (a: Anatomy) => a.checks.map((c) => `${c.title}: ${plainText(c.text)}`).join('\n');

describe('native programs', () => {
  const fn = (name: string, entryPoint = false): Made => ({ id: name, kind: 'native-function', name, address: name, entryPoint });
  const imported = (name: string, library = 'KERNEL32.DLL'): Made => ({ id: `${library}!${name}`, kind: 'native-import', library, entryPoint: name, managedName: null, callingConvention: null, charSet: null });
  const calls = (from: string, ...to: string[]) => to.map((t) => link(from, 'calls', t));

  it('keeps functions of its own that only sound like the compiler’s', async () => {
    const a = await app('native', [fn('entry', true), fn('main'), fn('tls_send_request'), fn('initialize_database'), fn('report_error'), fn('__report_gsfailure'), fn('__main'), imported('send', 'WS2_32.DLL'), imported('CreateFileW')], [
      ...calls('entry', 'main', '__report_gsfailure', '__main'), ...calls('main', 'tls_send_request', 'initialize_database', 'report_error'), ...calls('tls_send_request', 'WS2_32.DLL!send'), ...calls('initialize_database', 'KERNEL32.DLL!CreateFileW')]);
    assert.deepEqual(card(a, 'Three functions'), ['initialize_database', 'report_error', 'tls_send_request']);
    assert.match(words(a), /^REA found seven functions, three of them added by the compiler\.$/mu);
    assert.match(words(a), /^tls_send_request uses the network\.$/mu);
  });

  it('doesn’t take one harmless call for a purpose', async () => {
    const a = await app('native', [fn('entry', true), fn('main'), fn('read_width'), fn('usage'), fn('program_name'), fn('finish'), imported('ntohl', 'WS2_32.DLL'), imported('LoadStringW', 'USER32.DLL'), imported('_splitpath', 'MSVCRT.DLL'), imported('CloseHandle')], [
      ...calls('entry', 'main'), ...calls('main', 'read_width', 'usage', 'program_name', 'finish'), ...calls('read_width', 'WS2_32.DLL!ntohl'), ...calls('usage', 'USER32.DLL!LoadStringW'), ...calls('program_name', 'MSVCRT.DLL!_splitpath'), ...calls('finish', 'KERNEL32.DLL!CloseHandle')]);
    assert.doesNotMatch(words(a), /uses the network|reads or writes files|shows windows/u);
    assert.deepEqual(a.paths, []);
  });

  it('says which libraries aren’t the system’s', async () => {
    const a = await app('native', [fn('main', true), imported('curl_easy_init', 'libcurl.dll'), imported('CreateFileW'), imported('SetProcessDpiAwareness', 'SHCORE.dll')], calls('main', 'libcurl.dll!curl_easy_init', 'KERNEL32.DLL!CreateFileW', 'SHCORE.dll!SetProcessDpiAwareness'));
    assert.match(words(a), /^It borrows three functions, including .* One comes from files that don’t come with Windows: libcurl\.dll\.$/mu);
    assert.match(checks(a), /^Part of it is in other files: It borrows functions from libcurl\.dll, which doesn’t come with Windows\. REA hasn’t read that file here\.$/mu);
  });
});

describe('.NET programs', () => {
  const type = (name: string): Made => ({ id: name, kind: 'managed-type', fullName: name, namespace: '', name, fields: [], compilerGenerated: false });
  const method = (owner: string, name: string, entryPoint = false): Made => ({ id: `${owner}.${name}`, kind: 'managed-method', declaringType: owner, name, ilSize: 1, pinvoke: false, entryPoint });
  const member = (declaringType: string, name: string): Made => ({ id: `${declaringType}::${name}`, kind: 'external-member', declaringType, name, parameterTypes: ['string'], returnType: 'string' });
  const one = (owner: string, declaringType: string, name: string) => ({ nodes: [type(owner), method(owner, 'Run'), member(declaringType, name)], edges: [link(owner, 'contains', `${owner}.Run`), link(`${owner}.Run`, 'calls', `${declaringType}::${name}`)] });

  it('doesn’t take one harmless call for a purpose', async () => {
    const parts = [one('TitleMaker', 'System.IO.Path', 'GetFileNameWithoutExtension'), one('MemoryLog', 'System.Diagnostics.Process', 'GetCurrentProcess'), one('HtmlText', 'System.Net.WebUtility', 'HtmlEncode'), one('Runner', 'System.Diagnostics.Process', 'Start')];
    const a = await app('dotnet', [type('Program'), method('Program', 'Main', true), ...parts.flatMap((p) => p.nodes)], [link('Program', 'contains', 'Program.Main'), ...parts.flatMap((p) => p.edges)]);
    assert.doesNotMatch(words(a), /(?:TitleMaker|HtmlText) (?:reads|uses)|MemoryLog starts/u);
    assert.match(words(a), /^Runner starts or controls other programs/mu);
  });

  it('says that names were scrambled before it names any of them', async () => {
    const odd = ['qo', 'Yq6', 'm6R', 'EOK', 'KcJ', 'aB', 'bC9', 'xx1', 'Zt', 'R7d', 'pQ', 'Lm2'];
    const a = await app('dotnet', [...odd.map(type), method('qo', 'GI', true)]);
    assert.match(words(a), /^The names in it were scrambled when it was built, so its parts are only known by what they do\.\nIt starts in qo\.GI\(\)/mu);
    const plain = await app('dotnet', [...['Program', 'App', 'Log', 'NoteStore', 'Editor', 'Theme', 'Sync', 'Row', 'Reader', 'Writer', 'Settings', 'About'].map(type), method('Program', 'Main', true)]);
    assert.doesNotMatch(words(plain), /scrambled/u);
  });

  it('knows Windows’s own libraries', async () => {
    const native = (library: string): Made => ({ id: library, kind: 'native-import', library, entryPoint: 'F', managedName: 'F', callingConvention: null, charSet: null });
    const a = await app('dotnet', [type('Program'), method('Program', 'Main', true), ...['shcore.dll', 'wlanapi.dll', 'msimg32', 'cabinet.dll', 'mine.dll'].map(native)]);
    assert.match(checks(a), /^Part of it is in other files: It calls F in mine\.dll\. REA hasn’t read that file here\.$/mu);
  });
});

describe('Electron apps', () => {
  const main: Made[] = [{ id: 'p', kind: 'process', role: 'main', path: 'main.js', declaredPath: 'main.js', mechanism: 'package.json:main' }, { id: 'f', kind: 'file', path: 'main.js', fileKind: 'javascript', bytes: 1, parseStatus: 'complete', analysisIssue: null }];
  const window = (id: string, sourcePath: string, webPreferences: object[] = []): Made => ({ id, kind: 'window', sourcePath, preloadPath: null, webPreferences, at: sourcePath });

  it('keeps what’s inside a package apart from the app’s own', async () => {
    const inside = 'node_modules/ask-box/lib/index.js';
    const a = await app('electron', [...main, window('w', inside, [{ name: 'nodeIntegration', status: 'literal', value: true, expression: null }, { name: 'contextIsolation', status: 'literal', value: false, expression: null }]),
      { id: 'db', kind: 'storage', storageKind: 'sqlite', name: 'cache.db', mechanism: 'call:new Database', at: inside }, { id: 'e', kind: 'endpoint', endpointKind: 'network', value: 'https://ask.example/api', mechanism: 'call:fetch', at: inside }]);
    assert.equal(words(a), 'It’s made with Electron: web pages, plus a main process that can use the whole computer.\nIt starts in main.js.');
    assert.deepEqual(a.lanes.flatMap((l) => l.cards).filter((c) => c.title === 'Inside packages').flatMap((c) => c.rows.map((r) => [r.label, r.detail])), [['window in index.js', 'ask-box'], ['ask.example/api', 'ask-box'], ['cache.db', 'ask-box']]);
    assert.match(checks(a), /The window opened at index\.js:1 in the package ask-box turns on nodeIntegration/u);
  });

  it('counts places that open windows, not windows, and shows only the pages they load', async () => {
    const page = (path: string, mechanism: string): Made => ({ id: path, kind: 'process', role: 'renderer', path, declaredPath: path, mechanism });
    const a = await app('electron', [...main, window('w', 'main.js'), page('index.html', 'call:win.loadFile'), page('runner.html', 'html-script-entrypoint'), page('template.html', 'html-script-entrypoint')]);
    assert.match(words(a), /^It starts in main\.js and opens a window, showing index\.html\.\nIt also has two pages: runner\.html and template\.html\.$/mu);
    const many = await app('electron', [...main, window('w', 'main.js'), window('v', 'main.js'), window('u', 'main.js')]);
    assert.match(words(many), /^It starts in main\.js and opens windows from three places in its code\.$/mu);
    // Which of the two shows the page isn't known, so it isn't given to both.
    const two = await app('electron', [...main, window('w', 'main.js'), window('v', 'main.js'), page('crash.html', 'call:win.loadFile'), page('index.html', 'html-script-entrypoint')]);
    assert.match(words(two), /^It starts in main\.js and opens windows from two places in its code\. One of them shows crash\.html\.\nIt also has one page, index\.html\.$/mu);
  });

  it('tells two files that can each send a message as one step, and not as if they took turns', async () => {
    const script = (path: string): Made => ({ id: path, kind: 'file', path, fileKind: 'javascript', bytes: 1, parseStatus: 'complete', analysisIssue: null });
    const channel: Made = { id: 'open', kind: 'ipc-channel', channel: 'open-external', channelExpression: null, resolution: 'literal', usages: [{ side: 'renderer', operation: 'send' }] };
    const handler: Made = { id: 'h', kind: 'ipc-handler', side: 'main', operation: 'on', channel: 'open-external', channelExpression: null, handlerKind: 'inline-function' };
    const sends = (file: string, n: number) => ({ ...link(file, 'sends', 'open', { operation: 'send', side: 'renderer' }), id: `${file} ${n}` });
    const a = await app('electron', [...main, script('crash.js'), script('renderer.js'), channel, handler], [sends('crash.js', 1), sends('renderer.js', 1), sends('renderer.js', 2), link('h', 'handles', 'open')]);
    assert.deepEqual(a.paths.map((p) => p.steps.map((s) => plainText(s.text))), [['renderer.js and crash.js send open-external', 'The main process answers open-external']]);
    assert.ok(['crash.js', 'renderer.js', 'open'].every((id) => a.paths[0]!.steps[0]!.ids.includes(id)), 'it’s a path of both');
  });

  it('says what a message leads to only as that, when it’s several functions on', async () => {
    const file: Made = { id: 'fs', kind: 'external-module', specifier: 'node:fs', category: 'node-builtin', resolution: 'builtin' };
    const channel = (name: string): Made => ({ id: name, kind: 'ipc-channel', channel: name, channelExpression: null, resolution: 'literal', usages: [{ side: 'renderer', operation: 'send' }] });
    const handler = (name: string): Made => ({ id: `h:${name}`, kind: 'ipc-handler', side: 'main', operation: 'on', channel: name, channelExpression: null, handlerKind: 'inline-function' });
    const step = (name: string) => ({ name, evidence: evidence() });
    const a = await app('electron', [...main, file, channel('loaded'), channel('save'), handler('loaded'), handler('save')], [link('h:loaded', 'handles', 'loaded'), link('h:save', 'handles', 'save'),
      link('h:loaded', 'calls', 'fs', { member: 'rmSync', via: [step('init'), step('tidy')] } as StudioEdge['details']), link('h:save', 'calls', 'fs', { member: 'writeFileSync' })]);
    assert.match(words(a), /^save writes a file and loaded leads to code that deletes files\.$/mu);
  });

  it('leaves out addresses that scripts only write down, when it comes to encryption', async () => {
    const at = (value: string, mechanism: string): Made => ({ id: value, kind: 'endpoint', endpointKind: 'network', value, mechanism });
    const a = await app('electron', [...main, at('http://stand-in.example', 'string-literal'), at('http://asked.example/api', 'call:fetch')]);
    assert.match(checks(a), /^Addresses without encryption: http:\/\/asked\.example\/api starts with http/mu);
  });

  it('doesn’t say a function that listens can send anything, or that every message is answered when one isn’t', async () => {
    const channel = (id: string, name: string | null, operation = 'invoke'): Made => ({ id, kind: 'ipc-channel', channel: name, channelExpression: name ? null : 'n', resolution: name ? 'literal' : 'dynamic', usages: [{ side: 'renderer', operation }] });
    const api = { id: 'api', kind: 'bridge-api', apiKey: 'news', world: 'main', members: ['on'], unknownMemberCount: 0, at: 'preload.js' } as const;
    const listens = await app('electron', [...main, api, channel('any', null, 'on')], [link('api', 'handles', 'any', { operation: 'on', side: 'renderer' })]);
    assert.doesNotMatch(checks(listens), /may send any message/u);
    const sends = await app('electron', [...main, api, channel('any', null)], [link('api', 'invokes', 'any', { operation: 'invoke', side: 'renderer' })]);
    assert.match(checks(sends), /may send any message/u);
    const handler: Made = { id: 'h', kind: 'ipc-handler', side: 'main', operation: 'handle', channel: 'save', channelExpression: null, handlerKind: 'inline-function' };
    const two = await app('electron', [...main, { ...api, members: ['save', 'saveAll'] }, channel('save', 'save'), channel('wipe', 'wipe'), handler], [link('h', 'handles', 'save')]);
    assert.match(words(two), /Two named messages cross/u);
    assert.doesNotMatch(words(two), /answers each one/u);
  });

  it('tells servers it’s seen to ask from those only written in its code, and pages that share a name apart', async () => {
    const at = (value: string, mechanism = 'string-literal'): Made => ({ id: value, kind: 'endpoint', endpointKind: 'network', value, mechanism });
    const page = (path: string): Made => ({ id: path, kind: 'process', role: 'renderer', path, declaredPath: path, mechanism: 'html-script-entrypoint' });
    const written = [at('https://links.test/a'), at('https://links.test/b'), at('https://tiny.test/help'), at('https://asked.test/terms')];
    const a = await app('electron', [...main, at('https://asked.test/api', 'call:fetch'), ...written, page('ui/index.html'), page('tray/index.html')]);
    assert.match(words(a), /^Its code names one web address: asked\.test\/api\. Two other servers are written somewhere in it: tiny\.test and links\.test\.$/mu, 'the app’s own first, and none that’s asked');
    assert.deepEqual([card(a, 'Web addresses'), card(a, 'Other servers')], [['asked.test/api'], ['tiny.test', 'links.test']]);
    assert.match(words(a), /two pages: ui\/index\.html and tray\/index\.html/u);
    assert.match(words(await app('electron', [...main, ...written.slice(0, 3)])), /^Two servers are written somewhere in its code: tiny\.test and links\.test\. REA didn’t find where it asks them\.$/mu);
  });

  it('doesn’t say it ran out of room on a file that isn’t JavaScript', async () => {
    const file = (id: string, path: string, category: string): Made[] => [{ id: `p ${id}`, kind: 'process', role: 'preload', path, declaredPath: path, mechanism: 'x' }, { id, kind: 'file', path, fileKind: 'javascript', bytes: 1, parseStatus: null, analysisIssue: { code: 'x', category, message: 'x', retryable: false } }];
    const a = await app('electron', [...main, ...file('a', 'big.js', 'resource_constraint'), ...file('b', 'page.js', 'syntax')]);
    assert.match(checks(a), /REA ran out of room on big\.js and couldn’t make sense of the code in page\.js\. What they do may be missing/u);
  });

  it('keeps a bridge only the preload script can see to itself', async () => {
    const a = await app('electron', [...main, { id: 'api', kind: 'bridge-api', apiKey: 'secret', world: 'isolated', members: ['x'], unknownMemberCount: 0, at: 'preload.js' }]);
    assert.doesNotMatch(words(a), /window\.secret/u);
  });
});

describe('Android apps', () => {
  const part = (className: string, rest: object): Made => ({ id: className, kind: 'android-component', componentType: 'activity', className, exported: false, intentActions: [], authorities: null, launcher: false, permission: null, ...rest });
  const pkg: Made = { id: 'pkg', kind: 'package', name: 'com.example.app', version: '1', path: 'AndroidManifest.xml', main: null };
  const permission = (name: string): Made => ({ id: name, kind: 'android-permission', name, maxSdkVersion: null });

  it('knows who can start what', async () => {
    const a = await app('android', [pkg, part('com.example.app.Share', { exported: true, intentActions: ['android.intent.action.SEND', 'android.intent.action.VIEW'], opens: ['text/*', 'https://example.com'] }),
      part('com.example.app.Alarm', { componentType: 'receiver', intentActions: ['com.example.app.REFRESH'] }), part('com.example.app.Clock', { componentType: 'service', exported: true, intentActions: ['android.service.dreams.DreamService'], permission: 'android.permission.BIND_DREAM_SERVICE' })]);
    const apps = a.lanes[0]!.cards.find((c) => c.title === 'Other apps')!.rows;
    assert.deepEqual(apps.map((r) => [r.label, r.detail]), [['share something', 'text/*'], ['open a link or file', 'example.com']]);
    assert.ok(a.lanes[0]!.cards.some((c) => c.title === 'The app itself'));
    assert.match(words(a), /Any other app can start one part of it: Share/u);
    assert.ok(!a.paths.some((p) => /REFRESH/u.test(p.title)), 'the system doesn’t send the app’s own signals');
  });

  it('follows only what happens by itself, and says where else it can go', async () => {
    const method = (owner: string, name: string): Made => ({ id: `${owner}.${name}`, kind: 'managed-method', declaringType: owner, name, ilSize: null, pinvoke: false, entryPoint: false });
    const nodes = [pkg, part('com.example.app.Start', { launcher: true, exported: true, intentActions: ['android.intent.action.MAIN'] }), part('com.example.app.Home', {}), part('com.example.app.Settings', {}), method('com.example.app.Start', 'onCreate'), method('com.example.app.Home', 'onOptionsItemSelected')];
    const a = await app('android', nodes, [link('com.example.app.Start', 'contains', 'com.example.app.Start.onCreate'), link('com.example.app.Home', 'contains', 'com.example.app.Home.onOptionsItemSelected'),
      link('com.example.app.Start.onCreate', 'invokes', 'com.example.app.Home'), link('com.example.app.Home.onOptionsItemSelected', 'invokes', 'com.example.app.Settings')]);
    assert.deepEqual(a.paths[0]!.steps.map((s) => plainText(s.text)), ['Tapping the icon opens Start', 'Start opens Home', 'From there it can open Settings']);
  });

  it('doesn’t say that permissions it doesn’t know are granted without asking', async () => {
    const a = await app('android', [pkg, ...['android.permission.INTERNET', 'android.permission.health.READ_BLOOD_PRESSURE', 'com.termux.permission.RUN_COMMAND', 'android.permission.FOREGROUND_SERVICE', 'android.permission.FOREGROUND_SERVICE_LOCATION', 'com.example.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'].map(permission)]);
    assert.deepEqual(card(a, 'Asks the user first'), ['read health data: blood pressure']);
    assert.deepEqual(card(a, 'Not known to this site'), ['com.termux.permission.RUN_COMMAND']);
    const granted = card(a, 'Granted on install')!;
    assert.equal(new Set(granted).size, 3);
    assert.match(words(a), /^It asks for five permissions/mu);
  });

  it('leaves addresses the app opens itself for out of the warning, and never hides an open part behind a library’s name', async () => {
    const address = (value: string): Made => ({ id: value, kind: 'endpoint', endpointKind: 'network', value, mechanism: 'string-literal', at: 'classes.dex' });
    const a = await app('android', [pkg, part('com.google.android.gms.update.UploadService', { componentType: 'service', exported: true }), part('com.example.app.Open', { exported: true, opens: ['http://known.example'] }), address('http://known.example/x'), address('http://other.example/x')]);
    assert.match(checks(a), /^Addresses without encryption: http:\/\/other\.example\/x starts with http/mu);
    assert.match(checks(a), /Parts any app can open: .*UploadService/u);
  });
});

describe('a bridge function that does several things', () => {
  it('is one path through all of them, in the order they’re written', async () => {
    const channel = (name: string): Made => ({ id: name, kind: 'ipc-channel', channel: name, channelExpression: null, resolution: 'literal', usages: [{ side: 'renderer', operation: 'invoke' }] });
    const handler = (name: string): Made => ({ id: `h:${name}`, kind: 'ipc-handler', side: 'main', operation: 'handle', channel: name, channelExpression: null, handlerKind: 'inline-function' });
    const by = (id: string, line: number, relation: 'invokes' | 'handles' = 'invokes') => ({ ...link('api', relation, id, { operation: relation === 'invokes' ? 'invoke' : 'on', side: 'renderer', pairingBasis: 'electron-call-path files.pick (candidate)' }), evidence: evidence('preload.js', line) });
    const a = await app('electron', [{ id: 'f', kind: 'file', path: 'main.js', fileKind: 'javascript', bytes: 1, parseStatus: 'complete', analysisIssue: null }, { id: 'api', kind: 'bridge-api', apiKey: 'files', world: 'main', members: ['pick', 'group', 'group.save'], unknownMemberCount: 0, at: 'preload.js' },
      channel('file:load'), channel('dialog:open'), channel('done'), handler('dialog:open'), handler('file:load')], [by('done', 9, 'handles'), by('file:load', 5), by('dialog:open', 4), link('h:dialog:open', 'handles', 'dialog:open'), link('h:file:load', 'handles', 'file:load')]);
    assert.equal(a.paths.length, 1);
    assert.deepEqual(a.paths[0]!.steps.map((s) => plainText(s.text)), ['The preload script sends dialog:open and waits for the answer', 'The main process answers dialog:open', 'The preload script sends file:load and waits for the answer', 'The main process answers file:load', 'files.pick() listens for done']);
    assert.match(words(a), /offers pick\(\) and group\.save\(\)/u, 'a group of functions isn’t one');
  });
});

describe('big programs', () => {
  /** Well under what a page may take; the old code took half a minute. */
  const quick = async (make: () => Promise<unknown>) => { const t = performance.now(); await make(); const ms = performance.now() - t; assert.ok(ms < 6_000, `${ms.toFixed(0)} ms`); };
  it('don’t take the square of their size', async () => {
    await quick(async () => {
      const nodes: Made[] = []; const edges: StudioEdge[] = [];
      for (let i = 0; i < 1_000; i++) {
        nodes.push({ id: `T${i}`, kind: 'managed-type', fullName: `App.T${i}`, namespace: 'App', name: `T${i}`, fields: [], compilerGenerated: false });
        for (let j = 0; j < 10; j++) nodes.push({ id: `T${i}.M${j}`, kind: 'managed-method', declaringType: `App.T${i}`, name: `M${j}`, ilSize: 1, pinvoke: false, entryPoint: i === 0 && j === 0 }, { id: `T${i}.M${j}g`, kind: 'managed-method', declaringType: `App.T${i}/<M${j}>d__0`, name: 'MoveNext', ilSize: 1, pinvoke: false, entryPoint: false });
        edges.push(link('T0.M0', 'calls', `T${i}.M1`));
      }
      await app('dotnet', nodes, edges);
    });
    await quick(async () => {
      const base = project('tiny-linux.rea-7.2.0.json');
      const nodes = Array.from({ length: 12_000 }, (_, i): Made => ({ id: `f${i}`, kind: 'native-function', name: `FUN_${i}`, address: String(i), entryPoint: false }));
      const edges = nodes.flatMap((_, i) => (i > 4_000 ? [link(`f${i}`, 'calls', `f${i % 4_000}`), link(`f${i % 4_000}`, 'calls', `f${(i * 7) % 4_000}`)] : []));
      await draw({ ...base, nodes: nodes.map((n) => ({ label: n.id, origin: { source: 'rea' }, evidence: [], ...n }) as unknown as StudioNode), edges });
    });
  });
});
