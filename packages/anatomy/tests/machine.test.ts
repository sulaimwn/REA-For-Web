// What the map says about machine code inside an app. It only knows which functions that borrows, so it may only say
// what it can do, and never that it does.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import type { StudioNode, StudioProject } from '@rea-studio/schema';
import { abilitiesBrief, abilitiesOf, abilitiesText } from '../src/machine.js';
import { displayName, plainText, prepareAnatomy, prepareFor } from '../src/index.js';
import { draw, project } from './apps.js';

const evidence = [{ state: 'observed', confidence: 'exact', authority: 'test', extractor: 'test', limitations: [], location: { kind: 'artifact-path', file: 'x' } }];
const addon = (path: string, borrows?: Record<string, string[]>) => ({ id: `addon:${path}`, kind: 'native-addon', label: path, path, bytes: path.length, evidence, origin: { source: 'studio-heuristic', heuristic: 'first-look', basis: '' }, ...(borrows ? { borrows } : {}) }) as unknown as StudioNode;
const base = project('tiny-electron.asar.rea-7.2.0.json');
const told = async (addons: StudioNode[], target: Partial<StudioProject['target']> = {}) => {
  const made: StudioProject = { ...base, target: { ...base.target, ...target }, nodes: [...base.nodes.filter((n) => n.kind !== 'native-addon'), ...addons], analysis: { ...base.analysis, engine: { package: 'rea-for-web', version: '2', operation: 'first-look' } } };
  await prepareFor(made);
  const { anatomy } = await draw(made);
  return { summary: anatomy.summary.map(plainText), checks: anatomy.checks.map((c) => `${c.title}: ${plainText(c.text)}`), rows: anatomy.lanes.flatMap((l) => l.cards).find((c) => c.id === 'addons')?.rows.map((r) => [r.label, r.detail]) };
};
const KEYS = { 'USER32.dll': ['GetAsyncKeyState', 'GetWindowTextW'] };
const EVERYDAY = { 'KERNEL32.dll': ['GetLastError', 'HeapAlloc', 'Sleep'] };

describe('machine code inside an app', () => {
  before(() => prepareAnatomy('electron'));

  it('is told by the rarest thing it can do', async () => {
    await prepareAnatomy('native');
    const voice = { borrows: { ...KEYS, 'ADVAPI32.dll': ['RegSetValueExW', 'RegQueryValueExW'], 'WS2_32.dll': ['connect'] } };
    assert.deepEqual(abilitiesOf(voice)!.can.map((a) => a.id), ['keyboard-hooks', 'connects', 'writes-registry']);
    assert.equal(abilitiesText(voice), 'By the functions it borrows from the system, it can listen for keys or mouse moves outside its own window, open network connections and read and write the Windows registry.');
    assert.equal(abilitiesBrief(voice), 'keys and mouse everywhere, the network');
    assert.equal(abilitiesText({ borrows: EVERYDAY }), 'It borrows only what nearly every program does.');
    assert.deepEqual([abilitiesText({}), abilitiesBrief({}), abilitiesBrief({ borrows: EVERYDAY })], [null, null, null]);
  });

  it('counts functions borrowed by their number, which some of Windows’ own libraries are known for', () => {
    assert.deepEqual(abilitiesOf({ borrows: { 'WS2_32.dll': ['#4', '#13', '#115'] } })!.can.map((a) => [a.id, a.names]), [['listens', ['listen']], ['connects', ['connect']]]);
    const byNumber = (library: string, entryPoint: string) => displayName({ kind: 'native-import', library, entryPoint } as unknown as StudioNode);
    assert.deepEqual([byNumber('WS2_32.dll', '#4'), byNumber('WS2_32.dll', '#9999'), byNumber('other.dll', '#4'), byNumber('WS2_32.dll', 'recv')], ['connect', '#9999', '#4', 'recv']);
  });

  it('is on the map, in the summary and among what’s worth a look', async () => {
    const { summary, checks, rows } = await told([addon('keytar.node', { 'ADVAPI32.dll': ['CredReadW'] }), addon('voice.node', KEYS), addon('../modules/zip.node', EVERYDAY), addon('unread.node')]);
    assert.deepEqual(rows, [['zip.node', null], ['keytar.node', 'passwords in the system’s own store'], ['unread.node', null], ['voice.node', 'keys and mouse everywhere']]);
    assert.ok(summary.includes('By the functions they borrow from the system, some of them can listen for keys or mouse moves outside their own window (voice.node) and use passwords saved in the system (keytar.node).'), summary.join('\n'));
    assert.ok(checks.some((c) => c === 'Its machine code can watch keys or the mouse outside its own window: voice.node borrows GetAsyncKeyState. Games and shortcut tools use this, and so do key loggers.'), checks.join('\n'));
    // Nothing to say about files that nobody looked into, or that can't do anything out of the ordinary.
    const plain = await told([addon('zip.node', EVERYDAY), addon('unread.node')]);
    assert.ok(!plain.summary.some((s) => s.startsWith('By the functions')) && !plain.checks.some((c) => c.startsWith('Its machine code')));
  });

  it('comes with the Electron that runs it', async () => {
    const { summary } = await told([], { runsOn: { electron: '42.0.1', chromium: '148.0.7778.97' } });
    assert.ok(summary.includes('It’s made with Electron 42.0.1, which has Chromium 148 inside: web pages, plus a main process that can use the whole computer.'), summary.join('\n'));
  });
});
