// Electron and plain JavaScript apps.
//
// Electron reads left to right the way a click travels: the page, the bridge its preload script set up,
// the message, the main process that answers, and what that reaches on the computer.
import type { StudioEdge, StudioNode } from '@rea-studio/schema';
import { knownPurpose, knownRank } from './known.js';
import { MapBuilder } from './map.js';
import { edgesFrom, edgesInto, partNode, type PartIndex } from './parts.js';
import { basename, certaintyOf, dirname, isUnlikelyEndpoint, lineOf, nodesOf, pushTo, shownAddress, weakest, whereOf, type NodeOf, type ProjectIndex } from './project.js';
import type { Card, Lane, Part, Path, PathStep, Phrase, Sentence } from './types.js';
import { builtinName, capital, count, isNodeBuiltin, list, ref, say } from './words.js';

/** Node.js modules that reach outside the app, most telling first. Helpers such as `path` and `util` aren't listed. */
const NODE_REACH: [module: string, what: string][] = [
  ['child_process', 'other programs'], ['fs', 'files'], ['https', 'web requests'], ['http', 'web requests'], ['http2', 'web requests'], ['net', 'network'],
  ['tls', 'network'], ['dgram', 'network'], ['dns', 'network'], ['crypto', 'encryption'], ['os', 'system details'], ['worker_threads', 'threads'],
  ['cluster', 'processes'], ['vm', 'runs code'], ['sqlite', 'database'], ['inspector', 'debugging'],
];

/** Electron features worth naming, by the name code imports. `app`, `BrowserWindow` and the IPC modules are the lanes themselves. */
const ELECTRON_REACH: Record<string, string> = {
  shell: 'opens links, files', clipboard: 'clipboard', dialog: 'file dialogs', Notification: 'notifications', Tray: 'tray icon', autoUpdater: 'updates itself',
  safeStorage: 'encrypted storage', desktopCapturer: 'screen capture', globalShortcut: 'global shortcuts', powerMonitor: 'power state', powerSaveBlocker: 'keeps awake',
  protocol: 'custom links', session: 'cookies, sessions', net: 'web requests', netLog: 'network log', screen: 'displays', systemPreferences: 'system settings', nativeTheme: 'light or dark mode',
  crashReporter: 'crash reports', inAppPurchase: 'purchases', pushNotifications: 'push messages', utilityProcess: 'helper processes', WebContentsView: 'embedded views', BrowserView: 'embedded views',
};

/** TypeScript that was shipped along: Electron can't run it, so it says what the authors wrote, not what the app does. */
const isTypeScript = (p: Part) => p.nodes.some((n) => 'path' in n && /\.[cm]?tsx?$/u.test(n.path ?? ''));
const isCode = (p: Part) => p.nodes.some((n) => n.kind === 'module' || (n.kind === 'file' && n.fileKind === 'javascript'));
const isScript = (p: Part) => isCode(p) && !isTypeScript(p);
const usesOf = (parts: PartIndex, p: Part) => (parts.outgoing.get(p.id) ?? []).filter((l) => l.verb === 'uses').map((l) => parts.partOf.get(l.to)!);

/** Own files each starting point pulls in, following imports; a file reached from two sides stays with the first. */
function spread(parts: PartIndex, roots: Part[], taken: Set<string>): Part[] {
  const out: Part[] = [];
  const queue = [...roots];
  for (const r of roots) taken.add(r.id);
  for (let i = 0; i < queue.length; i++) {
    for (const next of usesOf(parts, queue[i]!)) {
      if (taken.has(next.id) || next.owner !== null || !isScript(next)) continue;
      taken.add(next.id);
      out.push(next);
      queue.push(next);
    }
  }
  return out;
}

const degree = (parts: PartIndex, p: Part) => (parts.outgoing.get(p.id)?.length ?? 0) + (parts.incoming.get(p.id)?.length ?? 0);
const byDegree = (parts: PartIndex) => (a: Part, b: Part) => degree(parts, b) - degree(parts, a) || a.name.localeCompare(b.name);
const idsOf = (p: Part) => p.nodes.map((n) => n.id);
/** Why a file's links are missing, in a few words, or null. */
const issueOf = (p: Part) => (partNode(p, 'file')?.analysisIssue ? 'REA ran out of room before recording its links' : null);

interface Sides {
  main: Part | null;
  mainFiles: Part[];
  preloads: Part[];
  pages: Part[];
  pageScripts: Map<string, Part[]>;
  /** Own scripts REA didn't tie to any process. */
  loose: Part[];
  /** Shipped TypeScript sources. */
  sources: Part[];
}

function sidesOf(ix: ProjectIndex, parts: PartIndex): Sides {
  const processes = nodesOf(ix, 'process');
  const partsWith = (role: NodeOf<'process'>['role']) => [...new Set(processes.filter((p) => p.role === role).map((p) => parts.partOf.get(p.id)!))];
  const main = partsWith('main')[0] ?? null;
  // VS Code's preload scripts aren't declared where REA looks, but they expose bridges all the same.
  const exposing = nodesOf(ix, 'bridge-api').flatMap((b) => (ix.incoming.get(b.id) ?? []).filter((e) => e.relation === 'exposes').map((e) => parts.partOf.get(e.source)!));
  const preloads = [...new Set([...partsWith('preload'), ...exposing])].filter((p) => p !== main);
  const pages = partsWith('renderer');
  const taken = new Set([...preloads, ...pages].map((p) => p.id));
  const mainFiles = main ? spread(parts, [main], taken) : [];
  const pageScripts = new Map<string, Part[]>();
  for (const page of pages) {
    const scripts = [...new Set(edgesFrom(ix, page).filter((e) => e.relation === 'loads').map((e) => parts.partOf.get(e.target)!).filter((p) => p && isScript(p)))];
    pageScripts.set(page.id, scripts);
  }
  const roots = [...pageScripts.values()].flat().filter((p) => p.owner === null);
  for (const p of spread(parts, roots, taken)) pushTo(pageScripts, pages.find((page) => page.owner === null)?.id ?? '', p);
  spread(parts, preloads, taken);
  const loose = parts.parts.filter((p) => p.owner === null && isScript(p) && !taken.has(p.id));
  const sources = parts.parts.filter((p) => p.owner === null && isCode(p) && isTypeScript(p));
  return { main, mainFiles, preloads, pages, pageScripts, loose, sources };
}

function windowsAndPages(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, lane: Lane, s: Sides) {
  const windows = nodesOf(ix, 'window');
  if (windows.length === 1) {
    const w = windows[0]!;
    const card = b.card(lane, { id: w.id, title: 'Window', note: `opened in ${basename(w.sourcePath)}${lineOf(w.evidence) ?? ''}`, ids: [w.id], family: 'runtime' });
    for (const p of w.webPreferences) {
      if (typeof p.value === 'boolean') b.row(card, { id: `${w.id}#${p.name}`, label: p.name, detail: p.value ? 'on' : 'off', ids: [w.id] });
    }
  } else if (windows.length > 1) {
    const card = b.card(lane, { id: 'windows', title: `${windows.length} windows`, note: 'opened by the main process', family: 'runtime' });
    for (const w of windows) b.row(card, { id: w.id, label: `${basename(w.sourcePath)}${lineOf(w.evidence) ?? ''}`, detail: w.preloadPath ? basename(w.preloadPath) : null, ids: [w.id] });
  }
  for (const page of s.pages.filter((p) => p.owner === null)) {
    const card = b.card(lane, { id: page.id, title: page.name, note: page.where ?? 'web page', ids: idsOf(page), code: true, family: 'runtime' });
    for (const p of s.pageScripts.get(page.id) ?? []) b.row(card, { id: p.id, label: p.name, detail: p.owner ? 'package' : null, ids: idsOf(p) });
  }
  const workers = nodesOf(ix, 'worker');
  if (workers.length) {
    const card = b.card(lane, { id: 'workers', title: capital(count(workers.length, 'background worker')), note: 'runs on its own thread', family: 'runtime' });
    for (const w of workers) b.row(card, { id: w.id, label: parts.partOf.get(w.id)!.name, detail: lineOf(w.evidence), ids: [w.id], unresolved: w.resolvedPath === null });
  }
  const foreign = s.pages.filter((p) => p.owner !== null);
  if (foreign.length) {
    const card = b.card(lane, { id: 'package-pages', title: `${capital(count(foreign.length, 'page'))} inside packages`, note: 'probably not shown by the app', family: 'code', quiet: true });
    for (const p of foreign) b.row(card, { id: p.id, label: p.name, detail: p.owner, ids: idsOf(p) });
  }
}

/** The folders its authors kept their code in, from source maps. Often the best clue to what an app is about. */
export function sourceFolders(ix: ProjectIndex): { folder: string; files: NodeOf<'source-file'>[] }[] {
  const by = new Map<string, NodeOf<'source-file'>[]>();
  for (const f of nodesOf(ix, 'source-file')) {
    const folder = dirname(f.path);
    if (folder && !/(^|\/)(node_modules|webpack|external|vendor)(\/|$)|^\(/u.test(folder)) pushTo(by, folder, f);
  }
  // `git` and `history` say what an app is about; `lib` and `utils` don't.
  const plain = (folder: string) => Number(/(^|\/)(src|lib|libs|ui|app|core|common|shared|utils?|helpers?|models?|types|interfaces|components?|stores?|hooks|styles|assets|constants|main|renderer|browser|node|index|dist|out|build)$/iu.test(folder));
  return [...by].map(([folder, files]) => ({ folder, files })).sort((x, y) => plain(x.folder) - plain(y.folder) || y.files.length - x.files.length || x.folder.localeCompare(y.folder));
}

function writtenIn(ix: ProjectIndex, b: MapBuilder, lane: Lane) {
  const folders = sourceFolders(ix);
  if (folders.length < 2) return;
  const card = b.card(lane, { id: 'sources', title: 'Source folders', note: 'how its authors arranged the code', family: 'code', quiet: true });
  for (const { folder, files } of folders.slice(0, 30)) b.row(card, { id: `sources:${folder}`, label: folder.split('/').slice(-2).join('/'), detail: String(files.length), ids: [] });
}

function bridges(ix: ProjectIndex, b: MapBuilder, lane: Lane, s: Sides) {
  for (const p of s.preloads) {
    const apis = [...new Set(edgesFrom(ix, p).filter((e) => e.relation === 'exposes').map((e) => ix.byId.get(e.target)))].filter((n): n is NodeOf<'bridge-api'> => n?.kind === 'bridge-api');
    const only = apis.length === 1 ? apis[0]! : null;
    if (only && only.members.length > 0) {
      const card = b.card(lane, { id: only.id, title: `window.${only.apiKey ?? '?'}`, note: `set up by ${p.name}${lineOf(only.evidence) ?? ''}`, ids: [only.id, ...idsOf(p)], code: true, family: 'boundary', gap: issueOf(p) });
      for (const m of only.members) b.row(card, { id: `${only.id}#${m}`, label: `${m}()`, ids: [only.id] });
      if (only.unknownMemberCount) b.row(card, { id: `${only.id}#?`, label: `${only.unknownMemberCount} not resolved`, ids: [only.id], code: false, unresolved: true });
      continue;
    }
    const card = b.card(lane, { id: p.id, title: p.name, note: p.owner ? `preload script in ${p.owner}` : 'preload script', ids: idsOf(p), code: true, family: 'boundary', quiet: p.owner !== null, gap: issueOf(p) });
    for (const api of apis) {
      b.row(card, { id: api.id, label: `window.${api.apiKey ?? '?'}`, detail: api.members.length === 0 && api.unknownMemberCount ? 'functions not read' : null, ids: [api.id] });
      for (const m of api.members) b.row(card, { id: `${api.id}#${m}`, label: `${api.apiKey ?? '?'}.${m}()`, ids: [api.id] });
    }
  }
}

const ACTS: Record<NodeOf<'ipc-channel'>['usages'][number]['operation'], string> = { send: 'sends', 'send-sync': 'asks', invoke: 'asks', on: 'listens', handle: 'answers' };

/** `vscode:browserView:setTheme` → `vscode:browserView:`. Null when the name has no such structure. */
const channelPrefix = (name: string) => /^(.+[:/.])[^:/.]+$/u.exec(name)?.[1] ?? null;
const FEW_CHANNELS = 8;

function direction(c: NodeOf<'ipc-channel'>): 'to app' | 'to page' | 'both ways' | null {
  const up = c.usages.some((u) => (u.side === 'renderer' && u.operation !== 'on') || (u.side === 'main' && (u.operation === 'on' || u.operation === 'handle')));
  const down = c.usages.some((u) => (u.side === 'renderer' && u.operation === 'on') || (u.side === 'main' && (u.operation === 'send' || u.operation === 'invoke')));
  return up && down ? 'both ways' : up ? 'to app' : down ? 'to page' : null;
}

function messages(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, lane: Lane) {
  const all = nodesOf(ix, 'ipc-channel');
  const own = all.filter((c) => parts.partOf.get(c.id)!.owner === null);
  const named = own.filter((c): c is NodeOf<'ipc-channel'> & { channel: string } => c.channel !== null);
  const groups = new Map<string, typeof named>();
  if (named.length > FEW_CHANNELS) for (const c of named) pushTo(groups, channelPrefix(c.channel) ?? '', c);
  const rest = named.length > FEW_CHANNELS ? [...groups].filter(([prefix, list]) => prefix === '' || list.length < 3).flatMap(([, list]) => list) : named;
  for (const [prefix, list] of [...groups].filter(([p, l]) => p !== '' && l.length >= 3).sort((x, y) => y[1].length - x[1].length)) {
    const card = b.card(lane, { id: `messages:${prefix}`, title: prefix, note: count(list.length, 'message'), code: true, family: 'boundary' });
    for (const c of list) b.row(card, { id: c.id, label: c.channel.slice(prefix.length), detail: direction(c), ids: [c.id] });
  }
  if (rest.length) {
    const card = b.card(lane, { id: 'messages', title: lane.cards.length ? 'Other messages' : capital(count(rest.length, 'message')), family: 'boundary' });
    for (const c of rest) b.row(card, { id: c.id, label: c.channel, detail: direction(c), ids: [c.id] });
  }
  const unnamed = own.filter((c) => c.channel === null);
  if (unnamed.length) {
    const card = b.card(lane, { id: 'messages:unnamed', title: `${unnamed.length} without a name`, note: 'the name is set while the app runs', family: 'gap' });
    for (const c of unnamed) b.row(card, { id: c.id, label: whereShort(c)?.replace(/:\d+$/u, '') ?? 'somewhere', detail: list([...new Set(c.usages.map((u) => ACTS[u.operation]))]).join(''), ids: [c.id], unresolved: true });
  }
  const foreign = all.filter((c) => parts.partOf.get(c.id)!.owner !== null);
  const byOwner = new Map<string, typeof foreign>();
  for (const c of foreign) pushTo(byOwner, parts.partOf.get(c.id)!.owner!, c);
  for (const [owner, list] of byOwner) {
    const card = b.card(lane, { id: `messages:in:${owner}`, title: owner, note: `${count(list.length, 'message')} inside this package`, code: true, family: 'boundary', quiet: true });
    for (const c of list) b.row(card, { id: c.id, label: c.channel ?? `${c.usages[0]?.operation ?? 'use'}(${c.channelExpression ?? '…'})`, detail: c.channel ? direction(c) : lineOf(c.evidence), ids: [c.id], unresolved: c.channel === null });
  }
}

const whereShort = (n: StudioNode) => {
  const at = whereOf(n.evidence);
  return at === null ? null : basename(at);
};

function mainProcess(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, lane: Lane, s: Sides) {
  const handlers = nodesOf(ix, 'ipc-handler').filter((h) => h.side === 'main');
  const fileOf = (h: StudioNode) => (ix.incoming.get(h.id) ?? []).filter((e) => e.relation === 'contains').map((e) => parts.partOf.get(e.source)!)[0] ?? null;
  const byFile = new Map<Part, NodeOf<'ipc-handler'>[]>();
  for (const h of handlers) {
    const file = fileOf(h);
    if (file) pushTo(byFile, file, h);
  }
  const addHandlers = (card: Card, list: NodeOf<'ipc-handler'>[]) => {
    for (const h of [...list].sort((x, y) => startLine(x) - startLine(y))) {
      b.row(card, { id: h.id, label: h.channel ?? `${h.operation}(${h.channelExpression ?? '…'})`, detail: lineOf(h.evidence), ids: [h.id], unresolved: h.channel === null });
    }
  };
  if (s.main) {
    const card = b.card(lane, { id: s.main.id, title: s.main.name, note: 'starts the app', ids: idsOf(s.main), code: true, family: 'runtime', gap: issueOf(s.main) });
    addHandlers(card, byFile.get(s.main) ?? []);
  }
  for (const [file, list] of byFile) {
    if (file === s.main) continue;
    const card = b.card(lane, { id: file.id, title: file.name, note: file.owner ? `answers messages, in ${file.owner}` : 'answers messages', ids: idsOf(file), code: true, family: 'code', quiet: file.owner !== null });
    addHandlers(card, list);
  }
  const others = s.mainFiles.filter((p) => b.at(p.id) === null).sort(byDegree(parts));
  if (others.length) {
    const card = b.card(lane, { id: 'main-files', title: others.length === 1 ? 'Also uses' : `${capital(count(others.length, 'more file'))}`, note: others.length === 1 ? null : `used by ${s.main?.name ?? 'the main process'}`, family: 'code' });
    for (const p of others) b.row(card, { id: p.id, label: p.name, detail: p.where, ids: idsOf(p) });
  }
  const loose = s.loose.filter((p) => b.at(p.id) === null).sort(byDegree(parts));
  if (loose.length) {
    const card = b.card(lane, { id: 'loose-files', title: capital(count(loose.length, 'other script')), note: 'REA didn’t see what loads these', family: 'code', quiet: true });
    for (const p of loose) b.row(card, { id: p.id, label: p.name, detail: p.where, ids: idsOf(p) });
  }
  if (s.sources.length) {
    const card = b.card(lane, { id: 'typescript', title: capital(count(s.sources.length, 'TypeScript file')), note: 'shipped as source, not run', family: 'code', quiet: true });
    for (const p of [...s.sources].sort(byDegree(parts))) b.row(card, { id: p.id, label: p.name, detail: p.where, ids: idsOf(p) });
  }
}
const startLine = (n: StudioNode) => {
  const loc = n.evidence.find((e) => e.location?.kind === 'source-range')?.location;
  return loc?.kind === 'source-range' ? loc.start.line * 10_000 + loc.start.column : 0;
};

/** What the app's own code reaches: addresses, stored data, Node.js, Electron features, packages and native code. */
function system(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, lane: Lane, own: Part[]) {
  const ownIds = new Set(own.flatMap(idsOf));
  const addresses = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e));
  if (addresses.length) {
    const card = b.card(lane, { id: 'addresses', title: 'Web addresses', note: 'named in the code', family: 'system' });
    for (const e of addresses) b.row(card, { id: e.id, label: shownAddress(e.value), ids: [e.id] });
  }
  const stored = nodesOf(ix, 'storage');
  if (stored.length) {
    const named = stored.filter((x) => x.name !== null);
    const card = b.card(lane, { id: 'storage', title: 'Saved settings', note: 'in the page’s local storage', family: 'system' });
    for (const x of named) b.row(card, { id: x.id, label: x.name!, ids: [x.id] });
    const unread = stored.filter((x) => x.name === null);
    if (unread.length) b.row(card, { id: 'storage:unread', label: 'more, with names set while running', ids: unread.map((x) => x.id), code: false, unresolved: true });
  }

  // Imports by the app's own code: Node.js, Electron and packages.
  const imports = new Map<string, { edges: StudioEdge[]; ids: Set<string> }>();
  const features = new Map<string, StudioEdge[]>();
  for (const p of own) for (const e of edgesFrom(ix, p)) {
    if (e.relation !== 'imports') continue;
    const to = ix.byId.get(e.target)!;
    const key = to.kind === 'external-module' ? importKey(to.specifier) : parts.partOf.get(to.id)!.owner;
    if (key === null) continue;
    if (key === 'electron') {
      const name = e.details.importedName;
      if (name && ELECTRON_REACH[name]) pushTo(features, name, e);
      continue;
    }
    const known = imports.get(key) ?? { edges: [], ids: new Set<string>() };
    known.edges.push(e);
    known.ids.add(e.target);
    imports.set(key, known);
  }
  const reached = NODE_REACH.filter(([m]) => imports.has(`node:${m}`));
  if (reached.length) {
    const card = b.card(lane, { id: 'node', title: 'Node.js', note: 'how it reaches the computer', family: 'system' });
    for (const [m, what] of reached) b.row(card, { id: `node:${m}`, label: m, detail: what, ids: [...imports.get(`node:${m}`)!.ids] });
  }
  if (features.size) {
    const card = b.card(lane, { id: 'electron', title: 'Electron features', note: null, family: 'system' });
    for (const [name] of [...features].sort(([a], [c]) => a.localeCompare(c))) b.row(card, { id: `electron:${name}`, label: name, detail: ELECTRON_REACH[name]!, ids: [features.get(name)![0]!.target] });
  }
  const addons = nodesOf(ix, 'native-addon');
  if (addons.length) {
    const card = b.card(lane, { id: 'addons', title: 'Native code', note: count(addons.length, 'compiled add-on'), family: 'system' });
    const rank = (n: StudioNode) => (parts.partOf.get(n.id)!.owner ? 1 : 0);
    for (const n of [...addons].sort((x, y) => rank(x) - rank(y) || x.path.localeCompare(y.path))) b.row(card, { id: n.id, label: basename(n.path), detail: knownPurpose(basename(n.path)) ? null : parts.partOf.get(n.id)!.owner, ids: [n.id] });
  }
  const packages = [...imports].filter(([k]) => !k.startsWith('node:'));
  if (packages.length) {
    const card = b.card(lane, { id: 'packages', title: 'Packages', note: 'code from other people', family: 'code' });
    for (const [name, use] of packages.sort((x, y) => y[1].edges.length - x[1].edges.length || x[0].localeCompare(y[0]))) b.row(card, { id: `package:${name}`, label: name, ids: [...use.ids] });
  }

  // Lines from whichever file does the reaching.
  for (const p of own) {
    const from = b.at(p.id);
    if (!from) continue;
    for (const e of edgesFrom(ix, p)) {
      const to = ix.byId.get(e.target);
      if (!to || ownIds.has(to.id)) continue;
      if (e.relation === 'imports' && (to.kind === 'external-module' || parts.partOf.get(to.id)!.owner)) {
        const key = to.kind === 'external-module' ? importKey(to.specifier) : parts.partOf.get(to.id)!.owner;
        if (key === 'electron') {
          const name = e.details.importedName;
          if (name && features.has(name)) b.wire(from, `electron:${name}`, 'use', certaintyOf(e));
        } else if (key) b.wire(from, key.startsWith('node:') ? key : `package:${key}`, 'use', certaintyOf(e));
      } else if (to.kind === 'storage' || to.kind === 'endpoint' || to.kind === 'native-addon' || to.kind === 'worker') {
        b.wire(from, to.kind === 'storage' && to.name === null ? 'storage:unread' : to.id, 'use', certaintyOf(e));
      }
    }
  }
}

/** `node:fs`, `electron`, or a package's name. Null for relative and unreadable specifiers. */
function importKey(specifier: string): string | null {
  if (!specifier || /^[./]/u.test(specifier)) return null;
  if (specifier === 'electron' || specifier.startsWith('electron/')) return 'electron';
  if (isNodeBuiltin(specifier)) return `node:${builtinName(specifier)}`;
  return specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0]!;
}

interface Hop { from: string; step: PathStep }

/** Message paths: page script → bridge function → message → the code that answers. */
function messagePaths(ix: ProjectIndex, parts: PartIndex, b: MapBuilder): Path[] {
  const paths: Path[] = [];
  const answers = (channel: NodeOf<'ipc-channel'>) => (ix.incoming.get(channel.id) ?? [])
    .filter((e) => e.relation === 'handles')
    .map((e) => ({ e, h: ix.byId.get(e.source) }))
    .filter((x): x is { e: StudioEdge; h: NodeOf<'ipc-handler'> } => x.h?.kind === 'ipc-handler' && x.h.side === 'main');
  const answerSteps = (channel: NodeOf<'ipc-channel'>): PathStep[] => answers(channel).map(({ e, h }) => {
    const file = (ix.incoming.get(h.id) ?? []).filter((x) => x.relation === 'contains').map((x) => parts.partOf.get(x.source)!)[0];
    return {
      from: b.at(channel.id), at: b.at(h.id), ids: [h.id, ...(file ? idsOf(file) : [])], where: whereOf(h.evidence), certainty: certaintyOf(e),
      text: say`${file ? ref(file.name, idsOf(file)) : 'The main process'} answers ${ref(channel.channel ?? 'it', [h.id])}`,
    };
  });
  const covered = new Set<string>();
  for (const api of nodesOf(ix, 'bridge-api')) {
    if (parts.partOf.get(api.id)!.owner !== null) continue;
    const setBy = (ix.incoming.get(api.id) ?? []).filter((e) => e.relation === 'exposes').map((e) => parts.partOf.get(e.source)!)[0];
    for (const e of ix.outgoing.get(api.id) ?? []) {
      const channel = ix.byId.get(e.target);
      const member = bridgeMember(e, api.apiKey);
      if (channel?.kind !== 'ipc-channel' || !member) continue;
      covered.add(channel.id);
      const callers: Hop[] = [];
      for (const c of ix.incoming.get(api.id) ?? []) {
        if (c.relation !== 'calls' || c.details.mechanism !== `window.${api.apiKey}.${member}`) continue;
        const file = parts.partOf.get(c.source)!;
        if (callers.some((x) => x.from === file.id)) continue;
        callers.push({ from: file.id, step: {
          from: b.at(file.id), at: `${api.id}#${member}`, ids: [...idsOf(file), api.id], where: whereOf(c.evidence), certainty: certaintyOf(c),
          text: say`${ref(file.name, idsOf(file))} calls ${ref(`${api.apiKey}.${member}()`, [api.id])}`,
        } });
      }
      const send: PathStep = {
        from: `${api.id}#${member}`, at: b.at(channel.id), ids: [api.id, channel.id], where: whereOf(e.evidence), certainty: certaintyOf(e),
        text: say`${setBy ? ref(setBy.name, idsOf(setBy)) : 'The preload script'} sends ${ref(channel.channel ?? 'a message', [channel.id])}${e.details.operation === 'invoke' ? ' and waits for the answer' : ''}`,
      };
      paths.push({ id: `${api.id}#${member}`, title: `${api.apiKey}.${member}()`, code: true, steps: [...callers.map((c) => c.step), send, ...answerSteps(channel)] });
    }
  }
  // Messages sent without a bridge REA could follow.
  for (const channel of nodesOf(ix, 'ipc-channel')) {
    if (covered.has(channel.id) || channel.channel === null || parts.partOf.get(channel.id)!.owner !== null) continue;
    const senders = (ix.incoming.get(channel.id) ?? []).filter((e) => (e.relation === 'sends' || e.relation === 'invokes') && ix.byId.get(e.source)?.kind !== 'bridge-api');
    const replies = answerSteps(channel);
    if (!senders.length || !replies.length) continue;
    const seen = new Set<string>();
    const sends = senders.flatMap((e): PathStep[] => {
      const file = parts.partOf.get(e.source)!;
      if (seen.has(file.id)) return [];
      seen.add(file.id);
      return [{ from: b.at(file.id), at: b.at(channel.id), ids: [...idsOf(file), channel.id], where: whereOf(e.evidence), certainty: certaintyOf(e), text: say`${ref(file.name, idsOf(file))} sends ${ref(channel.channel!, [channel.id])}` }];
    });
    paths.push({ id: channel.id, title: channel.channel, code: true, steps: [...sends, ...replies] });
  }
  return paths;
}

/** The bridge member a REA call path belongs to: `electron-call-path notesApi.save (candidate)` → `save`. */
export function bridgeMember(e: StudioEdge, apiKey: string | null): string | null {
  const path = /^electron-call-path (\S+) \(/u.exec(e.details.pairingBasis ?? '')?.[1];
  return path && apiKey && path.startsWith(`${apiKey}.`) ? path.slice(apiKey.length + 1) : null;
}

function wireMessages(ix: ProjectIndex, parts: PartIndex, b: MapBuilder) {
  for (const api of nodesOf(ix, 'bridge-api')) {
    for (const e of ix.incoming.get(api.id) ?? []) {
      if (e.relation !== 'calls') continue;
      const member = e.details.mechanism?.slice(`window.${api.apiKey}.`.length);
      b.wire(b.at(e.source), member && api.members.includes(member) ? `${api.id}#${member}` : b.at(api.id), 'call', certaintyOf(e));
    }
    for (const e of ix.outgoing.get(api.id) ?? []) {
      const member = bridgeMember(e, api.apiKey);
      b.wire(member && api.members.includes(member) ? `${api.id}#${member}` : b.at(api.id), b.at(e.target), 'message', certaintyOf(e));
    }
  }
  for (const channel of nodesOf(ix, 'ipc-channel')) {
    const into = ix.incoming.get(channel.id) ?? [];
    const viaBridge = into.some((e) => ix.byId.get(e.source)?.kind === 'bridge-api');
    for (const e of into) {
      const from = ix.byId.get(e.source);
      if (e.relation === 'handles' && from?.kind === 'ipc-handler') {
        // The main process answers; on the page side a listener receives, so that line runs back to its script.
        if (from.side === 'main') b.wire(b.at(channel.id), b.at(from.id), 'message', certaintyOf(e));
        else {
          const file = (ix.incoming.get(from.id) ?? []).find((x) => x.relation === 'contains')?.source;
          b.wire(b.at(channel.id), b.at(file), 'message', certaintyOf(e));
        }
      } else if ((e.relation === 'sends' || e.relation === 'invokes') && from && from.kind !== 'bridge-api' && !viaBridge) {
        b.wire(b.at(from.id), b.at(channel.id), 'message', certaintyOf(e));
      }
    }
  }
}

export interface Built { b: MapBuilder; paths: Path[]; summary: Sentence[] }

export function buildElectron(ix: ProjectIndex, parts: PartIndex): Built {
  const b = new MapBuilder();
  const s = sidesOf(ix, parts);
  const page = b.lane('page', 'Page', 'What people see', 'No windows or pages found');
  const bridge = b.lane('bridge', 'Bridge', 'What the page may call', 'No bridge found');
  const message = b.lane('messages', 'Messages', 'Between page and app', 'No messages found');
  const main = b.lane('main', 'Main process', 'Runs with full access', 'No main process found');
  const reach = b.lane('system', 'System', 'What the app reaches', 'Nothing found');
  windowsAndPages(ix, parts, b, page, s);
  writtenIn(ix, b, page);
  bridges(ix, b, bridge, s);
  messages(ix, parts, b, message);
  mainProcess(ix, parts, b, main, s);
  wireMessages(ix, parts, b);
  const own = parts.parts.filter((p) => p.owner === null && isScript(p));
  system(ix, parts, b, reach, own);
  // Handlers stay in file order; messages follow their handlers, and bridge functions follow their messages.
  for (const card of message.cards) b.orderRowsBy(card, (id) => b.linkedPosition(id, 'from'));
  for (const card of bridge.cards) b.orderRowsBy(card, (id) => b.linkedPosition(id, 'from'));
  const paths = messagePaths(ix, parts, b);
  const drawn = b.lanes.flatMap((l) => l.cards.flatMap((c) => c.rows.map((r) => r.id)));
  const position = new Map(drawn.map((id, i) => [id, i]));
  paths.sort((x, y) => (position.get(x.id) ?? 0) - (position.get(y.id) ?? 0));
  return { b, paths, summary: electronSummary(ix, parts, s, paths, drawn) };
}

function electronSummary(ix: ProjectIndex, parts: PartIndex, s: Sides, paths: Path[], drawn: string[]): Sentence[] {
  const out: Sentence[] = [];
  const file = (p: Part) => ref(p.name, idsOf(p));
  const windows = nodesOf(ix, 'window');
  const pages = s.pages.filter((p) => p.owner === null);
  const opens: Sentence = windows.length ? say` and opens ${ref(count(windows.length, 'window'), windows.map((w) => w.id), false)}` : [];
  const shows: Sentence = pages.length ? say`${windows.length ? ', showing ' : ' and has '}${pages.length > 1 && !windows.length ? `${pages.length} pages, ` : ''}${list(pages.map(file), 3)}` : [];
  if (s.main) out.push(say`It starts in ${file(s.main)}${opens}${shows}.`);
  else if (pages.length) out.push(say`It has ${count(pages.length, 'page')}: ${list(pages.map(file), 3)}.`);

  const apis = nodesOf(ix, 'bridge-api').filter((a) => parts.partOf.get(a.id)!.owner === null);
  const folders = sourceFolders(ix);
  if (folders.length > 1) out.push(say`Its authors kept the code in folders such as ${list(folders.slice(0, 4).map((f) => ref(f.folder, f.files.slice(0, 40).map((x) => x.id))), 4)}.`);
  const readable = apis.filter((a) => a.members.length > 0);
  if (readable.length) {
    const [first, ...more] = readable;
    out.push(say`The page asks the app for things through ${ref(`window.${first!.apiKey ?? '?'}`, [first!.id])}, which offers ${list(drawn.filter((id) => id.startsWith(`${first!.id}#`) && !id.endsWith('#?')).map((id) => ref(`${id.slice(first!.id.length + 1)}()`, [first!.id])), 5)}${more.length ? say`. It also gets ${list(more.map((a) => ref(`window.${a.apiKey ?? '?'}`, [a.id])), 3)}` : ''}.`);
  } else if (apis.length) {
    out.push(say`Preload scripts hand the page ${list(uniqueRefs(apis.map((a) => ref(`window.${a.apiKey ?? '?'}`, [a.id]))), 4)}. REA couldn’t read which functions are inside.`);
  }
  if (!apis.length && s.preloads.length) {
    const own = s.preloads.filter((p) => p.owner === null);
    if (own.length) out.push(say`${capital(count(own.length, 'preload script'))} ${own.length === 1 ? 'runs' : 'run'} before its pages load: ${list(own.map(file), 3)}. REA didn’t find what ${own.length === 1 ? 'it hands' : 'they hand'} to the page.`);
  }
  const channels = nodesOf(ix, 'ipc-channel').filter((c) => parts.partOf.get(c.id)!.owner === null);
  const order = new Map([...drawn].map((id, i) => [id, i]));
  const named = channels.filter((c) => c.channel !== null).sort((x, y) => (order.get(x.id) ?? 0) - (order.get(y.id) ?? 0));
  const unnamed = channels.length - named.length;
  if (named.length) {
    const answered = paths.filter((p) => p.steps.some((x) => /answers/u.test(String(x.text[1] ?? '')))).length;
    out.push(say`${capital(count(named.length, 'named message'))} ${named.length === 1 ? 'crosses' : 'cross'} between the page and the main process: ${list(named.map((c) => ref(c.channel!, [c.id])), 4)}.${answered && answered === named.length ? ' REA found the code that answers each one.' : ''}`);
  }
  if (unnamed && named.length) out.push(say`${capital(count(unnamed, 'more message'))} ${unnamed === 1 ? 'has a name' : 'have names'} REA couldn’t read, because ${unnamed === 1 ? 'it’s' : 'they’re'} set while the app runs.`);
  else if (unnamed) out.push(say`The page and the main process exchange ${ref('messages', channels.map((c) => c.id), false)}, but REA couldn’t read their names, because they’re set while the app runs.`);
  const inPackages = nodesOf(ix, 'ipc-channel').filter((c) => parts.partOf.get(c.id)!.owner !== null);
  if (!channels.length && inPackages.length) {
    const owners = [...new Set(inPackages.map((c) => parts.partOf.get(c.id)!.owner!))];
    out.push(say`REA found no messages in its own code. The ${ref(count(inPackages.length, 'message'), inPackages.map((c) => c.id), false)} it did find ${inPackages.length === 1 ? 'belongs' : 'belong'} to ${owners.length === 1 ? ref(owners[0]!, inPackages.map((c) => c.id)) : count(owners.length, 'package')}.`);
  }

  const own = parts.parts.filter((p) => p.owner === null && isScript(p));
  const using = (m: string) => own.filter((p) => edgesFrom(ix, p).some((e) => e.relation === 'imports' && importKey(specifierOf(ix.byId.get(e.target))) === `node:${m}`));
  const can: [who: Part[], what: string][] = [
    [using('fs'), 'read and write files'], [using('child_process'), 'start other programs'],
    [[...new Set([...using('http'), ...using('https'), ...using('net')])], 'make network connections'],
  ];
  const able = can.filter(([who]) => who.length > 0);
  if (able.length) {
    out.push(say`Through Node.js its code can ${list(able.map(([who, what]) => ref(what, who.flatMap(idsOf), false)), 5)}.`);
  }
  // Page code that imports Node.js itself isn't kept behind a bridge.
  const pageCode = [...s.pageScripts.values()].flat().filter((p) => p.owner === null && edgesFrom(ix, p).some((e) => e.relation === 'imports' && /^(node:|electron$)/u.test(importKey(specifierOf(ix.byId.get(e.target))) ?? '')));
  if (pageCode.length && !apis.length) out.push(say`${list(pageCode.map(file), 2)} ${pageCode.length === 1 ? 'uses' : 'use'} Node.js directly from the page, without a bridge in between.`);
  const packages = new Map<string, string[]>();
  for (const p of own) for (const e of edgesFrom(ix, p)) {
    if (e.relation !== 'imports') continue;
    const to = ix.byId.get(e.target)!;
    const key = to.kind === 'external-module' ? importKey(to.specifier) : parts.partOf.get(to.id)!.owner;
    if (key && key !== 'electron' && !key.startsWith('node:')) pushTo(packages, key, to.id);
  }
  if (packages.size) out.push(say`Its own code builds on ${count(packages.size, 'package')} by other people, including ${list([...packages].sort((x, y) => y[1].length - x[1].length || x[0].localeCompare(y[0])).map(([name, ids]) => ref(name, [...new Set(ids)])), 3)}.`);
  out.push(...reachSentences(ix, parts));
  return out;
}

const specifierOf = (n: StudioNode | undefined) => (n?.kind === 'external-module' ? n.specifier : '');
const uniqueRefs = (refs: Phrase[]) => {
  const seen = new Set<string>();
  return refs.filter((r) => typeof r === 'string' || (!seen.has(r.text) && seen.add(r.text)));
};

/** Addresses, settings and native add-ons, in one sentence each. */
function reachSentences(ix: ProjectIndex, parts: PartIndex): Sentence[] {
  const out: Sentence[] = [];
  const addresses = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e));
  if (addresses.length) out.push(say`Its code names ${count(addresses.length, 'web address', 'web addresses')}: ${list(addresses.map((e) => ref(shownAddress(e.value), [e.id])), 3)}.`);
  const settings = nodesOf(ix, 'storage').filter((x) => x.name !== null);
  if (settings.length) out.push(say`It keeps ${count(settings.length, 'named setting')} in local storage, such as ${list(settings.slice(0, 3).map((x) => ref(x.name!, [x.id])), 3)}.`);
  const addons = nodesOf(ix, 'native-addon');
  if (addons.length) {
    const ownFirst = [...addons].sort((a, b) => Number(parts.partOf.get(a.id)!.owner !== null) - Number(parts.partOf.get(b.id)!.owner !== null));
    const uses = new Map<string, NodeOf<'native-addon'>>();
    for (const n of ownFirst) {
      const what = knownPurpose(basename(n.path));
      if (what && !uses.has(what)) uses.set(what, n);
    }
    out.push(say`It ships ${ref(count(addons.length, 'native add-on'), addons.map((n) => n.id), false)}, compiled code that JavaScript loads.${uses.size ? say` Judging by their names, they’re for ${list([...uses].sort((x, y) => knownRank(basename(x[1].path)) - knownRank(basename(y[1].path))).map(([what, n]) => say`${what} (${ref(basename(n.path), [n.id])})`), 5)}.` : say` They include ${list(ownFirst.map((n) => ref(basename(n.path), [n.id])), 3)}.`}`);
  }
  return out;
}

export function buildJavascript(ix: ProjectIndex, parts: PartIndex): Built {
  const b = new MapBuilder();
  const start = b.lane('start', 'Starts at', 'Where it begins', 'No starting file found');
  const files = b.lane('files', 'Its files', 'The app’s own code', 'No scripts of its own found');
  const reach = b.lane('system', 'System', 'What the app reaches', 'Nothing found');
  const own = parts.parts.filter((p) => p.owner === null && isScript(p));
  const root = nodesOf(ix, 'package').find((p) => p.path === 'package.json');
  const entry = root?.main ? own.find((p) => 'path' in p.nodes[0]! && samePath((p.nodes[0] as { path: string }).path, root.main!)) : undefined;
  const pages = parts.parts.filter((p) => p.owner === null && partNode(p, 'file')?.fileKind === 'html');
  if (entry) b.card(start, { id: entry.id, title: entry.name, note: 'named in package.json', ids: idsOf(entry), code: true, family: 'runtime', gap: issueOf(entry) });
  for (const p of pages) b.card(start, { id: p.id, title: p.name, note: 'web page', ids: idsOf(p), code: true, family: 'runtime' });
  const folders = new Map<string, Part[]>();
  for (const p of own) if (p !== entry) pushTo(folders, p.where ?? '', p);
  for (const [where, list] of [...folders].sort((x, y) => y[1].length - x[1].length)) {
    const card = b.card(files, { id: `folder:${where}`, title: where || 'Top level', note: count(list.length, 'file'), code: where !== '', family: 'code' });
    for (const p of list.sort(byDegree(parts))) b.row(card, { id: p.id, label: p.name, ids: idsOf(p) });
  }
  for (const p of own) for (const e of edgesFrom(ix, p)) if (e.relation === 'imports' && parts.partOf.get(e.target)!.owner === null) b.wire(b.at(p.id), b.at(e.target), 'call', certaintyOf(e));
  system(ix, parts, b, reach, own);
  const summary: Sentence[] = [];
  if (entry) summary.push(say`It starts in ${ref(entry.name, idsOf(entry))} and has ${count(own.length, 'script')} of its own.`);
  else if (own.length) summary.push(say`It has ${count(own.length, 'script')} of its own. REA didn’t find a starting file.`);
  summary.push(...reachSentences(ix, parts));
  return { b, paths: [], summary };
}
const samePath = (a: string, declared: string) => {
  const clean = declared.replace(/^\.\//u, '');
  return a === clean || a === `${clean}.js` || a === `${clean}/index.js`;
};

export { edgesInto, weakest };
