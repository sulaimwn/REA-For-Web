// Two versions side by side. What only seems to differ, because a build tool made up a name or a map holds just a part,
// may not be told as a change.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import type { StudioNode, StudioProject } from '@rea-studio/schema';
import { changesText, changeWords, compareMaps, compareVersions, doubtsAbout, tellChanges, turned, type Comparison } from '../src/compare.js';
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
    assert.deepEqual([c.isSame, c.isOneApp, c.shared, c.before.version, c.after.version], [false, true, 2, '1.0.0', '1.1.0']);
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
    assert.deepEqual(tellChanges(c), ['Nothing that goes by a name is new or gone. Only its size or its numbers changed.']);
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
    assert.deepEqual([c.sections, tellChanges(c)], [[], ['Nothing that these maps show has changed.']]);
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
    const c = compareMaps(app('electron', [big(true), { ...message('in-big'), evidence: at('big.js') }, { ...message('in-main'), evidence: at('main.js') }]), app('electron', [big(false)], { version: '2', partly: true }));
    assert.deepEqual([said(c, 'messages'), c.unsure], [{ added: [], gone: ['in-main'], changed: [] }, 1]);
    assert.ok(doubtsAbout(c).includes('One thing is in scripts that one of the two maps had no room for. Whether it’s new or gone can’t be told, so it isn’t listed.'), doubtsAbout(c).join('\n'));
  });

  it('counts how big it is', () => {
    const c = compareMaps(app('electron', [], { contents: [{ path: 'a', bytes: 1_048_576 }] }), app('electron', [], { version: '2', contents: [{ path: 'a', bytes: 1_048_576 }, { path: 'img/', bytes: 9_437_184, files: 90 }] }));
    assert.deepEqual(said(c, 'made'), { added: [], gone: [], changed: ['Everything in it, unpacked: 1.0 MB → 10.0 MB'] });
  });

  it('says what a whole folder grew by, and only when both are whole folders', () => {
    const folder = (version: string, engine: number, helper: number) => app('electron', [], { version, contents: [{ path: 'main.js', bytes: 9_437_184 }], around: [{ path: 'Notes.exe', bytes: engine * 1_048_576 }, { path: 'helper.dll', bytes: helper * 1_048_576 }] });
    const c = compareMaps(folder('1', 180, 20), folder('2', 200, 20));
    assert.deepEqual(said(c, 'made'), { added: [], gone: [], changed: ['Its whole folder: 209 MB → 229 MB', 'Electron itself: 180 MB → 200 MB'] });
    const { around: _, ...alone } = folder('2', 200, 20);
    assert.equal(said(compareMaps(folder('1', 180, 20), alone), 'made'), null);
  });
});

it('puts version numbers in order, and says when they don’t tell', () => {
  for (const [older, newer] of [['1.9.0', '1.10.0'], ['v2', '2.0.1'], ['3.5.5', '3.6.3'], ['1.0.0-beta.2', '1.0.1']]) assert.ok(compareVersions(older!, newer!) < 0 && compareVersions(newer!, older!) > 0, `${older} ${newer}`);
  for (const [a, b] of [[null, '1.0'], ['nightly', '1.0'], ['1.0', '1.0.0']]) assert.equal(compareVersions(a!, b!), 0);
});
