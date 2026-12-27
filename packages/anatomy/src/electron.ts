// Electron and plain JavaScript apps.
//
// Electron reads left to right the way a click travels: the page, the bridge its preload script set up,
// the message, the main process that answers, and what that reaches on the computer.
import type { StudioEdge, StudioNode } from '@rea-studio/schema';
import { knownPurpose, knownRank } from './known.js';
import { abilitiesBrief, abilitiesOf } from './machine.js';
import { MapBuilder } from './map.js';
import { drawMessages, direction, messagesOf, themesOf, type Message } from './messages.js';
import { memberDoing } from './members.js';
import { computerDoes, computerWords, UNNAMED } from './names/computer.js';
import type { Built } from './built.js';
import { importKey, isCode, isScript, isTypeScript, packageUses } from './package-uses.js';
import { edgesFrom, fileRow, partNode, type PartIndex } from './parts.js';
import { basename, bridgeFunctions, certaintyOf, dirname, displayName, isUnlikelyEndpoint, lineOf, nodesOf, onWindow, pushTo, seenAt, shownAddress, spotIn, whereOf, workerFile, type NodeOf, type ProjectIndex } from './project.js';
import { table } from './tables.js';
import { ELECTRON_REACH, NODE_REACH } from './reach.js';
import { sizeText, spaceOf } from './space.js';
import { topicsOf } from './topics.js';
import type { Card, Certainty, Lane, Part, Path, PathStep, Phrase, Row, Sentence } from './types.js';
import { builtinName, capital, count, inTheirWords, isNodeBuiltin, list, plainText, ref, say } from './words.js';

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
const issueOf = (ix: ProjectIndex, p: Part) => (partNode(p, 'file')?.analysisIssue ? `${capital(ix.reader)} ran out of room before recording its links` : null);

interface Sides {
  main: Part | null;
  mainFiles: Part[];
  preloads: Part[];
  /** Programs of its own that the app starts with `utilityProcess.fork`. */
  helpers: Part[];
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
  const helpers = partsWith('utility').filter((p) => p !== main);
  const taken = new Set([...preloads, ...pages, ...helpers].map((p) => p.id));
  const mainFiles = main ? spread(parts, [main], taken) : [];
  const pageScripts = new Map<string, Part[]>();
  for (const page of pages) {
    const scripts = [...new Set(edgesFrom(ix, page).filter((e) => e.relation === 'loads').map((e) => parts.partOf.get(e.target)!).filter((p) => p && isScript(p)))];
    pageScripts.set(page.id, scripts);
  }
  const roots = [...pageScripts.values()].flat().filter((p) => p.owner === null);
  for (const p of spread(parts, roots, taken)) pushTo(pageScripts, pages.find((page) => page.owner === null)?.id ?? '', p);
  spread(parts, preloads, taken);
  spread(parts, helpers, taken);
  const loose = parts.parts.filter((p) => p.owner === null && isScript(p) && !taken.has(p.id));
  const sources = parts.parts.filter((p) => p.owner === null && isCode(p) && isTypeScript(p));
  return { main, mainFiles, preloads, helpers, pages, pageScripts, loose, sources };
}

/** Whether something is in the app's own code, rather than in a package it ships. */
const inOwnCode = (parts: PartIndex) => (n: StudioNode) => parts.partOf.get(n.id)!.owner === null;

function windowsAndPages(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, lane: Lane, s: Sides) {
  const own = inOwnCode(parts);
  const windows = nodesOf(ix, 'window').filter(own);
  if (windows.length === 1) {
    const w = windows[0]!;
    const card = b.card(lane, { id: w.id, title: 'Window', note: `opened in ${spotIn(basename(w.sourcePath), w.evidence)}`, ids: [w.id], family: 'runtime' });
    for (const p of w.webPreferences) {
      if (typeof p.value === 'boolean') b.row(card, { id: `${w.id}#${p.name}`, label: p.name, detail: p.value ? 'on' : 'off', ids: [w.id] });
    }
  } else if (windows.length > 1) {
    const card = b.card(lane, { id: 'windows', title: 'Windows', note: `opened at ${count(windows.length, 'place')} in the code`, family: 'runtime' });
    for (const w of windows) b.row(card, { id: w.id, label: spotIn(basename(w.sourcePath), w.evidence), detail: w.preloadPath ? basename(w.preloadPath) : null, ids: [w.id] });
  }
  const ownPages = s.pages.filter((p) => p.owner === null);
  const uses = new Map<Part, number>();
  for (const page of ownPages) for (const p of s.pageScripts.get(page.id) ?? []) uses.set(p, (uses.get(p) ?? 0) + 1);
  const shared = [...uses].filter(([, n]) => n > 1).map(([p]) => p);
  for (const page of ownPages) {
    const card = b.card(lane, { id: page.id, title: page.name, note: page.where ?? 'web page', ids: idsOf(page), code: true, family: 'runtime' });
    for (const p of (s.pageScripts.get(page.id) ?? []).filter((x) => !shared.includes(x))) b.row(card, { id: p.id, label: p.name, detail: p.owner ? 'package' : null, ids: idsOf(p) });
  }
  if (shared.length) {
    const card = b.card(lane, { id: 'shared-scripts', title: 'Shared scripts', note: 'loaded by several pages', family: 'code' });
    for (const p of shared) b.row(card, { id: p.id, label: p.name, detail: p.owner ? 'package' : null, ids: idsOf(p) });
  }
  const workers = nodesOf(ix, 'worker').filter(own);
  if (workers.length) {
    const card = b.card(lane, { id: 'workers', title: capital(count(workers.length, 'background worker')), note: workers.length === 1 ? 'runs on its own thread' : 'each on its own thread', family: 'runtime' });
    const service = (w: StudioNode) => (ix.incoming.get(w.id) ?? []).some((e) => e.details.linkKind === 'service-worker');
    for (const w of workers) b.row(card, { id: w.id, label: parts.partOf.get(w.id)!.name, detail: service(w) ? 'service worker' : lineOf(w.evidence), ids: [w.id], unresolved: w.resolvedPath === null && workerFile(w) === null });
  }
  const pages = s.pages.filter((p) => p.owner !== null);
  const others = [...nodesOf(ix, 'window'), ...nodesOf(ix, 'worker')].filter((n) => !own(n));
  if (pages.length || others.length) {
    const card = b.card(lane, { id: 'package-pages', title: 'Inside packages', note: 'the app may never show these', family: 'code', quiet: true });
    for (const p of pages) b.row(card, { id: p.id, label: p.name, detail: p.owner, ids: idsOf(p) });
    for (const n of others) b.row(card, { id: n.id, label: n.kind === 'window' ? `window in ${basename(n.sourcePath)}` : parts.partOf.get(n.id)!.name, detail: parts.partOf.get(n.id)!.owner, ids: [n.id], code: n.kind !== 'window' });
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

/** A bridge with more functions than this shows what they're about: `clipboard`, 7 functions. */
const MANY_FUNCTIONS = 12;
function bridgeRows(b: MapBuilder, card: Card, api: NodeOf<'bridge-api'>, before: string) {
  const all = bridgeFunctions(api);
  const add = (m: string): Row => b.row(card, { id: `${api.id}#${m}`, label: `${before}${m}()`, ids: [api.id] });
  const { topics, rest } = all.length > MANY_FUNCTIONS ? topicsOf(all, (m) => m, 2) : { topics: [], rest: all };
  for (const { title, items } of topics) {
    // Names that only start alike, such as `get_x` and `get_y`, aren't kept together in the code.
    if (!title.endsWith('.')) { items.forEach(add); continue; }
    const name = `${before}${title.slice(0, -1)}`;
    const row = b.row(card, { id: `${api.id}#${title}`, label: name, alone: `${api.apiKey ?? '?'}.${title.slice(0, -1)}`, detail: count(items.length, 'function'), ids: [api.id] });
    for (const m of items) b.standsFor(row, `${api.id}#${m}`);
  }
  rest.forEach(add);
}

function bridges(ix: ProjectIndex, b: MapBuilder, lane: Lane, s: Sides) {
  for (const p of s.preloads) {
    const apis = [...new Set(edgesFrom(ix, p).filter((e) => e.relation === 'exposes').map((e) => ix.byId.get(e.target)))].filter((n): n is NodeOf<'bridge-api'> => n?.kind === 'bridge-api');
    const only = apis.length === 1 ? apis[0]! : null;
    if (only && bridgeFunctions(only).length > 0) {
      const card = b.card(lane, { id: only.id, title: onWindow(only.apiKey), note: `set up by ${spotIn(p.name, only.evidence)}`, ids: [only.id, ...idsOf(p)], code: true, family: 'boundary', gap: issueOf(ix, p) });
      bridgeRows(b, card, only, '');
      if (only.unknownMemberCount && !only.readMembers) b.row(card, { id: `${only.id}#?`, label: `${only.unknownMemberCount} not resolved`, ids: [only.id], code: false, unresolved: true });
      continue;
    }
    const card = b.card(lane, { id: p.id, title: p.name, note: p.owner ? `preload script in ${p.owner}` : 'preload script', ids: idsOf(p), code: true, family: 'boundary', quiet: p.owner !== null, gap: issueOf(ix, p) });
    for (const api of apis) {
      b.row(card, { id: api.id, label: onWindow(api.apiKey), detail: bridgeFunctions(api).length === 0 && api.unknownMemberCount ? 'functions not read' : null, ids: [api.id] });
      bridgeRows(b, card, api, `${api.apiKey ?? '?'}.`);
    }
  }
}

/** With more bridges than this, only the biggest are named. */
const MANY_BRIDGES = 3;
/** With more messages than this, their topics say more than a few of their names. */
const MANY_NAMED = 40;
const MANY_HANDLERS = 8;
/** After everything that `reachWords` ranks. */
const LEAST = 10;
function mainProcess(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, lane: Lane, s: Sides) {
  const handlers = nodesOf(ix, 'ipc-handler').filter((h) => h.side === 'main' && !h.namedByCallers);
  const fileOf = (h: StudioNode) => (ix.incoming.get(h.id) ?? []).filter((e) => e.relation === 'contains').map((e) => parts.partOf.get(e.source)!)[0] ?? null;
  const byFile = new Map<Part, NodeOf<'ipc-handler'>[]>();
  for (const h of handlers) {
    const file = fileOf(h);
    if (file) pushTo(byFile, file, h);
  }
  const addHandlers = (card: Card, list: NodeOf<'ipc-handler'>[]) => {
    // Without a name, two on one line of packed code can't be told apart. They share a row.
    const rows = new Map<string, NodeOf<'ipc-handler'>[]>();
    const labelOf = (h: NodeOf<'ipc-handler'>) => h.channel ?? `${h.operation}(${h.channelExpression ?? '…'})`;
    // In the order of the file, unless only the first few can be seen.
    const telling = new Map(list.length > MANY_HANDLERS ? list.map((h) => [h, reachesOf(ix, parts, h)[0]?.rank ?? LEAST]) : []);
    for (const h of [...list].sort((x, y) => (telling.get(x) ?? 0) - (telling.get(y) ?? 0) || startLine(x) - startLine(y))) pushTo(rows, h.channel === null ? `${labelOf(h)} ${lineOf(h.evidence) ?? h.id}` : h.id, h);
    for (const same of rows.values()) {
      const h = same[0]!;
      const line = lineOf(h.evidence);
      // On its card the message is what tells rows apart. From the message itself, the place is.
      b.row(card, { id: h.id, label: labelOf(h), alone: spotIn(card.title, h.evidence), detail: same.length > 1 ? `${line}, ${same.length} times` : line, ids: same.map((x) => x.id), unresolved: h.channel === null });
    }
  };
  if (s.main) {
    const card = b.card(lane, { id: s.main.id, title: s.main.name, note: 'starts the app', ids: idsOf(s.main), code: true, family: 'runtime', gap: issueOf(ix, s.main) });
    addHandlers(card, byFile.get(s.main) ?? []);
  }
  for (const [file, list] of byFile) {
    if (file === s.main) continue;
    const card = b.card(lane, { id: file.id, title: file.name, note: file.owner ? `answers messages, in ${file.owner}` : 'answers messages', ids: idsOf(file), code: true, family: 'code', quiet: file.owner !== null });
    addHandlers(card, list);
  }
  if (s.helpers.length) {
    const card = b.card(lane, { id: 'helpers', title: capital(count(s.helpers.length, 'helper process', 'helper processes')), note: s.helpers.length === 1 ? 'a separate program it starts' : 'separate programs it starts', family: 'runtime' });
    for (const p of s.helpers) {
      // Without a file of its own the "path" is the code that works it out. Minified, that's one letter.
      const unresolved = !partNode(p, 'file');
      const said = !unresolved || p.name.length > 2;
      b.row(card, { id: p.id, label: said ? p.short ?? p.name : 'chosen while running', alone: said ? p.name : 'a helper process', detail: p.where, ids: idsOf(p), code: said, unresolved });
    }
  }
  const others = s.mainFiles.filter((p) => b.at(p.id) === null).sort(byDegree(parts));
  if (others.length) {
    const card = b.card(lane, { id: 'main-files', title: others.length === 1 ? 'Also uses' : `${capital(count(others.length, 'more file'))}`, note: others.length === 1 ? null : `used by ${s.main?.name ?? 'the main process'}`, family: 'code' });
    for (const p of others) b.row(card, { id: p.id, ...fileRow(p), detail: p.where, ids: idsOf(p) });
  }
  const loose = s.loose.filter((p) => b.at(p.id) === null).sort(byDegree(parts));
  if (loose.length) {
    const card = b.card(lane, { id: 'loose-files', title: capital(count(loose.length, 'other script')), note: `${capital(ix.reader)} didn’t see what loads these`, family: 'code', quiet: true });
    for (const p of loose) b.row(card, { id: p.id, ...fileRow(p), detail: p.where, ids: idsOf(p) });
  }
  if (s.sources.length) {
    const card = b.card(lane, { id: 'typescript', title: capital(count(s.sources.length, 'TypeScript file')), note: 'shipped as source, not run', family: 'code', quiet: true });
    for (const p of [...s.sources].sort(byDegree(parts))) b.row(card, { id: p.id, ...fileRow(p), detail: p.where, ids: idsOf(p) });
  }
}
const startLine = (n: StudioNode) => {
  const loc = n.evidence.find((e) => e.location?.kind === 'source-range')?.location;
  return loc?.kind === 'source-range' ? loc.start.line * 10_000 + loc.start.column : 0;
};

/** Its native add-ons, its own first. Packages often ship the same file in two folders, which counts once. */
function addonsOf(ix: ProjectIndex, parts: PartIndex): NodeOf<'native-addon'>[][] {
  const by = new Map<string, NodeOf<'native-addon'>[]>();
  for (const n of nodesOf(ix, 'native-addon')) pushTo(by, n.bytes === null ? n.id : `${basename(n.path)} ${n.bytes}`, n);
  const rank = ([n]: NodeOf<'native-addon'>[]) => (parts.partOf.get(n!.id)!.owner ? 1 : 0);
  return [...by.values()].sort((x, y) => rank(x) - rank(y) || x[0]!.path.localeCompare(y[0]!.path));
}

/** Written in the code, where nothing shows that it's asked. */
const isOnlyWritten = (e: NodeOf<'endpoint'>) => e.mechanism === 'string-literal';
/** The servers whose addresses are only written somewhere in the code, those with the most first. Servers that the code is seen to ask aren't told twice. */
function writtenServers(ix: ProjectIndex, ours: (n: StudioNode) => boolean): [server: string, NodeOf<'endpoint'>[]][] {
  const serverOf = (e: NodeOf<'endpoint'>) => /^\w+:\/\/(?:www\.)?([^/?#…]+)/iu.exec(e.value)?.[1]?.toLowerCase() ?? e.value;
  const all = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e) && ours(e));
  const asked = new Set(all.filter((e) => !isOnlyWritten(e)).map(serverOf));
  const by = new Map<string, NodeOf<'endpoint'>[]>();
  for (const e of all) if (isOnlyWritten(e) && !asked.has(serverOf(e))) pushTo(by, serverOf(e), e);
  // Most apps talk to servers with their own name. The rest are links to other people's pages as often as not.
  const { name, about } = ix.project.target;
  const own = [name, about?.productName ?? ''].flatMap((s) => s.toLowerCase().replace(/\.\w+$/u, '').split(/[^a-z\d]+/u)).filter((w) => w.length > 3 && !/^(?:desktop|electron|client|studio|beta|core|main|resources)$/u.test(w));
  const isOwn = (server: string) => own.some((w) => server.includes(w));
  return [...by].sort((x, y) => Number(isOwn(y[0])) - Number(isOwn(x[0])) || y[1].length - x[1].length || x[0].localeCompare(y[0]));
}

/** What the app's own code reaches: addresses, stored data, Node.js, Electron features, packages and native code. */
export { UNNAMED };
/** The programs that its code starts, by name. */
export const programsOf = (ix: ProjectIndex): NodeOf<'external-module'>[] => nodesOf(ix, 'external-module').filter((m) => m.specifier.startsWith('program:') && m.specifier !== UNNAMED).sort((x, y) => (ix.incoming.get(y.id)?.length ?? 0) - (ix.incoming.get(x.id)?.length ?? 0) || x.label.localeCompare(y.label));
export function system(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, lane: Lane, own: Part[]) {
  const ownIds = new Set(own.flatMap(idsOf));
  const ours = inOwnCode(parts);
  const programs = programsOf(ix);
  const unnamed = nodesOf(ix, 'external-module').find((m) => m.specifier === UNNAMED);
  if (programs.length || unnamed) {
    const card = b.card(lane, { id: 'programs', title: programs.length + (unnamed ? 1 : 0) === 1 ? 'Another program' : 'Other programs', note: programs.length + (unnamed ? 1 : 0) === 1 ? 'its code starts it' : 'its code starts them', family: 'boundary', quiet: programs.length > 24 });
    for (const p of programs) b.row(card, { id: p.id, label: p.label, ids: [p.id] });
    if (unnamed) b.row(card, { id: unnamed.id, label: programs.length ? 'and others, named while it runs' : 'named while it runs', alone: 'a program named while it runs', ids: [unnamed.id], code: false, unresolved: true });
  }
  const addresses = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e) && !isOnlyWritten(e) && ours(e));
  if (addresses.length) {
    const card = b.card(lane, { id: 'addresses', title: 'Web addresses', note: 'named in the code', family: 'system' });
    for (const e of addresses) b.row(card, { id: e.id, label: shownAddress(e.value), ids: [e.id] });
  }
  const servers = writtenServers(ix, ours);
  if (servers.length) {
    const card = b.card(lane, { id: 'servers', title: servers.length === 1 ? 'Another server' : 'Other servers', note: 'written somewhere in the code', family: 'system', quiet: true });
    for (const [server, found] of servers) b.row(card, { id: `server:${server}`, label: server, detail: found.length > 1 ? count(found.length, 'address', 'addresses') : null, ids: found.map((e) => e.id) });
  }
  const links = nodesOf(ix, 'link-scheme').filter((l) => parts.partOf.get(l.id)!.owner === null);
  if (links.length) {
    const card = b.card(lane, { id: 'links', title: links.length === 1 ? 'Its own kind of link' : 'Its own kinds of link', note: 'registered by the app', family: 'boundary' });
    for (const l of links) b.row(card, { id: l.id, label: displayName(l), detail: l.roles?.includes('os-default-client') ? 'opens the app' : l.roles?.includes('interceptor') ? 'answered by the app' : l.roles?.includes('handler') ? 'for its own pages' : null, ids: [l.id], unresolved: l.scheme === '' });
  }
  const stored = nodesOf(ix, 'storage').filter(ours);
  const databases = stored.filter((x) => x.storageKind === 'sqlite');
  if (databases.length) {
    const card = b.card(lane, { id: 'databases', title: databases.length === 1 ? 'Database' : 'Databases', note: 'kept on this computer', family: 'system' });
    for (const x of databases) b.row(card, { id: x.id, label: x.name ?? 'name not read', alone: x.name ?? 'a database', ids: [x.id], unresolved: x.name === null });
  }
  const settings = stored.filter((x) => x.storageKind !== 'sqlite' && x.storageKind !== 'settings-file' && !x.storageKind.startsWith('editor-') && !x.namedByCallers);
  if (settings.length) {
    const card = b.card(lane, { id: 'storage', title: 'Saved settings', note: 'in the page’s local storage', family: 'system' });
    const named = settings.filter((x) => x.name !== null);
    for (const x of named.length > 8 ? named.sort((x, y) => x.name!.localeCompare(y.name!)) : named) b.row(card, { id: x.id, label: x.name!, ids: [x.id] });
    const unread = settings.filter((x) => x.name === null);
    if (unread.length) b.row(card, { id: 'storage:unread', label: `more, with names ${ix.reader} couldn’t read`, alone: 'settings without a name', ids: unread.map((x) => x.id), code: false, unresolved: true });
  }

  const filed = stored.filter((x) => x.storageKind === 'settings-file' && x.name !== null);
  if (filed.length) {
    const card = b.card(lane, { id: 'settings-file', title: 'Settings file', note: 'kept on this computer', family: 'system' });
    for (const x of filed.sort((x, y) => x.name!.localeCompare(y.name!))) b.row(card, { id: x.id, label: x.name!, ids: [x.id] });
  }

  const borrowed = [...nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e)), ...nodesOf(ix, 'storage').filter((x) => x.name !== null)].filter((n) => !ours(n));
  if (borrowed.length) {
    const card = b.card(lane, { id: 'in-packages', title: 'Inside packages', note: 'addresses and names in code it ships with', family: 'code', quiet: true });
    for (const n of borrowed) b.row(card, { id: n.id, label: n.kind === 'endpoint' ? shownAddress(n.value) : n.name!, detail: parts.partOf.get(n.id)!.owner, ids: [n.id] });
  }

  // Imports by the app's own code: Node.js, Electron and packages.
  const imports = new Map<string, { edges: StudioEdge[]; ids: Set<string> }>();
  const features = new Map<string, StudioEdge[]>();
  for (const p of own) for (const e of edgesFrom(ix, p)) {
    if (e.relation !== 'imports') continue;
    const to = ix.byId.get(e.target)!;
    const key = to.kind === 'external-module' ? importKey(to.specifier) : parts.partOf.get(to.id)!.owner;
    // What an extension uses of its editor has a card of its own.
    if (key === null || key === 'vscode') continue;
    if (key === 'electron') {
      const name = e.details.importedName;
      if (name && Object.hasOwn(ELECTRON_REACH, name)) pushTo(features, name, e);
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
  const addons = addonsOf(ix, parts);
  if (addons.length) {
    const card = b.card(lane, { id: 'addons', title: 'Native code', note: count(addons.length, 'compiled add-on'), family: 'system' });
    for (const same of addons) {
      const n = same[0]!;
      b.row(card, { id: n.id, label: basename(n.path), detail: knownPurpose(basename(n.path)) ?? abilitiesBrief(n) ?? (same.length > 1 ? `in ${count(same.length, 'place')}` : parts.partOf.get(n.id)!.owner), ids: same.map((x) => x.id) });
    }
  }
  const packages = [...imports].filter(([k]) => !k.startsWith('node:'));
  if (packages.length) {
    const card = b.card(lane, { id: 'packages', title: 'Packages', note: 'ready-made code it imports', family: 'code' });
    for (const [name, use] of packages.sort(packageOrder((u) => u.edges.length))) b.row(card, { id: `package:${name}`, label: name, detail: table('node').classifyModule(name)?.means.split(';')[0] ?? null, ids: [...use.ids] });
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
      } else if (to.kind === 'external-module' && to.specifier.startsWith('program:')) b.wire(from, to.id, 'use', certaintyOf(e));
      else if (to.kind === 'storage' && to.namedByCallers) continue;
      else if (to.kind === 'storage' || to.kind === 'endpoint' || to.kind === 'native-addon' || to.kind === 'worker' || to.kind === 'link-scheme') {
        b.wire(from, to.kind === 'storage' && to.name === null && to.storageKind !== 'sqlite' ? 'storage:unread' : to.id, 'use', certaintyOf(e));
      }
    }
  }
}

/** Packages we can say something about come first, then the ones used in the most places. */
const packageOrder = <T>(size: (use: T) => number) => ([a, x]: [string, T], [b, y]: [string, T]) => Number(table('node').classifyModule(a) === null) - Number(table('node').classifyModule(b) === null) || size(y) - size(x) || a.localeCompare(b);


/** The file whose code holds a message handler. */
export const fileOfHandler = (ix: ProjectIndex, parts: PartIndex, h: StudioNode): Part | null => {
  const holder = (ix.incoming.get(h.id) ?? []).find((e) => e.relation === 'contains');
  return holder ? parts.partOf.get(holder.source)! : null;
};

/** Where on the map something a handler reaches is drawn. The app itself is its main file. */
export function spotFor(b: MapBuilder, parts: PartIndex, to: StudioNode, member: string, main: Part | null): string | null {
  if (to.kind === 'ipc-channel' || (to.kind === 'external-module' && to.specifier.startsWith('program:'))) return b.at(to.id);
  if (to.kind === 'external-module' && to.specifier === 'vscode') { const f = table('editor').featureOf(member); return f && b.has(`editor:${f.id}`); }
  if (to.kind === 'external-module' && to.specifier === 'computer') return b.has(`computer:${computerWords(member)}`);
  if (to.kind === 'module') return b.has(`package:${parts.partOf.get(to.id)!.owner}`);
  if (to.kind !== 'external-module') return b.at(to.id);
  const key = importKey(to.specifier);
  if (key === 'electron') return b.has(`electron:${member.split('.')[0]}`) ?? (member.startsWith('app.') ? b.at(main?.id) : null);
  return key === null ? null : b.has(key.startsWith('node:') ? key : `package:${key}`);
}

/** Things like looking up a folder's name, which only matter when there's nothing else to say. */
const MINOR = 5;
export interface Reach {
  e: StudioEdge;
  to: StudioNode;
  member: string;
  /** Finishes "this message …": `writes a file`. */
  short: Sentence;
  /** The same with the function it uses: `writes a file with fs.writeFileSync`. */
  full: Sentence;
  rank: number;
}

/** One thing the code behind a handler uses, in words. Null for what isn't worth a sentence, such as `path.join`. */
function reachWords(parts: PartIndex, to: StudioNode, member: string, given: boolean): Pick<Reach, 'short' | 'full' | 'rank'> | null {
  const same = (words: Sentence, rank: number) => ({ short: words, full: words, rank });
  switch (to.kind) {
    case 'endpoint':
      if (isUnlikelyEndpoint(to)) return null;
      return to.mechanism.startsWith('call:') ? same(say`makes a web request to ${ref(shownAddress(to.value), [to.id])}`, 1) : same(say`mentions ${ref(shownAddress(to.value), [to.id])}`, MINOR);
    // One command of an extension can start another.
    case 'ipc-channel': return to.isCommand ? same(say`starts the command ${ref(to.channel ?? '?', [to.id])}`, 3) : null;
    case 'storage': return same(say`uses ${to.storageKind === 'sqlite' ? 'the database' : 'the saved setting'} ${ref(to.name ?? 'without a name', [to.id], to.name !== null)}`, 2);
    case 'window': return same(say`opens ${ref('a window', [to.id], false)}`, 2);
    case 'worker': return same(say`starts ${ref('a background worker', [to.id], false)}`, 3);
    case 'native-addon': return { short: say`runs compiled code in ${ref(basename(to.path), [to.id])}`, full: say`${member ? say`calls ${ref(`${member}()`, [to.id])}, compiled code in ` : 'runs compiled code in '}${ref(basename(to.path), [to.id])}`, rank: 3 };
    case 'module': case 'external-module': {
      if (to.kind === 'external-module' && to.specifier === UNNAMED) return same(['starts another program'], 0.95);
      if (to.kind === 'external-module' && to.specifier.startsWith('program:')) return same(say`starts ${ref(to.label, [to.id])}`, 0.9);
      if (to.kind === 'external-module' && to.specifier === 'vscode') { const d = table('editor').doingOf(member); return d && same([d.does], d.rank); }
      if (to.kind === 'external-module' && to.specifier === 'computer') return member ? same([computerDoes(member)], 0.8) : null;
      const name = to.kind === 'module' ? parts.partOf.get(to.id)!.owner : importKey(to.specifier);
      if (name === null) return null;
      const module = name.replace(/^node:/u, '');
      const doing = memberDoing(module, member);
      // `kill()` belongs to what `spawn` gave back; there's no `child_process.kill`.
      if (doing) return { short: [doing.does], full: say`${doing.does} with ${ref(given ? `${member}()` : module === 'electron' || !member ? member || module : `${module}.${member}`, [to.id])}`, rank: doing.rank };
      // A package we know, used in a way we don't.
      const known = name === 'electron' || name.startsWith('node:') ? null : table('node').classifyModule(name);
      // One that serves pages or starts programs is most often what it's all for.
      return known ? { short: say`uses ${ref(name, [to.id])}`, full: say`uses ${ref(name, [to.id])}, which ${known.means.split(';')[0]!}`, rank: known.purpose === 'network' || known.purpose === 'processes' ? 1.5 : 4 } : null;
    }
    default: return null;
  }
}

/** What the code behind a handler ends up doing, from REA's function-level analysis, most telling first, each thing once. */
export function reachesOf(ix: ProjectIndex, parts: PartIndex, handler: StudioNode): Reach[] {
  const found = (ix.outgoing.get(handler.id) ?? []).filter((e) => e.relation === 'calls').flatMap((e): Reach[] => {
    const to = ix.byId.get(e.target);
    const member = e.details.member ?? '';
    const words = to && reachWords(parts, to, member, e.origin.source !== 'rea' && / gave back\b/u.test(e.origin.basis));
    return words ? [{ e, to: to!, member, ...words }] : [];
  }).sort((x, y) => x.rank - y.rank);
  const telling = found.filter((r) => r.rank < MINOR);
  const said = new Set<string>();
  return (telling.length ? telling : found).filter((r) => !said.has(plainText(r.short)) && said.add(plainText(r.short)));
}

/**
 * The last step of a path: the most telling thing the code behind a handler does. What else it does is said along with
 * it, because the analysis knows that but not in which order, and a step of its own would claim one.
 */
export function reachSteps(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, handler: StudioNode, main: Part | null, /** Puts what matters most for this kind of path first. */ rank: (r: Reach) => number = (r) => r.rank): PathStep[] {
  const [r, ...more] = reachesOf(ix, parts, handler).sort((x, y) => rank(x) - rank(y));
  if (!r) return [];
  const by = r.e.details.via?.at(-1)?.name;
  return [{
    from: b.at(handler.id), at: spotFor(b, parts, r.to, r.member, main), ids: [handler.id, r.to.id], ...seenAt(r.e.evidence), certainty: certaintyOf(r.e),
    text: say`${by ? ref(`${by}()`, [handler.id]) : 'That code'} ${r.full}${more.length ? say`, and also ${list(more.slice(0, 3).map((m) => m.short), 3)}` : ''}`,
  }];
}

/** Message paths: page script → bridge function → message → the code that answers → what that code does. */
function messagePaths(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, all: Message[], main: Part | null): Path[] {
  const paths: Path[] = [];
  const messageOf = new Map(all.flatMap((m) => m.ids.map((id) => [id, m] as const)));
  /** `sent`: the node the sender used. An answer found on another node of the same name is our match, not REA's. */
  const answerSteps = (m: Message, sent: string, asks = false): PathStep[] => m.ids.flatMap((id) => (ix.incoming.get(id) ?? []).filter((e) => e.relation === 'handles').flatMap((e) => {
    const h = ix.byId.get(e.source);
    if (h?.kind !== 'ipc-handler' || h.side !== 'main') return [];
    // A question asked with `invoke` is only ever answered by `handle`, even when something listens to the same name.
    if (asks && h.operation !== 'handle' && m.ids.some((other) => (ix.incoming.get(other) ?? []).some((x) => { const o = ix.byId.get(x.source); return x.relation === 'handles' && o?.kind === 'ipc-handler' && o.operation === 'handle'; }))) return [];
    const file = fileOfHandler(ix, parts, h);
    const certainty: Certainty = id === sent ? certaintyOf(e) : 'heuristic';
    return [{
      from: b.at(id), at: b.at(h.id), ids: [h.id, ...(file ? idsOf(file) : [])], ...seenAt(h.evidence), certainty,
      text: say`${file ? ref(file.name, idsOf(file)) : 'The main process'} answers ${ref(m.short ?? 'it', [h.id])}`,
    }, ...reachSteps(ix, parts, b, h, main)];
  }));
  const covered = new Set<Message>();
  for (const api of nodesOf(ix, 'bridge-api')) {
    if (parts.partOf.get(api.id)!.owner !== null) continue;
    const setBy = (ix.incoming.get(api.id) ?? []).filter((e) => e.relation === 'exposes').map((e) => parts.partOf.get(e.source)!)[0];
    // One path per function, whatever it does: some send one message after another, or send one and listen for the next.
    const byMember = new Map<string, { e: StudioEdge; message: Message }[]>();
    for (const e of ix.outgoing.get(api.id) ?? []) {
      const message = messageOf.get(e.target);
      const member = bridgeMember(e, api.apiKey);
      if (message && member) pushTo(byMember, member, { e, message });
    }
    for (const [member, does] of byMember) {
      const title = `${api.apiKey}.${member}()`;
      const id = `${api.id}#${member}`;
      const spot = b.has(id) ?? b.at(api.id);
      for (const { message } of does) covered.add(message);
      does.sort((x, y) => placeOf(x.e) - placeOf(y.e));
      const callers = callersOf(ix, parts, api, member);
      const sends = does.filter(({ e }) => e.relation !== 'handles');
      const steps: PathStep[] = [
        ...(sends.length ? together(callers.map(({ c, file }) => ({ e: c, file })), (file) => b.at(file.id), () => spot, (files, one) => say`${files} ${one ? 'calls' : 'call'} ${ref(title, [api.id])}`, [api.id]) : []),
        ...sends.flatMap(({ e, message }): PathStep[] => [{
          from: spot, at: b.at(e.target), ids: [api.id, e.target], ...seenAt(e.evidence), certainty: certaintyOf(e),
          text: say`${setBy ? ref(setBy.name, idsOf(setBy)) : 'The preload script'} sends ${ref(message.short ?? 'a message', [e.target])}${e.details.variant === 'send-to-host' ? ' to the page around this one' : e.details.operation === 'invoke' || e.details.operation === 'send-sync' ? ' and waits for the answer' : ''}`,
        }, ...answerSteps(message, e.target, e.details.operation === 'invoke')]),
        ...does.filter(({ e }) => e.relation === 'handles').flatMap(({ e, message }) => listeningSteps(ix, parts, b, api, member, message, e, sends.length ? [] : callers)),
      ];
      // Listening alone isn't a path: nobody known sends it, and nobody known asked.
      if (sends.length || steps.length > 1) paths.push({ id, title, code: true, steps });
    }
  }
  // Messages sent without a bridge REA could follow.
  for (const m of all) {
    if (covered.has(m) || m.name === null || m.owner !== null) continue;
    const senders = m.ids.flatMap((id) => (ix.incoming.get(id) ?? []).filter((e) => (e.relation === 'sends' || e.relation === 'invokes') && ix.byId.get(e.source)?.kind !== 'bridge-api'));
    const replies = answerSteps(m, senders[0]?.target ?? m.id);
    if (!senders.length || !replies.length) continue;
    paths.push({ id: m.id, title: m.short!, code: true, steps: [...together(senders.map((e) => ({ e, file: parts.partOf.get(e.source)! })), (file) => b.at(file.id), (e) => b.at(e.target), (files, one, e) => say`${files} ${one ? 'sends' : 'send'} ${ref(m.short!, [e.target])}`), ...replies] });
  }
  return paths;
}

/**
 * Files that can each do the same, as one step: they don't take turns. The one that does it from the most places comes
 * first, and it's the one that's drawn.
 */
function together(all: readonly { e: StudioEdge; file: Part }[], from: (file: Part) => string | null, to: (e: StudioEdge) => string | null, words: (files: Sentence, one: boolean, e: StudioEdge) => Sentence, extra: readonly string[] = []): PathStep[] {
  const by = new Map<string, { file: Part; edges: StudioEdge[] }>();
  for (const { e, file } of all) { const known = by.get(file.id); if (known) known.edges.push(e); else by.set(file.id, { file, edges: [e] }); }
  const files = [...by.values()].sort((x, y) => y.edges.length - x.edges.length);
  const first = files[0];
  if (!first) return [];
  const e = first.edges[0]!;
  return [{ from: from(first.file), at: to(e), ids: [...new Set([...files.flatMap(({ file }) => idsOf(file)), ...(extra.length ? extra : [e.target])])], ...seenAt(e.evidence), certainty: certaintyOf(e), text: words(list(files.map(({ file }) => ref(file.name, idsOf(file))), 3), files.length === 1, e) }];
}

/** Where in its file something is, to put things in the order they were written. */
const placeOf = (e: StudioEdge) => (e.evidence.location?.kind === 'source-range' ? e.evidence.location.start.line * 1e6 + e.evidence.location.start.column : 0);

/** The page scripts that call a bridge function, once for every place they do it from. */
const callersOf = (ix: ProjectIndex, parts: PartIndex, api: NodeOf<'bridge-api'>, member: string): { c: StudioEdge; file: Part }[] =>
  (ix.incoming.get(api.id) ?? []).flatMap((c) => (c.relation === 'calls' && c.details.mechanism === `window.${api.apiKey}.${member}` ? [{ c, file: parts.partOf.get(c.source)! }] : []));

/** A message from the app to the page: who sends it, the bridge function that passes it on, and the scripts that asked for it. */
function listeningSteps(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, api: NodeOf<'bridge-api'>, member: string, message: Message, e: StudioEdge, callers: { c: StudioEdge; file: Part }[]): PathStep[] {
  const name = `${api.apiKey}.${member}()`;
  const at = b.has(`${api.id}#${member}`) ?? b.at(api.id);
  const senders = message.ids.flatMap((id) => (ix.incoming.get(id) ?? []).filter((x) => (x.relation === 'sends' || x.relation === 'invokes') && x.details.side === 'main')).map((e) => ({ e, file: parts.partOf.get(e.source)! }));
  return [
    ...together(senders, (file) => b.at(file.id), (x) => b.at(x.target), (files, one, x) => say`${files} ${one ? 'sends' : 'send'} ${ref(message.short ?? 'a message', [x.target])} to the page`),
    { from: b.at(e.target), at, ids: [api.id, e.target], ...seenAt(e.evidence), certainty: certaintyOf(e), text: say`${ref(name, [api.id])} listens for ${ref(message.short ?? 'a message', [e.target])}` },
    ...together(callers.map(({ c, file }) => ({ e: c, file })), () => at, (c) => b.at(parts.partOf.get(c.source)!.id), (files, one) => say`${files} ${one ? 'is told, because it called' : 'are told, because they called'} ${ref(name, [api.id])}`, [api.id]),
  ];
}

/** The bridge member a REA call path belongs to: `electron-call-path notesApi.save (candidate)` → `save`. */
export function bridgeMember(e: StudioEdge, apiKey: string | null): string | null {
  const path = /^electron-call-path (\S+) \(/u.exec(e.details.pairingBasis ?? '')?.[1];
  return path && apiKey && path.startsWith(`${apiKey}.`) ? path.slice(apiKey.length + 1) : null;
}

function wireMessages(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, all: Message[]) {
  for (const api of nodesOf(ix, 'bridge-api')) {
    for (const e of ix.incoming.get(api.id) ?? []) {
      if (e.relation !== 'calls') continue;
      const member = e.details.mechanism?.slice(`window.${api.apiKey}.`.length);
      b.wire(b.at(e.source), (member && b.has(`${api.id}#${member}`)) || b.at(api.id), 'call', certaintyOf(e));
    }
    for (const e of ix.outgoing.get(api.id) ?? []) {
      const member = bridgeMember(e, api.apiKey);
      const here = (member && b.has(`${api.id}#${member}`)) || b.at(api.id);
      if (e.relation === 'handles') b.wire(b.at(e.target), here, 'message', certaintyOf(e));
      else b.wire(here, b.at(e.target), 'message', certaintyOf(e));
    }
  }
  for (const m of all) {
    const into = m.ids.flatMap((id) => ix.incoming.get(id) ?? []);
    const viaBridge = into.some((e) => ix.byId.get(e.source)?.kind === 'bridge-api');
    for (const e of into) {
      const from = ix.byId.get(e.source);
      if (e.relation === 'handles' && from?.kind === 'ipc-handler') {
        // The main process answers; on the page side a listener receives, so that line runs back to its script.
        if (from.side === 'main') b.wire(b.at(m.id), b.at(from.id), 'message', certaintyOf(e));
        else b.wire(b.at(m.id), b.at(fileOfHandler(ix, parts, from)?.id), 'message', certaintyOf(e));
      } else if ((e.relation === 'sends' || e.relation === 'invokes') && from && from.kind !== 'bridge-api' && !viaBridge) {
        b.wire(b.at(from.id), b.at(m.id), 'message', certaintyOf(e));
      }
    }
  }
}

/** From a handler to what its code ends up using. */
function wireReach(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, main: Part | null) {
  for (const h of nodesOf(ix, 'ipc-handler')) for (const e of ix.outgoing.get(h.id) ?? []) {
    const to = ix.byId.get(e.target);
    if (e.relation === 'calls' && to) b.wire(b.at(h.id), spotFor(b, parts, to, e.details.member ?? '', main), 'use', certaintyOf(e));
  }
}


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
  const all = messagesOf(ix, parts);
  drawMessages(all, b, message);
  mainProcess(ix, parts, b, main, s);
  wireMessages(ix, parts, b, all);
  const own = parts.parts.filter((p) => p.owner === null && isScript(p));
  system(ix, parts, b, reach, own);
  // Handlers stay in file order; messages follow their handlers, and bridge functions follow their messages.
  for (const lane of [message, bridge]) {
    const at = b.linkedPositions('from');
    for (const card of lane.cards) b.orderRowsBy(card, at);
  }
  wireReach(ix, parts, b, s.main);
  const paths = messagePaths(ix, parts, b, all, s.main);
  const drawn = b.lanes.flatMap((l) => l.cards.flatMap((c) => c.rows.map((r) => r.id)));
  const position = new Map(drawn.map((id, i) => [id, i]));
  const placeOnMap = (p: Path) => position.get(b.has(p.id) ?? '') ?? drawn.length;
  // A few are listed the way the map has them. Of many, those that do the most come first.
  const telling = new Map(paths.length > MANY_HANDLERS ? paths.map((p) => [p, Math.min(LEAST, ...p.steps.flatMap((x) => x.ids).flatMap((id) => { const h = ix.byId.get(id); return h?.kind === 'ipc-handler' ? [reachesOf(ix, parts, h)[0]?.rank ?? LEAST] : []; }))]) : []);
  paths.sort((x, y) => (telling.get(x) ?? 0) - (telling.get(y) ?? 0) || placeOnMap(x) - placeOnMap(y));
  return { b, paths, summary: electronSummary(ix, parts, s, paths, drawn, all) };
}

function electronSummary(ix: ProjectIndex, parts: PartIndex, s: Sides, paths: Path[], drawn: string[], all: Message[]): Sentence[] {
  const out: Sentence[] = [];
  const file = (p: Part) => ref(p.name, idsOf(p));
  const windows = nodesOf(ix, 'window').filter(inOwnCode(parts));
  const pages = s.pages.filter((p) => p.owner === null);
  // A page is in a window only when the code that opens one loads it. How many are open at a time isn't in the code.
  const shown = windows.length ? pages.filter((p) => p.nodes.some((n) => n.kind === 'process' && /\bload(?:File|URL)$/u.test(n.mechanism))) : [];
  const rest = pages.filter((p) => !shown.includes(p));
  const windowIds = windows.map((w) => w.id);
  const opens: Sentence = windows.length === 1 ? say` and opens ${ref('a window', windowIds, false)}` : windows.length ? say` and opens ${ref('windows', windowIds, false)} from ${count(windows.length, 'place')} in its code` : [];
  // Which window shows which page isn't always known. Naming one page for two windows would make it the page of both.
  const showing: Sentence = !shown.length ? [] : windows.length <= Math.max(1, shown.length) ? say`, showing ${list(shown.map(file), 3)}` : say`. ${shown.length === 1 ? 'One of them shows' : `${capital(count(shown.length, '', '').trim())} of them show`} ${list(shown.map(file), 3)}`;
  const pagesOf = (found: Part[]) => (found.length === 1 ? say`one page, ${file(found[0]!)}` : say`${count(found.length, 'page')}: ${list(found.map(file), 3)}`);
  out.push(...inTheirWords(ix.project.target));
  const { runsOn } = ix.project.target;
  out.push(say`It’s made with Electron${runsOn ? ` ${runsOn.electron}, which has Chromium ${runsOn.chromium.split('.')[0]!} inside` : ''}: web pages, plus a main process that can use the whole computer.`);
  // With only the app's own code at hand, its size would say the opposite: that it's small.
  const space = ix.project.around ? spaceOf(ix.project) : null;
  const engine = space?.shares.find((x) => x.id === 'engine');
  const scripts = space?.shares.find((x) => x.id === 'scripts');
  if (space && engine) out.push(say`It takes up ${sizeText(space.bytes)}. Electron itself is ${sizeText(engine.bytes)} of that${scripts ? `, and its own scripts and pages are ${sizeText(scripts.bytes)}` : ''}.`);
  if (s.main) out.push(say`It starts in ${file(s.main)}${opens}${showing}${!windows.length && rest.length ? say` and has ${pagesOf(rest)}` : ''}.`);
  if (rest.length && (windows.length || !s.main)) out.push(say`It ${shown.length ? 'also ' : ''}has ${pagesOf(rest)}.`);

  // A bridge in the preload script's own world is out of the page's sight.
  const apis = nodesOf(ix, 'bridge-api').filter((a) => parts.partOf.get(a.id)!.owner === null && a.world !== 'isolated');
  const readable = apis.filter((a) => bridgeFunctions(a).length > 0);
  // One that's known to hold nothing to call is only some value.
  const unread = apis.filter((a) => !readable.includes(a) && (a.unknownMemberCount > 0 || !readable.length));
  const missed = unread.length ? say` ${capital(ix.reader)} couldn’t read what’s in ${list(unread.map((a) => ref(onWindow(a.apiKey), [a.id])), 3)}.` : '';
  if (readable.length > MANY_BRIDGES) {
    const most = readable.map((a) => ({ a, n: bridgeFunctions(a).length })).sort((x, y) => y.n - x.n);
    out.push(say`The page asks the app for things through ${ref(count(readable.length, 'object'), readable.map((a) => a.id), false)} on its window. The biggest are ${list(most.slice(0, 3).map(({ a, n }) => say`${ref(a.apiKey ?? '?', [a.id])} with ${count(n, 'function')}`), 3)}.${missed}`);
  } else if (readable.length) {
    const [first, ...more] = readable;
    // In the order the map has them, which is the order of the messages they send.
    const at = new Map([...drawn].map((id, i) => [id, i]));
    const functions = bridgeFunctions(first!).sort((x, y) => (at.get(`${first!.id}#${x}`) ?? 0) - (at.get(`${first!.id}#${y}`) ?? 0));
    const about = functions.length > MANY_FUNCTIONS ? topicsOf(functions, (m) => m, 2).topics.filter((t) => t.title.endsWith('.')) : [];
    const offers = about.length > 2 ? say`${count(functions.length, 'function')}, for ${list(about.map((t) => ref(t.title.slice(0, -1), [first!.id])), 6)}` : list(functions.map((m) => ref(`${m}()`, [first!.id])), 5);
    out.push(say`The page asks the app for things through ${ref(onWindow(first!.apiKey), [first!.id])}, which offers ${offers}${more.length ? say`. It also gets ${list(more.map((a) => ref(onWindow(a.apiKey), [a.id])), 3)}` : ''}.${missed}`);
  } else if (apis.length) {
    out.push(say`Preload scripts hand the page ${list(uniqueRefs(apis.map((a) => ref(onWindow(a.apiKey), [a.id]))), 4)}. ${capital(ix.reader)} couldn’t read which functions are inside.`);
  }
  if (!apis.length && s.preloads.length) {
    const own = s.preloads.filter((p) => p.owner === null);
    if (own.length) out.push(say`${capital(count(own.length, 'preload script'))} ${own.length === 1 ? 'runs' : 'run'} before its pages load: ${list(own.map(file), 3)}. ${capital(ix.reader)} didn’t find what ${own.length === 1 ? 'it hands' : 'they hand'} to the page.`);
  }
  const channels = all.filter((m) => m.owner === null && direction(m) !== 'to outer page');
  const order = new Map([...drawn].map((id, i) => [id, i]));
  const named = channels.filter((c) => c.name !== null).sort((x, y) => (order.get(x.id) ?? 0) - (order.get(y.id) ?? 0));
  const unnamed = channels.length - named.length;
  if (named.length) {
    const answered = named.filter((m) => m.ids.some((id) => (ix.incoming.get(id) ?? []).some((e) => { const h = ix.byId.get(e.source); return e.relation === 'handles' && h?.kind === 'ipc-handler' && h.side === 'main'; }))).length;
    // Four names out of 200 say little. What their names start with says what the app is made of.
    const themes = named.length > MANY_NAMED ? themesOf(named) : [];
    const told = themes.length > 4 ? say`. Going by how their names start, the biggest groups are ${list(themes.slice(0, 5).map((t) => say`${ref(t.title, t.items.flatMap((m) => m.ids))} (${String(t.items.length)})`), 5)}` : say`: ${list(named.map((c) => ref(c.short!, [c.id])), 4)}`;
    out.push(say`${capital(count(named.length, 'named message'))} ${named.length === 1 ? 'crosses' : 'cross'} between the page and the main process${told}.${answered && answered === named.length ? ` ${capital(ix.reader)} found the code that answers each one.` : ''}`);
    // What they're for, which their names only hint at: one example of each thing.
    const said = new Set<string>();
    // What its own code does, or a function that it hands the work to, says what it's for. What that only leads to, several
    // functions on, may take a special case.
    const isFar = (r: Reach) => Number((r.e.details.via?.length ?? 0) > 1);
    const does = named.flatMap((m) => {
      const best = m.ids.flatMap((id) => (ix.incoming.get(id) ?? []).filter((e) => e.relation === 'handles')).flatMap((e) => reachesOf(ix, parts, ix.byId.get(e.source)!)).filter((r) => r.rank < MINOR).sort((x, y) => isFar(x) - isFar(y) || x.rank - y.rank)[0];
      return best ? [{ m, best }] : [];
    }).sort((x, y) => isFar(x.best) - isFar(y.best) || x.best.rank - y.best.rank).filter(({ best }) => !said.has(plainText(best.short)) && said.add(plainText(best.short)));
    if (does.length) out.push(say`${named.length > does.length || does.length > 3 ? 'For example, ' : ''}${list(does.slice(0, 3).map(({ m, best }) => say`${ref(m.short!, m.ids)} ${isFar(best) ? 'leads to code that ' : ''}${best.short}`), 3)}.`);
  }
  if (unnamed && named.length) out.push(say`${capital(count(unnamed, 'more message'))} ${unnamed === 1 ? 'has a name' : 'have names'} ${ix.reader} couldn’t read, because the code passes ${unnamed === 1 ? 'it' : 'them'} along in ${unnamed === 1 ? 'a variable' : 'variables'}.`);
  else if (unnamed) out.push(say`The page and the main process exchange ${ref('messages', channels.map((c) => c.id), false)}, but ${ix.reader} couldn’t read their names, because the code passes them along in variables.`);
  const inPackages = all.filter((m) => m.owner !== null);
  if (!channels.length && inPackages.length) {
    const owners = [...new Set(inPackages.map((c) => c.owner!))];
    out.push(say`${capital(ix.reader)} found no messages in its own code. The ${ref(count(inPackages.length, 'message'), inPackages.map((c) => c.id), false)} it did find ${inPackages.length === 1 ? 'belongs' : 'belong'} to ${owners.length === 1 ? ref(owners[0]!, inPackages.map((c) => c.id)) : count(owners.length, 'package')}.`);
  }

  const own = parts.parts.filter((p) => p.owner === null && isScript(p));
  const using = (m: string) => own.filter((p) => edgesFrom(ix, p).some((e) => e.relation === 'imports' && importKey(specifierOf(ix.byId.get(e.target))) === `node:${m}`));
  const can: [who: Part[], what: string][] = [
    [using('fs'), 'read and write files'], [using('child_process'), `start other programs${started(ix)}`],
    [[...new Set([...using('http'), ...using('https'), ...using('net')])], 'make network connections'],
  ];
  const able = can.filter(([who]) => who.length > 0);
  if (able.length) {
    out.push(say`Through Node.js its code can ${list(able.map(([who, what]) => ref(what, who.flatMap(idsOf), false)), 5)}.`);
  }
  // Page code that imports Node.js itself isn't kept behind a bridge.
  const pageCode = [...s.pageScripts.values()].flat().filter((p) => p.owner === null && edgesFrom(ix, p).some((e) => e.relation === 'imports' && /^(node:|electron$)/u.test(importKey(specifierOf(ix.byId.get(e.target))) ?? '')));
  if (pageCode.length && !apis.length) out.push(say`${list(pageCode.map(file), 2)} ${pageCode.length === 1 ? 'uses' : 'use'} Node.js directly from the page, without a bridge in between.`);
  const packages = packageUses(ix, parts);
  if (packages.size) out.push(say`Its own code builds on ${count(packages.size, 'package')}${packages.size > 3 ? ', including' : ':'} ${list([...packages].sort(packageOrder((u) => u.by.length)).map(([name, use]) => ref(name, use.ids)), 3)}.`);
  out.push(...reachSentences(ix, parts));
  const folders = sourceFolders(ix);
  if (folders.length > 1) out.push(say`Its authors kept the code in folders such as ${list(folders.slice(0, 4).map((f) => ref(f.folder, f.files.slice(0, 40).map((x) => x.id))), 4)}.`);
  return out;
}

/** ` (git and node)`, where the code says which. */
const started = (ix: ProjectIndex): string => { const all = programsOf(ix).map((p) => p.label); return all.length ? ` (${plainText(list(all, 3))})` : ''; };
const specifierOf = (n: StudioNode | undefined) => (n?.kind === 'external-module' ? n.specifier : '');
const uniqueRefs = (refs: Phrase[]) => {
  const seen = new Set<string>();
  return refs.filter((r) => typeof r === 'string' || (!seen.has(r.text) && seen.add(r.text)));
};

/** Files by their names. Several that share one are told as that, not as the same name twice. */
function byName(files: readonly { id: string; path: string }[]): Sentence[] {
  const alike = new Map<string, string[]>();
  for (const f of files) pushTo(alike, basename(f.path), f.id);
  return [...alike].map(([name, ids]) => (ids.length === 1 ? say`${ref(name, ids)}` : say`${count(ids.length, 'file')} named ${ref(name, ids)}`));
}

/** Addresses, settings and native add-ons, in one sentence each. */
export function reachSentences(ix: ProjectIndex, parts: PartIndex): Sentence[] {
  const out: Sentence[] = [];
  const own = inOwnCode(parts);
  const addresses = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e) && !isOnlyWritten(e) && own(e));
  const servers = writtenServers(ix, own);
  const names = (found: typeof servers) => list(found.map(([server, es]) => ref(server, es.map((e) => e.id))), 4);
  if (addresses.length) out.push(say`Its code names ${count(addresses.length, 'web address', 'web addresses')}: ${list(addresses.map((e) => ref(shownAddress(e.value), [e.id])), 3)}.${servers.length ? say` ${servers.length === 1 ? 'Another server is' : `${capital(count(servers.length, 'other server'))} are`} written somewhere in it: ${names(servers)}.` : ''}`);
  else if (servers.length) out.push(say`${servers.length === 1 ? 'One server is' : `${capital(count(servers.length, 'server'))} are`} written somewhere in its code: ${names(servers)}. ${capital(ix.reader)} found no code that asks ${servers.length === 1 ? 'it' : 'them'}.`);
  const stored = nodesOf(ix, 'storage').filter((x) => x.name !== null && !x.storageKind.startsWith('editor-') && own(x));
  const databases = stored.filter((x) => x.storageKind === 'sqlite');
  if (databases.length) out.push(say`It keeps data in ${databases.length === 1 ? 'the database' : 'the databases'} ${list(databases.map((x) => ref(x.name!, [x.id])), 3)}.`);
  // Names in underscores are how libraries find out whether a page may keep anything.
  const settings = stored.filter((x) => x.storageKind !== 'sqlite').sort((x, y) => Number(x.name!.startsWith('_')) - Number(y.name!.startsWith('_')));
  if (settings.length) out.push(say`It keeps ${count(settings.length, 'named setting')} in local storage${settings.length > 3 ? ', such as ' : ': '}${list(settings.slice(0, 3).map((x) => ref(x.name!, [x.id])), 3)}.`);
  const opened = nodesOf(ix, 'link-scheme').filter((l) => l.scheme !== '' && l.roles?.includes('os-default-client') && parts.partOf.get(l.id)!.owner === null);
  if (opened.length) out.push(say`It asks the system to open links that start with ${list(opened.map((l) => ref(displayName(l), [l.id])), 3)}, so a web page or another program can start it that way.`);
  const addons = addonsOf(ix, parts);
  if (addons.length) {
    const uses = new Map<string, NodeOf<'native-addon'>>();
    for (const [n] of addons) {
      const what = knownPurpose(basename(n!.path));
      if (what && !uses.has(what)) uses.set(what, n!);
    }
    if (addons.length === 1) {
      const only = addons[0]![0]!;
      const asks = [...new Set(addons[0]!.flatMap((n) => n.requestedMembers ?? []))];
      const what = knownPurpose(basename(only.path));
      out.push(say`It ships ${ref(basename(only.path), [only.id])}, a native add-on: compiled code that JavaScript loads.${what ? ` Judging by its name, it’s for ${what}.` : ''}${asks.length ? say` The app asks it for ${list(asks.map((m) => ref(`${m}()`, [only.id])), 4)}.` : ''}`);
    } else out.push(say`It ships ${ref(count(addons.length, 'native add-on'), addons.flat().map((n) => n.id), false)}, compiled code that JavaScript loads.${uses.size === 1 ? say` Judging by its name, ${ref(basename([...uses.values()][0]!.path), [[...uses.values()][0]!.id])} is for ${[...uses.keys()][0]!}.` : uses.size ? say` Judging by their names, ${uses.size < addons.length ? 'some are' : 'they’re'} for ${list([...uses].sort((x, y) => knownRank(basename(x[1].path)) - knownRank(basename(y[1].path))).map(([what, n]) => say`${what} (${ref(basename(n.path), [n.id])})`), 5)}.` : say` They include ${list(addons.map(([n]) => ref(basename(n!.path), [n!.id])), 3)}.`}`);
    // What the files say of themselves tells more than what they're called.
    const able = new Map<string, NodeOf<'native-addon'>[]>();
    const rare = addons.flatMap(([n]) => (abilitiesOf(n!)?.can ?? []).filter((a) => a.isRare).map((a) => ({ ...a, n }))).sort((x, y) => x.rank - y.rank);
    for (const { says, n } of rare) pushTo(able, addons.length === 1 ? says : says.replace('its own', 'their own').replace('itself', 'themselves'), n!);
    if (able.size) out.push(say`By the functions ${addons.length === 1 ? 'it borrows' : 'they borrow'} from the system, ${addons.length === 1 ? 'it' : 'some of them'} can ${list([...able].slice(0, 4).map(([says, files]) => (addons.length === 1 ? says : say`${says} (${list(byName(files), 2)})`)), 4)}.`);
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
  if (entry) b.card(start, { id: entry.id, title: entry.name, note: 'named in package.json', ids: idsOf(entry), code: true, family: 'runtime', gap: issueOf(ix, entry) });
  for (const p of pages) b.card(start, { id: p.id, title: p.name, note: 'web page', ids: idsOf(p), code: true, family: 'runtime' });
  filesByFolder(parts, b, files, own.filter((p) => p !== entry));
  for (const p of own) for (const e of edgesFrom(ix, p)) if (e.relation === 'imports' && parts.partOf.get(e.target)!.owner === null) b.wire(b.at(p.id), b.at(e.target), 'call', certaintyOf(e));
  system(ix, parts, b, reach, own);
  const summary: Sentence[] = [];
  if (entry) summary.push(say`It starts in ${ref(entry.name, idsOf(entry))} and has ${count(own.length, 'script')} of its own.`);
  else if (own.length) summary.push(say`It has ${count(own.length, 'script')} of its own. ${capital(ix.reader)} didn’t find a starting file.`);
  summary.push(...reachSentences(ix, parts));
  return { b, paths: [], summary };
}
/** Its own files, a card for each folder. Of many folders, the smaller ones share one. */
export function filesByFolder(parts: PartIndex, b: MapBuilder, files: Lane, own: readonly Part[]) {
  const folders = new Map<string, Part[]>();
  for (const p of own) pushTo(folders, p.where ?? '', p);
  const sorted = [...folders].sort((x, y) => y[1].length - x[1].length);
  const MAX_FOLDERS = 9;
  const open = sorted.length > MAX_FOLDERS + 1 ? MAX_FOLDERS : sorted.length;
  for (const [where, list] of sorted.slice(0, open)) {
    const card = b.card(files, { id: `folder:${where}`, title: where || 'Top level', note: count(list.length, 'file'), code: where !== '', family: 'code' });
    for (const p of list.sort(byDegree(parts))) b.row(card, { id: p.id, ...fileRow(p), ids: idsOf(p) });
  }
  if (sorted.length > open) {
    const rest = sorted.slice(open);
    const card = b.card(files, { id: 'more-folders', title: `${rest.length.toLocaleString('en-US')} more folders`, family: 'code', quiet: true });
    for (const [where, list] of rest) {
      const row = b.row(card, { id: `folder:${where}`, label: where || 'Top level', detail: count(list.length, 'file'), ids: list.slice(0, 40).map((p) => p.id), code: where !== '' });
      for (const p of list) for (const id of idsOf(p)) b.places.set(id, row.id);
    }
  }
}
export const samePath = (a: string, declared: string) => {
  const clean = declared.replace(/^\.\//u, '');
  return a === clean || a === `${clean}.js` || a === `${clean}/index.js`;
};

