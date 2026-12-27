// Extensions of VS Code and of editors like it.
//
// They read left to right the way somebody uses them: what makes the editor run them, the commands people pick, the code
// behind those, and what that uses of the editor, of the computer and of servers.
import type { EditorInfo, StudioEdge, StudioNode } from '@rea-studio/schema';
import type { Built } from './built.js';
import { fileOfHandler, filesByFolder, programsOf, reachesOf, reachSentences, reachSteps, spotFor, system, UNNAMED, type Reach } from './electron.js';
import { MapBuilder } from './map.js';
import { isScript, packageUses } from './package-uses.js';
import { edgesFrom, fileRow, partNode, type PartIndex } from './parts.js';
import { basename, certaintyOf, isUnlikelyEndpoint, nodesOf, pushTo, seenAt, shownAddress, type NodeOf, type ProjectIndex } from './project.js';
import { table } from './tables.js';
import type { Check, Lane, Part, Path, Sentence } from './types.js';
import { capital, count, inTheirWords, list, plainText, ref, say } from './words.js';

type Channel = NodeOf<'ipc-channel'>;
type Handler = NodeOf<'ipc-handler'>;
type Event = NodeOf<'external-member'>;
const NOTHING: EditorInfo = { engine: '', starts: [], commands: [], brings: [], settings: [], needs: [], pack: [], untrusted: null, uninstall: null };
const infoOf = (ix: ProjectIndex): EditorInfo => ix.project.editor ?? NOTHING;
const idsOf = (p: Part) => p.nodes.map((n) => n.id);
/** With more rows than this, a card shows only what it's about. */
const MANY = 40;

/** One command: what it's called, and what runs when somebody picks it. */
interface Command { id: string; name: string; title: string; /** Without the group that it's in. */ label: string; group: string | null; isOffered: boolean; channel: Channel; handlers: Handler[] }
function commandsOf(ix: ProjectIndex): { own: Command[]; others: Channel[] } {
  const titles = new Map(infoOf(ix).commands.map((c) => [c.id, c.title]));
  const own: Command[] = [];
  const others: Channel[] = [];
  for (const channel of nodesOf(ix, 'ipc-channel')) {
    if (channel.channel === null) continue;
    const handlers = (ix.incoming.get(channel.id) ?? []).flatMap((e) => { const h = e.relation === 'handles' ? ix.byId.get(e.source) : undefined; return h?.kind === 'ipc-handler' ? [h] : []; });
    const title = titles.get(channel.channel);
    if (title === undefined && !handlers.length) { others.push(channel); continue; }
    const [group, ...rest] = (title ?? '').split(': ');
    own.push({ id: channel.id, name: channel.channel, title: title ?? channel.channel, label: rest.length ? rest.join(': ') : title ?? channel.channel, group: rest.length ? group! : null, isOffered: title !== undefined, channel, handlers });
  }
  // One group in front of all of them only says once more whose they are.
  const offered = own.filter((c) => c.isOffered);
  if (offered.length > 1 && offered[0]!.group !== null && offered.every((c) => c.group === offered[0]!.group)) for (const c of offered) c.title = c.label;
  // Menus can show several under one name, each for another place. The last part of its own name tells them apart.
  const alike = new Map<string, Command[]>();
  for (const c of own) pushTo(alike, c.title, c);
  for (const [title, same] of alike) if (same.length > 1) for (const c of same) { const which = c.name.split('.').at(-1)!; c.title = `${title} (${which})`; c.label += ` (${which})`; }
  return { own, others };
}
const eventsOf = (ix: ProjectIndex): Event[] => nodesOf(ix, 'external-member').filter((n) => n.feature === 'events');
const listeners = (ix: ProjectIndex, parts: PartIndex, n: StudioNode): Part[] => [...new Set((ix.incoming.get(n.id) ?? []).filter((e) => e.relation === 'references').map((e) => parts.partOf.get(e.source)!))];
/** What its code asks of the editor or does with the computer, call by call. */
const asksOf = (ix: ProjectIndex, module: 'vscode' | 'computer'): StudioEdge[] => nodesOf(ix, 'external-module').filter((m) => m.specifier === module).flatMap((m) => ix.incoming.get(m.id) ?? []).filter((e) => e.relation === 'calls' && Boolean(e.details.member));
const filesOf = (ix: ProjectIndex, parts: PartIndex, edges: readonly StudioEdge[]): Part[] => [...new Set(edges.map((e) => { const from = ix.byId.get(e.source); return from?.kind === 'ipc-handler' ? fileOfHandler(ix, parts, from) : from ? parts.partOf.get(from.id) ?? null : null; }).filter((p): p is Part => p !== null && partNode(p, 'file') !== undefined))];
const names = (found: readonly Part[]): Sentence => list(found.map((p) => ref(p.name, idsOf(p))), 3);

/** What makes the editor run it. */
function reasonsOf(ix: ProjectIndex): { words: string; always: boolean }[] {
  const { startOf } = table('editor');
  const info = infoOf(ix);
  const offered = new Set(info.commands.map((c) => c.id));
  // People can only pick what's in a list. Any other command is for other code to start.
  const of = (event: string) => (event.startsWith('onCommand:') && !offered.has(event.slice('onCommand:'.length)) ? { words: 'other code starts one of its commands', always: false } : startOf(event));
  const known = [...new Map(info.starts.flatMap((s) => { const at = of(s); return at ? [[at.words, at] as const] : []; })).values()];
  // An editor works these out by itself, so many leave them out.
  if (!known.some((s) => s.always)) for (const [is, words] of [[info.commands.length > 0, 'you pick one of its commands'], [info.brings.some((x) => x.kind === 'views' || x.kind === 'customEditors'), 'you look at one of its views']] as const) if (is && !known.some((s) => s.words === words)) known.push({ words, always: false });
  return known.sort((x, y) => Number(y.always) - Number(x.always));
}
/** The scripts that run: the one that the editor starts, and what those load or name. */
function loadedFrom(ix: ProjectIndex, parts: PartIndex, entry: Part | undefined): Set<Part> {
  const found = new Set(entry ? [entry] : []);
  for (const p of found) for (const e of edgesFrom(ix, p)) { const to = e.relation === 'imports' || e.relation === 'references' ? parts.partOf.get(e.target) : undefined; if (to && to.owner === null && isScript(to)) found.add(to); }
  return found;
}

function starts(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, lane: Lane, entry: Part | undefined) {
  const { eventWords } = table('editor');
  const known = reasonsOf(ix);
  if (entry && known.length) {
    const card = b.card(lane, { id: 'starts', title: known.some((s) => s.always) ? 'Starts with the editor' : 'Starts when it’s needed', note: 'the editor runs it when', family: 'runtime', quiet: known.length > MANY });
    for (const [i, s] of known.entries()) b.row(card, { id: `start:${i}`, label: capital(s.words), code: false });
  }
  // Those of its own windows and lists say nothing to anybody else.
  const events = eventsOf(ix).filter((n) => n.name !== 'activate' && eventWords(n.name) !== null);
  if (events.length) {
    const card = b.card(lane, { id: 'events', title: 'Waits for', note: 'while it runs', family: 'boundary', quiet: events.length > 16 });
    const rows = new Map<string, Event[]>();
    for (const n of events) pushTo(rows, eventWords(n.name)!, n);
    for (const [words, same] of rows) b.row(card, { id: same[0]!.id, label: capital(words), ids: same.map((n) => n.id), code: false });
  }
  if (entry && known.length) b.wire('starts', b.at(entry.id), 'message', 'observed');
  for (const n of events) for (const p of listeners(ix, parts, n)) b.wire(b.at(n.id), b.at(p.id), 'message', 'inferred');
}

/** `isCut`: not all of its code was read, so what a command runs may be in the rest. */
function commands(b: MapBuilder, lane: Lane, all: ReturnType<typeof commandsOf>, isCut: boolean) {
  const groups = new Map<string | null, Command[]>();
  for (const c of all.own) if (c.isOffered) pushTo(groups, c.group, c);
  const row = (card: Parameters<MapBuilder['row']>[0], c: Command, isShort: boolean) => {
    const label = isShort ? c.label : c.title;
    b.row(card, { id: c.id, label, ...(label === c.title ? {} : { alone: c.title }), detail: c.handlers.length || isCut ? null : 'its code wasn’t found', ids: [c.id, ...c.handlers.map((h) => h.id)], code: !c.isOffered });
  };
  const sorted = [...groups].sort((x, y) => y[1].length - x[1].length);
  const isMany = sorted.reduce((n, [, g]) => n + g.length, 0) > MANY;
  for (const [group, found] of sorted) {
    const card = b.card(lane, { id: `commands:${group ?? ''}`, title: group ?? (sorted.length === 1 ? 'Its commands' : 'Without a group'), note: count(found.length, 'command'), family: 'boundary', quiet: isMany });
    for (const c of found) row(card, c, true);
  }
  const hidden = all.own.filter((c) => !c.isOffered);
  if (hidden.length) {
    const card = b.card(lane, { id: 'commands:hidden', title: 'In no list', note: 'for its own code, or for other extensions', family: 'boundary', quiet: hidden.length > 12 });
    for (const c of hidden) row(card, c, false);
  }
  if (all.others.length) {
    const card = b.card(lane, { id: 'commands:others', title: 'Of the editor and others', note: 'commands that its code starts', family: 'code', quiet: true });
    for (const c of all.others) b.row(card, { id: c.id, label: c.channel!, ids: [c.id] });
  }
}

/** What it uses of the editor, and what it does that any program could. */
function uses(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, lane: Lane) {
  const { featureOf, givenIn, accountName, computerWords } = table('editor');
  const features = new Map<string, { label: string; does: string; rank: number; edges: StudioEdge[]; given: Set<string> }>();
  for (const e of asksOf(ix, 'vscode')) {
    const f = featureOf(e.details.member!);
    if (!f) continue;
    const known = features.get(f.id) ?? { ...f, edges: [], given: new Set<string>() };
    known.edges.push(e);
    const of = givenIn(e.details.member!);
    if (of) known.given.add(of);
    features.set(f.id, known);
  }
  if (features.size) {
    const card = b.card(lane, { id: 'editor', title: 'The editor', note: 'what its code uses of it', family: 'system' });
    for (const [id, f] of [...features].sort((x, y) => x[1].rank - y[1].rank)) b.row(card, { id: `editor:${id}`, label: id === 'accounts' && f.given.size ? `Your ${plainText(list([...f.given].map(accountName), 3))} account` : f.label, detail: f.does, ids: [f.edges[0]!.target], code: false });
    for (const [id, f] of features) for (const p of filesOf(ix, parts, f.edges)) b.wire(b.at(p.id), `editor:${id}`, 'use', 'inferred');
  }
  const own = new Map<string, StudioEdge[]>();
  for (const e of asksOf(ix, 'computer')) pushTo(own, computerWords(e.details.member!), e);
  if (own.size) {
    const card = b.card(lane, { id: 'computer', title: 'The computer', note: 'what else is in its code', family: 'system' });
    for (const [words, edges] of own) { b.row(card, { id: `computer:${words}`, label: words, ids: [edges[0]!.target], code: false }); for (const p of filesOf(ix, parts, edges)) b.wire(b.at(p.id), `computer:${words}`, 'use', 'inferred'); }
  }
}
function kept(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, lane: Lane) {
  for (const [kind, title, note] of [['editor-secret', 'Secrets', 'kept by the editor, encrypted'], ['editor-state', 'Remembers', 'between one start and the next']] as const) {
    const found = nodesOf(ix, 'storage').filter((x) => x.storageKind === kind);
    if (!found.length) continue;
    const card = b.card(lane, { id: kind, title, note, family: 'system', quiet: found.length > 16 });
    for (const x of found) { b.row(card, { id: x.id, label: x.name ?? '?', ids: [x.id] }); for (const e of ix.incoming.get(x.id) ?? []) b.wire(b.at(parts.partOf.get(e.source)?.id), x.id, 'use', certaintyOf(e)); }
  }
}

/** From what somebody does to what the code behind it leads to. */
function pathsOf(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, all: Command[]): Path[] {
  const { eventWords } = table('editor');
  const paths: { path: Path; rank: number }[] = [];
  for (const c of all) {
    // What it's registered with may only hand it on to the code that does the work.
    const h = c.handlers.find((x) => reachesOf(ix, parts, x).length);
    const [best] = h ? reachesOf(ix, parts, h) : [];
    if (!h || !best) continue;
    const file = fileOfHandler(ix, parts, h);
    paths.push({ rank: best.rank + (c.isOffered ? 0 : 0.5), path: { id: c.id, title: c.title, code: !c.isOffered, steps: [
      { from: null, at: b.at(c.id), ids: [c.id], ...seenAt(c.channel.evidence), certainty: 'observed', text: c.isOffered ? say`Somebody picks ${ref(c.title, [c.id], false)}` : say`Some code starts the command ${ref(c.name, [c.id])}` },
      { from: b.at(c.id), at: file ? b.at(file.id) : null, ids: [h.id, ...(file ? idsOf(file) : [])], ...seenAt(h.evidence), certainty: h.evidence[0]?.confidence === 'high' ? 'inferred' : 'heuristic', text: say`${file ? ref(file.name, idsOf(file)) : 'Its code'} has the code for that` },
      ...reachSteps(ix, parts, b, h, null).map((s) => ({ ...s, from: file ? b.at(file.id) : s.from })),
    ] } });
  }
  for (const n of eventsOf(ix)) {
    const [words, [best], [file]] = [eventWords(n.name), reachesOf(ix, parts, n), listeners(ix, parts, n)];
    if (words === null || !best || !file || best.rank > 3) continue;
    paths.push({ rank: best.rank + 0.2, path: { id: n.id, title: `When ${words}`, code: false, steps: [
      { from: null, at: b.at(n.id), ids: [n.id, ...idsOf(file)], ...seenAt(n.evidence), certainty: 'inferred', text: say`The editor tells ${ref(file.name, idsOf(file))} when ${words}` },
      ...reachSteps(ix, parts, b, n, null),
    ] } });
  }
  return paths.sort((x, y) => x.rank - y.rank).map((p) => p.path);
}

export function buildEditor(ix: ProjectIndex, parts: PartIndex): Built {
  const b = new MapBuilder();
  const start = b.lane('starts', 'When it runs', 'What makes the editor run it', 'Nothing in it runs');
  const picks = b.lane('commands', 'Commands', 'What people can pick', 'It has none');
  const files = b.lane('files', 'Its code', 'What runs then', 'It has no code');
  const reach = b.lane('system', 'What it uses', 'The editor, the computer and servers', 'Nothing found');
  const own = parts.parts.filter((p) => p.owner === null && isScript(p));
  // The editor runs only what package.json names, however many scripts there are.
  const entry = own.find((p) => p.nodes.some((n) => n.kind === 'process' && n.mechanism.startsWith('editor:')));
  const loaded = loadedFrom(ix, parts, entry);
  // Where that file couldn't be read, nobody knows what it loads.
  const isUnread = entry !== undefined && Boolean(partNode(entry, 'file')?.analysisIssue);
  const all = commandsOf(ix);
  if (entry) b.card(files, { id: entry.id, title: entry.name, note: 'where it starts', ids: idsOf(entry), code: true, family: 'runtime', gap: partNode(entry, 'file')?.analysisIssue ? 'This site had no room left to read it' : null });
  filesByFolder(parts, b, files, own.filter((p) => p !== entry && (isUnread || loaded.has(p))));
  const idle = own.filter((p) => p !== entry && !isUnread && !loaded.has(p));
  if (idle.length) {
    const card = b.card(files, { id: 'idle', title: capital(count(idle.length, entry ? 'other script' : 'script')), note: entry ? `nothing that runs loads ${idle.length === 1 ? 'it' : 'these'}` : idle.length === 1 ? 'the editor doesn’t run it' : 'the editor runs none of these', family: 'code', quiet: true });
    for (const p of idle) b.row(card, { id: p.id, ...fileRow(p), detail: p.where, ids: idsOf(p) });
  }
  starts(ix, parts, b, start, entry);
  commands(b, picks, all, own.some((p) => partNode(p, 'file')?.analysisIssue));
  uses(ix, parts, b, reach);
  system(ix, parts, b, reach, own);
  kept(ix, parts, b, reach);
  for (const p of own) for (const e of edgesFrom(ix, p)) {
    if (e.relation === 'imports' && parts.partOf.get(e.target)!.owner === null) b.wire(b.at(p.id), b.at(e.target), 'call', certaintyOf(e));
    else if (e.relation === 'invokes') b.wire(b.at(p.id), b.at(e.target), 'call', certaintyOf(e));
  }
  for (const c of all.own) for (const h of c.handlers) {
    const file = fileOfHandler(ix, parts, h);
    if (file) b.wire(b.at(c.id), b.at(file.id), 'message', h.evidence[0]?.confidence === 'high' ? 'inferred' : 'heuristic');
  }
  // What a command does for itself is on its path. Here the lines go from the file, or a hundred commands would draw a thousand.
  for (const from of [...nodesOf(ix, 'ipc-handler'), ...eventsOf(ix)]) for (const e of ix.outgoing.get(from.id) ?? []) {
    const to = ix.byId.get(e.target);
    if (e.relation !== 'calls' || !to) continue;
    const file = from.kind === 'ipc-handler' ? fileOfHandler(ix, parts, from) : listeners(ix, parts, from)[0];
    if (file) b.wire(b.at(file.id), spotFor(b, parts, to, e.details.member ?? '', null), 'use', certaintyOf(e));
  }
  const paths = pathsOf(ix, parts, b, all.own);
  // Half of an extension, or a project that nobody has built yet. What it does is nowhere in these files, which isn't the same as doing nothing.
  const lost = infoOf(ix).lost;
  const found: Finding[] = entry ? findings(ix, parts) : lost ? [{ id: 'lost', title: 'Its code isn’t in here', short: 'The file that the editor would run isn’t in it.', ids: [], text: ['So this map can’t say what it does. If this is a project that somebody works on, it has to be built first.'] }] : [];
  return { b, paths, summary: summaryOf(ix, parts, all, entry), checks: checksOf(found), sees: seesOf(ix, found) };
}

/** What stands out, once for the checks and once for the answer to what it can do. */
interface Finding { id: string; title: string; /** Finishes "It can …" on a line with others, or is a sentence there. */ short: string; ids: string[]; text: Sentence }
function findings(ix: ProjectIndex, parts: PartIndex): Finding[] {
  const { eventWords, givenIn, accountName } = table('editor');
  const out: Finding[] = [];
  const info = infoOf(ix);
  const ask = (is: RegExp) => asksOf(ix, 'vscode').filter((e) => is.test(e.details.member!));
  const computer = (is: RegExp) => asksOf(ix, 'computer').filter((e) => is.test(e.details.member!));
  const verb = (found: readonly Part[], one: string, many: string) => say`${names(found)} ${found.length === 1 ? one : many}`;
  const add = (id: string, title: string, short: string, found: readonly Part[], ids: readonly string[], text: Sentence) => out.push({ id, title, short, ids: [...new Set([...ids, ...found.map((p) => p.id)])], text });

  const blindly = computer(/^download and run/u);
  if (blindly.length) add('downloads', 'It can download a script and run it', 'download a script and run it', filesOf(ix, parts, blindly), [], say`${verb(filesOf(ix, parts, blindly), 'has', 'have')} a command that gets a script from the internet and runs it at once. What’s in that script isn’t in these files, and it can change any day. Installers of tools are often written like that.`);
  const secret = computer(/^secret place/u);
  if (secret.length) add('secret-places', 'It names places where keys are kept', 'Its code names places where keys are kept.', filesOf(ix, parts, secret), [], say`${verb(filesOf(ix, parts, secret), 'has', 'have')} ${plainText(list([...new Set(secret.map((e) => givenIn(e.details.member!) ?? ''))], 4))} in ${filesOf(ix, parts, secret).length === 1 ? 'it' : 'them'}. Extensions that connect to other computers need such keys. So would one that steals them.`);
  const programs = programsOf(ix);
  const unnamed = ix.byId.has(UNNAMED);
  if (programs.length || unnamed) {
    const by = filesOf(ix, parts, [...programs.map((p) => p.id), UNNAMED].flatMap((id) => (ix.incoming.get(id) ?? []).filter((e) => partNode(parts.partOf.get(e.source)!, 'file'))));
    const which = programs.length ? say`${list(programs.map((p) => ref(p.label, [p.id])), 5)}${unnamed ? ', and others whose names are only known while it runs' : ''}` : null;
    add('programs', 'It can start other programs', `start other programs${programs.length ? ` (${plainText(list(programs.map((p) => p.label), 3))})` : ''}`, by, programs.map((p) => p.id), say`${by.length ? verb(by, 'starts', 'start') : 'Its code starts'} ${which ?? 'programs whose names are only known while it runs'}. An extension of this editor has all of your rights, and so has whatever it starts. Nothing asks you first.`);
  }
  // What it tells a server while somebody works. What exactly goes along isn't read.
  const told = eventsOf(ix).flatMap((n) => { const words = eventWords(n.name); const r = /^(?:workspace\.on(?:Did|Will)|window\.onDidChange(?:Active|TextEditor|Window))/u.test(n.name) && words !== null ? reachesOf(ix, parts, n).find(isServer) : undefined; return r ? [{ n, r, words: words! }] : []; });
  // Before anybody has done anything with it.
  const atStart = eventsOf(ix).filter((n) => n.name === 'activate').flatMap((n) => { const r = reachesOf(ix, parts, n).find(isServer); return r ? [{ n, r }] : []; })[0];
  if (atStart) add('home', 'It contacts a server when it starts', 'contact a server as soon as it starts', listeners(ix, parts, atStart.n), [atStart.n.id, atStart.r.to.id], say`When it starts, ${names(listeners(ix, parts, atStart.n))} can get to code that ${atStart.r.short}. What it sends along isn’t known here. Some look for news that way, or count how many people use them.`);
  const [first] = told.sort((x, y) => Number(y.n.name.includes('TextDocument')) - Number(x.n.name.includes('TextDocument')));
  if (first) add('visits', 'What you do in the editor can make it contact a server', 'contact a server while you work', listeners(ix, parts, first.n), told.flatMap((t) => [t.n.id, t.r.to.id]), say`When ${first.words}, ${names(listeners(ix, parts, first.n))} can get to code that ${first.r.short}. What it sends along isn’t known here. Assistants that write code do that, and so do services that keep track of time.`);
  const typed = eventsOf(ix).filter((n) => n.name === 'workspace.onDidChangeTextDocument');
  if (typed.length) { const by = [...new Set(typed.flatMap((n) => listeners(ix, parts, n)))]; add('keys', 'It sees what you type in files', 'see what you type', by, typed.map((n) => n.id), say`The editor tells ${names(by)} about every change in a file. Whatever checks or completes code needs that.`); }
  const copied = ask(/^env\.clipboard\.readText/u);
  if (copied.length) add('copied', 'It can read what you’ve copied', 'read what you’ve copied', filesOf(ix, parts, copied), [], say`${verb(filesOf(ix, parts, copied), 'reads', 'read')} the clipboard, which can have anything in it: also a password.`);
  const accounts = ask(/^authentication\.getSession/u);
  if (accounts.length) { const whose = [...new Set(accounts.flatMap((e) => { const g = givenIn(e.details.member!); return g ? [accountName(g)] : []; }))]; const which = whose.length ? `${plainText(list(whose, 3))} ` : ''; add('accounts', `It can sign in with your ${which}account`, `sign in with your ${which}account`, filesOf(ix, parts, accounts), [], say`${verb(filesOf(ix, parts, accounts), 'asks', 'ask')} the editor to sign in with ${which ? `your ${which}account` : 'an account of yours'}. The editor asks you before the first time.`); }
  const code = computer(/^eval/u);
  if (code.length) add('eval', 'It runs text as code', 'run text as code', filesOf(ix, parts, code), [], say`${verb(filesOf(ix, parts, code), 'turns', 'turn')} text into code while running. What that text says isn’t in these files if it comes from elsewhere. Some libraries do it too.`);
  const links = ask(/^window\.registerUriHandler/u);
  if (links.length) add('links', 'Links on websites can reach it', 'be reached by links on websites', filesOf(ix, parts, links), [], say`${verb(filesOf(ix, parts, links), 'takes', 'take')} links that start with the editor’s own name. The editor asks before it opens one. What’s in such a link is input from outside.`);
  if (info.starts.includes('*')) add('always', 'It runs whenever the editor does', 'run whenever the editor does', [], [], ['Its code starts together with the editor, whether you use it or not.']);
  if (info.untrusted === 'yes' && (programs.length || unnamed)) add('untrusted', 'It also runs in folders that you don’t trust', 'run in folders that you don’t trust', [], [], ['The editor holds most extensions back in a folder until you say that you trust it. This one says that it’s safe there, and its code starts programs.']);
  if (info.uninstall) add('uninstall', 'It runs a script when it’s removed', 'It runs a script when it’s removed.', [], [], say`When it’s removed, the editor runs the command ${info.uninstall.slice(0, 200)}, which its package.json has for that.`);
  const compiled = compiledIn(ix);
  if (compiled.length) add('compiled', compiled.length === 1 ? 'It brings a compiled program along' : 'It brings compiled programs along', 'It brings compiled programs along.', [], [], say`${capital(count(compiled.length, 'file'))} ${compiled.length === 1 ? 'is' : 'are'} machine code and not JavaScript: ${plainText(list([...new Set(compiled.map(basename))], 3))}. This map says nothing about what’s in ${compiled.length === 1 ? 'it. You can open that by itself' : 'them. You can open each by itself'}.`);
  return out;
}
const isServer = (r: Reach) => r.to.kind === 'endpoint' || /\bmakes a web request\b/u.test(plainText(r.short));
/** Programs and libraries that came with it, by their names. */
const compiledIn = (ix: ProjectIndex): string[] => [...new Set([...nodesOf(ix, 'native-addon').map((n) => n.path), ...(ix.project.contents ?? []).flatMap((f) => (/\.(?:exe|dll|so(?:\.\d+)*|dylib|node)$/iu.test(f.path) ? [f.path] : []))])];
const checksOf = (found: readonly Finding[]): Check[] => found.map(({ id, title, short, ids, text }) => ({ id, title, ...(short.endsWith('.') ? { fact: short } : { short }), ids, text }));

/** For whoever asks what it can do to them. */
function seesOf(ix: ProjectIndex, found: readonly Finding[]): Sentence[] {
  const out: Sentence[] = [['An extension of this editor is a program with all of your rights. It asks for no permissions, so only its code says what it does.']];
  // Each has to say by itself what it's about.
  for (const f of found) out.push(say`${f.title}. ${f.text}`);
  const asked = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e) && e.mechanism !== 'string-literal');
  out.push(asked.length ? say`Its code asks these servers for things, or sends them something: ${list(asked.map((e) => ref(shownAddress(e.value), [e.id])), 4)}.` : ['No code was found that asks a server by an address that’s written in it.']);
  return out;
}

/** What types into terminals opens them, too, and what reads files looks for them. One is enough in a sentence. */
const TELLS_MORE: Record<string, string> = { terminals: 'types', finds: 'files', settings: 'settings-change' };

function summaryOf(ix: ProjectIndex, parts: PartIndex, all: ReturnType<typeof commandsOf>, entry: Part | undefined): Sentence[] {
  const { BRINGS, featureOf } = table('editor');
  const info = infoOf(ix);
  const out: Sentence[] = [...inTheirWords(ix.project.target)];
  out.push(say`It’s an extension for VS Code and editors like it, such as Cursor and VSCodium.`);
  const brings = info.brings.flatMap(({ kind, names: called }) => { const words = BRINGS[kind]; return words && called.length ? [say`${count(called.length, ...words)}${/^(?:themes|languages|debuggers|chatParticipants|authentication|notebooks)$/u.test(kind) ? ` (${plainText(list(called, 3))})` : ''}`] : []; });
  // The biggest group says the most about what they're for.
  const size = (c: Command) => all.own.filter((x) => x.isOffered && x.group === c.group).length;
  const offered = all.own.filter((c) => c.isOffered).map((c) => ({ c, n: size(c) })).sort((x, y) => y.n - x.n).map(({ c }) => c);
  if (!entry) out.push(say`${info.lost ? `The editor would run ${info.lost.slice(0, 200)}, and there’s no such file in it.` : 'It has no code to run.'}${brings.length ? say` It brings ${list(brings, 5)}.` : ''}`);
  else {
    const known = reasonsOf(ix);
    const file = ref(entry.name, idsOf(entry));
    if (known[0]?.always) out.push(say`${file} runs from the moment that the editor starts.`);
    else out.push(known.length ? say`The editor runs ${file} when ${plainText(list(known.map((s) => s.words), 3, 'or'))}.` : say`It starts in ${file}.`);
    if (offered.length) out.push(say`It offers ${count(offered.length, 'command')}${offered.length > 3 ? ', such as' : ':'} ${list(offered.slice(0, 3).map((c) => ref(c.title, [c.id], false)), 3)}.`);
    if (brings.length) out.push(say`It also brings ${list(brings, 4)}.`);
    const features = [...new Map(asksOf(ix, 'vscode').flatMap((e) => { const f = featureOf(e.details.member!); return f ? [[f.id, { f, e }] as const] : []; })).values()].filter(({ f }, _, all) => !all.some((x) => x.f.id === TELLS_MORE[f.id])).sort((x, y) => x.f.rank - y.f.rank).slice(0, 5);
    if (features.length) out.push(say`In the editor its code can ${list(features.map(({ f, e }) => ref(f.does, [e.target], false)), 5)}.`);
    const programs = programsOf(ix);
    const others = ix.byId.has(UNNAMED);
    if (programs.length) out.push(say`It starts ${programs.length === 1 && !others ? 'another program' : 'other programs'} on the computer: ${list(programs.map((p) => ref(p.label, [p.id])), 4)}${others ? ', and some that are named while it runs' : ''}.`);
    else if (others) out.push(['It starts other programs on the computer, which are named while it runs.']);
    const packages = packageUses(ix, parts);
    packages.delete('vscode');
    if (packages.size) out.push(say`Its own code builds on ${count(packages.size, 'package')}: ${list([...packages].map(([name, use]) => ref(name, use.ids)), 3)}.`);
  }
  out.push(...reachSentences(ix, parts));
  if (info.needs.length) out.push(say`It doesn’t work without ${info.needs.length === 1 ? 'the extension' : 'the extensions'} ${plainText(list(info.needs, 3))}.`);
  if (info.pack.length) out.push(say`${capital(count(info.pack.length, 'more extension'))} ${info.pack.length === 1 ? 'is' : 'are'} installed together with it: ${plainText(list(info.pack, 3))}.`);
  return out;
}
