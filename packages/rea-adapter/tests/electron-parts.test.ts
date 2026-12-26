// Electron parts the adapter used to leave as gaps: one-time messages, messages sent with postMessage and sendToHost,
// helper processes, link schemes, service workers and names taken from native add-ons. And which message a bridge
// function sends when REA keeps the two sides of a message apart.
//
// electron-shapes is a small app written for these tests and recorded with REA 7.2.0 (samples/trim.mjs says how).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { StudioNode, StudioProject } from '@rea-studio/schema';
import { adaptReaResult } from '../src/index.js';
import type { ReaResult } from '../src/rea-types.js';

const fixtures = new URL('../../../../fixtures/samples/', import.meta.url);
const samples = new URL('../../tests/samples/', import.meta.url);
const load = (name: string, from = fixtures) => JSON.parse(readFileSync(new URL(name, from), 'utf8')) as ReaResult;
const shapes = () => load('electron-shapes.trimmed.rea-7.2.0.json', samples);
const adapt = (raw: ReaResult) => adaptReaResult(raw, { reaVersion: '7.2.0' });
const ofKind = <K extends StudioNode['kind']>(p: StudioProject, kind: K) => p.nodes.filter((n): n is Extract<StudioNode, { kind: K }> => n.kind === kind);
const linksTo = (p: StudioProject, id: string | undefined) => p.edges.filter((e) => e.target === id);
const labelOf = (p: StudioProject, id: string) => p.nodes.find((n) => n.id === id)?.label;

const { project, report } = adapt(shapes());

describe('messages sent or answered in a less common way', () => {
  const channel = (name: string) => ofKind(project, 'ipc-channel').filter((c) => c.channel === name);
  const handler = (name: string) => ofKind(project, 'ipc-handler').find((h) => h.channel === name);

  it('counts them as messages, named after their nearest relative', () => {
    assert.deepEqual([handler('one-time')?.operation, handler('one-time')?.variant], ['on', 'once']);
    assert.deepEqual([handler('one-answer')?.operation, handler('one-answer')?.variant], ['handle', 'handle-once']);
    assert.deepEqual([handler('in-place')?.operation, handler('in-place')?.variant], ['handle', undefined]);
    assert.deepEqual(channel('port').flatMap((c) => c.usages).filter((u) => u.side === 'renderer'), [{ side: 'renderer', operation: 'send', variant: 'post-message' }]);
    assert.deepEqual(channel('to-host').flatMap((c) => c.usages), [{ side: 'renderer', operation: 'send', variant: 'send-to-host' }]);
    const sent = project.edges.find((e) => e.relation === 'sends' && labelOf(project, e.target) === 'to-host' && project.nodes.find((n) => n.id === e.source)?.kind === 'file');
    assert.deepEqual([sent?.details.operation, sent?.details.variant], ['send', 'send-to-host']);
  });

  it('leaves no gap behind for them', () => {
    assert.deepEqual(report.unrecognizedNodeKinds, {});
    assert.equal(ofKind(project, 'analysis-gap').length, 0);
  });

  it('reads the one-time handlers VS Code has', () => {
    const { project: vscode, report: vscodeReport } = adapt(load('vscode-core-1.141.0.trimmed.rea-6.4.0.json'));
    const once = ofKind(vscode, 'ipc-handler').filter((h) => h.variant === 'once').map((h) => `${h.side} ${h.evidence[0]?.location?.file}`);
    assert.deepEqual(once.sort(), ['main out/mainImpl.js', 'renderer out/vs/base/parts/sandbox/electron-browser/preload.js']);
    assert.equal(ofKind(vscode, 'ipc-channel').filter((c) => c.usages.some((u) => u.variant === 'once')).length, 2);
    assert.deepEqual(vscodeReport.unrecognizedNodeKinds, {});
  });

  it('still calls a message sent in an unknown way a gap', () => {
    const raw = shapes();
    const node = raw.normalized_result.graph.nodes.find((n) => n.kind === 'ipc-channel');
    node!.observations![0]!.properties!['operation'] = 'broadcast';
    assert.deepEqual(adapt(raw).report.unrecognizedNodeKinds, { 'ipc-channel': 1 });
  });
});

describe('which message a bridge function sends', () => {
  const [bridge] = ofKind(project, 'bridge-api');
  const links = (p: StudioProject) => p.edges.filter((e) => e.source === ofKind(p, 'bridge-api')[0]?.id);

  it('finds it by the exact place of the call, also when one name has two message nodes', () => {
    // Because main.js loads a file that isn't there, REA keeps the asking and the answering side of each message apart.
    const sides = ofKind(project, 'ipc-channel').filter((c) => c.channel === 'in-place').map((c) => c.usages.map((u) => u.side));
    assert.deepEqual(sides.sort(), [['main'], ['renderer']]);
    assert.deepEqual(report.callPathLinks, { linked: 9, unlinked: 0 });
    const save = links(project).find((e) => e.details.channel === 'in-place');
    const target = ofKind(project, 'ipc-channel').find((c) => c.id === save?.target);
    assert.deepEqual(target?.usages, [{ side: 'renderer', operation: 'invoke' }]);
    assert.equal(save?.relation, 'invokes');
  });

  it('says how each function sends, or that it listens', () => {
    assert.equal(bridge?.apiKey, 'shapes');
    const calls = links(project).map((e) => [/shapes\.(\w+)/u.exec(e.details.pairingBasis ?? '')?.[1], e.relation, e.details.channel, e.details.variant ?? e.details.operation]);
    assert.deepEqual(calls.sort((a, b) => String(a[0]).localeCompare(String(b[0]))), [
      ['first', 'invokes', 'one-answer', 'invoke'],
      ['name', 'sends', 'right-away', 'send-sync'],
      ['onNews', 'handles', 'news', 'on'],
      ['onNextNews', 'handles', 'news', 'once'],
      ['port', 'sends', 'port', 'post-message'],
      ['ready', 'sends', 'one-time', 'send'],
      ['save', 'invokes', 'in-place', 'invoke'],
      ['start', 'sends', 'outer', 'send'],
      ['tellHost', 'sends', 'to-host', 'send-to-host'],
    ]);
  });

  it('doesn’t choose between two messages with the same name when the place settles nothing', () => {
    const raw = shapes();
    for (const n of raw.normalized_result.graph.nodes) {
      if (n.kind !== 'ipc-channel') continue;
      for (const o of n.observations ?? []) {
        const at = (o.evidence as { location?: { value?: { start?: { line: number } } } } | undefined)?.location?.value;
        if (at?.start) at.start = { ...at.start, line: at.start.line + 1000 };
      }
    }
    const moved = adapt(raw);
    // `news` and `to-host` have one node each, so their name is enough. The other six have two.
    assert.deepEqual(moved.report.callPathLinks, { linked: 3, unlinked: 6 });
    assert.deepEqual([...new Set(links(moved.project).map((e) => e.details.channel))].sort(), ['news', 'to-host']);
  });
});

describe('helper processes, link schemes, service workers and native add-ons', () => {
  it('draws a helper process and the file it runs', () => {
    const helpers = ofKind(project, 'process').filter((n) => n.role === 'utility').sort((a, b) => a.path.localeCompare(b.path));
    assert.deepEqual(helpers.map((n) => [n.path, n.mechanism]), [['helper.js', 'call:utilityProcess.fork'], ['process.argv[2]', 'call:utilityProcess.fork']]);
    const runs = project.edges.find((e) => e.source === helpers[0]?.id && e.relation === 'maps_to');
    assert.equal(labelOf(project, runs?.target ?? ''), 'helper.js');
    assert.deepEqual(linksTo(project, helpers[0]?.id).map((e) => [labelOf(project, e.source), e.relation]), [['main.js', 'loads']]);
    assert.ok(project.findings.find((f) => f.category === 'processes')?.notes.includes('2 utility'));
  });

  it('names the links the app registers, from the file that does it', () => {
    const schemes = ofKind(project, 'link-scheme').sort((a, b) => a.label.localeCompare(b.label));
    assert.deepEqual(schemes.map((n) => [n.label, n.scheme, n.schemeExpression, n.roles]), [
      ['assets://', 'assets', null, ['handler', 'privileged-scheme']],
      ['process.env.SCHEME', '', 'process.env.SCHEME', ['os-default-client']],
      ['shapes://', 'shapes', null, ['os-default-client']],
    ]);
    const from = (label: string) => linksTo(project, schemes.find((n) => n.label === label)?.id).map((e) => [labelOf(project, e.source), e.relation, e.details.mechanism]);
    assert.deepEqual(from('shapes://'), [['main.js', 'handles', 'call:app.setAsDefaultProtocolClient']]);
    assert.deepEqual(from('assets://').sort(), [['main.js', 'exposes', 'call:protocol.registerSchemesAsPrivileged'], ['main.js', 'handles', 'call:protocol.handle']]);
  });

  it('shows a name that can’t be a scheme as it was written', () => {
    // What REA 7.2.0 gives for `app.setAsDefaultProtocolClient('my scheme')` (addProtocolRegistration in
    // rea-agents/dist/application/javascript/ElectronBoundaryGraphProtocols.js), put in place of a recorded one.
    const raw = shapes();
    const [seen] = raw.normalized_result.graph.nodes.find((n) => n.kind === 'url-scheme' && n.observations?.[0]?.properties?.['scheme'] === 'shapes')!.observations!;
    Object.assign(seen!, { label: 'my scheme' });
    Object.assign(seen!.properties!, { scheme: null, scheme_expression: null, scheme_literal: 'my scheme', resolution: 'invalid-literal' });
    const node = ofKind(adapt(raw).project, 'link-scheme').find((n) => n.schemeExpression === 'my scheme');
    assert.deepEqual([node?.label, node?.scheme, node?.roles], ['my scheme', '', ['os-default-client']]);
  });

  it('knows every role REA’s contract has, and passes over one it doesn’t', () => {
    // The roles are in rea-agents/dist/javascript/analysis/JavaScriptAnalysisWorkerSchemas.js. No recorded app steps in
    // for an existing scheme, so this changes a recorded one.
    const withRole = (role: string) => {
      const raw = shapes();
      const node = raw.normalized_result.graph.nodes.find((n) => n.kind === 'url-scheme' && n.observations?.[0]?.properties?.['scheme'] === 'shapes');
      node!.observations![0]!.properties!['role'] = role;
      return ofKind(adapt(raw).project, 'link-scheme').find((n) => n.scheme === 'shapes')?.roles;
    };
    assert.deepEqual(withRole('interceptor'), ['interceptor']);
    assert.deepEqual(withRole('something-new'), []);
  });

  it('draws a service worker as a worker, told apart by the link to it', () => {
    const worker = ofKind(project, 'worker').find((n) => n.expression?.startsWith('navigator.serviceWorker'));
    assert.equal(worker?.expression, "navigator.serviceWorker.register('/offline.js')");
    assert.deepEqual(linksTo(project, worker?.id).map((e) => [labelOf(project, e.source), e.relation, e.details.linkKind]), [['page.js', 'loads', 'service-worker']]);
  });

  it('lists what the code takes from a native add-on on the add-on, not as an unread part', () => {
    assert.deepEqual(ofKind(project, 'native-addon').map((n) => [n.path, n.requestedMembers]), [['native/hash.node', ['hash']]]);
    assert.equal(report.foldedNativeExports, 1);
  });
});

describe('Electron or plain JavaScript', () => {
  const kindOf = (raw: ReaResult) => adapt(raw).project.target.appKind;
  const without = (raw: ReaResult, gone: (kind: string, label: string) => boolean) => {
    const g = raw.normalized_result.graph;
    g.nodes = g.nodes.filter((n) => !gone(n.kind, n.observations?.[0]?.label ?? ''));
    return raw;
  };
  const isElectronOnly = (kind: string, label: string) => ['electron-preload', 'electron-utility', 'browser-window', 'context-bridge-api', 'ipc-channel', 'ipc-handler'].includes(kind) || label === 'electron';

  it('calls a Node server JavaScript, although REA gives it a main process and a page', () => {
    const { project: server } = adapt(load('node-server.trimmed.rea-7.2.0.json', samples));
    assert.deepEqual(ofKind(server, 'process').map((n) => n.role).sort(), ['main', 'renderer']);
    assert.equal(server.target.appKind, 'javascript');
  });

  it('calls an app Electron for a single thing only Electron has', () => {
    assert.equal(kindOf(load('tiny-electron.rea-6.4.0.json')), 'electron');
    assert.equal(kindOf(without(load('tiny-electron.rea-6.4.0.json'), isElectronOnly)), 'javascript');
    for (const kept of ['electron-preload', 'browser-window', 'context-bridge-api', 'ipc-handler', 'electron']) {
      assert.equal(kindOf(without(load('tiny-electron.rea-6.4.0.json'), (kind, label) => isElectronOnly(kind, label) && kind !== kept && label !== kept)), 'electron', kept);
    }
  });

  it('doesn’t count a package that can work with Electron', () => {
    const raw = without(load('tiny-electron.rea-6.4.0.json'), (kind, label) => isElectronOnly(kind, label) && label !== 'electron');
    for (const n of raw.normalized_result.graph.nodes) {
      if (n.observations?.[0]?.label !== 'electron') continue;
      for (const o of n.observations) {
        const at = (o.evidence as { location?: { value?: { source?: string } } } | undefined)?.location?.value;
        if (at?.source) at.source = `node_modules/launcher/${at.source}`;
      }
    }
    assert.equal(kindOf(raw), 'javascript');
  });
});
