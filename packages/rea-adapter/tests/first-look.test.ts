// A map from an app's own files alone. For a small app it has to say what REA says, and it may never claim more than
// the files show.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { StudioNode, StudioNodeKind, StudioProject } from '@rea-studio/schema';
import { asarFiles, type ListedFiles } from '../src/excerpts.js';
import { firstLook } from '../src/first-look.js';
import { toStudioProject } from '../src/index.js';
import { LIMITS } from '../src/js/app.js';
import { sourcesIn } from '../src/originals.js';

const fixture = (path: string) => readFileSync(new URL(`../../../../fixtures/${path}`, import.meta.url));
const files = (all: Record<string, string>): ListedFiles => ({ list: () => Object.entries(all).map(([path, text]) => ({ path, bytes: text.length, beside: false })), read: async (f) => all[f] ?? null });
const look = async (all: Record<string, string>, room?: number) => (await firstLook(files(all), { name: 'app.asar', sha256: 'a'.repeat(64), format: 'asar' }, { room }))!;
const ofKind = <K extends StudioNodeKind>(p: StudioProject, kind: K) => p.nodes.filter((n): n is Extract<StudioNode, { kind: K }> => n.kind === kind);
/** Links as a reader would say them, whatever the ids. */
const links = (p: StudioProject) => {
  const name = new Map(p.nodes.map((n) => [n.id, n.kind === 'file' && !n.path ? 'the app' : 'path' in n && n.path ? n.path : n.kind === 'external-module' ? n.specifier.replace(/^node:/u, '') : n.kind === 'window' ? 'window' : `${n.kind} ${n.label}`]));
  return new Set(p.edges.map((e) => `${name.get(e.source)} ${e.relation} ${name.get(e.target)}${e.details.member ? ` ${e.details.member}` : ''}`));
};

describe('a first look at an app', () => {
  it('finds in a small app what REA finds, and tells whose reading it is', async () => {
    const bytes = fixture('sample-apps/tiny-electron.asar');
    const app = await asarFiles(async (at, n) => (at + n > bytes.length ? null : bytes.subarray(at, at + n)));
    const mine = (await firstLook(app, { name: 'app.asar', sha256: 'x', format: 'asar' }))!;
    const rea = toStudioProject(JSON.parse(fixture('samples/tiny-electron.asar.rea-7.2.0.json').toString()), { reaVersion: '7.2.0' });
    assert.deepEqual([mine.target.name, mine.target.version, mine.target.appKind], [rea.target.name, rea.target.version, 'electron']);
    for (const [kind, say] of [
      ['ipc-channel', (n: any) => n.channel], ['ipc-handler', (n: any) => `${n.side} ${n.operation} ${n.channel}`], ['bridge-api', (n: any) => `${n.apiKey} ${[...n.members].sort()}`],
      ['window', (n: any) => `${n.sourcePath} ${n.preloadPath}`], ['process', (n: any) => `${n.role} ${n.path}`],
    ] as [StudioNodeKind, (n: StudioNode) => string][]) assert.deepEqual([...new Set(ofKind(mine, kind).map(say))].sort(), [...new Set(ofKind(rea, kind).map(say))].sort(), kind);
    // REA also pairs senders with handlers, and has several records for one file. The rest is all there.
    const has = links(mine);
    assert.deepEqual([...links(rea)].filter((l) => !has.has(l) && !/ipc-handler (?:notes|app)|^package\.json|^(\S+) (?:contains|maps_to) \1$/u.test(l)), []);
    assert.ok(mine.nodes.every((n) => n.origin.source === 'studio-heuristic'));
    assert.equal(mine.analysis.engine.package, 'rea-for-web');
    assert.equal(mine.analysis.coverage.status, 'complete');
    assert.ok(mine.excerpts!.some((e) => e.text.includes('fs.writeFileSync')));
    assert.deepEqual([mine.ipcSummary.literalChannels, mine.ipcSummary.mainHandlers, mine.ipcSummary.pairedRendererTransmissions], [3, 3, 3]);
  });

  it('finds the page a window shows, however that’s written', async () => {
    const page = '<script src="./page.js"></script>';
    const written = {
      'loadFile("ui/one.html")': 'ui/one.html', 'loadFile(path.join(__dirname, "../ui/one.html"))': 'ui/one.html', 'loadURL(`file://${__dirname}/../ui/one.html?x=1#y`)': 'ui/one.html',
      'loadURL(url.format({ pathname: path.join(__dirname, "../ui/one.html"), protocol: "file:", slashes: true }))': 'ui/one.html', 'loadURL(url.pathToFileURL(path.join(__dirname, "../ui/one.html")).href)': 'ui/one.html',
      'loadURL("https://example.com/ui/one.html")': null, 'loadFile("gone.html")': null, 'loadURL(process.argv[2])': null,
    };
    for (const [call, shown] of Object.entries(written)) {
      const p = await look({ 'package.json': '{"main":"src/main.js"}', 'src/main.js': `const { BrowserWindow } = require('electron'); const path = require('path'); const url = require('url');\nconst win = new BrowserWindow({}); win.${call};`, 'ui/one.html': page, 'ui/page.js': 'x()' });
      assert.deepEqual([...links(p)].filter((l) => l.startsWith('src/main.js loads')), shown ? [`src/main.js loads ${shown}`] : [], call);
    }
  });

  it('opens a bridge that a function puts together, and stays silent where that can go more than one way', async () => {
    const members = async (make: string) => {
      const p = await look({ 'package.json': '{"main":"main.js"}', 'main.js': 'const { BrowserWindow } = require("electron"); new BrowserWindow({ webPreferences: { preload: __dirname + "/preload.js" } })', 'preload.js': `const { contextBridge, ipcRenderer } = require("electron"); ${make} contextBridge.exposeInMainWorld("api", create(ipcRenderer, 1))` });
      return ofKind(p, 'bridge-api').map((n) => [...n.members].sort());
    };
    const api = '{ save(text) { return ipc.invoke("save", text) }, host: { open(url) {} } }';
    for (const make of [`function create(ipc) { return ${api} }`, `function create(ipc) { const log = 1; const all = ${api}; return all }`, `const create = (ipc, x) => { let all = ${api}; for (const k of [1]) { log(k) } return x && (all.more = 1), all };`, `function create(ipc, x) { if (!x) return; const all = ${api}; return all }`])
      assert.deepEqual(await members(make), [['host.open', 'save']], make);
    for (const make of [`function create(ipc, x) { if (x) { return {} } const all = ${api}; return all }`, `async function create(ipc) { const all = ${api}; return all }`]) assert.deepEqual(await members(make), [[]], make);
  });

  it('lists everything that was shipped, and marks every original file so that versions can be told apart', async () => {
    const map = (contents: (string | null)[]) => JSON.stringify({ version: 3, sources: contents.map((_, i) => `webpack:///./src/${'abc'[i]}.ts`), sourcesContent: contents, names: [], mappings: 'AAAA' });
    const app = (contents: (string | null)[]) => look({ 'package.json': '{"main":"main.js"}', 'main.js': 'x()\n//# sourceMappingURL=main.js.map', 'main.js.map': map(contents), 'logo.png': 'png!', ...Object.fromEntries(Array.from({ length: 61 }, (_, i) => [`node_modules/dep/lib/${i}.js`, 'ab'])) });
    const [one, two] = [await app(['let a;\nlet b;\n', 'x', null]), await app(['let a;\r\nlet b;\r\n', 'y', null])];
    const prints = (p: StudioProject) => ofKind(p, 'source-file').map((n) => [n.path, n.lines, n.print]);
    assert.deepEqual(prints(one).map(([path, lines]) => [path, lines]), [['src/a.ts', 2], ['src/b.ts', 1], ['src/c.ts', undefined]]);
    assert.equal(prints(one)[0]![2], prints(two)[0]![2], 'how lines end says nothing about what’s in them');
    assert.notEqual(prints(one)[1]![2], prints(two)[1]![2]);
    // Its own scripts too. What packages hold is their business.
    const marked = ofKind(one, 'file').filter((f) => f.print).map((f) => f.path);
    assert.deepEqual([marked, ofKind(one, 'file').find((f) => f.path === 'main.js')!.print], [['main.js'], ofKind(two, 'file').find((f) => f.path === 'main.js')!.print]);
    assert.deepEqual((await sourcesIn('main.js.map', { read: async () => map(['let a;', null]) })).map((s) => [s.file, s.name, s.text]), [['src/a.ts', 'webpack:///./src/a.ts', 'let a;'], ['src/b.ts', 'webpack:///./src/b.ts', null]]);
    assert.deepEqual(await sourcesIn('main.js.map', { read: async () => 'no map' }), []);
    assert.deepEqual(one.contents!.map((f) => [f.path, f.files ?? 1]).sort(), [['logo.png', 1], ['main.js', 1], ['main.js.map', 1], ['node_modules/dep/lib/', 61], ['package.json', 1]]);
    assert.equal(one.contents!.find((f) => f.files)!.bytes, 122);
  });

  it('says which files it had no room for, and never takes a package’s code for the app’s', async () => {
    const ipc = (name: string) => `require('electron').ipcMain.handle('${name}', () => {});`;
    const p = await look({
      'package.json': '{"name":"x","main":"main.js"}', 'main.js': ipc('mine'), 'big.js': `${ipc('big')}${'x();'.repeat(500)}`, 'broken.js': `${ipc('broken')} } }`,
      'node_modules/dep/index.js': ipc('dep'), 'node_modules/dep/package.json': '{"name":"dep","version":"1.2.3"}', 'vendor/sdk/package.json': '{"name":"sdk","version":"1.0.0"}', 'vendor/sdk/index.js': ipc('sdk'),
      'lib/package.json': '{"type":"module"}', 'lib/own.js': ipc('own'),
    }, 1_500);
    assert.deepEqual(ofKind(p, 'ipc-channel').map((n) => n.channel).sort(), ['mine', 'own']);
    assert.deepEqual(ofKind(p, 'file').filter((f) => f.analysisIssue).map((f) => `${f.path} ${f.analysisIssue!.category}`).sort(), ['big.js resource_constraint', 'broken.js syntax'], 'what isn’t JavaScript didn’t run out of room');
    assert.deepEqual([p.analysis.coverage.status, p.analysis.filesWithAnalysisIssues], ['partial', 2]);
    assert.deepEqual(ofKind(p, 'package').map((n) => `${n.name} ${n.version}`).sort(), ['dep 1.2.3', 'sdk 1.0.0', 'x null']);
    // An app may live in a folder that calls itself a package. Then that is the app.
    const inside = await look({ 'package.json': '{"main":"app/main.js"}', 'app/package.json': '{"name":"inner","version":"1.0.0"}', 'app/main.js': ipc('inner') });
    assert.deepEqual(ofKind(inside, 'ipc-channel').map((n) => n.channel), ['inner']);
  });

  it('reads all of an app in many small files, and says what it left out of one with too many', async () => {
    const all: Record<string, string> = { 'package.json': '{"main":"main.js"}', 'main.js': 'require("electron")' };
    for (let i = 0; i < 900; i++) all[`src/${i}.js`] = `require('electron').ipcMain.handle('message-${i}', () => {});`;
    const from = performance.now();
    const p = await look(all);
    assert.deepEqual([ofKind(p, 'ipc-channel').length, p.analysis.coverage.status], [900, 'complete']);
    assert.ok(performance.now() - from < 10_000);
    const { files: most } = LIMITS;
    LIMITS.files = 100;
    try {
      const less = await look(all);
      assert.deepEqual([less.analysis.coverage.status, less.analysis.filesWithAnalysisIssues, ofKind(less, 'file').filter((f) => f.analysisIssue).length], ['partial', 801, 801]);
    } finally { LIMITS.files = most; }
  });

  it('names the servers in its code, and tells those it’s seen to ask from those that are only written there', async () => {
    const address = (p: StudioProject) => ofKind(p, 'endpoint').map((e) => `${e.mechanism} ${e.value}`).sort();
    const main = `const { net } = require('electron');
      const SERVER = process.env.SERVER || 'https://api.notes.test/v1';
      const UPDATES = process.env.BETA ? 'https://beta.notes.test/updates' : 'https://notes.test/updates';
      net.fetch(SERVER + '/login'); net.fetch(UPDATES);
      const links = { help: 'https://help.notes.test/start?from=app', user: (id) => \`https://social.test/u/\${id}\`, schema: 'http://json-schema.org/draft-07/schema#', svg: 'http://www.w3.org/2000/svg', docs: 'https://example.com/docs', pattern: 'https://%s/x' };
      // "https://in-a-remark.test/x" is written there too.`;
    const p = await look({ 'package.json': '{"main":"main.js"}', 'main.js': main, 'quiet.js': 'export const site = "https://quiet.test";', 'node_modules/dep/index.js': 'module.exports = "https://dep.test/x"' });
    assert.deepEqual(address(p), [
      'call:net.fetch https://api.notes.test/v1/login', 'call:net.fetch https://beta.notes.test/updates', 'call:net.fetch https://notes.test/updates',
      'string-literal https://help.notes.test/start', 'string-literal https://in-a-remark.test/x', 'string-literal https://quiet.test', 'string-literal https://social.test/u/…',
    ]);
    const help = ofKind(p, 'endpoint').find((e) => e.value.includes('help'))!;
    const at = help.evidence[0]!.location!;
    assert.ok(at.kind === 'source-range' && main.split('\n')[at.start.line - 1]!.slice(at.start.column).startsWith("'https://help.notes.test"));
    // A list of a thousand pictures on one server is one server.
    const many = await look({ 'package.json': '{"main":"main.js"}', 'main.js': `require("electron"); x(${JSON.stringify(Array.from({ length: 1_000 }, (_, i) => `https://cdn.test/${i}.png`))}, 'https://other.test/')` });
    assert.equal(ofKind(many, 'endpoint').length, 21);
  });

  it('doesn’t take an address that only helps to take a path apart for a server', async () => {
    const p = await look({ 'package.json': '{"main":"main.js"}', 'main.js': 'const query = (u) => new URL(u, "http://s.io").search.slice(1); const real = new URL(path, "https://notes.app").href;' });
    assert.deepEqual(ofKind(p, 'endpoint').map((n) => n.value), ['https://notes.app']);
  });

  it('keeps a bridge whose contents it can’t work out, and knows Node.js’s database from the package', async () => {
    const p = await look({ 'package.json': '{"main":"main.js"}', 'main.js': 'new (require("electron").BrowserWindow)({ webPreferences: { preload: __dirname + "/preload.js" } }); const { DatabaseSync } = require("node:sqlite"); new DatabaseSync("x");', 'preload.js': 'const { contextBridge } = require("electron"); contextBridge.exposeInMainWorld("client", make(window));', 'other.js': 'require("electron"); require("sqlite")' });
    assert.deepEqual(ofKind(p, 'bridge-api').map((b) => [b.apiKey, b.members]), [['client', []]]);
    assert.deepEqual(ofKind(p, 'external-module').map((m) => m.specifier).filter((s) => s.includes('sqlite')).sort(), ['node:sqlite', 'sqlite']);
  });

  it('lists the files its source maps say it was made from', async () => {
    const map = JSON.stringify({ version: 3, sources: ['webpack:///./src/a.ts', 'webpack:///./src/b.ts', 'webpack:///webpack/bootstrap', null], sourcesContent: ['let a', null], mappings: '' });
    const p = await look({ 'package.json': '{"main":"main.js"}', 'main.js': 'a()', 'main.js.map': map, 'other.js.map': 'nonsense' });
    assert.deepEqual(ofKind(p, 'source-file').map((n) => [n.path, n.contentAvailable, n.sourceMapPath]), [['src/a.ts', true, 'main.js.map'], ['src/b.ts', false, 'main.js.map']]);
    assert.ok(links(p).has('main.js maps_to main.js.map') && links(p).has('main.js.map contains src/a.ts'));
  });

  it('takes whatever an archive says without falling over', async () => {
    assert.equal(await firstLook(files({ 'package.json': '{}', 'a.txt': 'x' }), { name: 'x', sha256: 'x', format: 'asar' }), null);
    for (const pkg of ['', 'null', '[]', '{"main":["x"],"name":{},"version":3}', '{"main":"../../etc/passwd"}', '{"main":"__proto__"}']) {
      const p = await look({ 'package.json': pkg, 'index.js': 'require("electron").app.quit()', '__proto__/constructor.js': 'x()', 'a.html': '<script src="//evil.example/x.js"></script><script src=../../../x.js></script>'.repeat(3) });
      assert.equal(p.target.name, 'app.asar', pkg);
      assert.ok(ofKind(p, 'file').some((f) => f.path === '__proto__/constructor.js'));
      assert.equal(new Set(p.nodes.map((n) => n.id)).size, p.nodes.length, 'every id once');
      assert.equal(new Set(p.edges.map((e) => e.id)).size, p.edges.length);
      const ids = new Set(p.nodes.map((n) => n.id));
      assert.ok(p.edges.every((e) => ids.has(e.source) && ids.has(e.target)));
    }
    // A page that opens a thousand script tags and closes none.
    const slow = performance.now();
    await look({ 'package.json': '{}', 'index.js': 'x()', 'a.html': '<script '.repeat(200_000) });
    assert.ok(performance.now() - slow < 5_000);
  });
});
