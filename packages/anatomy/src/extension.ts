// Extensions of a browser.
//
// They read left to right the way their messages travel: the websites that they put scripts into, their own pages, the
// messages, what runs in the background, and what all of that uses of the browser and of servers.
import type { StudioEdge, StudioNode } from '@rea-studio/schema';
import type { Built } from './built.js';
import { MapBuilder } from './map.js';
import { drawMessages, messagesOf, type Message } from './messages.js';
import { edgesFrom, fileRow, partNode, type PartIndex } from './parts.js';
import { basename, certaintyOf, isUnlikelyEndpoint, lineOf, nodesOf, pushTo, seenAt, shownAddress, spotIn, type NodeOf, type ProjectIndex } from './project.js';
import { table } from './tables.js';
import type { Card, Check, Lane, Part, Path, PathStep, Sentence } from './types.js';
import { capital, count, inTheirWords, list, plainText, ref, say } from './words.js';

type Process = NodeOf<'process'>;
type Handler = NodeOf<'ipc-handler'>;
const idsOf = (p: Part) => p.nodes.map((n) => n.id);
/** With more cards than this in a lane, each shows only what it's about. */
const MANY = 6;

/** Which part of the extension each of its files runs in. */
interface Sides {
  background: Process | null;
  content: Process[];
  pages: Process[];
  /** The files that each part starts with, and all that those load. */
  scripts: Map<string, { first: Part[]; all: Set<Part> }>;
}
function sidesOf(ix: ProjectIndex, parts: PartIndex): Sides {
  const all = nodesOf(ix, 'process');
  const scripts = new Map<string, { first: Part[]; all: Set<Part> }>();
  /** One script can be put into thousands of kinds of websites, each of which is a node of its part. */
  const known = new Map<Part, Part[]>();
  const loadedBy = (part: Part): Part[] => {
    const loaded = known.get(part) ?? [...new Set(edgesFrom(ix, part).filter((e) => e.relation === 'imports' && ix.byId.get(e.target)?.kind === 'file').map((e) => parts.partOf.get(e.target)!))];
    known.set(part, loaded);
    return loaded;
  };
  for (const p of all) {
    const first = [...new Set((ix.outgoing.get(p.id) ?? []).filter((e) => e.relation === 'loads').map((e) => parts.partOf.get(e.target)!))];
    const reached = new Set(first);
    for (const part of reached) for (const to of loadedBy(part)) reached.add(to);
    scripts.set(p.id, { first, all: reached });
  }
  return { background: all.find((p) => p.role === 'main') ?? null, content: all.filter((p) => p.role === 'content-script'), pages: all.filter((p) => p.role === 'renderer'), scripts };
}

interface Where { key: string; title: string; isAll: boolean; sites: string[] }
/** The websites that a script is put into, in words. */
function whereOf(on: readonly string[]): Where {
  const { siteOf } = table('extension');
  const sites = [...new Map(on.map(siteOf).filter((s) => !s.isFiles || on.length === 1).map((s) => [s.name, s])).values()];
  const isAll = sites.some((s) => s.isAll);
  const names = isAll ? ['every website'] : sites.map((s) => s.name).sort();
  return { key: names.join(' '), isAll, sites: names, title: isAll ? 'Every website' : names.length > 3 ? capital(count(names.length, 'website')) : plainText(list(names, 3)) || 'Some websites' };
}
const WHEN = { start: 'before the page loads', end: null, idle: null, asked: 'when its code says so' } as const;

function websites(parts: PartIndex, b: MapBuilder, lane: Lane, s: Sides) {
  const groups = new Map<string, { where: Where; found: Process[] }>();
  for (const p of s.content) {
    const where = p.runs?.when === 'asked' ? { key: 'asked', title: 'Where it chooses', isAll: false, sites: [] } : whereOf(p.runs?.on ?? []);
    const known = groups.get(where.key);
    if (known) known.found.push(p); else groups.set(where.key, { where, found: [p] });
  }
  const sorted = [...groups.values()].sort((x, y) => Number(y.where.isAll) - Number(x.where.isAll) || Number(x.where.key === 'asked') - Number(y.where.key === 'asked') || y.found.length - x.found.length);
  for (const { where, found } of sorted) {
    const isAsked = where.key === 'asked';
    const card = b.card(lane, { id: `sites:${where.key.slice(0, 200)}`, title: where.title, code: where.sites.length === 1 && !where.isAll && /^[\w.-]+$/u.test(where.title), note: isAsked ? 'put there by its own code' : where.sites.length > 3 ? plainText(list(where.sites, 3)) : where.isAll ? 'that you open' : null, ids: found.map((p) => p.id), family: 'runtime', quiet: sorted.length > MANY });
    const seen = new Set<Part>();
    for (const p of found) for (const part of s.scripts.get(p.id)!.first) {
      if (seen.has(part)) continue;
      seen.add(part);
      // One script can be put into several kinds of websites. The first of them has its place on the map.
      b.row(card, { id: b.has(part.id) ? `${card.id}#${part.id}` : part.id, label: part.name, detail: p.runs?.isInPage ? 'among the page’s own' : isAsked ? null : WHEN[p.runs?.when ?? 'idle'], ids: idsOf(part) });
    }
  }
}

const OPENS: Record<string, string> = {
  'manifest:popup': 'opens from its button', 'manifest:options': 'its settings', 'manifest:side-panel': 'its panel next to websites', 'manifest:devtools': 'in the developer tools', 'manifest:new-tab': 'instead of the new tab page', 'manifest:history': 'instead of the browser’s history',
  'manifest:bookmarks': 'instead of the browser’s bookmarks', 'manifest:sandbox': 'has no rights of its own', 'call:offscreen.createDocument': 'open where nobody sees it',
};
function ownPages(parts: PartIndex, b: MapBuilder, lane: Lane, s: Sides) {
  const uses = new Map<Part, number>();
  for (const p of s.pages) for (const x of s.scripts.get(p.id)!.first) uses.set(x, (uses.get(x) ?? 0) + 1);
  const isMain = (p: Process) => Object.hasOwn(OPENS, p.mechanism);
  for (const p of [...s.pages].sort((x, y) => Number(isMain(y)) - Number(isMain(x)))) {
    const part = parts.partOf.get(p.id)!;
    const card = b.card(lane, { id: part.id, title: part.name, note: OPENS[p.mechanism] ?? 'opened by its own code', ids: idsOf(part), code: true, family: 'runtime', quiet: s.pages.length > MANY && !isMain(p) });
    // One that also works in the background has its place there.
    for (const x of s.scripts.get(p.id)!.first) if (uses.get(x) === 1) b.row(card, { id: b.has(x.id) ? `${part.id}#${x.id}` : x.id, label: x.name, ids: idsOf(x) });
  }
  const shared = [...uses].filter(([x, n]) => n > 1 && !b.has(x.id)).map(([x]) => x);
  if (shared.length) {
    const card = b.card(lane, { id: 'shared-scripts', title: 'Shared scripts', note: 'loaded by several pages', family: 'code' });
    for (const x of shared) b.row(card, { id: x.id, label: x.name, ids: idsOf(x) });
  }
}

const holderOf = (ix: ProjectIndex, parts: PartIndex, h: StudioNode): Part | null => { const e = (ix.incoming.get(h.id) ?? []).find((x) => x.relation === 'contains'); return e ? parts.partOf.get(e.source)! : null; };
const lineNumber = (n: StudioNode) => { const at = n.evidence.find((e) => e.location?.kind === 'source-range')?.location; return at?.kind === 'source-range' ? at.start.line * 10_000 + at.start.column : 0; };
/** What a script asks of the browser, by the names in the code. */
const asksOf = (ix: ProjectIndex, from: { id: string } | Part, module: string): StudioEdge[] => ('nodes' in from ? edgesFrom(ix, from) : ix.outgoing.get(from.id) ?? []).filter((e) => { const to = ix.byId.get(e.target); return e.relation === 'calls' && to?.kind === 'external-module' && to.specifier === module && e.details.member !== undefined; });

function background(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, lane: Lane, s: Sides) {
  const reached = s.background ? s.scripts.get(s.background.id)!.all : new Set<Part>();
  const addHandlers = (card: Card, found: Handler[]) => { for (const h of found.sort((x, y) => lineNumber(x) - lineNumber(y))) b.row(card, { id: h.id, label: h.channel ?? '?', alone: spotIn(card.title, h.evidence), detail: lineOf(h.evidence), ids: [h.id] }); };
  const answers = new Map<Part, Handler[]>();
  for (const h of nodesOf(ix, 'ipc-handler')) { const file = h.side === 'main' ? holderOf(ix, parts, h) : null; if (file) pushTo(answers, file, h); }
  if (s.background) {
    const [first] = s.scripts.get(s.background.id)!.first;
    const part = first ?? parts.partOf.get(s.background.id)!;
    const isPage = /\.html?$/iu.test(s.background.path);
    const card = b.card(lane, { id: part.id, title: part.name, note: isPage ? `in ${basename(s.background.path)}, a page nobody sees` : 'starts when it’s needed', ids: [...idsOf(part), ...idsOf(parts.partOf.get(s.background.id)!)], code: true, family: 'runtime' });
    addHandlers(card, answers.get(part) ?? []);
    answers.delete(part);
  }
  for (const [file, found] of answers) addHandlers(b.card(lane, { id: file.id, title: file.name, note: 'answers messages', ids: idsOf(file), code: true, family: 'code', quiet: answers.size > MANY }), found);
  const others = [...reached].filter((p) => !b.has(p.id));
  if (others.length) {
    const card = b.card(lane, { id: 'background-files', title: others.length === 1 ? 'Also uses' : capital(count(others.length, 'more file')), note: others.length === 1 ? null : 'used in the background', family: 'code', quiet: others.length > 12 });
    for (const p of others) b.row(card, { id: p.id, ...fileRow(p), detail: p.where, ids: idsOf(p) });
  }
  const events = eventsOf(ix).filter((n) => listeners(ix, parts, n).some((p) => reached.has(p)));
  if (events.length) {
    const card = b.card(lane, { id: 'events', title: 'Waits for', note: 'and then does something by itself', family: 'boundary', quiet: events.length > 16 });
    const rows = new Map<string, StudioNode[]>();
    for (const n of events) pushTo(rows, n.name, n);
    for (const [name, same] of rows) { const words = table('extension').eventWords(name); b.row(card, { id: same[0]!.id, label: words ? capital(words) : name, detail: null, ids: same.map((n) => n.id), code: words === null }); }
  }
}
/** What the browser tells it about, and the scripts that asked for that. */
const eventsOf = (ix: ProjectIndex) => nodesOf(ix, 'external-member').filter((n) => n.feature === 'events');
const listeners = (ix: ProjectIndex, parts: PartIndex, n: StudioNode): Part[] => [...new Set((ix.incoming.get(n.id) ?? []).filter((e) => e.relation === 'references').map((e) => parts.partOf.get(e.source)!))];
const whenOf = (name: string): string => table('extension').eventWords(name) ?? `${name} happens`;

/** Whatever has no place on the map yet. */
function leftOver(b: MapBuilder, lane: Lane, own: Part[]) {
  const loose = own.filter((p) => !b.has(p.id));
  if (loose.length) {
    const card = b.card(lane, { id: 'loose-files', title: capital(count(loose.length, 'other script')), note: 'this site didn’t see what loads these', family: 'code', quiet: true });
    for (const p of loose) b.row(card, { id: p.id, ...fileRow(p), detail: p.where, ids: idsOf(p) });
  }
}

const isOnlyWritten = (e: NodeOf<'endpoint'>) => e.mechanism === 'string-literal';
const serverOf = (e: NodeOf<'endpoint'>) => /^\w+:\/\/(?:www\.)?([^/?#…]+)/iu.exec(e.value)?.[1]?.toLowerCase() ?? e.value;
function serversOf(ix: ProjectIndex): { asked: NodeOf<'endpoint'>[]; written: [server: string, NodeOf<'endpoint'>[]][] } {
  const all = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e));
  const asked = all.filter((e) => !isOnlyWritten(e));
  const known = new Set(asked.map(serverOf));
  const by = new Map<string, NodeOf<'endpoint'>[]>();
  for (const e of all) if (isOnlyWritten(e) && !known.has(serverOf(e))) pushTo(by, serverOf(e), e);
  return { asked, written: [...by].sort((x, y) => y[1].length - x[1].length || x[0].localeCompare(y[0])) };
}

/** What it uses of the browser, of the pages it's in, of programs and servers. */
function reaches(ix: ProjectIndex, b: MapBuilder, lane: Lane, own: Part[]) {
  const names = table('extension');
  const features = new Map<string, { does: string; rank: number; edges: StudioEdge[] }>();
  const onPages = new Map<string, StudioEdge[]>();
  for (const p of own) {
    for (const e of asksOf(ix, p, 'browser')) { const f = names.featureOf(e.details.member!); if (f) { const known = features.get(f.name); if (known) known.edges.push(e); else features.set(f.name, { does: f.does, rank: f.rank, edges: [e] }); } }
    for (const e of asksOf(ix, p, 'page')) { const what = names.onPage(e.details.member!); if (what) pushTo(onPages, what, e); }
  }
  if (features.size) {
    const card = b.card(lane, { id: 'browser', title: 'The browser', note: 'what its code uses of it', family: 'system' });
    for (const [name, f] of [...features].sort((x, y) => x[1].rank - y[1].rank)) b.row(card, { id: `browser:${name}`, label: name, detail: f.does, ids: [f.edges[0]!.target] });
  }
  const unused = nodesOf(ix, 'browser-permission').filter((p) => !p.isHost && names.permissionMeaning(p.name) !== null && !usesOf(ix, p.name).length);
  if (unused.length) {
    const card = b.card(lane, { id: 'asks', title: 'Also asks for', note: 'no code was found that uses it', family: 'boundary', quiet: unused.length > 8 });
    for (const p of unused) b.row(card, { id: p.id, label: p.name, detail: p.isOptional ? 'later, if at all' : null, ids: [p.id] });
  }
  if (onPages.size) {
    const card = b.card(lane, { id: 'page', title: 'The pages it’s in', note: 'what its scripts do there', family: 'system' });
    for (const [what, es] of onPages) b.row(card, { id: `page:${what}`, label: capital(what), detail: null, ids: [es[0]!.target], code: false });
  }
  for (const [kind, title, note] of [['program', 'Programs on the computer', 'it exchanges messages with them'], ['extension', 'Other extensions', 'it sends them messages']] as const) {
    const found = nodesOf(ix, 'external-module').filter((m) => m.specifier.startsWith(`${kind}:`));
    if (!found.length) continue;
    const card = b.card(lane, { id: `${kind}s`, title, note, family: 'boundary' });
    for (const m of found) b.row(card, { id: m.id, label: m.label, ids: [m.id] });
  }
  const { asked, written } = serversOf(ix);
  if (asked.length) {
    const card = b.card(lane, { id: 'addresses', title: 'Web addresses', note: 'its code asks them', family: 'system' });
    for (const e of asked) b.row(card, { id: e.id, label: shownAddress(e.value), ids: [e.id] });
  }
  if (written.length) {
    const card = b.card(lane, { id: 'servers', title: written.length === 1 ? 'Another server' : 'Other servers', note: 'written somewhere in the code', family: 'system', quiet: true });
    for (const [server, found] of written) b.row(card, { id: `server:${server}`, label: server, detail: found.length > 1 ? count(found.length, 'address', 'addresses') : null, ids: found.map((e) => e.id) });
  }
  const stored = nodesOf(ix, 'storage').filter((x) => x.name !== null);
  if (stored.length) {
    const card = b.card(lane, { id: 'storage', title: 'Saved settings', note: 'by the names in the code', family: 'system', quiet: stored.length > 24 });
    for (const x of [...stored].sort((x, y) => x.name!.localeCompare(y.name!))) b.row(card, { id: x.id, label: x.name!, detail: x.mechanism === 'call:storage.sync' ? 'on all your devices' : x.storageKind === 'local-storage' ? 'of one page' : null, ids: [x.id] });
  }
  for (const p of own) {
    const from = b.has(p.id);
    if (!from) continue;
    for (const e of edgesFrom(ix, p)) {
      const to = ix.byId.get(e.target);
      if (to) b.wire(from, spotFor(b, to, e.details.member), 'use', certaintyOf(e));
    }
  }
}
/** The places in its code that use what a permission is for. */
function usesOf(ix: ProjectIndex, name: string): StudioEdge[] {
  const uses: readonly string[] = table('extension').permissionMeaning(name)?.uses ?? [];
  return nodesOf(ix, 'external-module').flatMap((m) => (ix.incoming.get(m.id) ?? []).filter((e) => { const member = e.details.member ?? ''; return m.specifier.startsWith('program:') ? uses.includes('native') : uses.some((u) => member === u || member.startsWith(`${u}.`) || member.startsWith(`navigator.${u}`)); }));
}
/** Where on the map something that code reaches is drawn. */
function spotFor(b: MapBuilder, to: StudioNode, member: string | undefined): string | null {
  if (to.kind !== 'external-module') return to.kind === 'endpoint' && isOnlyWritten(to) ? b.has(`server:${serverOf(to)}`) : to.kind === 'endpoint' || to.kind === 'storage' ? b.has(to.id) : null;
  const names = table('extension');
  if (to.specifier === 'browser' && member) return b.has(`browser:${names.featureOf(member)?.name ?? ''}`);
  if (to.specifier === 'page' && member) return b.has(`page:${names.onPage(member) ?? ''}`);
  return b.has(to.id);
}

interface Reach { e: StudioEdge; to: StudioNode; does: string; rank: number }
/** What the code behind an answer does, the most telling first, each thing once. */
function reachesOf(ix: ProjectIndex, h: StudioNode): Reach[] {
  const said = new Set<string>();
  return (ix.outgoing.get(h.id) ?? []).flatMap((e): Reach[] => {
    const to = e.relation === 'calls' ? ix.byId.get(e.target) : undefined;
    const doing = to?.kind === 'endpoint' ? { does: `asks ${shownAddress(to.value)}`, rank: 1 } : table('extension').doingOf(e.details.member ?? '');
    return to && doing ? [{ e, to, ...doing }] : [];
  }).sort((x, y) => x.rank - y.rank).filter((r) => !said.has(r.does) && said.add(r.does));
}

function wireMessages(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, all: Message[]) {
  for (const m of all) for (const id of m.ids) for (const e of ix.incoming.get(id) ?? []) {
    const from = ix.byId.get(e.source)!;
    if (e.relation === 'handles' && from.kind === 'ipc-handler') b.wire(b.at(m.id), from.side === 'main' ? b.at(from.id) : b.has(holderOf(ix, parts, from)?.id ?? ''), 'message', certaintyOf(e));
    else if (e.relation === 'sends') b.wire(b.has(parts.partOf.get(e.source)!.id), b.at(m.id), 'message', certaintyOf(e));
  }
  for (const h of [...nodesOf(ix, 'ipc-handler'), ...eventsOf(ix)]) for (const e of ix.outgoing.get(h.id) ?? []) { const to = ix.byId.get(e.target); if (e.relation === 'calls' && to) b.wire(b.at(h.id), spotFor(b, to, e.details.member), 'use', certaintyOf(e)); }
}

/** From whoever sends a message to what the code that answers it does. */
function pathsOf(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, all: Message[]): Path[] {
  const paths: Path[] = [];
  for (const m of all) {
    if (m.name === null) continue;
    const into = m.ids.flatMap((id) => ix.incoming.get(id) ?? []);
    const senders = [...new Map(into.filter((e) => e.relation === 'sends').map((e) => [parts.partOf.get(e.source)!.id, { e, file: parts.partOf.get(e.source)! }])).values()];
    const handlers = into.filter((e) => e.relation === 'handles').map((e) => ({ e, h: ix.byId.get(e.source) as Handler }));
    if (!senders.length || !handlers.length) continue;
    const [first] = senders;
    const steps: PathStep[] = [{
      from: b.has(first!.file.id), at: b.at(m.id), ids: [...senders.flatMap(({ file }) => idsOf(file)), m.id], ...seenAt(first!.e.evidence), certainty: certaintyOf(first!.e),
      text: say`${list(senders.map(({ file }) => ref(file.name, idsOf(file))), 3)} ${senders.length === 1 ? 'sends' : 'send'} ${ref(m.short!, m.ids)}${first!.e.details.variant === 'to-website' ? ' to the website' : ''}`,
    }];
    // Whatever does the most is what the message is for. A page that only shows the outcome comes after.
    for (const { e, h } of handlers.map((x) => ({ ...x, does: reachesOf(ix, x.h) })).sort((x, y) => Number(y.h.side === 'main') - Number(x.h.side === 'main') || (x.does[0]?.rank ?? 9) - (y.does[0]?.rank ?? 9)).slice(0, 3)) {
      const file = holderOf(ix, parts, h);
      const at = h.side === 'main' ? b.at(h.id) : b.has(file?.id ?? '');
      steps.push({ from: b.at(m.id), at, ids: [h.id, ...(file ? idsOf(file) : [])], ...seenAt(h.evidence), certainty: certaintyOf(e), text: say`${file ? ref(file.name, idsOf(file)) : 'Its code'} ${h.side === 'main' ? 'answers' : 'gets'} ${ref(m.short!, [h.id])}` });
      const [r, ...more] = reachesOf(ix, h);
      if (!r) continue;
      const by = r.e.details.via?.at(-1)?.name;
      steps.push({ from: at, at: spotFor(b, r.to, r.e.details.member), ids: [h.id, r.to.id], ...seenAt(r.e.evidence), certainty: certaintyOf(r.e), text: say`${by ? ref(`${by}()`, [h.id]) : 'That code'} ${r.does}${more.length ? `, and also ${plainText(list(more.slice(0, 3).map((x) => x.does), 3))}` : ''}` });
    }
    paths.push({ id: m.id, title: m.short!, code: true, steps });
  }
  // What it does by itself, without anybody sending anything.
  for (const n of eventsOf(ix)) {
    const [r, ...more] = reachesOf(ix, n).filter((x) => x.rank < 4);
    const [file] = listeners(ix, parts, n);
    if (!r || !file) continue;
    const by = r.e.details.via?.at(-1)?.name;
    paths.push({ id: n.id, title: `When ${whenOf(n.name)}`, code: false, steps: [
      { from: null, at: b.has(n.id) ?? b.has(file.id), ids: [n.id, ...idsOf(file)], ...seenAt(n.evidence), certainty: 'inferred', text: say`The browser tells ${ref(file.name, idsOf(file))} when ${whenOf(n.name)}` },
      { from: b.has(n.id) ?? b.has(file.id), at: spotFor(b, r.to, r.e.details.member), ids: [n.id, r.to.id], ...seenAt(r.e.evidence), certainty: certaintyOf(r.e), text: say`${by ? ref(`${by}()`, [n.id]) : 'That code'} ${r.does}${more.length ? `, and also ${plainText(list(more.slice(0, 3).map((x) => x.does), 3))}` : ''}` },
    ] });
  }
  const rank = new Map(paths.map((p) => [p, Math.min(9, ...p.steps.flatMap((x) => x.ids).map((id) => { const h = ix.byId.get(id); return h?.kind === 'ipc-handler' || h?.kind === 'external-member' ? reachesOf(ix, h)[0]?.rank ?? 9 : 9; }))]));
  return paths.sort((x, y) => rank.get(x)! - rank.get(y)!);
}

export function buildExtension(ix: ProjectIndex, parts: PartIndex): Built {
  const b = new MapBuilder();
  const s = sidesOf(ix, parts);
  const sites = b.lane('sites', 'Websites', 'Where it runs its scripts', 'It puts no script into websites by itself');
  const pages = b.lane('pages', 'Its own pages', 'What people see of it', 'No pages of its own found');
  const messages = b.lane('messages', 'Messages', 'Between its parts', 'No messages found');
  const main = b.lane('background', 'Background', 'Works without being seen', 'Nothing runs in the background');
  const reach = b.lane('system', 'What it uses', 'The browser and servers', 'Nothing found');
  const own = parts.parts.filter((p) => p.owner === null && partNode(p, 'file')?.fileKind === 'javascript');
  // The background first: a script that several parts load is drawn where it does the most.
  background(ix, parts, b, main, s);
  websites(parts, b, sites, s);
  ownPages(parts, b, pages, s);
  leftOver(b, main, own);
  const all = messagesOf(ix, parts);
  drawMessages(all, b, messages, { ways: { 'to app': null, 'to page': 'to websites' }, asks: 'Sent to the background', tells: 'Sent to the background', told: 'Sent to websites' });
  wireMessages(ix, parts, b, all);
  reaches(ix, b, reach, own);
  const at = b.linkedPositions('from');
  for (const card of messages.cards) b.orderRowsBy(card, at);
  const paths = pathsOf(ix, parts, b, all);
  return { b, paths, summary: summaryOf(ix, parts, s, all, own), checks: checksOf(ix, parts, s), sees: seesOf(ix, parts, s), asksFor: asksForOf(ix, parts) };
}

/** What each permission lets it do, and which of its files use that. Those that go the furthest come first. */
function asksForOf(ix: ProjectIndex, parts: PartIndex): Sentence[] {
  const names = table('extension');
  const known = nodesOf(ix, 'browser-permission').filter((p) => !p.isHost).map((p) => ({ p, m: names.permissionMeaning(p.name) }));
  return known.sort((x, y) => Number(x.p.isOptional) - Number(y.p.isOptional) || Number(y.m?.isNotable ?? false) - Number(x.m?.isNotable ?? false)).map(({ p, m }) => {
    const used = [...new Map(usesOf(ix, p.name).map((e) => parts.partOf.get(e.source)!).filter((x) => partNode(x, 'file')).map((x) => [x.id, x])).values()];
    const by: Sentence = !m || !m.uses.length ? [] : used.length ? say` ${list(used.map((x) => ref(x.name, idsOf(x))), 3)} ${used.length === 1 ? 'uses' : 'use'} it.` : [' No code was found that uses it.'];
    return say`${ref(p.name, [p.id])}${p.isOptional ? ', which it asks for later, if at all' : ''}: ${m ? `${m.allows}.` : 'this site doesn’t know what it’s for.'}${by}`;
  });
}

/** What of the websites that somebody visits it can see, and what its code does there. */
function seesOf(ix: ProjectIndex, parts: PartIndex, s: Sides): Sentence[] {
  const names = table('extension');
  const out: Sentence[] = [];
  const always = s.content.filter((p) => p.runs?.when !== 'asked');
  const where = whereOf(always.flatMap((p) => p.runs?.on ?? []));
  const scripts = [...new Set(always.flatMap((p) => s.scripts.get(p.id)!.first))].filter((p) => !isNoCode(p.name));
  if (scripts.length) out.push(say`${list(scripts.map((x) => ref(x.name, idsOf(x))), 3)} ${scripts.length === 1 ? 'runs' : 'run'} in the pages of ${where.isAll ? 'every website you open' : list(where.sites, 4)}. A script in a page can read all of it and change it.`);
  const hosts = nodesOf(ix, 'browser-permission').filter((p) => p.isHost && !p.isOptional);
  const sites = whereOf(hosts.map((p) => p.name));
  if (hosts.length && !(where.isAll && scripts.length)) out.push(say`It may put scripts into ${ref(sites.isAll ? 'every website' : plainText(list(sites.sites, 4)), hosts.map((p) => p.id), false)} whenever its code wants to, and fetch from there as you.`);
  const click = nodesOf(ix, 'browser-permission').find((p) => p.name === 'activeTab');
  if (click && !where.isAll && !sites.isAll) out.push(say`With ${ref('activeTab', [click.id])}, it may read and change the page you’re on when you use it.`);
  // What its scripts were seen to do in pages.
  const inSites = new Set(s.content.flatMap((p) => [...s.scripts.get(p.id)!.all]));
  const does = new Map<string, Part[]>();
  for (const part of inSites) for (const e of asksOf(ix, part, 'page')) { const what = names.onPage(e.details.member!); if (what && !does.get(what)?.includes(part)) pushTo(does, what, part); }
  for (const [what, by] of does) out.push(say`In those pages, ${list(by.map((x) => ref(x.name, idsOf(x))), 3)} ${by.length === 1 ? what : what.replace(/^(\w+?)(?:(?<=ch)es|s)\b/u, '$1')}.`);
  // What it learns without being in a page.
  const learns: [permission: string, what: string][] = [['tabs', 'the address and the title of every open tab'], ['webNavigation', 'which pages you open, and when'], ['webRequest', 'everything that pages load'], ['history', 'your browsing history'], ['cookies', 'the cookies of the websites it may use']];
  const told = learns.flatMap(([name, what]) => { const p = nodesOf(ix, 'browser-permission').find((x) => x.name === name && !x.isOptional); return p ? [say`${what} (${ref(name, [p.id])})`] : []; });
  if (told.length) out.push(say`Without being in a page, it can see ${list(told, 5)}.`);
  const { asked } = serversOf(ix);
  out.push(asked.length ? say`Its code asks these servers for things, or sends them something: ${list(asked.map((e) => ref(shownAddress(e.value), [e.id])), 4)}.` : ['No code was found that asks a server for anything.']);
  return out;
}

/** Everything else that somebody might want to know before installing it. Each is ordinary for some extensions, and the text says for which. */
function checksOf(ix: ProjectIndex, parts: PartIndex, s: Sides): Check[] {
  const names = table('extension');
  const out: Check[] = [];
  const permissions = nodesOf(ix, 'browser-permission');
  const wide = s.content.filter((p) => p.runs?.when !== 'asked' && whereOf(p.runs?.on ?? []).isAll);
  const hosts = permissions.filter((p) => p.isHost && !p.isOptional && names.siteOf(p.name).isAll);
  if (wide.length || hosts.length) out.push({
    id: 'every-site', title: 'It can read and change every website', ids: [...hosts, ...wide].map((n) => n.id),
    text: say`${hosts.length ? say`It asks for ${list(hosts.map((p) => ref(p.name, [p.id])), 2)}` : say`Its scripts are put into ${ref('every website', wide.map((p) => p.id), false)}`}. That takes in what you see and type there, also where you’re signed in. Extensions that work everywhere need it, such as ad blockers and password managers.`,
  });
  // What its scripts do in the pages of others.
  const inSites = new Set(s.content.flatMap((p) => [...s.scripts.get(p.id)!.all]));
  const doing = (is: RegExp) => [...inSites].flatMap((part) => { const found = asksOf(ix, part, 'page').filter((e) => is.test(e.details.member!)); return found.length ? [{ part, e: found[0]! }] : []; });
  const add = (id: string, title: string, found: ReturnType<typeof doing>, does: [one: string, many: string], why: string) => { if (found.length) out.push({ id, title, ids: found.map(({ part }) => part.id), text: say`${list(found.map(({ part }) => ref(part.name, idsOf(part))), 3)} ${found.length === 1 ? does[0] : does[1]}. ${why}` }); };
  add('keys', 'It notices what you type in websites', doing(/^on (?:key\w+|input|beforeinput)$/u), ['listens for keys or typed text in the pages it’s put into', 'listen for keys or typed text in the pages they’re put into'], 'Shortcuts need that, and so do tools that check spelling. A script that records what people type does the same.');
  add('passwords', 'It looks for password fields in websites', doing(/^password fields$/u), ['looks for fields that take a password', 'look for fields that take a password'], 'Password managers do that. So do libraries that only want to leave such fields alone.');
  // What it tells others when somebody opens a page. What exactly goes along isn't read.
  const asks = (id: string) => reachesOf(ix, ix.byId.get(id)!).find((r) => r.to.kind === 'endpoint' || r.does === 'makes a web request');
  const told = eventsOf(ix).filter((n) => /^(?:tabs\.on(?:Updated|Activated|Created)|webNavigation\.on|webRequest\.on|history\.onVisited$)/u.test(n.name)).flatMap((n) => { const r = asks(n.id); return r ? [{ n, r }] : []; });
  if (told.length) {
    // One that looks at the address of the page says the most.
    const looks = (x: (typeof told)[number]) => (ix.outgoing.get(x.n.id) ?? []).some((e) => e.details.member === 'tab.url');
    const { n, r } = told.find(looks) ?? told[0]!;
    const isLooking = looks({ n, r });
    const files = listeners(ix, parts, n);
    out.push({
      id: 'visits', title: 'Opening a page can make it ask a server', ids: told.flatMap((x) => [x.n.id, x.r.to.id]),
      text: say`When ${whenOf(n.name)}, ${list(files.map((x) => ref(x.name, idsOf(x))), 2)} ${isLooking ? `${files.length === 1 ? 'looks' : 'look'} at the page’s address, and ` : ''}can get to code that ${r.to.kind === 'endpoint' ? say`asks ${ref(shownAddress(r.to.value), [r.to.id])}` : r.does}. What it sends along isn’t known here. Ad blockers fetch their lists that way, and an extension that reports where you go would do the same.`,
    });
  }
  // What it asks for that goes further than most.
  for (const p of permissions.filter((x) => !x.isHost && !x.isOptional)) {
    const m = names.permissionMeaning(p.name);
    if (!m?.isNotable) continue;
    const [title, ...rest] = m.allows.split('. ');
    const used = [...new Map(usesOf(ix, p.name).map((e) => parts.partOf.get(e.source)!).filter((x) => partNode(x, 'file')).map((x) => [x.id, x])).values()];
    out.push({ id: `may:${p.name}`, title: title!, ids: [p.id, ...used.map((x) => x.id)], text: say`It asks for ${ref(p.name, [p.id])}${used.length ? say`, and ${list(used.map((x) => ref(x.name, idsOf(x))), 2)} ${used.length === 1 ? 'uses' : 'use'} it` : '. No code was found that uses it'}.${rest.length ? ` ${rest.join('. ')}.` : ''}` });
  }
  const { extension: info, target } = ix.project;
  const sites = (info?.callers ?? []).filter((c) => c.includes('://'));
  if (sites.length) out.push({ id: 'callers', title: 'Websites can send it messages', ids: [], text: say`Its manifest lets pages of ${plainText(list([...new Set(sites.map((x) => names.siteOf(x).name))], 4))} talk to it. What they send is input from outside.` });
  const code = [...new Set(nodesOf(ix, 'external-module').filter((m) => m.specifier === 'page').flatMap((m) => ix.incoming.get(m.id) ?? []).filter((e) => /^(?:eval|Function)$/u.test(e.details.member ?? '')).map((e) => parts.partOf.get(e.source)!))].filter((x) => partNode(x, 'file'));
  if (code.length) out.push({ id: 'eval', title: 'It runs text as code', ids: code.map((x) => x.id), text: say`${list(code.map((x) => ref(x.name, idsOf(x))), 3)} ${code.length === 1 ? 'turns' : 'turn'} text into code while running. What that text says isn’t in these files if it comes from elsewhere. Some libraries do it too.` });
  if (info?.manifest === 2 && !/Firefox/u.test(target.madeWith ?? '')) out.push({ id: 'old', title: 'Chrome no longer runs it', ids: [], text: ['It’s written for Manifest V2. Chrome and Edge have stopped running such extensions. Firefox still does.'] });
  if (info?.updates && !/^https:\/\/(?:clients2\.google\.com\/|edge\.microsoft\.com\/|[\w.]*\.mozilla\.org\/)/u.test(info.updates)) out.push({ id: 'updates', title: 'It gets its updates from outside the store', ids: [], text: say`The browser looks for new versions at ${ref(shownAddress(info.updates), [])}. Nobody but its authors looks at those first.` });
  return out;
}

const isNoCode = (path: string) => /\.css$/iu.test(path);
function summaryOf(ix: ProjectIndex, parts: PartIndex, s: Sides, all: Message[], own: Part[]): Sentence[] {
  const names = table('extension');
  const out: Sentence[] = [...inTheirWords(ix.project.target)];
  const file = (p: Part) => ref(p.name, idsOf(p));
  const made = ix.project.target.madeWith ?? '';
  out.push(say`It’s an extension for ${/Firefox/u.test(made) ? 'Firefox and browsers like it' : 'Chrome, Edge and other browsers like them'}.${/V[12]\b/u.test(made) ? ' It’s written for an older way of making them (Manifest V2), which Chrome no longer runs.' : ''}`);

  // Where it runs by itself.
  const always = s.content.filter((p) => p.runs?.when !== 'asked');
  const wide = always.filter((p) => whereOf(p.runs?.on ?? []).isAll);
  const scriptsIn = (found: Process[]) => [...new Set(found.flatMap((p) => s.scripts.get(p.id)!.first))].filter((p) => !isNoCode(p.name));
  const puts = (found: Process[]) => { const x = scriptsIn(found); return x.length ? say`: ${list(x.map(file), 3)} ${x.length === 1 ? 'is' : 'are'} put into each page` : say``; };
  if (wide.length) out.push(say`It runs on ${ref('every website', wide.map((p) => p.id), false)} that you open${puts(wide)}.`);
  const some = [...new Set(always.filter((p) => !wide.includes(p)).flatMap((p) => whereOf(p.runs?.on ?? []).sites))];
  if (some.length) out.push(say`It ${wide.length ? 'does more' : 'runs'} on ${list(some.map((x) => ref(x, always.filter((p) => !wide.includes(p) && whereOf(p.runs?.on ?? []).sites.includes(x)).map((p) => p.id), false)), 4)}${wide.length ? '' : puts(always)}.`);
  const hosts = nodesOf(ix, 'browser-permission').filter((p) => p.isHost && !p.isOptional);
  const asksAll = hosts.filter((p) => names.siteOf(p.name).isAll);
  const click = nodesOf(ix, 'browser-permission').find((p) => p.name === 'activeTab');
  if (!wide.length && asksAll.length) out.push(say`It may read and change ${ref('every website', asksAll.map((p) => p.id), false)}${always.length ? '' : ', though it puts no script there by itself'}.`);
  else if (!always.length && click) out.push(say`It puts no script into websites by itself. When you use it, it may read and change ${ref('the page you’re on', [click.id], false)}.`);

  const opened = (how: string) => s.pages.find((p) => p.mechanism === `manifest:${how}`);
  const shows = ([['popup', 'its button opens'], ['side-panel', 'its panel shows'], ['new-tab', 'new tabs show'], ['options', 'its settings are in']] as const).flatMap(([how, words]) => { const p = opened(how); return p ? [say`${words} ${ref(parts.partOf.get(p.id)!.name, [p.id])}`] : []; });
  if (shows.length) { const [first, ...rest] = shows; out.push(say`${list([[capital(first![0] as string), ...first!.slice(1)], ...rest], 4)}.`); }

  if (s.background) {
    const reached = [...s.scripts.get(s.background.id)!.all];
    const [first] = s.scripts.get(s.background.id)!.first;
    const waits = [...new Set(eventsOf(ix).filter((n) => listeners(ix, parts, n).some((p) => reached.includes(p))).map((n) => names.eventWords(n.name)).filter((x) => x !== null))].filter((x) => !/installed or updated|settings change/u.test(x));
    out.push(say`${file(first ?? parts.partOf.get(s.background.id)!)} works in the background${waits.length ? `. It acts when ${plainText(list(waits, 4, 'or'))}` : ''}.`);
  }
  const named = all.filter((m) => m.name !== null);
  if (named.length) {
    const said = new Set<string>();
    const does = named.flatMap((m) => { const best = m.ids.flatMap((id) => (ix.incoming.get(id) ?? []).filter((e) => e.relation === 'handles')).flatMap((e) => reachesOf(ix, ix.byId.get(e.source)!)).filter((r) => r.rank < 4).sort((x, y) => x.rank - y.rank)[0]; return best ? [{ m, best }] : []; })
      .sort((x, y) => x.best.rank - y.best.rank).filter(({ best }) => !said.has(best.does) && said.add(best.does));
    out.push(say`Its parts send each other ${count(named.length, 'named message')}${does.length ? say`. ${does.length < named.length ? 'For example, ' : ''}${list(does.slice(0, 3).map(({ m, best }) => say`${ref(m.short!, m.ids)} ${best.does}`), 3)}` : say`: ${list(named.map((m) => ref(m.short!, m.ids)), 4)}`}.`);
  }
  const features = [...new Map(own.flatMap((p) => asksOf(ix, p, 'browser')).flatMap((e) => { const f = names.featureOf(e.details.member!); return f ? [[f.name, { ...f, id: e.target }] as const] : []; })).values()].sort((x, y) => x.rank - y.rank);
  if (features.length) out.push(say`Its code can ${list(features.map((f) => ref(f.does, [f.id], false)), 5)}.`);
  const { asked, written } = serversOf(ix);
  if (asked.length) out.push(say`It asks ${count(asked.length, 'web address', 'web addresses')}: ${list(asked.map((e) => ref(shownAddress(e.value), [e.id])), 3)}.${written.length ? ` ${capital(count(written.length, 'other server'))} ${written.length === 1 ? 'is' : 'are'} written somewhere in its code.` : ''}`);
  else if (written.length) out.push(say`${capital(count(written.length, 'server'))} ${written.length === 1 ? 'is' : 'are'} written somewhere in its code: ${list(written.map(([server, es]) => ref(server, es.map((e) => e.id))), 4)}. This site didn’t find where it asks ${written.length === 1 ? 'it' : 'them'}.`);
  const programs = nodesOf(ix, 'external-module').filter((m) => m.specifier.startsWith('program:'));
  if (programs.length) out.push(say`It exchanges messages with ${programs.length === 1 ? 'a program' : 'programs'} on the computer: ${list(programs.map((m) => ref(m.label, [m.id])), 3)}.`);
  return out;
}
