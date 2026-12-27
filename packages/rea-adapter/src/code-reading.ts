// Adds what this site reads in the app's own code (js/) to what REA found.
//
// REA names a message where the code writes the name into Electron's own call. Big packed apps go past its limits, and
// one helper function for every message hides them all: of Discord's 208 messages it names none. What's added here is
// this site's own reading and says so: nodes and links have the origin `code-reading`. Nothing of REA's is changed, and
// what REA has already isn't added again.
import type { CoverageStatus, EdgeDetails, Evidence, FindingCategory, IpcChannelNode, IpcHandlerNode, NamedByCallers, Origin, StudioEdge, StudioNode, StudioNodeKind, StudioProject } from '@rea-studio/schema';
import { javascriptAppKind } from './app-kind.js';
import type { AppFiles } from './excerpts.js';
import { endpointNotes } from './findings.js';
import { HANDLER_REACH } from './handler-reach.js';
import { assessEndpoint } from './heuristics.js';
import { pathIn, readApp, resolveIn, type Reading } from './js/app.js';
import { Doing, type Outside } from './js/doing.js';
import type { Values } from './js/values.js';
import { onComputerBy } from './js/computer.js';
import type { Code, Finder, Found, Range } from './js/finder.js';
import type { Js, JsFile, Scope } from './js/scope.js';
import { sinkOf, type Asks, type Keeps, type MessageCall, type Runs } from './js/sinks.js';
import { bare as moduleName } from './js/values.js';
import { Originals } from './originals.js';

export const CODE_READING = 'code-reading';
/** An app can have thousands, most of them made by a generator. A map of that many tells nobody anything. */
const MOST = { messages: 4_000, settings: 400, addresses: 400, bridge: 4_000, programs: 200, events: 600 };

/** Names kept for examples, and what people write in their place. */
const PLACEHOLDER = /^\w+:\/\/(?:[\w-]+\.)*(?:example\.(?:com|org|net|edu)|(?:my-?(?:app|site|domain|server|company|api)|your-?\w+|foo|bar|foobar|domain|website|some-?\w+)\.\w+)(?=[:/?#]|$)/iu;
const quoted = (name: string) => `“${name}”`;
const CALL: Record<string, string> = { 'renderer invoke': 'ipcRenderer.invoke', 'renderer send': 'ipcRenderer.send', 'renderer send-sync': 'ipcRenderer.sendSync', 'renderer on': 'ipcRenderer.on', 'main handle': 'ipcMain.handle', 'main on': 'ipcMain.on', 'main send': 'webContents.send' };
const callOf = ({ sink }: Found) => (sink.what === 'message' ? sink.by ?? CALL[`${sink.side} ${sink.operation}`]! : sink.by);
function basisOf(f: Found): string {
  const [call, text] = [callOf(f), quoted(f.text)];
  if (f.isKept) return `The code keeps a function under the name ${text}. How that gets to ${call} couldn’t be followed.`;
  if (f.bridge) return f.helper ? `The page calls ${f.bridge}() with ${text}, and the preload script hands that to ${call}.` : `The page calls ${f.bridge}() with ${text}, which is ${call} itself.`;
  return f.helper ? `The code gives ${text} to ${f.helper.name ? `its own function ${f.helper.name}()` : 'a function of its own'}, which hands it to ${call}.` : `The code calls ${call} with ${text}.`;
}
const readOrigin = (basis: string, heuristic = CODE_READING): Origin => ({ source: 'studio-heuristic', heuristic, basis });
const seenAt = (at: Range, extractor = CODE_READING, confidence: Evidence['confidence'] = 'high', limitation = 'Read from the code. It doesn’t show that this runs.'): Evidence => ({
  state: 'inferred', confidence, authority: 'studio-heuristic', extractor, location: { kind: 'source-range', ...at }, limitations: [limitation],
});
const placeKey = (r: Range) => `${r.file}:${r.start.line}:${r.start.column}`;
const covers = (at: Range, r: Range) => r.file === at.file && r.start.line === at.start.line && r.start.column >= at.start.column && (r.end.line < at.end.line || (r.end.line === at.end.line && r.end.column <= at.end.column));

/** The app's own scripts. Packages keep what they do to themselves, also those in a folder of the app's own. */
function scriptsOf(project: StudioProject, starts: ReadonlySet<string>): string[] {
  const folders = project.nodes.flatMap((n) => { const folder = n.kind === 'package' && n.path.endsWith('/package.json') ? n.path.slice(0, -'package.json'.length) : ''; return folder && ![...starts].some((s) => s.startsWith(folder)) ? [folder] : []; });
  return project.nodes.flatMap((n) => (n.kind === 'file' && n.fileKind === 'javascript' && !/(?:^|\/)node_modules\//u.test(n.path) && !folders.some((f) => n.path.startsWith(f)) ? [n.path] : []));
}
/** Those it starts from: its main process, its preload scripts, and what its pages load. */
function startsOf(project: StudioProject): Set<string> {
  const byId = new Map(project.nodes.map((n) => [n.id, n]));
  const pages = new Set(project.nodes.flatMap((n) => (n.kind === 'process' ? [n.path] : [])));
  const loaded = project.edges.flatMap((e) => { const [from, to] = [byId.get(e.source), byId.get(e.target)]; return e.relation === 'loads' && from && 'path' in from && from.path !== null && pages.has(from.path!) && to?.kind === 'file' ? [to.path] : []; });
  return new Set([...pages, ...loaded]);
}

/** A map that REA had no part in: see first-look.ts. */
const isOwn = (project: StudioProject) => project.analysis.engine.package === 'rea-for-web';

/** The project with what the app's own code says. `files` has to be the app REA read. */
export async function withCodeReading(project: StudioProject, files: AppFiles, originals = new Originals(project, files), how: Reading = {}): Promise<StudioProject> {
  const { appKind } = project.target;
  if (appKind !== 'electron' && appKind !== 'javascript') return project;
  const bridges = project.nodes.flatMap((n) => (n.kind === 'bridge-api' && n.apiKey ? [n.apiKey] : []));
  const starts = new Set([...startsOf(project), ...how.starts ?? []]);
  const found = await readApp(files, scriptsOf(project, starts), { bridges, ...how, starts });
  how.onFound?.(found);
  if (!isOwn(project) && (!found.files.length || (appKind === 'javascript' && !isElectron(found)))) return project;
  // Packing leaves one letter of a function's name. The source map often has the rest.
  const names = await originals.names(found.found.flatMap((f) => (f.helper ? [f.at] : [])));
  for (const f of found.found) if (f.helper) f.helper.name = names.get(f.at) ?? f.helper.name;
  return new Merge(project, found, originals, how.isWatched).result();
}
/** `fetch` belongs to no module. This stands for one, where no address is known. */
const WEB = 'web';
const asksTheWeb = (values: Values) => (callee: Js, scope: Scope, file: JsFile, call: Js): { module: string; member: string } | null => { const value = values.of(callee, scope, file); return value?.t === 'page' && sinkOf(value, call.type === 'NewExpression')?.what === 'address' ? { module: WEB, member: value.path.join('.') } : null; };
const isElectron = (f: Finder) => f.windows.length > 0 || f.bridges.length > 0 || f.found.some((x) => x.sink.what === 'message');

type Kind<K extends StudioNodeKind> = Extract<StudioNode, { kind: K }>;

class Merge {
  private readonly nodes = new Map<string, StudioNode>();
  private readonly edges = new Map<string, StudioEdge>();
  private readonly byId: Map<string, StudioNode>;
  private readonly fileId = new Map<string, string>();
  private readonly scripts: Set<string>;
  /** There are more messages than a map holds. */
  private isCut = false;
  /** Which sides of the app each starting file is. */
  private readonly roles = new Map<string, Set<string>>();
  /** What REA has already: `sends main.js save`, `imports main.js electron shell`. */
  private readonly known = new Set<string>();

  constructor(private readonly project: StudioProject, private readonly read: Finder, private readonly originals: Originals, private readonly isWatched = false) {
    this.byId = new Map(project.nodes.map((n) => [n.id, n]));
    this.scripts = new Set(project.nodes.flatMap((n) => (n.kind === 'file' && n.fileKind === 'javascript' ? [n.path] : [])));
    for (const n of project.nodes) {
      if (n.kind === 'file' && n.path) this.fileId.set(n.path, n.id);
      if (n.kind === 'process') this.roles.set(n.path, (this.roles.get(n.path) ?? new Set()).add(n.role));
      if (n.kind === 'window') this.known.add(`window ${n.sourcePath}`);
    }
    for (const e of project.edges) {
      const [from, to] = [this.byId.get(e.source), this.byId.get(e.target)];
      const path = from && 'path' in from ? from.path : from?.kind === 'bridge-api' ? `window.${from.apiKey}` : null;
      if (path === null || !to) continue;
      const what = to.kind === 'process' ? to.path : to.kind === 'ipc-channel' ? to.channel : to.kind === 'storage' ? to.name : to.kind === 'endpoint' ? to.value : to.kind === 'bridge-api' ? e.details.mechanism : to.kind === 'external-module' ? moduleName(to.specifier) : null;
      if (what === null || what === undefined) continue;
      this.known.add(`${e.relation} ${path} ${what}`);
      if (e.details.importedName) this.known.add(`${e.relation} ${path} ${what} ${e.details.importedName}`);
    }
  }

  async result(): Promise<StudioProject> {
    this.bridges();
    const handled = [...this.messages(), ...this.events()];
    this.windows();
    this.pages();
    this.settings();
    this.addresses();
    this.programs();
    this.imports();
    await this.reaches(handled);
    const kept = this.marked(this.named());
    if (!this.nodes.size && !this.edges.size && kept === this.project.nodes) return this.project;
    const nodes = [...kept, ...this.nodes.values()];
    const { target } = this.project;
    const analysis = this.analysis();
    return {
      ...this.project, analysis, nodes, edges: [...this.project.edges, ...this.edges.values()], findings: this.findings(nodes, analysis.coverage.status),
      target: target.appKind === 'javascript' ? { ...target, appKind: javascriptAppKind(target.format, nodes) } : target,
    };
  }

  /** REA says which files it couldn't read. In a map without REA, this does. */
  private marked(nodes: StudioNode[]): StudioNode[] {
    if (!isOwn(this.project)) return nodes;
    const [skipped, odd, read] = [new Set(this.read.skipped), new Set(this.read.odd), new Set(this.read.files.map((f) => f.path))];
    return nodes.map((n) => (n.kind !== 'file' ? n : skipped.has(n.path) ? { ...n, analysisIssue: { code: 'skipped', category: 'resource_constraint', message: 'This site had no room left to read this file.', retryable: false } } : odd.has(n.path) ? { ...n, analysisIssue: { code: 'odd', category: 'syntax', message: 'This site couldn’t make sense of this file’s code.', retryable: false } } : read.has(n.path) ? { ...n, parseStatus: 'complete' as const } : n));
  }
  private analysis(): StudioProject['analysis'] {
    const analysis: StudioProject['analysis'] = { ...this.project.analysis, ...(this.isCut ? { shortened: ['messages'] } : {}) };
    const [read, lost] = [this.read.files.length, this.read.skipped.length + this.read.odd.length];
    return isOwn(this.project) ? { ...analysis, coverage: { ...analysis.coverage, status: lost ? 'partial' : 'complete' }, filesWithAnalysisIssues: lost, statistics: { ...analysis.statistics, parsedJavascriptFiles: read, parseFailures: lost } } : analysis;
  }

  private add<N extends StudioNode>(node: N): N { this.nodes.set(node.id, node); this.byId.set(node.id, node); return node; }
  private link(source: string, relation: StudioEdge['relation'], target: string, at: Range, basis: string, details: EdgeDetails = {}, tell = ''): void {
    const id = `${CODE_READING}:${source}:${relation}:${target}${tell && `:${tell}`}`;
    if (!this.edges.has(id)) this.edges.set(id, { id, source, target, relation, evidence: seenAt(at), origin: readOrigin(basis), details });
  }
  private ofKind<K extends StudioNodeKind>(kind: K): Kind<K>[] { return this.project.nodes.filter((n): n is Kind<K> => n.kind === kind); }

  /** Shared code is packed into every bundle. The main process has no use for the page's half of it, nor the other way round. */
  private belongs(file: string, side: 'main' | 'renderer'): boolean {
    const known = this.roles.get(file);
    if (!known) return true;
    return side === 'main' ? known.has('main') || known.has('utility') : [...known].some((r) => r !== 'main' && r !== 'utility');
  }

  private bridgeId(key: string): string | null { return [...this.nodes.values(), ...this.project.nodes].find((n) => n.kind === 'bridge-api' && n.apiKey === key)?.id ?? null; }
  private bridges(): void {
    for (const b of this.read.bridges) {
      const file = this.fileId.get(b.at.file);
      if (!file || !this.belongs(b.at.file, 'renderer') || this.bridgeId(b.key)) continue;
      const basis = `The code calls contextBridge.exposeInMainWorld with ${quoted(b.key)}.`;
      const node = this.add({ id: `read:bridge:${b.key}`, kind: 'bridge-api', label: b.key, apiKey: b.key, world: 'main', members: b.members.slice(0, MOST.bridge), unknownMemberCount: Math.max(b.open ? 1 : 0, b.members.length - MOST.bridge), evidence: [seenAt(b.at)], origin: readOrigin(basis) });
      this.link(file, 'exposes', node.id, b.at, basis);
    }
    for (const c of this.read.bridgeCalls) {
      const [file, bridge] = [this.fileId.get(c.at.file), this.bridgeId(c.key)];
      const mechanism = `window.${c.key}.${c.member}`;
      if (file && bridge && !this.known.has(`calls ${c.at.file} ${mechanism}`)) this.link(file, 'calls', bridge, c.at, `The code calls ${mechanism}().`, { mechanism }, c.member);
    }
  }

  /** Messages and what answers them. Gives back every answer with the function behind it. */
  private messages(): { id: string; name: string; handler: Code }[] {
    const messages = this.read.found.filter((f): f is Found & { sink: MessageCall } => f.sink.what === 'message' && this.fileId.has(f.at.file) && this.belongs(f.at.file, f.sink.side));
    const names = new Set<string>();
    for (const m of messages) if (names.size < MOST.messages) names.add(m.text); else if (!names.has(m.text)) this.isCut = true;
    const channels = new Map<string, string>();
    for (const n of this.ofKind('ipc-channel')) if (n.channel !== null && !channels.has(n.channel)) channels.set(n.channel, n.id);
    const answers = new Map<string, IpcHandlerNode>();
    const key = (side: string, operation: string, name: string, file: string) => `${side} ${operation} ${name} ${file}`;
    const holders = new Map(this.project.edges.flatMap((e) => { const from = this.byId.get(e.source); return e.relation === 'contains' && from && 'path' in from && typeof from.path === 'string' ? [[e.target, from.path] as const] : []; }));
    for (const n of this.ofKind('ipc-handler')) if (n.channel !== null) answers.set(key(n.side, n.operation, n.channel, holders.get(n.id) ?? ''), n);
    const running: { id: string; name: string; handler: Code }[] = [];

    const channelFor = (m: Found & { sink: MessageCall }): string => {
      const { what: _, ...usage } = m.sink;
      const known = channels.get(m.text);
      const mine = known === undefined ? undefined : this.nodes.get(known);
      if (mine?.kind === 'ipc-channel') {
        if (!mine.usages.some((u) => u.side === usage.side && u.operation === usage.operation && u.variant === usage.variant)) mine.usages.push(usage);
        if (mine.evidence.length < 6) mine.evidence.push(seenAt(m.at));
      }
      if (known !== undefined) return known;
      const node: IpcChannelNode = { id: `read:message:${m.text}`, kind: 'ipc-channel', label: m.text, channel: m.text, channelExpression: null, resolution: 'literal', usages: [usage], evidence: [seenAt(m.at)], origin: readOrigin(basisOf(m)) };
      channels.set(m.text, node.id);
      return this.add(node).id;
    };

    for (const m of messages) {
      if (!names.has(m.text)) continue;
      const file = this.fileId.get(m.at.file)!;
      const { side, operation, variant } = m.sink;
      const listens = operation === 'on' || operation === 'handle';
      const relation = listens ? 'handles' : operation === 'invoke' ? 'invokes' : 'sends';
      const facts: EdgeDetails = { channel: m.text, channelExpression: null, channelResolution: 'literal', side, operation, ...(variant ? { variant } : {}) };
      const basis = basisOf(m);
      // The function of a bridge that does it, the way REA writes the same thing.
      const [api, member] = m.member === null ? [null, null] : [m.member.split('.')[0]!, m.member];
      const bridge = api === null ? null : this.bridgeId(api);
      if (bridge && !this.project.edges.some((e) => e.source === bridge && this.byId.get(e.target)?.kind === 'ipc-channel' && e.details.channel === m.text)) this.link(bridge, relation, channelFor(m), m.at, basis, { ...facts, pairingBasis: `electron-call-path ${member} (read by this site)` }, member!);
      if (listens) {
        const known = answers.get(key(side, operation, m.text, m.at.file));
        if (known) {
          // `() => command.execute()` says nothing by itself. What's kept under that name does the work.
          const before = m.isKept && m.handler ? running.find((r) => r.id === known.id) : undefined;
          if (before && m.handler) before.handler = { ...before.handler, also: [...before.handler.also ?? [], m.handler] };
          else if ((known.origin.source === 'rea' || m.isKept) && m.handler) running.push({ id: known.id, name: m.text, handler: m.handler });
          continue;
        }
        const node: IpcHandlerNode = {
          id: `read:handler:${side}:${operation}:${placeKey(m.at)}:${m.text}`, kind: 'ipc-handler', label: m.text, side, operation, ...(variant ? { variant } : {}), channel: m.text, channelExpression: null,
          handlerKind: m.handler ? 'inline-function' : 'identifier', evidence: [seenAt(m.at)], origin: readOrigin(basis),
        };
        answers.set(key(side, operation, m.text, m.at.file), node);
        const channel = channelFor(m);
        this.add(node);
        this.link(file, 'contains', node.id, m.at, basis, { side, operation });
        this.link(node.id, 'handles', channel, m.at, basis, facts);
        if (m.handler) running.push({ id: node.id, name: m.text, handler: m.handler });
        if (m.isKept && node.evidence[0]) node.evidence[0].confidence = 'medium';
      } else if (m.sink.by !== undefined) {
        // One of an editor's commands. What another command leads to can be starting this one.
        const channel = channelFor(m);
        this.ledTo.set(placeKey(m.at), { what: 'message', id: channel });
        this.link(file, relation, channel, m.at, basis, facts, side);
      } else if (!this.known.has(`${relation} ${m.at.file} ${m.text}`)) {
        this.link(file, relation, channelFor(m), m.at, basis, { ...facts, ...(m.bridge ? { mechanism: m.bridge } : {}) }, side);
      }
    }
    return running;
  }

  /** What it waits for. Gives back each with the function that runs then. */
  private events(): { id: string; name: string; handler: Code }[] {
    const running: { id: string; name: string; handler: Code }[] = [];
    for (const { name, at, handler } of this.read.events.slice(0, MOST.events)) {
      const file = this.fileId.get(at.file);
      if (!file) continue;
      const basis = `The code asks to have a function run on ${name}.`;
      // Several files can wait for the same, and each does something else then.
      const id = `event:${name}@${at.file}`;
      const known = this.nodes.get(id);
      if (!known) this.add({ id, kind: 'external-member', label: name, name, declaringType: null, parameterTypes: [], returnType: null, feature: 'events', evidence: [seenAt(at)], origin: readOrigin(basis) });
      else if (known.evidence.length < 6) known.evidence.push(seenAt(at));
      this.link(file, 'references', id, at, basis);
      if (handler) running.push({ id, name, handler });
    }
    return running;
  }

  private windows(): void {
    for (const w of this.read.windows) {
      const file = this.fileId.get(w.at.file);
      if (!file || this.known.has(`window ${w.at.file}`)) continue;
      const basis = 'The code calls new BrowserWindow().';
      const node = this.add({
        id: `read:window:${placeKey(w.at)}`, kind: 'window', label: 'BrowserWindow', sourcePath: w.at.file, preloadPath: w.preload, evidence: [seenAt(w.at)], origin: readOrigin(basis),
        webPreferences: [...w.settings.map(([name, value]) => ({ name, status: 'literal', value, expression: null })), ...(w.preload ? [{ name: 'preload', status: 'literal', value: w.preload, expression: null }] : [])],
      });
      this.link(file, 'contains', node.id, w.at, basis);
      const path = w.preload === null ? null : resolveIn(this.scripts, w.at.file, w.preload);
      if (path === null || !w.preload) continue;
      let script = this.ofKind('process').find((n) => n.role === 'preload' && n.path === path)?.id;
      if (!script) {
        const why = `The window opened in ${w.at.file} names it as its preload script.`;
        script = this.add({ id: `read:preload:${path}`, kind: 'process', label: path, role: 'preload', path, declaredPath: w.preload, mechanism: 'BrowserWindow:webPreferences.preload', evidence: [seenAt(w.at)], origin: readOrigin(why) }).id;
      }
      const why = `The window’s settings name ${w.preload} as its preload script.`;
      this.link(node.id, 'loads', script, w.at, why);
      if (!this.known.has(`loads ${w.at.file} ${path}`)) this.link(file, 'loads', script, w.at, why, { mechanism: 'BrowserWindow:webPreferences.preload' });
    }
  }

  /** The pages its windows are told to show. */
  private pages(): void {
    const pages = new Set(this.ofKind('file').filter((n) => n.fileKind === 'html').map((n) => n.path));
    for (const p of this.read.pages) {
      const file = this.fileId.get(p.at.file);
      // What `loadFile` is given counts from the app's own folder, and a path made with `__dirname` from the file's.
      const written = p.path.replace(/^file:\/*/iu, '');
      const path = [pathIn(p.at.file, written), pathIn('', written)].find((x) => x !== null && pages.has(x));
      if (!file || !path || this.known.has(`loads ${p.at.file} ${path}`)) continue;
      const basis = `The code calls ${p.by}() with ${quoted(p.path)}.`;
      const id = `read:page:${path}`;
      if (!this.byId.has(id)) this.add({ id, kind: 'process', label: path, role: 'renderer', path, declaredPath: p.path, mechanism: `call:${p.by}`, evidence: [seenAt(p.at)], origin: readOrigin(basis) });
      this.link(file, 'loads', id, p.at, basis, { mechanism: `call:${p.by}` });
    }
  }

  private settings(): void {
    const ids = new Map(this.ofKind('storage').filter((n) => n.name !== null).map((n) => [`${n.storageKind} ${n.name}`, n.id]));
    for (const f of this.read.found) {
      const file = this.fileId.get(f.at.file);
      if (f.sink.what !== 'setting' || !file) continue;
      const { by, kept } = f.sink as Keeps;
      const key = `${kept} ${f.text}`;
      const mechanism = `call:${by}`;
      if (!ids.has(key)) {
        if (ids.size >= MOST.settings) continue;
        ids.set(key, this.add({ id: `read:setting:${key}`, kind: 'storage', label: f.text, storageKind: kept, name: f.text, mechanism, evidence: [seenAt(f.at)], origin: readOrigin(basisOf(f)) }).id);
      }
      if (!this.known.has(`persists_to ${f.at.file} ${f.text}`)) this.link(file, 'persists_to', ids.get(key)!, f.at, basisOf(f), { mechanism });
    }
  }

  private addresses(): void {
    const ids = new Map(this.ofKind('endpoint').map((n) => [n.value, n.id]));
    let added = 0;
    for (const f of this.read.found) {
      const file = this.fileId.get(f.at.file);
      if (f.sink.what !== 'address' || !file) continue;
      // What comes after `?` can be a key, and says nothing about whom the app talks to.
      const value = f.text.replace(/[?#].*$/su, '');
      const mechanism = `call:${(f.sink as Asks).by}`;
      const basis = basisOf({ ...f, text: value });
      if (!ids.has(value)) {
        if (added++ >= MOST.addresses) continue;
        ids.set(value, this.add({ id: `read:address:${value}`, kind: 'endpoint', label: value, endpointKind: 'network', value, mechanism, assessment: { ...assessEndpoint({ value, mechanism }), basis }, evidence: [seenAt(f.at)], origin: readOrigin(basis) }).id);
      }
      if (!this.known.has(`calls ${f.at.file} ${value}`)) this.link(file, 'calls', ids.get(value)!, f.at, basis, { mechanism });
      this.ledTo.set(placeKey(f.at), { what: 'address', id: ids.get(value)! });
    }
    // Servers that are only written somewhere in the code say whom the app may talk to, when nothing shows how it does.
    const asked = [...ids.keys()];
    for (const { value, at } of this.read.named) {
      const file = this.fileId.get(at.file);
      const start = value.replace(/…$/u, '');
      if (!file || asked.some((a) => a === value || (start.length > 12 && a.startsWith(start)))) continue;
      const assessment = assessEndpoint({ value, mechanism: 'string-literal' });
      if (assessment.verdict === 'unlikely' || PLACEHOLDER.test(value)) continue;
      const basis = `The code holds the text ${quoted(value)}.`;
      this.add({ id: `read:address:${value}`, kind: 'endpoint', label: value, endpointKind: 'network', value, mechanism: 'string-literal', assessment: { ...assessment, basis }, evidence: [seenAt(at, CODE_READING, 'high', 'The code names it. Nothing here shows that it’s asked.')], origin: readOrigin(basis) });
      this.link(file, 'calls', `read:address:${value}`, at, basis, { mechanism: 'string-literal' });
    }
  }

  /** Where the code asks an address or starts a program: which one that is. */
  private readonly ledTo = new Map<string, { what: 'address' | 'program' | 'message'; id: string }>();
  /** The programs it starts, by name. */
  private programs(): void {
    let count = 0;
    for (const f of this.read.found) {
      const file = this.fileId.get(f.at.file);
      if (f.sink.what !== 'program' || !file) continue;
      const { by } = f.sink as Runs;
      const id = `program:${f.text}`;
      const basis = f.helper ? `The code gives ${f.text} to ${f.helper.name ? `its own function ${f.helper.name}()` : 'a function of its own'}, which starts it with ${by}.` : `The code starts ${f.text} with ${by}.`;
      if (!this.byId.has(id)) {
        if (count++ >= MOST.programs) continue;
        this.add({ id, kind: 'external-module', label: f.text, specifier: id, resolution: 'external', evidence: [seenAt(f.at)], origin: readOrigin(basis) });
      }
      if (!this.known.has(`calls ${f.at.file} ${id}`)) this.link(file, 'calls', id, f.at, basis, { member: by });
      this.ledTo.set(placeKey(f.at), { what: 'program', id });
    }
    // Those whose names nothing in the code says are one more, so that nobody takes the others for all of them.
    for (const { by, at } of this.read.unnamed) {
      const file = this.fileId.get(at.file);
      const [id, basis] = ['program:?', `The code starts a program with ${by}. Which one is only known while it runs.`];
      if (!file) continue;
      if (!this.byId.has(id)) this.add({ id, kind: 'external-module', label: 'named while it runs', specifier: id, resolution: 'unresolved', evidence: [seenAt(at)], origin: readOrigin(basis) });
      if (!this.known.has(`calls ${at.file} ${id}`)) this.link(file, 'calls', id, at, basis, { member: by });
      if (!this.ledTo.has(placeKey(at))) this.ledTo.set(placeKey(at), { what: 'program', id });
    }
  }
  /** The address or the program behind a call that something was followed to, or behind the function of the app's own that made it. */
  private endOf(d: Outside): string | null {
    const what = d.module === WEB ? 'address' : sinkOf({ t: 'outside', module: d.module, path: d.member ? d.member.split('.') : [] }, false)?.what;
    const at = [d.at, ...d.via.map((v) => v.calledAt).reverse()].map((r) => this.ledTo.get(placeKey(r))).find((x) => x?.what === what);
    return at?.id ?? null;
  }

  private readonly modules = new Map<string, string>();
  /** The node for something outside the app, made when REA has none. */
  private outside(module: string, at: Range): string {
    if (!this.modules.size) for (const n of this.ofKind('external-module')) if (!this.modules.has(moduleName(n.specifier))) this.modules.set(moduleName(n.specifier), n.id);
    const known = this.modules.get(module);
    if (known) return known;
    const id = this.byId.has(`external-module:${module}`) ? `read:module:${module}` : `external-module:${module}`;
    this.modules.set(module, id);
    return this.add({ id, kind: 'external-module', label: module, specifier: module, resolution: 'external', evidence: [seenAt(at)], origin: readOrigin(`The code loads ${module}.`) }).id;
  }
  /** Which files use Electron and Node.js. Where REA has nothing at all about what a file loads, that's added too. */
  private imports(): void {
    const told = new Set(this.project.edges.flatMap((e) => { const from = this.byId.get(e.source); return e.relation === 'imports' && from && 'path' in from ? [from.path] : []; }));
    for (const { specifier, at } of this.read.loads) {
      const file = this.fileId.get(at.file);
      const module = moduleName(specifier);
      if (!file || told.has(at.file)) continue;
      // What it does with these is said below, unless it does nothing that could be followed.
      if ((module === 'electron' || NODE_MODULES.has(module.split('/')[0]!)) && this.read.used.some((u) => u.module === module && u.at.file === at.file)) continue;
      const path = /^\.{0,2}\//u.test(specifier) ? resolveIn(this.scripts, at.file, specifier) : null;
      const target = path !== null ? this.fileId.get(path) : /^[./]/u.test(specifier) ? undefined : this.outside(module, at);
      if (target && target !== file) this.link(file, 'imports', target, at, `The code loads ${specifier}.`, { specifier });
    }
    for (const u of this.read.used) {
      const file = this.fileId.get(u.at.file);
      if (!file || (u.module !== 'electron' && !NODE_MODULES.has(u.module.split('/')[0]!))) continue;
      const feature = u.module === 'electron' && u.feature ? u.feature : null;
      if (this.known.has(`imports ${u.at.file} ${u.module}${feature ? ` ${feature}` : ''}`)) continue;
      const basis = feature ? `The code uses ${feature} from Electron.` : `The code uses ${u.module}.`;
      this.link(file, 'imports', this.outside(u.module, u.at), u.at, basis, { specifier: u.module, ...(feature ? { importedName: feature } : {}) }, feature ?? '');
    }
  }

  /** What the code behind each answer does with the computer, for the main process: that's what a message is for. */
  private async reaches(running: { id: string; name: string; handler: Code }[]): Promise<void> {
    const done = new Set(this.project.edges.flatMap((e) => (e.origin.source !== 'rea' && e.origin.heuristic === HANDLER_REACH ? [e.source] : [])));
    const [web, computer] = [asksTheWeb(this.read.values), onComputerBy(this.read.values)];
    const doing = new Doing(this.read.values, this.isWatched ? (...call) => web(...call) ?? computer(...call) : web);
    const others = new Map<Js, JsFile>(running.map((r) => [r.handler.node, r.handler.file]));
    const found: { id: string; name: string; does: Outside[] }[] = [];
    for (const r of running) for (const more of r.handler.also ?? []) others.set(more.node, more.file);
    for (const { id, name, handler } of running) {
      const node = this.byId.get(id);
      if (((node?.kind === 'ipc-handler' && node.side === 'main') || node?.kind === 'external-member') && !done.has(id)) found.push({ id, name, does: doing.of(handler, others) });
    }
    const names = await this.originals.names(found.flatMap((f) => f.does.flatMap((d) => d.via.map((v) => v.calledAt))));
    for (const { id, name, does } of found) {
      for (const d of does) {
        if (d.module !== 'electron' && d.module !== WEB && d.module !== 'computer' && !NODE_MODULES.has(d.module.split('/')[0]!) && !this.modules.has(d.module)) continue;
        const target = this.endOf(d) ?? this.outside(d.module, d.at);
        const via = d.via.map(({ calledAt, ...v }) => ({ ...v, name: names.get(calledAt) ?? v.name }));
        const through = via.map((v) => v.name ?? 'an unnamed function').join(', then ');
        const edge = `heuristic:${HANDLER_REACH}:${id}->${target}${d.member && `:${d.member}`}`;
        if (!this.edges.has(edge)) this.edges.set(edge, {
          id: edge, source: id, target, relation: 'calls', details: { ...(d.member ? { member: d.member } : {}), via },
          origin: readOrigin(`Following the code that ${id.startsWith('event:') ? `runs on ${name}` : `answers ${quoted(name)}`}${through && ` through ${through}`} leads to ${d.module === WEB ? `${d.member}()` : `${d.member ? `${d.member} from ` : ''}${d.module}`}.`, HANDLER_REACH),
          evidence: seenAt(d.at, HANDLER_REACH, 'medium', 'The code can get here. Whether it does each time isn’t known, and calls that couldn’t be followed are missing.'),
        });
      }
    }
  }

  /** REA's nodes. Those for the last call inside a helper function are marked: everything that call says has a name now. */
  private named(): StudioNode[] {
    const helpers = [...this.read.helpers.values()].filter((h) => h.names > 0 && h.unnamed === 0);
    const read = new Map(this.read.bridges.map((b) => [b.key, b]));
    let changed = false;
    const nodes = this.project.nodes.map((n): StudioNode => {
      if (n.kind === 'bridge-api') {
        const more = n.apiKey === null ? undefined : read.get(n.apiKey);
        if (!more || more.members.length <= n.members.length) return n;
        changed = true;
        return { ...n, readMembers: more.members.slice(0, MOST.bridge) };
      }
      if (!((n.kind === 'ipc-channel' || n.kind === 'ipc-handler') && n.channel === null) && !(n.kind === 'storage' && n.name === null)) return n;
      const places = n.evidence.flatMap((e) => (e.location?.kind === 'source-range' ? [e.location] : []));
      const helper = places.length ? helpers.find((h) => places.every((p) => covers(h.at, p))) : undefined;
      if (!helper) return n;
      changed = true;
      const namedByCallers: NamedByCallers = { heuristic: CODE_READING, names: helper.names, basis: `The name comes from the calls to the function this is in. They give it ${helper.names === 1 ? 'one name, which is' : `${helper.names} names, which are`} listed on ${helper.names === 1 ? 'its' : 'their'} own.` };
      return { ...n, namedByCallers } as StudioNode;
    });
    return changed ? nodes : this.project.nodes;
  }

  private findings(nodes: StudioNode[], coverage: CoverageStatus): StudioProject['findings'] {
    const KINDS: Partial<Record<FindingCategory, StudioNodeKind>> = { ipc: 'ipc-channel', windows: 'window', 'bridge-apis': 'bridge-api', storage: 'storage', endpoints: 'endpoint' };
    const all = <K extends StudioNodeKind>(kind: K) => nodes.filter((n): n is Kind<K> => n.kind === kind);
    return this.project.findings.map((f) => {
      const kind = KINDS[f.category];
      const mine = kind ? [...this.nodes.values()].filter((n) => n.kind === kind).length : [...this.edges.values()].filter((e) => e.relation === 'imports').length;
      if (f.category === 'imports' ? !mine : !kind || (!mine && f.category !== 'ipc')) return f;
      const counted = kind ? nodes.filter((n) => n.kind === kind && !('namedByCallers' in n)).length : f.count + mine;
      let notes = f.notes.filter((n) => !/^None found/u.test(n));
      let { unresolvedCount } = f;
      if (f.category === 'endpoints') notes = endpointNotes(all('endpoint'));
      if (f.category === 'ipc') {
        // Of REA's counts, those that its own list of messages no longer bears out.
        const sent = all('ipc-channel').filter((c) => c.channel !== null && c.usages.some((u) => u.side === 'renderer' && u.operation !== 'on' && u.variant !== 'send-to-host'));
        const answered = new Set(all('ipc-handler').filter((h) => h.side === 'main').map((h) => h.channel));
        unresolvedCount = nodes.filter((n) => n.kind === 'ipc-channel' && n.channel === null && !n.namedByCallers).length;
        notes = [
          ...(unresolvedCount ? [`${unresolvedCount} IPC operation${unresolvedCount === 1 ? '' : 's'} use dynamic channel names`] : []),
          ...(sent.length ? [`${sent.filter((c) => answered.has(c.channel)).length} of ${sent.length} renderer message${sent.length === 1 ? '' : 's'} paired with a main-process handler`] : []),
        ];
      }
      return { ...f, status: counted > 0 ? 'found' as const : f.status, count: counted, unresolvedCount, coverage, notes: [...notes, ...(mine ? [`${mine} read by Studio in the app’s own code`] : [])] };
    });
  }
}

const NODE_MODULES = new Set(['assert', 'async_hooks', 'buffer', 'child_process', 'cluster', 'console', 'constants', 'crypto', 'dgram', 'diagnostics_channel', 'dns', 'domain', 'events', 'fs', 'http', 'http2', 'https', 'inspector', 'module', 'net', 'original-fs', 'os', 'path', 'perf_hooks', 'process', 'punycode', 'querystring', 'readline', 'repl', 'sea', 'sqlite', 'stream', 'string_decoder', 'test', 'timers', 'tls', 'tty', 'url', 'util', 'v8', 'vm', 'wasi', 'worker_threads', 'zlib']);
