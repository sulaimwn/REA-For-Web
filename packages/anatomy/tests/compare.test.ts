// Two versions side by side. What only seems to differ, because a build tool made up a name or a map holds just a part,
// may not be told as a change.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import type { InstallerAct, StudioNode, StudioProject } from '@rea-studio/schema';
import { cantTell, changesText, changeWords, compareMaps, compareVersions, doubtsAbout, tellChanges, turned, type Comparison } from '../src/compare.js';
import { prepareAnatomy } from '../src/index.js';
import { project } from './apps.js';

type Made = { kind: StudioNode['kind'] } & Record<string, unknown>;
type Extra = { version?: string; sha256?: string; name?: string; reader?: string; partly?: boolean; shortened?: StudioProject['analysis']['shortened'] } & Partial<Pick<StudioProject, 'contents' | 'around' | 'findings'>>;
const base = project('tiny-electron.asar.rea-7.2.0.json');
/** A map with only these parts in it, made by this site. */
function app(kind: StudioProject['target']['appKind'], nodes: Made[], { version = '1.0.0', sha256 = version, name = 'notes', reader = '2', partly = false, shortened, contents, around, findings = [] }: Extra = {}): StudioProject {
  return {
    ...base, id: sha256, target: { name, version, sha256, format: 'asar', appKind: kind }, edges: [], findings, ...(contents ? { contents } : {}), ...(around ? { around } : {}),
    analysis: { ...base.analysis, engine: { package: 'rea-for-web', version: reader, operation: 'first-look' }, coverage: { ...base.analysis.coverage, status: partly ? 'partial' : 'complete' }, ...(shortened ? { shortened } : {}) },
    nodes: nodes.map((n, i) => ({ id: `${version} ${i}`, label: String(i), origin: { source: 'studio-heuristic', heuristic: 'first-look', basis: '' }, evidence: [], ...n }) as unknown as StudioNode),
  };
}
const said = (c: Comparison, id: string) => {
  const s = c.sections.find((x) => x.id === id);
  return s ? { added: s.added.map((x) => x.label), gone: s.gone.map((x) => x.label), changed: s.changed.map((x) => `${x.label}: ${changeWords(x)}`) } : null;
};
const message = (channel: string): Made => ({ kind: 'ipc-channel', channel, channelExpression: null, usages: [] });
const script = (path: string, bytes = 2048, print?: string, fileKind = 'javascript'): Made => ({ kind: 'file', path, fileKind, bytes, parseStatus: 'complete', analysisIssue: null, ...(print ? { print } : {}) });
const source = (path: string, lines?: number, print?: string): Made => ({ kind: 'source-file', path, originalName: path, sourceMapPath: 'main.js.map', contentAvailable: lines !== undefined, ...(lines === undefined ? {} : { lines, print }) });
const setting = (name: string): Made => ({ kind: 'storage', name, mechanism: 'localStorage', storageKind: 'local-storage', operations: [] });
const address = (value: string, mechanism = 'call:fetch'): Made => ({ kind: 'endpoint', value, mechanism, assessment: { verdict: 'plausible', heuristic: 'endpoint-shape', basis: '' } });

describe('two versions of an app', () => {
  before(async () => { for (const kind of ['electron', 'android', 'dotnet', 'native'] as const) await prepareAnatomy(kind); });

  it('says what’s new, gone and changed, and where to find it', () => {
    const [a, b] = [app('electron', [message('save'), message('old'), setting('theme'), address('https://notes.app/v1')]), app('electron', [message('save'), message('share'), setting('theme'), setting('locale'), address('https://notes.app/v2')], { version: '1.1.0' })];
    const c = compareMaps(a, b);
    assert.deepEqual(said(c, 'messages'), { added: ['share'], gone: ['old'], changed: [] });
    assert.deepEqual(said(c, 'stored'), { added: ['locale'], gone: [], changed: [] });
    assert.deepEqual(said(c, 'addresses'), { added: ['notes.app/v2'], gone: ['notes.app/v1'], changed: [] });
    assert.deepEqual([c.sections.find((s) => s.id === 'messages')!.added[0]!.ids, c.sections.find((s) => s.id === 'messages')!.gone[0]!.ids], [['1.1.0 1'], ['1.0.0 1']]);
    assert.deepEqual([c.isSame, c.isOneApp, c.shared, c.before.version, c.after.version], [false, true, 3, '1.0.0', '1.1.0']);
    assert.match(changesText(c), /^notes 1\.0\.0 -> notes 1\.1\.0\n\nNew: one web address, one message between page and app and one place where data is stored\.\nGone: one web address and one message between page and app\.\n/u);
    assert.match(changesText(c), /\nMessages between page and app\n\+ share\n- old\n/u);
  });

  it('turned round, says the same the other way', () => {
    const [a, b] = [app('electron', [message('old'), source('src/a.ts', 10, 'x')]), app('electron', [message('new'), source('src/a.ts', 12, 'y')], { version: '2.0.0' })];
    const strip = (c: Comparison) => JSON.parse(JSON.stringify(c)) as Comparison;
    assert.deepEqual(strip(turned(compareMaps(a, b))), strip(compareMaps(b, a)));
    assert.deepEqual(strip(turned(turned(compareMaps(a, b)))), strip(compareMaps(a, b)));
  });

  it('tells which original files were worked on, the most changed first', () => {
    const c = compareMaps(app('electron', [source('src/a.ts', 100, 'a1'), source('src/b.ts', 10, 'b1'), source('src/c.ts', 5, 'c1'), source('src/same.ts', 5, 's'), source('src/untold.ts')]),
      app('electron', [source('src/a.ts', 101, 'a2'), source('src/b.ts', 50, 'b2'), source('src/c.ts', 5, 'c2'), source('src/same.ts', 5, 's'), source('src/untold.ts', 9, 'u'), source('src/d.ts', 1, 'd')], { version: '1.0.1' }));
    assert.deepEqual(said(c, 'sources'), { added: ['src/d.ts'], gone: [], changed: ['src/b.ts: 10 lines → 50 lines', 'src/a.ts: 100 lines → 101 lines', 'src/c.ts: 5 lines, edited'] });
    assert.deepEqual(tellChanges(c), ['Of the original files it was built from, 1 is new and 3 were changed.']);
  });

  it('sees an edit that a file’s size hides, and says where both texts are', () => {
    const page: Made = { kind: 'process', role: 'renderer', path: 'index.html', declaredPath: 'index.html', mechanism: 'html-script-entrypoint' };
    const c = compareMaps(app('electron', [script('main.js', 2048, 'a'), script('few.js', 2048), script('same.js', 2048, 's'), page, script('index.html', 900, 'p', 'html'), script('manual/a.html', 900, 'm', 'html'), source('src/a.ts', 3, '1')]),
      app('electron', [script('main.js', 2048, 'b'), script('few.js', 2050), script('same.js', 2048, 's'), page, script('index.html', 900, 'q', 'html'), script('manual/a.html', 900, 'n', 'html'), source('src/a.ts', 4, '2')], { version: '1.0.1' }));
    assert.deepEqual(said(c, 'files'), { added: [], gone: [], changed: ['few.js: 2 KB, edited', 'main.js: 2 KB, edited', 'index.html: 1 KB, edited'] });
    const [file, original] = ['files', 'sources'].map((id) => c.sections.find((s) => s.id === id)!.changed.at(-1)!);
    assert.deepEqual([file!.wasText, file!.text, original!.wasText, original!.text], [{ file: 'index.html' }, { file: 'index.html' }, { file: 'src/a.ts', map: 'main.js.map' }, { file: 'src/a.ts', map: 'main.js.map' }]);
  });

  it('knows a package in a bundle by the files both versions use', () => {
    const at = (name: string, file: string) => `node_modules/${name}/${file}`;
    const c = compareMaps(app('electron', [source(at('left', 'a.js'), 3, '1'), source(at('left', 'b.js'), 3, '2'), source(at('right', 'a.js'), 3, '1'), source('node_modules/.pnpm/pad@1.0.0/node_modules/pad/index.js', 1, '1')]),
      // One more file of `left` is in use, and `right` is another version of itself.
      app('electron', [source(at('left', 'a.js'), 3, '1'), source(at('left', 'c.js'), 3, '9'), source(at('right', 'a.js'), 3, '5'), source('node_modules/.pnpm/pad@1.2.0/node_modules/pad/index.js', 1, '1')], { version: '1.0.1' }));
    assert.deepEqual(said(c, 'libraries'), { added: [], gone: [], changed: ['right: another version', 'pad: 1.0.0 → 1.2.0'] });
    assert.equal(said(c, 'sources'), null, 'a package’s files are its own business');
  });

  it('isn’t taken in by names that every build makes up anew', () => {
    const c = compareMaps(app('electron', [script('main.3f9a1c2e.js'), script('assets/shared-C8mmSgEa.js'), script('assets/sdk-sbSObNNI.js'), script('4711.js'), script('chunk-ABCDEFGH.js'), message('$ipc_7dd813ba-e0f6-6ace-4e6e-1550193ff085_save'), script('ui/mainView.js'), script('ui/renderer.js')]),
      app('electron', [script('main.77aa00bb.js'), script('assets/shared-Bwy-Amhb.js'), script('assets/sdk-Do7zjLHg.js'), script('4822.js'), script('chunk-IJKLMNOP.js'), message('$ipc_3f13577c-9cdc-c6fe-240c-f6c2c261bb56_save'), script('ui/pageView.js'), script('ui/settings.js')], { version: '1.0.1' }));
    assert.deepEqual(c.sections.map((s) => s.id), ['files']);
    assert.deepEqual(said(c, 'files'), { added: ['ui/pageView.js', 'ui/settings.js'], gone: ['ui/mainView.js', 'ui/renderer.js'], changed: [] });
  });

  it('counts the pieces of a bundle that look alike together, whatever they’re called', () => {
    const pieces = (names: string[], bytes: number) => names.map((n) => script(`build/chunk-${n}.js`, bytes));
    const c = compareMaps(app('electron', pieces(['bbozeimx', 'bgnqnpyu', 'bnmdfnds', 'abzwzgbq'], 1024)), app('electron', pieces(['cbozeimx', 'cgnqnpyu', 'cnmdfnds', 'cbzwzgbq', 'dajycylk'], 1024), { version: '1.0.1' }));
    assert.deepEqual(said(c, 'files'), { added: [], gone: [], changed: ['build/chunk-*.js: 4 files, 4 KB → 5 files, 5 KB'] });
  });

  it('names what the new files are about, by words that aren’t all over the app already', () => {
    const old = ['app', 'menu', 'dialog', 'list-dialog', 'edit-dialog', 'about-dialog', 'store', 'user', 'window', 'theme'].map((n) => source(`src/${n}.ts`, 5, n));
    const added = ['worktree-list', 'worktree-dialog', 'add-worktree', 'copilot-dialog', 'copilot-store', 'copilot-error', 'delete-dialog'].map((n) => source(`src/${n}.ts`, 5, n));
    const c = compareMaps(app('electron', old), app('electron', [...old, ...added], { version: '1.1.0' }));
    assert.deepEqual(tellChanges(c), ['Of the original files it was built from, 7 are new.', 'Names say what the new ones are about: 3 have “worktree” in them and 3 have “copilot”.']);
  });

  it('puts what a phone app can do now first', () => {
    const permission = (name: string): Made => ({ kind: 'android-permission', name, maxSdkVersion: null });
    const c = compareMaps(app('android', [permission('android.permission.INTERNET')]), app('android', [permission('android.permission.INTERNET'), permission('android.permission.CAMERA'), permission('android.permission.VIBRATE'),
      { kind: 'external-member', name: 'x', declaringType: 'y', parameterTypes: [], returnType: null, feature: 'location' }], { version: '2' }));
    assert.deepEqual(tellChanges(c).map((t) => t.split(':')[0]), ['It asks the user for one more thing', 'Its code now also finds out where the phone is.']);
    assert.deepEqual(tellChanges(turned(c)).map((t) => t.split(' ').slice(0, 4).join(' ')), ['It no longer asks', 'No code was found']);
  });

  it('only counts what a map can’t hold all of', () => {
    const fn = (name: string): Made => ({ kind: 'native-function', name, address: name, entryPoint: false });
    const functions = (count: number): StudioProject['findings'] => [{ category: 'functions', status: 'found', count, unresolvedCount: 0, coverage: 'partial', notes: [] }];
    const [a, b] = [app('native', [fn('open_file')], { findings: functions(900), partly: true }), app('native', [fn('save_file')], { version: '2', findings: functions(950), partly: true })];
    const c = compareMaps(a, b);
    assert.deepEqual([said(c, 'functions'), said(c, 'made')], [null, { added: [], gone: [], changed: ['Functions found: 900 → 950'] }]);
    assert.deepEqual(doubtsAbout(c), ['An app this big has more functions than a map shows, so those are only counted here.']);
    assert.deepEqual(tellChanges(c), ['Of what could be compared, nothing is new or gone. Its size or its numbers changed.']);
    // With all of them there, they can be held against each other.
    const whole = compareMaps(app('native', [fn('open_file'), fn('FUN_401000')], { findings: functions(2) }), app('native', [fn('save_file'), fn('FUN_402000')], { version: '2', findings: functions(2) }));
    assert.deepEqual(said(whole, 'functions'), { added: ['save_file'], gone: ['open_file'], changed: [] });
  });

  it('says what may make two maps differ although the apps don’t', () => {
    const doubts = (a: Extra, b: Extra, kind: StudioProject['target']['appKind'] = 'electron') => doubtsAbout(compareMaps(app('electron', [message('a')], a), app(kind, [message('b')], { version: '2', ...b }))).map((d) => d.split(/[.,]/u)[0]);
    assert.deepEqual(doubts({}, {}), []);
    assert.deepEqual(doubts({}, { name: 'painter' }), ['These look like two different apps']);
    assert.deepEqual(doubts({}, {}, 'javascript'), ['These look like two different apps']);
    assert.deepEqual(doubts({ name: 'notes-1.2.exe' }, { name: 'Notes-2.0.exe' }), []);
    assert.deepEqual(doubts({ reader: '1' }, {}), ['Two releases of this site made these maps']);
    assert.deepEqual(doubts({ partly: true }, {}), ['The older one wasn’t read in full']);
    assert.deepEqual(doubts({ partly: true }, { partly: true }), ['Neither was read in full']);
    assert.deepEqual(doubtsAbout(compareMaps(base, app('electron', [], { version: '9', name: base.target.name }))).map((d) => d.split('.')[0]), ['REA made one of these maps and this site made the other']);
  });

  it('knows the very same file, and two that don’t differ', () => {
    assert.deepEqual(tellChanges(compareMaps(base, base)), ['Nothing can have changed: this is the very same file.']);
    const c = compareMaps(app('electron', [message('a')]), app('electron', [message('a')], { version: '1.0.1' }));
    assert.deepEqual([c.sections, tellChanges(c)], [[], ['The two files differ, but nothing that’s compared here does.']]);
  });

  it('leads to the parts of the map that’s shown, when that’s a third one', () => {
    const c = compareMaps(app('electron', [message('a')]), app('electron', [message('b'), message('c')], { version: '2' }), { ...app('electron', [message('b')], { version: 'shown' }) });
    assert.deepEqual(c.sections[0]!.added.map((x) => [x.label, x.ids]), [['b', ['shown 0']], ['c', []]]);
  });

  it('says when machine code became something else, and what more it could do', () => {
    const addon = (print: string, bytes: number, ...names: string[]): Made => ({ kind: 'native-addon', path: 'native/tiny.node', bytes, print, borrows: { 'KERNEL32.dll': ['CloseHandle', ...names] } });
    const [a, b, c] = [app('electron', [addon('p1', 124_000, 'ReadFile')]), app('electron', [addon('p2', 4_800_000, 'ReadFile', 'CreateProcessW', 'DeleteFileW')], { version: '2' }), app('electron', [addon('p3', 124_000, 'ReadFile')], { version: '3' })];
    const grown = compareMaps(a, b);
    assert.deepEqual(said(grown, 'native-files'), { added: [], gone: [], changed: ['tiny.node: 121 KB → 4.6 MB, can now also start other programs and delete files'] });
    assert.deepEqual(tellChanges(grown), ['By the functions it borrows, tiny.node can now also start other programs and delete files.']);
    assert.deepEqual(said(turned(grown), 'native-files')!.changed, ['tiny.node: 4.6 MB → 121 KB, can no longer start other programs or delete files']);
    // Another build of the same size is another build all the same.
    assert.deepEqual(said(compareMaps(a, c), 'native-files')!.changed, ['tiny.node: another build, 121 KB']);
    assert.equal(said(compareMaps(a, { ...a, target: { ...a.target, version: '4' } }), 'native-files'), null);
  });

  it('doesn’t call it the very same when something next to it differs, or when a newer reader found more', () => {
    const [a, b] = [app('electron', [message('save')], { sha256: 'same' }), app('electron', [message('save'), { kind: 'native-addon', path: '../listener.node', bytes: 9_000 }], { sha256: 'same' })];
    const c = compareMaps(a, b);
    assert.deepEqual([c.isSame, c.isSameCode, tellChanges(c)[0]], [false, true, 'The app’s own code is the very same file. What differs lies next to it.']);
    const d = compareMaps(a, app('electron', [message('save'), message('share')], { sha256: 'same', reader: '3' }));
    assert.equal(tellChanges(d)[0], 'This is the very same file. What’s listed here was there all along: the newer map only reads more.');
    assert.deepEqual([compareMaps(a, a).isSame, tellChanges(compareMaps(a, a))], [true, ['Nothing can have changed: this is the very same file.']]);
  });

  it('only counts what a map holds a part of', () => {
    const pack = (name: string): Made => ({ kind: 'package', name, version: '1.0.0', path: `node_modules/${name}/package.json`, main: null });
    const c = compareMaps(app('electron', [pack('react')], { shortened: ['packages', 'files'] }), app('electron', [pack('vue'), message('a')], { version: '2' }));
    assert.deepEqual([said(c, 'libraries'), c.tooMany], [null, ['libraries', 'files']]);
    assert.ok(doubtsAbout(c).includes('An app this big has more libraries and packages and files of code than a map shows, so those are only counted here.'), doubtsAbout(c).join('\n'));
  });

  it('leaves out what’s in a script that the other map had no room for', () => {
    const at = (file: string) => [{ state: 'inferred', confidence: 'high', authority: 'studio-heuristic', extractor: 'code-reading', limitations: [], location: { kind: 'source-range', file, start: { line: 1, column: 0 }, end: { line: 1, column: 9 } } }];
    const big = (isRead: boolean): Made => ({ ...script('big.js'), ...(isRead ? {} : { parseStatus: null, analysisIssue: { code: 'skipped', category: 'resource_constraint', message: '', retryable: false } }) });
    const older = app('electron', [big(true), { ...message('in-big'), evidence: at('big.js') }, { ...message('in-main'), evidence: at('main.js') }]);
    const c = compareMaps(older, app('electron', [{ ...big(false), bytes: 77 }], { version: '2', partly: true }));
    assert.deepEqual([said(c, 'messages'), c.unsure, c.blind], [{ added: [], gone: ['in-main'], changed: [] }, 1, { before: 0, after: 1 }]);
    assert.deepEqual(doubtsAbout(c), ['One script of the newer one that differs wasn’t read, so something may only seem to be gone.', 'Whether one more thing is new or gone can’t be told: only one of the two maps could read where it is.']);
    assert.equal(cantTell(c, 'messages'), 'one script that’s new or was changed wasn’t read');
    // The same script as before has the same in it, read or not. No big app is ever read in full, and that's no reason to stop a build.
    const same = compareMaps(older, app('electron', [big(false)], { version: '2', partly: true }));
    assert.deepEqual([said(same, 'messages')!.gone, same.unsure, same.blind, doubtsAbout(same), cantTell(same, 'messages')], [['in-main'], undefined, undefined, [], null]);
  });

  it('doesn’t call the original files of a bundle gone when only its source map is', () => {
    const js = (path: string): Made => ({ ...script(path) });
    const source = (path: string, map: string): Made => ({ kind: 'source-file', path, originalName: path, sourceMapPath: map, contentAvailable: true, lines: 9, print: path });
    const c = compareMaps(app('electron', [js('main.js'), js('page.js'), source('src/main.ts', 'main.js.map'), source('src/page.tsx', 'page.js.map'), source('node_modules/left-pad/index.js', 'page.js.map')]),
      app('electron', [js('main.js'), js('page.js'), js('extra.js'), source('src/main.ts', 'main.js.map'), source('src/extra.ts', 'extra.js.map')], { version: '2' }));
    assert.deepEqual([said(c, 'sources'), said(c, 'libraries'), c.unsure], [{ added: ['src/extra.ts'], gone: [], changed: [] }, null, 2]);
  });

  it('knows a piece of a bundle again, whatever mark the build put into its name', () => {
    const files = (names: string[], version: string) => app('electron', names.map((n) => ({ ...script(n), bytes: 5 })), { version });
    for (const [was, is] of [['8615-3f9a1c2ed4b5.js', '9120-aa9a1c2ed4b7.js'], ['048.bundle.js', '051.bundle.js'], ['main.C8mmSg.js', 'main.Dx9pQa.js'], ['app-DxR3pQ9_aZ.js', 'app-9sR3pQ7_bX.js'], ['a.C8mmSg1x.K2mmSg1y.js', 'a.Z8mmSg1z.Q2mmSg1w.js'], ['_next/static/xT4b9QzW1nLkR7vYc2MdE/_build.js', '_next/static/aT4b9QzW1nLkR7vYc2MdZ/_build.js']]) {
      assert.equal(said(compareMaps(files([was!], '1'), files([is!], '2')), 'files'), null, was);
    }
    for (const [was, is] of [['worker.js', 'renderer.js'], ['lib.es2015.js', 'lib.es2017.js'], ['app-settings.js', 'app-worker01.js']]) assert.deepEqual(said(compareMaps(files([was!], '1'), files([is!], '2')), 'files'), { added: [is], gone: [was], changed: [] }, was);
  });

  it('leaves out classes whose names were made up when the program was built', () => {
    const type = (name: string): Made => ({ kind: 'managed-type', fullName: name, namespace: '', name, fields: [], compilerGenerated: false });
    const odd = (shift: number) => Array.from({ length: 14 }, (_, i) => type(`${String.fromCharCode(97 + (i + shift) % 26)}${String.fromCharCode(65 + (i * 7 + shift) % 26)}`));
    const c = compareMaps(app('dotnet', [...odd(0), type('NoteStore')]), app('dotnet', [...odd(5), type('NoteStore'), type('SyncService')], { version: '2' }));
    assert.deepEqual([said(c, 'classes'), c.isCut], [{ added: ['SyncService'], gone: [], changed: [] }, true]);
  });

  it('doesn’t call a bridge’s functions gone when it couldn’t read what’s in it', () => {
    const bridge = (members: string[], unknownMemberCount = 0): Made => ({ kind: 'bridge-api', apiKey: 'api', world: 'main', members, unknownMemberCount });
    const c = compareMaps(app('electron', [bridge(['save', 'load'])]), app('electron', [bridge([], 1)], { version: '2' }));
    assert.deepEqual([said(c, 'bridges'), c.unsure], [null, 2]);
    assert.equal(said(compareMaps(app('electron', [bridge(['save', 'load'])]), app('electron', [bridge([])], { version: '2' })), 'bridges'), null, 'nor when it doesn’t even know that there are some');
    assert.deepEqual(said(compareMaps(app('electron', [bridge(['save', 'load'])]), app('electron', [bridge(['save'])], { version: '2' })), 'bridges')!.gone, ['window.api.load()']);
  });

  it('knows windows by how they’re set up, wherever they’re opened', () => {
    const window = (path: string, ...set: [string, boolean][]): Made => ({ kind: 'window', sourcePath: path, preloadPath: null, webPreferences: set.map(([name, value]) => ({ name, value, status: 'literal', expression: String(value) })) });
    const [safe, open]: [string, boolean][][] = [[['contextIsolation', true], ['nodeIntegration', false]], [['contextIsolation', false], ['nodeIntegration', true]]];
    const before = app('electron', [window('main.js', ...safe!), window('main.js', ...open!)]);
    // The two change places, and a splash window comes before them.
    const c = compareMaps(before, app('electron', [window('main.js', ['sandbox', true]), window('main.js', ...open!), window('main.js', ...safe!)], { version: '2' }));
    assert.deepEqual(said(c, 'windows'), { added: ['Window with sandbox on'], gone: [], changed: [] });
    const d = compareMaps(before, app('electron', [window('main.js', ...safe!), window('main.js', ...safe!)], { version: '2' }));
    assert.deepEqual(said(d, 'windows'), { added: [], gone: ['Window with contextIsolation off, nodeIntegration on'], changed: ['Window with contextIsolation on, nodeIntegration off: one window → two windows'] });
  });

  it('finds a package inside another package, and every version of one', () => {
    const pack = (path: string, version: string): Made => ({ kind: 'package', name: path.split('node_modules/').at(-1)!, version, path: `${path}/package.json`, main: null });
    const bundled = (path: string): Made => source(path, 3, path);
    const c = compareMaps(app('electron', [pack('app/node_modules/semver', '7.5.0'), bundled('node_modules/event-stream/index.js')]),
      app('electron', [pack('app/node_modules/semver', '7.5.0'), pack('app/node_modules/tool/node_modules/semver', '5.0.0'), bundled('node_modules/event-stream/index.js'), bundled('node_modules/event-stream/node_modules/flatmap-stream/index.js')], { version: '2' }));
    assert.deepEqual(said(c, 'libraries'), { added: ['flatmap-stream'], gone: [], changed: ['semver: 7.5.0 → 5.0.0 and 7.5.0'] });
  });

  it('says what an app’s code starts to use of the computer', () => {
    const uses = (version: string, ...names: [string, string | null][]): StudioProject => {
      const p = app('electron', [script('main.js'), ...names.map(([specifier]): Made => ({ kind: 'external-module', specifier, resolution: 'external' }))], { version });
      return { ...p, edges: names.map(([, importedName], i) => ({ id: `e${i}`, source: `${version} 0`, target: `${version} ${i + 1}`, relation: 'imports', evidence: { state: 'observed', confidence: 'exact', authority: 'x', extractor: 'x', location: null, limitations: [] }, origin: { source: 'studio-heuristic', heuristic: 'x', basis: '' }, details: importedName ? { importedName } : {} })) as unknown as StudioProject['edges'] };
    };
    const c = compareMaps(uses('1', ['fs', null], ['electron', 'BrowserWindow']), uses('2', ['node:fs', null], ['child_process', null], ['electron', 'desktopCapturer'], ['https', null]));
    assert.deepEqual(said(c, 'reach'), { added: ['child_process', 'desktopCapturer', 'https'], gone: [], changed: [] });
    assert.deepEqual(tellChanges(c), ['Its code can now also start other programs and record the screen.']);
  });

  it('doesn’t hold what only one of the two says of its sources against the other', () => {
    const c = compareMaps(app('electron', [script('main.js'), source('src/a.ts', 5, 'p'), source('node_modules/react/index.js', 5, 'q')]), app('electron', [script('main.js')], { version: '2' }));
    assert.deepEqual([said(c, 'sources'), said(c, 'libraries'), c.oneSided], [null, null, 'before']);
    assert.ok(doubtsAbout(c).includes('Only the older one says what it was built from, so its original files and the packages in its bundles aren’t compared.'));
  });

  it('tells files that only moved as that, and doesn’t care where something was built', () => {
    const c = compareMaps(app('electron', [source('app/src/ui/lib/path-exists.ts', 12, 'same'), source('app/src/a.ts', 5, 'p')]), app('electron', [source('app/src/lib/path-exists.ts', 12, 'same'), source('app/src/a.ts', 5, 'p')], { version: '2' }));
    assert.deepEqual(said(c, 'sources'), { added: [], gone: [], changed: ['app/src/lib/path-exists.ts: moved from app/src/ui/lib/path-exists.ts'] });
    const built = (n: number) => app('electron', [source(`home/runner/work/notes-${n}/src/a.ts`, 5, 'p'), source(`home/runner/work/notes-${n}/src/b.ts`, 6, 'q')], { version: String(n) });
    assert.equal(said(compareMaps(built(1041), built(1042)), 'sources'), null);
  });

  it('names every server it finds, however its code writes the address down', () => {
    const c = compareMaps(app('electron', [address('https://api.notes.app/v1/save')]), app('electron', [address('https://api.notes.app/v1/', 'string-literal'), address('https://collect.tracker.net/v2/events')], { version: '2' }));
    assert.deepEqual(said(c, 'servers'), { added: ['collect.tracker.net'], gone: [], changed: [] });
    assert.deepEqual(said(compareMaps(app('android', [address('https://a.app/x')]), app('android', [address('https://a.app/y'), address('https://b.app/')], { version: '2' })), 'servers')!.added, ['b.app']);
  });

  it('tells a door that opens from one that only says so now, and what wakes an app', () => {
    const part = (componentType: string, className: string, more: object): Made => ({ kind: 'android-component', componentType, className, intentActions: [], authorities: null, permission: null, exported: null, launcher: false, ...more });
    const SEND = 'android.intent.action.SEND';
    const before = [part('activity', 'app.Share', { intentActions: [SEND] }), part('activity', 'app.Upload', { exported: false }), part('receiver', 'app.Wake', { intentActions: ['android.intent.action.BOOT_COMPLETED'], exported: true })];
    const after = [part('activity', 'app.Share', { intentActions: [SEND], exported: true }), part('activity', 'app.Upload', { exported: false, aliases: [{ name: 'app.Open', exported: true, permission: null, intentActions: [SEND], opens: [], launcher: false }] }), part('receiver', 'app.Wake', { intentActions: ['android.intent.action.BOOT_COMPLETED', 'android.provider.Telephony.SMS_RECEIVED'], exported: true })];
    const c = compareMaps(app('android', before), app('android', after, { version: '2' }));
    assert.deepEqual([said(c, 'doors'), said(c, 'background')], [{ added: ['Upload'], gone: [], changed: [] }, { added: [], gone: [], changed: ['Wake: runs when the phone starts → runs when a text message arrives or the phone starts'] }]);
    const asks = (maxSdkVersion: number | null): Made => ({ kind: 'android-permission', name: 'android.permission.ACCESS_FINE_LOCATION', maxSdkVersion });
    assert.match(said(compareMaps(app('android', [asks(28)]), app('android', [asks(null)], { version: '2' })), 'permissions')!.changed[0]!, /: up to Android 9 → on every version$/u);
  });

  it('knows a library by everything it offers, and a function by a name that its makers gave it', () => {
    const lib = (version: string, offers: string[], ...nodes: Made[]) => { const p = app('native', nodes, { version }); return { ...p, target: { ...p.target, offers } }; };
    const fn = (name: string, exported = false): Made => ({ kind: 'native-function', name, address: '0x1', entryPoint: false, ...(exported ? { exported } : {}) });
    const c = compareMaps(lib('1', ['open', 'save'], fn('open', true), fn('Doc::virtual_3')), lib('2', ['open', 'save', 'print'], fn('FUN_180001a70', true), fn('Doc::virtual_6')));
    assert.deepEqual([said(c, 'offers'), said(c, 'functions')], [{ added: ['print'], gone: [], changed: [] }, null]);
    const named = Array.from({ length: 30 }, (_, i) => fn(`do_${i}`));
    const s = compareMaps(app('native', named), app('native', [fn('FUN_401000')], { version: '2' }));
    assert.deepEqual([said(s, 'functions'), s.stripped], [null, 'after']);
    // Two names are as good as thirty: a program without any was built that way.
    assert.equal(compareMaps(app('native', [fn('main'), fn('save_note')]), app('native', [fn('FUN_401000')], { version: '2' })).stripped, 'after');
  });

  it('counts how big it is', () => {
    const c = compareMaps(app('electron', [], { contents: [{ path: 'a', bytes: 1_048_576 }] }), app('electron', [], { version: '2', contents: [{ path: 'a', bytes: 1_048_576 }, { path: 'img/', bytes: 9_437_184, files: 90 }] }));
    assert.deepEqual(said(c, 'made'), { added: [], gone: [], changed: ['Everything in it, unpacked: 1.0 MB → 10.0 MB'] });
  });

  it('says what a whole folder grew by, and only when both are whole folders', () => {
    const folder = (version: string, engine: number, helper: number) => app('electron', [], { version, contents: [{ path: 'main.js', bytes: 9_437_184 }], around: [{ path: 'Notes.exe', bytes: engine * 1_048_576 }, { path: 'helper.dll', bytes: helper * 1_048_576 }] });
    const c = compareMaps(folder('1', 180, 20), folder('2', 200, 20));
    assert.deepEqual(said(c, 'made'), { added: [], gone: [], changed: ['Its whole folder: 209 MB → 229 MB', 'Electron itself: 180 MB → 200 MB'] });
    // A tenth more is worth a word, and what most of that is.
    assert.deepEqual(tellChanges(c).filter((t) => /grew|shrank/u.test(t)), []);
    const big = folder('2', 180, 20);
    const more = compareMaps(folder('1', 180, 20), { ...big, contents: [...big.contents!, { path: 'copilot/copilot.exe', bytes: 60 * 1_048_576 }] });
    assert.ok(tellChanges(more).includes('It grew from 209 MB to 269 MB. Most of that is copilot, which is new: 60.0 MB.'), tellChanges(more).join('\n'));
    assert.ok(tellChanges(turned(more)).includes('It shrank from 269 MB to 209 MB. Most of that is copilot: 60.0 MB.'));
    const { around: _, ...alone } = folder('2', 200, 20);
    assert.equal(said(compareMaps(folder('1', 180, 20), alone), 'made'), null);
  });

  it('says what the newer installer does that the older one didn’t', () => {
    const with_ = (version: string, acts: InstallerAct[]) => ({ ...app('electron', [], { version }), installer: { file: `Notes-${version}.exe`, rights: null, acts } });
    const link: InstallerAct = { act: 'registers', what: 'link', name: 'notes' };
    const [a, b] = [with_('1.0.0', [link]), with_('1.1.0', [link, { act: 'registers', what: 'link', name: 'notes-beta' }, { act: 'registry', key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', name: 'Notes', value: '$INSTDIR\\Notes.exe' }])];
    assert.deepEqual(said(compareMaps(a, b), 'installing'), { added: ['It starts by itself'], gone: [], changed: ['Links can open it: Those that start with notes://. → Those that start with notes:// and notes-beta://.'] });
    assert.ok(tellChanges(compareMaps(a, b)).some((t) => /starts by itself/u.test(t)), tellChanges(compareMaps(a, b)).join('\n'));
    // A folder says nothing of how the app got there.
    assert.equal(said(compareMaps(app('electron', []), b), 'installing'), null);
  });
});

it('puts trial releases before what they’re a trial of', () => {
  for (const [older, newer] of [['3.6.3-beta2', '3.6.3'], ['3.6.3-beta2', '3.6.3-beta10'], ['1.0.0-alpha.1', '1.0.0-beta.1'], ['2.0.0rc1', '2.0.0'], ['3.6.2', '3.6.3-beta1']]) assert.ok(compareVersions(older!, newer!) < 0 && compareVersions(newer!, older!) > 0, `${older} ${newer}`);
});

it('puts version numbers in order, and says when they don’t tell', () => {
  for (const [older, newer] of [['1.9.0', '1.10.0'], ['v2', '2.0.1'], ['3.5.5', '3.6.3'], ['1.0.0-beta.2', '1.0.1']]) assert.ok(compareVersions(older!, newer!) < 0 && compareVersions(newer!, older!) > 0, `${older} ${newer}`);
  for (const [a, b] of [[null, '1.0'], ['nightly', '1.0'], ['1.0', '1.0.0']]) assert.equal(compareVersions(a!, b!), 0);
});
