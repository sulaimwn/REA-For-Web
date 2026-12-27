// A map of a browser extension from its own files: where it runs, what it asks the browser for, which messages its parts
// send each other, and what the code behind them does. REA doesn't read extensions, so all of it is this site's own
// reading. Nothing is run.
import { EXTENSION_FINDING_CATEGORIES, STUDIO_SCHEMA_VERSION, type EdgeDetails, type Evidence, type ExternalMemberNode, type FileNode, type FindingCoverage, type IpcChannelNode, type IpcSide, type Origin, type ProcessNode, type StudioEdge, type StudioNode, type StudioProject } from '@rea-studio/schema';
import { contentsOf } from '../contents.js';
import { withExcerpts, type ListedFiles } from '../excerpts.js';
import { assessEndpoint } from '../heuristics.js';
import { pathIn, readApp, resolveIn, type Reading } from '../js/app.js';
import { Doing } from '../js/doing.js';
import type { Found, Range } from '../js/finder.js';
import type { Js, JsFile } from '../js/scope.js';
import type { Asks as Address, Keeps } from '../js/sinks.js';
import { printOf } from '../print.js';
import { FIRST_LOOK, READER } from '../reader.js';
import { Letters, type Answered, type Sent } from './letters.js';
import { readManifest, type Manifest, type PageRole } from './manifest.js';
import { outsideOf, Uses } from './uses.js';

const MOST = { files: 4_000, page: 2_000_000, messages: 4_000, settings: 400, addresses: 400, asks: 60, handlers: 1_500, events: 400 };
/** What makes a script worth reading: what it asks of the browser, and then of the page it's in. */
const TELLS = [/\b(?:chrome|browser|messenger)\s*\??\.\s*[a-z]\w+|\bsendMessage\b|\bonMessage\b|webextension-polyfill/gu, /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|importScripts|addEventListener)\b|\bhttps?:\/\//u] as const;
const SCRIPT = /<script\b[^>]{0,2000}?\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>"']+))/giu;

const kindOf = (path: string): FileNode['fileKind'] => (/(?:^|\/)package\.json$/iu.test(path) ? 'package-json' : /\.[cm]?js$/iu.test(path) ? 'javascript' : /\.html?$/iu.test(path) ? 'html' : /\.json$/iu.test(path) ? 'json' : 'other');
const PAGES: Record<PageRole, string> = {
  popup: 'The manifest names it as what opens from the extension’s button.', options: 'The manifest names it as the page for its settings.', 'side-panel': 'The manifest names it as its panel next to websites.', devtools: 'The manifest names it as a part of the browser’s developer tools.',
  'new-tab': 'The manifest puts it in place of the page for new tabs.', history: 'The manifest puts it in place of the browser’s history.', bookmarks: 'The manifest puts it in place of the browser’s bookmarks.', sandbox: 'The manifest names it as a page without the extension’s own rights.',
};

/** `beside`: files of it that can't be read here, only listed. */
interface Extension { name: string; sha256: string; format: 'crx' | 'directory'; beside?: readonly { path: string; bytes: number }[] | undefined }

/** Null when it isn't an extension: there's no manifest.json, or it's one for something else. */
export async function extensionLook(given: ListedFiles, app: Extension, how: Reading = {}): Promise<StudioProject | null> {
  const prints = new Map<string, string>();
  const files: ListedFiles = { ...given, read: async (path) => { const text = await given.read(path); if (text !== null && !prints.has(path) && /^(?:javascript|html)$/u.test(kindOf(path))) prints.set(path, printOf(text).print); return text; } };
  const written = await files.read('manifest.json');
  const manifest = written === null ? null : await readManifest(written, (path) => files.read(path));
  if (!manifest) return null;
  return new Look(files, manifest, app, prints).result(how);
}

const origin = (basis: string): Origin => ({ source: 'studio-heuristic', heuristic: FIRST_LOOK, basis });
const inManifest: Evidence = { state: 'observed', confidence: 'exact', authority: 'artifact-bytes', extractor: FIRST_LOOK, location: { kind: 'artifact-path', file: 'manifest.json' }, limitations: [] };
const listed = (file: string): Evidence => ({ ...inManifest, location: { kind: 'artifact-path', file } });
const seenAt = (at: Range, confidence: Evidence['confidence'] = 'high', limitation = 'Read from the code. It doesn’t show that this runs.'): Evidence => ({ state: 'inferred', confidence, authority: 'studio-heuristic', extractor: FIRST_LOOK, location: { kind: 'source-range', ...at }, limitations: [limitation] });
const placeKey = (r: Range) => `${r.file}:${r.start.line}:${r.start.column}`;
const quoted = (name: string) => `“${name}”`;

class Look {
  private readonly nodes = new Map<string, StudioNode>();
  private readonly edges = new Map<string, StudioEdge>();
  private readonly paths: Set<string>;
  private readonly scripts: Set<string>;
  private isCut = false;

  constructor(private readonly files: ListedFiles, private readonly manifest: Manifest, private readonly app: Extension, private readonly prints: ReadonlyMap<string, string>) {
    this.paths = new Set(files.list().map((f) => f.path));
    this.scripts = new Set([...this.paths].filter((p) => kindOf(p) === 'javascript'));
  }

  private add<N extends StudioNode>(node: N): N { if (!this.nodes.has(node.id)) this.nodes.set(node.id, node); return this.nodes.get(node.id) as N; }
  private link(source: string, relation: StudioEdge['relation'], target: string, evidence: Evidence, basis: string, details: EdgeDetails = {}, tell = ''): void {
    const id = `${FIRST_LOOK}:${source}:${relation}:${target}${tell && `:${tell}`}`;
    if (this.nodes.has(source) && this.nodes.has(target) && !this.edges.has(id)) this.edges.set(id, { id, source, target, relation, evidence, origin: origin(basis), details });
  }

  async result(how: Reading): Promise<StudioProject> {
    const { manifest: m, app } = this;
    this.add({ id: 'app', kind: 'file', label: app.name, path: '', fileKind: 'other', bytes: null, parseStatus: null, analysisIssue: null, evidence: [], origin: origin('The extension itself.') });
    // Translations are for people, and the store signs every file.
    const own = [...this.files.list(), ...app.beside ?? []].filter((f) => !/^_(?:locales|metadata)\//u.test(f.path));
    const rank = { javascript: 0, html: 0, 'package-json': 1, json: 1, other: 2 };
    const depth = (path: string) => path.split('/').length;
    const shown = own.filter((f) => !/\.map$/iu.test(f.path)).sort((a, b) => rank[kindOf(a.path)] - rank[kindOf(b.path)] || depth(a.path) - depth(b.path) || (a.path < b.path ? -1 : 1));
    for (const f of shown.slice(0, MOST.files)) {
      this.add({ id: `file:${f.path}`, kind: 'file', label: f.path, path: f.path, fileKind: kindOf(f.path), bytes: f.bytes, parseStatus: null, analysisIssue: null, evidence: [listed(f.path)], origin: origin('It’s in the extension.') });
      this.link('app', 'contains', `file:${f.path}`, listed(f.path), 'It’s in the extension.');
    }
    for (const p of [...m.permissions.map((x) => ({ ...x, isHost: false })), ...m.hosts.map((x) => ({ ...x, isHost: true }))]) {
      this.add({ id: `may:${p.name}`, kind: 'browser-permission', label: p.name, name: p.name, isHost: p.isHost, isOptional: p.isOptional, evidence: [inManifest], origin: origin(p.isOptional ? 'The manifest says that it may ask for this later.' : 'The manifest asks for it.') });
    }
    await this.places();
    const starts = new Set([...this.nodes.values()].flatMap((n) => (n.kind === 'process' ? this.startsOf(n.id) : [])));
    const finder = await readApp(this.files, [...this.scripts].filter((p) => this.nodes.has(`file:${p}`)), { ...how, tells: TELLS, starts });
    const uses = new Uses(finder).run();
    const letters = new Letters(finder.files, finder.values).run();
    await this.brought(uses);
    this.imports(finder);
    this.asks(uses);
    this.settings(uses, finder.found);
    this.addresses(finder);
    const doing = new Doing(finder.values, outsideOf(finder.values));
    this.messages(letters, doing);
    this.events(uses, doing);

    const lost = new Map<string, NonNullable<FileNode['analysisIssue']>>([...finder.skipped.map((p) => [p, { code: 'skipped', category: 'resource_constraint', message: 'This site had no room left to read this file.', retryable: false }] as const), ...finder.odd.map((p) => [p, { code: 'odd', category: 'syntax', message: 'This site couldn’t make sense of this file’s code.', retryable: false }] as const)]);
    const nodes = [...this.nodes.values()].map((n): StudioNode => { if (n.kind !== 'file') return n; const [issue, print] = [lost.get(n.path), this.prints.get(n.path)]; return { ...n, ...(issue ? { analysisIssue: issue } : {}), ...(print === undefined ? {} : { print }) }; });
    const status = lost.size ? 'partial' as const : 'complete' as const;
    const isOnMap = new Set(nodes.flatMap((n) => ('path' in n && n.path ? [n.path] : [])));
    const channels = nodes.flatMap((n) => (n.kind === 'ipc-channel' ? [n] : []));
    const handlers = nodes.flatMap((n) => (n.kind === 'ipc-handler' ? [n] : []));
    const answered = new Set(handlers.map((h) => h.channel));
    const sent = channels.filter((c) => c.usages.some((u) => u.operation !== 'on' && u.operation !== 'handle'));
    const paired = sent.filter((c) => answered.has(c.channel)).length;
    const shortened = [...(shown.length > MOST.files ? ['files' as const] : []), ...(this.isCut ? ['messages' as const] : [])];
    const about = { ...(m.name ? { productName: m.name } : {}), ...(m.description ? { description: m.description } : {}), ...(m.author ? { author: m.author } : {}) };
    return withExcerpts({
      schemaVersion: STUDIO_SCHEMA_VERSION, id: app.sha256,
      target: { name: m.name ?? app.name, version: m.version, sha256: app.sha256, format: app.format, appKind: 'extension', ...(Object.keys(about).length ? { about } : {}), madeWith: `Manifest V${m.generation}${m.isForFirefox ? ', for Firefox' : ''}` },
      analysis: {
        engine: READER, reaEvidenceId: '', coverage: { status, truncated: shown.length > MOST.files, limits: [] }, limitations: ['REA had no part in this map. This site read the extension’s own files by itself.'],
        statistics: { relevantFiles: own.length, parsedJavascriptFiles: finder.files.length, parseFailures: lost.size, findings: 0 }, filesWithAnalysisIssues: lost.size, omitted: [], ...(shortened.length ? { shortened } : {}),
      },
      findings: this.findings(nodes, status, letters.unnamed),
      ipcSummary: { operations: channels.reduce((n, c) => n + c.usages.length, 0), literalChannels: channels.length, dynamicChannelOperations: letters.unnamed, rendererTransmissions: sent.length, rendererListeners: handlers.filter((h) => h.side === 'renderer').length, mainHandlers: handlers.filter((h) => h.side === 'main').length, pairedRendererTransmissions: paired, ambiguousRendererTransmissions: 0, unpairedLiteralRendererTransmissions: sent.length - paired },
      extension: { manifest: m.generation, callers: m.callers.slice(0, 200), policy: m.policy, updates: m.updates },
      nodes, edges: [...this.edges.values()], contents: contentsOf([...this.files.list(), ...app.beside ?? []], (path) => isOnMap.has(path)),
    }, this.files);
  }

  /** The scripts that a part of the extension starts with. */
  private readonly starting = new Map<string, Set<string>>();
  private startsOf(id: string): string[] { return [...this.starting.get(id) ?? []]; }

  /** One part of the extension that runs by itself, with the files it starts from. */
  private place(id: string, node: Pick<ProcessNode, 'role' | 'path' | 'mechanism'> & Partial<Pick<ProcessNode, 'runs'>>, scripts: readonly string[], evidence: Evidence, basis: string): void {
    const known = scripts.filter((s) => this.nodes.has(`file:${s}`));
    this.add({ id, kind: 'process', label: node.path, declaredPath: node.path, ...node, evidence: [evidence], origin: origin(basis) });
    const starts = this.starting.get(id) ?? new Set();
    this.starting.set(id, starts);
    for (const s of known) { starts.add(s); this.link(id, 'loads', `file:${s}`, evidence, basis); }
  }
  private async page(id: string, path: string, mechanism: string, evidence: Evidence, basis: string, role: 'main' | 'renderer' = 'renderer'): Promise<void> {
    if (!this.paths.has(path)) return;
    const text = this.nodes.get(`file:${path}`)?.kind === 'file' ? await this.files.read(path) ?? '' : '';
    const asked = text.length > MOST.page ? [] : [...text.matchAll(SCRIPT)].flatMap((s) => { const src = (s[1] ?? s[2] ?? s[3])!; const at = /^(?:[\w+.-]+:|\/\/)/u.test(src) ? null : pathIn(path, src); return at !== null && this.scripts.has(at) ? [at] : []; });
    this.place(id, { role, path, mechanism }, [...new Set(asked)], evidence, basis);
  }

  /** What the manifest says runs where. */
  private async places(): Promise<void> {
    const { background, content, pages } = this.manifest;
    if (background?.page) await this.page('background', background.page, 'manifest:background', inManifest, 'The manifest names it as the page that runs in the background.', 'main');
    else if (background) { const scripts = background.scripts.filter((s) => this.paths.has(s)); if (scripts.length) this.place('background', { role: 'main', path: scripts[0]!, mechanism: 'manifest:background' }, scripts, inManifest, 'The manifest names it as what runs in the background.'); }
    for (const [i, c] of content.entries()) {
      const [first, ...rest] = [...c.scripts, ...c.styles].filter((p) => this.paths.has(p));
      if (first) this.place(`content:${i}`, { role: 'content-script', path: first, mechanism: 'manifest:content_scripts', runs: { on: c.matches, except: c.except, when: c.when, isInFrames: c.isInFrames, isInPage: c.isInPage } }, [first, ...rest], inManifest, 'The manifest puts it into websites.');
    }
    for (const p of pages) await this.page(`page:${p.path}`, p.path, `manifest:${p.role}`, inManifest, PAGES[p.role]);
  }

  /** What its own code puts into websites or shows. */
  private async brought(uses: Uses): Promise<void> {
    const known = new Set([...this.nodes.values()].flatMap((n) => (n.kind === 'process' ? [n.path] : [])));
    for (const b of uses.brought) {
      if (known.has(b.path) || !this.paths.has(b.path) || known.size > 200) continue;
      // Loading a file by its address may have it run in the script's own place, or in the page's.
      const basis = `The code of ${b.at.file} ${b.by === 'runtime.getURL' ? 'loads it by its address' : `calls ${b.by} with it`}.`;
      if (b.as === 'page') { known.add(b.path); await this.page(`page:${b.path}`, b.path, `call:${b.by}`, seenAt(b.at), basis); continue; }
      if (b.by === 'runtime.getURL' && !this.isShared(b.path)) continue;
      known.add(b.path);
      this.place(`content:${b.path}`, { role: 'content-script', path: b.path, mechanism: `call:${b.by}`, runs: { on: [], except: [], when: 'asked', isInFrames: false, isInPage: b.by === 'runtime.getURL' } }, [b.path], seenAt(b.at), basis);
    }
  }
  private isShared(path: string): boolean { return this.manifest.shared.some((p) => p === path || new RegExp(`^/?${p.replace(/^\//u, '').replace(/[.+?^${}()|[\]\\]/gu, '\\$&').replaceAll('*', '.*')}$`, 'u').test(path)); }

  /** Which files load which. */
  private imports(finder: Awaited<ReturnType<typeof readApp>>): void {
    for (const { specifier, at } of finder.loads) { const path = /^\.{0,2}\//u.test(specifier) ? resolveIn(this.scripts, at.file, specifier) : null; if (path) this.link(`file:${at.file}`, 'imports', `file:${path}`, seenAt(at), `The code loads ${specifier}.`, { specifier }); }
    for (const file of finder.files) for (const { node: c, scope } of file.calls) {
      if (c['callee'].type !== 'Identifier' || c['callee'].name !== 'importScripts' || scope.find('importScripts')) continue;
      for (const a of c['arguments'] as Js[]) {
        const v = finder.values.of(a, scope, file);
        const path = v?.t === 'text' ? pathIn(file.path, v.text) : null;
        if (path && this.scripts.has(path)) this.link(`file:${file.path}`, 'imports', `file:${path}`, seenAt({ file: file.path, start: file.place(c.start), end: file.place(c.end) }), `The code loads ${v?.t === 'text' ? v.text : path} with importScripts().`, { specifier: path });
      }
    }
  }

  private outside(module: string, at: Range): string {
    const id = `external-module:${module}`;
    const [of, name] = [module.split(':')[0]!, module.slice(module.indexOf(':') + 1)];
    this.add({ id, kind: 'external-module', label: module === 'browser' ? 'the browser' : module === 'page' ? 'the page it’s in' : name, specifier: module, resolution: 'external', evidence: [seenAt(at)], origin: origin(of === 'program' ? 'The code exchanges messages with a program of this name.' : of === 'extension' ? 'The code sends messages to an extension with this name.' : 'The code asks things of it.') });
    return id;
  }
  private asks(uses: Uses): void {
    const counts = new Map<string, number>();
    for (const a of uses.asks) {
      const n = (counts.get(a.at.file) ?? 0) + 1;
      counts.set(a.at.file, n);
      if (n > MOST.asks) continue;
      const module = a.of === 'program' || a.of === 'extension' ? `${a.of}:${a.member}` : a.of;
      this.link(`file:${a.at.file}`, 'calls', this.outside(module, a.at), seenAt(a.at), a.of === 'browser' ? `The code uses chrome.${a.member}.` : a.of === 'page' ? `The code uses ${a.member}.` : `The code sends messages to ${a.member}.`, a.of === 'browser' || a.of === 'page' ? { member: a.member } : {}, a.member);
    }
  }

  /** The parts of the extension that a file runs in, whether they start with it or load it later. */
  private placesOf(): Map<string, Set<ProcessNode['role']>> {
    const next = new Map<string, string[]>();
    for (const e of this.edges.values()) if (e.relation === 'imports') { const known = next.get(e.source); if (known) known.push(e.target); else next.set(e.source, [e.target]); }
    const out = new Map<string, Set<ProcessNode['role']>>();
    const todo = [...this.nodes.values()].flatMap((n) => (n.kind === 'process' ? this.startsOf(n.id).map((path) => ({ path, role: n.role })) : []));
    for (let one = todo.pop(); one; one = todo.pop()) {
      const { path, role } = one;
      const known = out.get(path) ?? new Set();
      if (known.has(role)) continue;
      out.set(path, known.add(role));
      for (const to of next.get(`file:${path}`) ?? []) todo.push({ path: to.slice('file:'.length), role });
    }
    return out;
  }

  /** Addresses by the place of the call that asks them. */
  private readonly askedAt = new Map<string, string>();
  /** What code leads to, outside of the extension's own. `source`: what the code belongs to. */
  private leads(source: string, doing: Doing, code: readonly { node: Js; file: JsFile }[], start: string): void {
    const seen = new Set<string>();
    for (const c of code) for (const d of doing.of(c, new Set())) {
      const address = this.askedAt.get(placeKey(d.at));
      const what = address ?? `${d.module} ${d.member}`;
      if (seen.has(what)) continue;
      seen.add(what);
      const via = d.via.map(({ calledAt: _, ...v }) => v);
      const through = via.map((v) => v.name ?? 'an unnamed function').join(', then ');
      this.link(source, 'calls', address ?? this.outside(d.module, d.at), seenAt(d.at, 'medium', 'The code can get here. Whether it does each time isn’t known, and calls that couldn’t be followed are missing.'), `${start}${through && ` through ${through}`} leads to ${d.module === 'browser' ? 'chrome.' : ''}${d.member}.`, { member: d.member, via }, d.member);
    }
  }

  /** What it waits for, and what it does then. */
  private events(uses: Uses, doing: Doing): void {
    for (const l of uses.listens.slice(0, MOST.events)) {
      if (!this.nodes.has(`file:${l.at.file}`)) continue;
      const basis = `The code asks the browser to run a function on ${l.event}.`;
      // Several files can wait for the same, and each does something else then.
      const id = `event:${l.event}@${l.at.file}`;
      const node = this.add({ id, kind: 'external-member', label: l.event, name: l.event, declaringType: null, parameterTypes: [], returnType: null, feature: 'events', evidence: [], origin: origin(basis) } as ExternalMemberNode);
      if (node.evidence.length < 6) node.evidence.push(seenAt(l.at));
      this.link(`file:${l.at.file}`, 'references', id, seenAt(l.at), basis);
      if (!l.code) continue;
      this.leads(id, doing, [l.code], `Following the code that runs on ${l.event}`);
      // Which page it is comes with most of these. Whether the code looks at that says what it's after.
      const { node: fn, file } = l.code;
      const look = /[\w$)\]]\??\.(?:url|pendingUrl)\b(?!\s*=[^=])/u.exec(file.code.slice(fn.start, fn.end));
      if (look) { const from = fn.start + look.index; this.link(id, 'calls', this.outside('browser', l.at), seenAt({ file: file.path, start: file.place(from), end: file.place(from + look[0].length) }, 'medium'), `The code that runs on ${l.event} reads the address of a page.`, { member: 'tab.url', via: [] }, 'tab.url'); }
    }
  }

  private messages(letters: Letters, doing: Doing): void {
    const places = this.placesOf();
    const sideOf = (file: string, answers: boolean): IpcSide => { const at = places.get(file); return at?.has('main') && (answers || at.size === 1) ? 'main' : 'renderer'; };
    const names = new Set<string>();
    for (const { name } of [...letters.sent, ...letters.answered]) if (names.size < MOST.messages) names.add(name); else if (!names.has(name)) this.isCut = true;
    const channelFor = (name: string, usage: IpcChannelNode['usages'][number], at: Range, basis: string): string => {
      const node = this.add({ id: `message:${name}`, kind: 'ipc-channel', label: name, channel: name, channelExpression: null, resolution: 'literal', usages: [], evidence: [], origin: origin(basis) } as IpcChannelNode);
      if (!node.usages.some((u) => u.side === usage.side && u.operation === usage.operation && u.variant === usage.variant)) node.usages.push(usage);
      if (node.evidence.length < 6) node.evidence.push(seenAt(at));
      return node.id;
    };
    const facts = (name: string, side: IpcSide, operation: 'send' | 'on'): EdgeDetails => ({ channel: name, channelExpression: null, channelResolution: 'literal', side, operation });
    const CALL: Record<Sent['way'], string> = { inside: 'runtime.sendMessage', 'to-page': 'tabs.sendMessage', line: 'postMessage on an open line' };
    for (const s of letters.sent) {
      if (!names.has(s.name) || !this.nodes.has(`file:${s.at.file}`)) continue;
      const side = sideOf(s.at.file, false);
      const basis = s.helper ? `The code gives ${quoted(s.name)} to ${s.helper.name ? `its own function ${s.helper.name}()` : 'a function of its own'}, which hands it to ${CALL[s.way]}.` : `The code calls ${CALL[s.way]} with ${quoted(s.name)}.`;
      const variant = s.way === 'to-page' ? { variant: 'to-website' as const } : {};
      this.link(`file:${s.at.file}`, 'sends', channelFor(s.name, { side, operation: 'send', ...variant }, s.at, basis), seenAt(s.at), basis, { ...facts(s.name, side, 'send'), ...variant });
    }
    const done = new Map<string, Answered[]>();
    for (const a of letters.answered) { if (!names.has(a.name) || !this.nodes.has(`file:${a.at.file}`)) continue; const key = `${a.name} ${a.at.file}`; const all = done.get(key); if (all) all.push(a); else done.set(key, [a]); }
    for (const [key, all] of [...done].slice(0, MOST.handlers)) {
      const [a] = all as [Answered, ...Answered[]];
      const side = sideOf(a.listener.file, true);
      const basis = a.isGuess ? `The code keeps a function under the name ${quoted(a.name)}. How the message gets to it couldn’t be followed.` : `The code that gets the extension’s messages looks for ${quoted(a.name)}.`;
      const id = `handler:${key}`;
      const evidence = seenAt(a.at, a.isGuess ? 'medium' : 'high', a.isGuess ? 'Matched by name only.' : undefined);
      this.add({ id, kind: 'ipc-handler', label: a.name, side, operation: 'on', channel: a.name, channelExpression: null, handlerKind: 'inline-function', evidence: [evidence], origin: origin(basis) });
      this.link(`file:${a.at.file}`, 'contains', id, evidence, basis, { side, operation: 'on' });
      this.link(id, 'handles', channelFor(a.name, { side, operation: 'on' }, a.at, basis), evidence, basis, facts(a.name, side, 'on'));
      this.leads(id, doing, all.flatMap(({ code }) => code.nodes.map((node) => ({ node, file: code.file }))), `Following the code that answers ${quoted(a.name)}`);
    }
  }

  private settings(uses: Uses, found: readonly Found[]): void {
    const store = (name: string, kind: string, mechanism: string, at: Range, basis: string) => {
      const id = `setting:${kind} ${name}`;
      if (!this.nodes.has(id) && [...this.nodes.values()].filter((n) => n.kind === 'storage').length >= MOST.settings) return;
      this.add({ id, kind: 'storage', label: name, storageKind: kind, name, mechanism, evidence: [seenAt(at)], origin: origin(basis) });
      this.link(`file:${at.file}`, 'persists_to', id, seenAt(at), basis, { mechanism });
    };
    for (const s of uses.stored) store(s.name, 'browser-storage', `call:storage.${s.area}`, s.at, `The code keeps ${quoted(s.name)} with chrome.storage.${s.area}.`);
    for (const f of found) if (f.sink.what === 'setting') store(f.text, (f.sink as Keeps).kept, `call:${(f.sink as Keeps).by}`, f.at, `The code calls ${(f.sink as Keeps).by} with ${quoted(f.text)}.`);
  }

  private addresses(finder: Awaited<ReturnType<typeof readApp>>): void {
    let count = 0;
    const add = (value: string, mechanism: string, at: Range, basis: string, limitation?: string): void => {
      const id = `address:${value}`;
      if (!this.nodes.has(id) && count++ >= MOST.addresses) return;
      this.add({ id, kind: 'endpoint', label: value, endpointKind: 'network', value, mechanism, assessment: { ...assessEndpoint({ value, mechanism }), basis }, evidence: [seenAt(at, 'high', limitation)], origin: origin(basis) });
      this.link(`file:${at.file}`, 'calls', id, seenAt(at), basis, { mechanism });
      if (mechanism !== 'string-literal' && !this.askedAt.has(placeKey(at))) this.askedAt.set(placeKey(at), id);
    };
    const asked: string[] = [];
    for (const f of finder.found) if (f.sink.what === 'address') { const value = f.text.replace(/[?#].*$/su, ''); asked.push(value); add(value, `call:${(f.sink as Address).by}`, f.at, `The code calls ${(f.sink as Address).by} with ${quoted(value)}.`); }
    for (const { value, at } of finder.named) {
      const start = value.replace(/…$/u, '');
      if (asked.some((a) => a === value || (start.length > 12 && a.startsWith(start))) || assessEndpoint({ value, mechanism: 'string-literal' }).verdict === 'unlikely') continue;
      add(value, 'string-literal', at, `The code holds the text ${quoted(value)}.`, 'The code names it. Nothing here shows that it’s asked.');
    }
  }

  private findings(nodes: readonly StudioNode[], coverage: 'complete' | 'partial', unnamed: number): FindingCoverage[] {
    const KINDS = { processes: 'process', permissions: 'browser-permission', ipc: 'ipc-channel', endpoints: 'endpoint', storage: 'storage' } as const;
    return EXTENSION_FINDING_CATEGORIES.map((category) => {
      const count = nodes.filter((n) => n.kind === KINDS[category]).length;
      const unresolvedCount = category === 'ipc' ? unnamed : 0;
      return { category, status: count > 0 ? 'found' as const : 'not-found' as const, count, unresolvedCount, coverage, notes: count > 0 ? unresolvedCount ? [`${unresolvedCount} messages have a name that only running the code would tell`] : [] : ['None found. That doesn’t prove there are none.'] };
    });
  }
}
