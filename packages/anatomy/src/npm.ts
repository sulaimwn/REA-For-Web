// Packages for npm: code that other JavaScript programs use.
//
// They read left to right from what makes their code run (somebody installs one, code asks for it, or uses its command)
// over the functions it offers and its files to what those use of the computer and of servers.
import type { NpmInfo, StudioNode } from '@rea-studio/schema';
import type { Built } from './built.js';
import { filesByFolder, programsOf, reachesOf, reachSentences, reachSteps, spotFor, system, type Reach } from './electron.js';
import { MapBuilder } from './map.js';
import { UNNAMED } from './names/computer.js';
import { checksOf, computerCard, eventsOf, finding, idsOf, isServer, listeners, loadedFrom, names, onComputer, type Event, type Finding } from './own-code.js';
import { isScript } from './package-uses.js';
import { edgesFrom, fileRow, partNode, type PartIndex } from './parts.js';
import { certaintyOf, isUnlikelyEndpoint, nodesOf, seenAt, shownAddress, type ProjectIndex } from './project.js';
import { table } from './tables.js';
import type { Lane, Part, Path, Phrase, Sentence } from './types.js';
import { capital, count, inTheirWords, list, plainText, ref, say } from './words.js';

const NOTHING: NpmInfo = { installs: [], commands: [], entries: [], needs: [], optional: [], peers: [] };
const infoOf = (ix: ProjectIndex): NpmInfo => ix.project.npm ?? NOTHING;
/** With more rows than this, a card shows only what it's about. */
const MANY = 40;
/** What code writes to get at a part of the package: `pkg/promises`. */
const asked = (ix: ProjectIndex, entry: string): string => ix.project.target.name + entry.replace(/^\./u, '');
const CALL = 'call:';
const RUN = 'run:';
const functionsOf = (ix: ProjectIndex): Event[] => eventsOf(ix).filter((n) => n.name.startsWith(CALL));
/** `build()`, or the package's own name when it's a function itself. */
const calledAs = (ix: ProjectIndex, n: Event): string => `${n.name.slice(CALL.length) || ix.project.target.name}()`;

/** Where a step is, without a line of code: a file that runs from its top, or what somebody else does. */
const inFile = (file: Part | null) => ({ where: file ? fileRow(file).label : null });
/** One of its install scripts, and the nodes for when it runs: one for each script of its own that's in the command. */
interface Install { when: string; command: string; as: string | null; isNpms: boolean; unread: readonly string[]; isCalm: boolean; /** Every script that runs then. */ loads: Part[]; events: Event[]; files: Part[]; programs: StudioNode[] }
function installsOf(ix: ProjectIndex, parts: PartIndex): Install[] {
  const events = eventsOf(ix);
  const at = new Map(nodesOf(ix, 'file').map((n) => [n.path, parts.partOf.get(n.id)!]));
  return infoOf(ix).installs.map(({ when, command, as = null, isNpms, files, loads = [], unread = [], isCalm }) => {
    const mine = events.filter((n) => n.name === when);
    const programs = mine.flatMap((n) => (ix.outgoing.get(n.id) ?? []).flatMap((e) => { const to = ix.byId.get(e.target); return e.details.member === 'npm' && to?.kind === 'external-module' ? [to] : []; }));
    return { when, command, as, isNpms: isNpms === true, unread, isCalm: isCalm === true, loads: [...files, ...loads].flatMap((f) => at.get(f) ?? []), events: mine, files: [...new Set(mine.flatMap((n) => listeners(ix, parts, n)))].filter((p) => files.some((f) => p.nodes.some((n) => 'path' in n && n.path === f))), programs };
  });
}

function starts(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, lane: Lane, installs: readonly Install[], fileOf: (path: string) => Part | undefined) {
  const { stepWords } = table('npm');
  const { entries, commands } = infoOf(ix);
  const events = eventsOf(ix);
  if (installs.length) {
    const card = b.card(lane, { id: 'installs', title: 'When it’s installed', note: 'if npm is allowed to', family: 'boundary' });
    for (const i of installs) {
      const id = i.events[0]?.id ?? `install:${i.when}`;
      b.row(card, { id, label: i.command, detail: i.isNpms ? 'npm’s own idea' : stepWords(i.when), ids: i.events.map((n) => n.id) });
      for (const p of i.files) b.wire(id, b.at(p.id), 'message', 'observed');
      for (const p of i.programs) b.wire(id, b.at(p.id), 'use', 'observed');
    }
  }
  if (entries.length) {
    const card = b.card(lane, { id: 'entries', title: 'When code asks for it', note: entries.length > 1 ? `it can be asked for ${entries.length.toLocaleString('en-US')} things` : 'other code loads it', family: 'runtime', quiet: entries.length > 16 });
    for (const { name, file } of entries.slice(0, 200)) {
      const event = name === '.' || entries.length === 1 ? events.find((n) => n.name === 'load') : undefined;
      const id = event?.id ?? `entry:${name}`;
      const to = fileOf(file);
      b.row(card, { id, label: asked(ix, name), ids: event ? [event.id] : [] });
      if (to) b.wire(id, b.at(to.id), 'message', 'observed');
    }
  }
  if (commands.length) {
    const card = b.card(lane, { id: 'commands', title: commands.length === 1 ? 'As a command' : 'As commands', note: 'somebody types it', family: 'runtime', quiet: commands.length > MANY });
    for (const { name, file } of commands) {
      const event = events.find((n) => n.name === `${RUN}${name}`);
      const id = event?.id ?? `command:${name}`;
      const to = fileOf(file);
      b.row(card, { id, label: name, ids: event ? [event.id] : [] });
      if (to) b.wire(id, b.at(to.id), 'message', 'observed');
    }
  }
}

/** What somebody wants to know first about code that runs by itself: whom it contacts, and which programs it starts. */
const telling = (r: Reach): number => (isServer(r) ? 0 : r.rank);
/** What the code does that runs then, most telling first, in a few words: `starts npm, writes files and …`. */
function deedsOf(ix: ProjectIndex, parts: PartIndex, events: readonly Event[]): Sentence[] {
  const { toolFor } = table('npm');
  const said = new Map<string, { words: Sentence; rank: number }>();
  const programs = new Map<string, Sentence>();
  const servers = new Map<string, Phrase>();
  for (const r of events.flatMap((n) => reachesOf(ix, parts, n)).sort((x, y) => telling(x) - telling(y))) {
    if (r.to.kind === 'external-module' && r.to.specifier.startsWith('program:')) {
      const tool = r.member === 'npm' ? toolFor(r.to.label) : null;
      programs.set(r.to.id, r.to.specifier === UNNAMED ? ['another program'] : say`${ref(r.to.label, [r.to.id])}${tool ? ` (it ${tool})` : ''}`);
    } else if (r.to.kind === 'endpoint' && r.to.mechanism.startsWith('call:')) servers.set(r.to.id, ref(shownAddress(r.to.value), [r.to.id])); else if (!said.has(plainText(r.short))) said.set(plainText(r.short), { words: r.short, rank: telling(r) });
  }
  // What's done to files is one thing to say, and looking at some says little next to that.
  const files = [['writes a file', 'writes'], ['deletes files', 'deletes'], ['moves or renames a file', 'moves']].flatMap(([words, does]) => { const one = said.get(words!); return one ? [{ words: words!, does: does!, one }] : []; });
  if (files.length > 1) { for (const f of files) said.delete(f.words); said.set('files', { words: [`${plainText(list(files.map((f) => f.does), 3))} files`], rank: 1 }); }
  if (servers.size || programs.size || files.length) for (const [k, x] of said) if (x.rank >= 3) said.delete(k);
  if (servers.size) said.set('servers', { words: say`${servers.size === 1 ? 'makes a web request' : 'makes web requests'} to ${list([...servers.values()], 3)}`, rank: 0 });
  if (programs.size) said.set('programs', { words: say`starts ${list([...programs.values()], 4)}`, rank: 0.9 });
  return [...said.values()].sort((x, y) => x.rank - y.rank).map((x) => x.words);
}

/** From what makes it run to what the code behind that leads to. */
function pathsOf(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, installs: readonly Install[]): Path[] {
  const { stepWords, toolFor } = table('npm');
  const paths: { path: Path; rank: number }[] = [];
  const answered = (n: Event) => { const [file] = listeners(ix, parts, n); return file && partNode(file, 'file') && isScript(file) ? file : null; };
  for (const [k, i] of installs.entries()) {
    const first = { from: null, at: b.at(i.events[0]?.id), ids: i.events.map((n) => n.id), ...seenAt(i.events[0]?.evidence ?? []), certainty: 'observed' as const, text: say`npm runs ${ref(i.command, i.events.map((n) => n.id))} ${stepWords(i.when)}${i.isNpms ? ', because there’s something to compile' : i.as ? `, as “${i.as.slice(0, 80)}”` : ''}` };
    const programs = i.programs.map((p) => { const what = toolFor(p.label); return { from: b.at(i.events[0]?.id), at: b.at(p.id), ids: [p.id], ...seenAt(p.evidence), certainty: 'observed' as const, text: say`That starts ${ref(p.label, [p.id])}${what ? `, which ${what}` : ''}` }; });
    const scripts = i.events.flatMap((n) => { const file = answered(n); return file ? [{ from: b.at(n.id), at: b.at(file.id), ids: idsOf(file), ...inFile(file), certainty: 'observed' as const, text: say`${ref(file.name, idsOf(file))} runs from the top` }, ...reachSteps(ix, parts, b, n, null, telling).map((s) => ({ ...s, from: b.at(file.id) }))] : []; });
    paths.push({ rank: -2 + k / 10, path: { id: `installing:${i.when}`, title: 'Installing it', code: false, steps: [first, ...programs, ...scripts] } });
  }
  // One title for all of them would tell nobody which is which.
  if (installs.length > 1) for (const [k, i] of installs.entries()) paths[k]!.path.title = `Installing it (${i.when})`;
  for (const n of eventsOf(ix)) {
    if (table('npm').isInstall(n.name)) continue;
    const [best] = reachesOf(ix, parts, n);
    const file = answered(n);
    if (!best || !file) continue;
    const isCall = n.name.startsWith(CALL);
    const [title, text, code, rank] = isCall ? [calledAs(ix, n), say`Some code calls ${ref(calledAs(ix, n), [n.id])}`, true, best.rank]
      : n.name.startsWith(RUN) ? [`The command ${n.name.slice(RUN.length)}`, say`Somebody uses the command ${ref(n.name.slice(RUN.length), [n.id])}`, false, best.rank - 1] : ['Loading it', say`Some code asks for ${ref(ix.project.target.name, [n.id])}`, false, best.rank - 0.5];
    // Joining a few folder names or asking for the time isn't worth a path.
    if (!n.name.startsWith(RUN) && best.rank > 3) continue;
    paths.push({ rank, path: { id: n.id, title, code, steps: [
      { from: null, at: b.at(n.id), ids: [n.id], ...(isCall ? inFile(null) : seenAt(n.evidence)), certainty: isCall ? 'inferred' : 'observed', text },
      { from: b.at(n.id), at: b.at(file.id), ids: idsOf(file), ...(isCall ? seenAt(n.evidence) : inFile(file)), certainty: isCall ? 'inferred' : 'observed', text: say`${ref(file.name, idsOf(file))} ${isCall ? 'has the code for that' : 'runs from the top'}` },
      ...reachSteps(ix, parts, b, n, null).map((s) => ({ ...s, from: b.at(file.id) })),
    ] } });
  }
  return paths.sort((x, y) => x.rank - y.rank).map((p) => p.path);
}

export function buildPackage(ix: ProjectIndex, parts: PartIndex): Built {
  const b = new MapBuilder();
  const when = b.lane('starts', 'When it runs', 'What makes its code run', 'Nothing runs it');
  const offers = b.lane('offers', 'What it offers', 'Functions for other code', 'None were found');
  const files = b.lane('files', 'Its code', 'What runs then', 'It has no code');
  const reach = b.lane('system', 'What it uses', 'The computer and servers', 'Nothing found');
  const info = infoOf(ix);
  const own = parts.parts.filter((p) => p.owner === null && isScript(p));
  const byPath = new Map(own.flatMap((p) => p.nodes.flatMap((n) => (n.kind === 'file' ? [[n.path, p] as const] : []))));
  const fileOf = (path: string) => byPath.get(path);
  const installs = installsOf(ix, parts);

  // The files that something starts from outside, each with what that is.
  const roles = new Map<Part, string[]>();
  const starting = (path: string | undefined, role: string) => { const p = path === undefined ? undefined : fileOf(path); if (p && !roles.get(p)?.includes(role)) roles.set(p, [...roles.get(p) ?? [], role]); };
  for (const i of info.installs) for (const f of i.files) starting(f, 'runs when it’s installed');
  const main = info.entries.find((e) => e.name === '.') ?? info.entries[0];
  starting(main?.file, 'what other code gets');
  const alongside = new Set(info.installs.flatMap((i) => i.loads ?? []).map(fileOf));
  for (const c of info.commands.slice(0, 4)) starting(c.file, info.commands.length === 1 ? 'the command' : `the command ${c.name}`);
  for (const [p, said] of [...roles].slice(0, 8)) b.card(files, { id: p.id, title: p.name, note: plainText(list(said, 3)), ids: idsOf(p), code: true, family: 'runtime', gap: partNode(p, 'file')?.analysisIssue ? 'This site had no room left to read it' : null });
  const named = new Set([...info.entries.flatMap((e) => [e.file, ...e.others ?? []]), ...info.commands.map((c) => c.file)].map(fileOf));
  const loaded = loadedFrom(ix, parts, own.filter((p) => roles.has(p) || named.has(p) || alongside.has(p)));
  const isUnread = [...roles.keys()].some((p) => partNode(p, 'file')?.analysisIssue);
  const shown = new Set([...roles.keys()].slice(0, 8));
  filesByFolder(parts, b, files, own.filter((p) => !shown.has(p) && (isUnread || loaded.has(p))));
  const idle = own.filter((p) => !shown.has(p) && !isUnread && !loaded.has(p));
  if (idle.length) {
    const card = b.card(files, { id: 'idle', title: capital(count(idle.length, 'other script')), note: `nothing here loads ${idle.length === 1 ? 'it' : 'these'}`, family: 'code', quiet: true });
    for (const p of idle.slice(0, 400)) b.row(card, { id: p.id, ...fileRow(p), detail: p.where, ids: idsOf(p) });
  }

  starts(ix, parts, b, when, installs, fileOf);
  const functions = functionsOf(ix);
  if (functions.length) {
    const card = b.card(offers, { id: 'functions', title: functions.length === 1 ? 'A function' : 'Functions', note: 'of the package itself', family: 'boundary', quiet: functions.length > MANY });
    for (const n of functions) b.row(card, { id: n.id, label: calledAs(ix, n), ids: [n.id] });
  }
  computerCard(ix, parts, b, reach);
  system(ix, parts, b, reach, own);
  for (const p of own) for (const e of edgesFrom(ix, p)) if (e.relation === 'imports' && parts.partOf.get(e.target)!.owner === null) b.wire(b.at(p.id), b.at(e.target), 'call', certaintyOf(e));
  for (const n of functions) for (const p of listeners(ix, parts, n)) b.wire(b.at(n.id), b.at(p.id), 'message', 'inferred');
  // What one of them does for itself is on its path. Here the lines go from the file.
  for (const from of eventsOf(ix)) for (const e of ix.outgoing.get(from.id) ?? []) {
    const to = ix.byId.get(e.target);
    if (e.relation !== 'calls' || !to || e.details.member === 'npm') continue;
    const at = e.evidence.location;
    const file = (at?.kind === 'source-range' ? fileOf(at.file) : undefined) ?? listeners(ix, parts, from)[0];
    if (file) b.wire(b.at(file.id), spotFor(b, parts, to, e.details.member ?? '', null), 'use', certaintyOf(e));
  }
  const paths = pathsOf(ix, parts, b, installs);
  const found = findings(ix, parts, installs);
  return { b, paths, summary: summaryOf(ix, parts, installs, functions, own.length), checks: checksOf(found), sees: seesOf(ix, found) };
}

function findings(ix: ProjectIndex, parts: PartIndex, installs: readonly Install[]): Finding[] {
  const out: Finding[] = [];
  const { name } = ix.project.target;
  if (installs.length) {
    const by = [...new Set(installs.flatMap((i) => i.files))];
    const events = installs.flatMap((i) => i.events);
    const deeds = deedsOf(ix, parts, events);
    const what = deeds.length ? list(deeds, 6) : null;
    // What these files have in them, whether or not it could be followed that it runs then.
    const loads = [...new Set(installs.flatMap((i) => i.loads))];
    const inThem = new Set(loads.flatMap((p) => edgesFrom(ix, p)).map((e) => e.target));
    const started = programsOf(ix).filter((p) => inThem.has(p.id) && !deeds.some((d) => plainText(d).includes(p.label)));
    const modules = [...new Set(loads.flatMap((p) => edgesFrom(ix, p)).flatMap((e) => { const to = ix.byId.get(e.target); return e.relation === 'imports' && to?.kind === 'external-module' && !/^(?:node:)?(?:path|url|util|os|assert|events|stream|zlib|buffer)$/u.test(to.specifier) ? [to.specifier.replace(/^node:/u, '')] : []; }))];
    const unread = [...new Set([...installs.flatMap((i) => i.unread), ...loads.flatMap((p) => (partNode(p, 'file')?.analysisIssue ? [p.name] : []))])];
    const isOpen = !installs.every((i) => i.isCalm);
    const known: Sentence = what ? say`That code ${what}.` : !isOpen ? ['Every bit of that code was read, and nothing in it gets at anything outside.'] : unread.length && !loads.length ? [] : say`What that code does couldn’t be followed${modules.length ? say`, and it uses ${list(modules.map((m) => ref(m, [])), 4)}` : ''}.`;
    const beyond: Sentence = [
      ...(started.length ? say` There’s ${what ? 'more ' : ''}code in there that starts ${list(started.map((p) => ref(p.label, [p.id])), 4)}. Whether that runs then isn’t known.` : []),
      ...(unread.length ? say` ${list(unread.map((u, i) => (u.includes(' ') ? i ? u : capital(u) : ref(u, []))), 4)} ${unread.length === 1 ? 'wasn’t read here, so what it does isn’t known' : 'weren’t read here, so what they do isn’t known'}.` : []),
    ];
    const commands = list(installs.map((i) => ref(i.command, i.events.map((n) => n.id))), 3);
    out.push(finding('installs', installs.length === 1 ? 'It runs a script when it’s installed' : 'It runs scripts when it’s installed', `When it’s installed it runs ${plainText(commands)}${what ? `, and that ${plainText(what)}` : ''}.${!what && known.length ? ` ${plainText(known)}` : ''}${plainText(beyond)}`, by, events.map((n) => n.id),
      say`npm runs ${commands}, with all rights of whoever installs it.${known.length ? say` ${known}` : ''}${beyond} npm 12 and later leave that out until you allow it with ${ref(`npm approve-scripts ${infoOf(ix).installedAs ?? name}`, [])}${infoOf(ix).commands.length ? say`, or with ${ref(`--allow-scripts=${infoOf(ix).installedAs ?? name}`, [])} next to ${ref('npm install -g', [])}` : ''}. Older versions just do it.`));
  }
  const { first, last } = onComputer(ix, parts, { rights: 'What a package starts has the rights of the program that uses it, and nothing asks first.', keys: 'Tools that publish packages or connect to other computers' });
  out.push(...first);
  const [load, home] = eventsOf(ix).filter((n) => n.name === 'load').flatMap((n) => { const r = reachesOf(ix, parts, n).find(isServer); return r ? [[n, r] as const] : []; })[0] ?? [];
  if (load && home) out.push(finding('home', 'It contacts a server as soon as it’s loaded', 'contact a server as soon as it’s loaded', listeners(ix, parts, load), [load.id, home.to.id], say`Once some code asks for the package, ${names(listeners(ix, parts, load))} can get to code that ${home.short}. What it sends along isn’t known here.`));
  out.push(...last);
  const as = infoOf(ix).installedAs;
  if (as !== undefined) out.push(finding('alias', 'It calls itself something else', `It calls itself ${name}.`, [], [], say`npm put it under ${ref(as, [])}, and its package.json says that it’s ${ref(name, [])}. A project can ask for one by another name, so this can be meant. A package that pretends to be another one looks the same.`));
  const from = infoOf(ix).elsewhere ?? [];
  if (from.length) out.push(finding('elsewhere', from.length === 1 ? 'One of the packages it needs doesn’t come from npm’s registry' : 'Some of the packages it needs don’t come from npm’s registry', `It has ${plainText(list(from.map((x) => x.name), 3))} installed from somewhere else than npm’s registry.`, [], [], say`${list(from.map((x) => say`${ref(x.name, [])} comes from ${ref(x.from, [])}`), 4)}. What’s there can change any day, and nobody at npm looks at it.`));
  // Silence about files that weren't read means nothing.
  const lost = nodesOf(ix, 'file').filter((n) => n.analysisIssue && !/(?:^|\/)node_modules\//u.test(n.path)).map((n) => parts.partOf.get(n.id)!);
  if (lost.length) out.push(finding('unread', 'Part of its code wasn’t read', `${capital(count(lost.length, 'file'))} of it ${lost.length === 1 ? 'wasn’t' : 'weren’t'} read here.`, lost.slice(0, 20), [], say`${capital(count(lost.length, 'file'))} ${lost.length === 1 ? 'was' : 'were'} too much for this site, or couldn’t be made sense of: ${names(lost)}. What ${lost.length === 1 ? 'it does' : 'they do'} is missing from this map.`));
  return out;
}
function seesOf(ix: ProjectIndex, found: readonly Finding[]): Sentence[] {
  const out: Sentence[] = [['A package has all the rights of the program that uses it. It asks for no permissions, so only its code says what it does.']];
  if (!infoOf(ix).installs.length) out.push([quietWords(infoOf(ix))]);
  for (const f of found) out.push(say`${f.title}. ${f.text}`);
  const servers = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e) && e.mechanism !== 'string-literal');
  out.push(servers.length ? say`Its code asks these servers for things, or sends them something: ${list(servers.map((e) => ref(shownAddress(e.value), [e.id])), 4)}.` : ['No code was found that asks a server by an address that’s written in it.']);
  return out;
}

/** Whoever installs one gets what it needs as well, and those can have something run. */
const quietWords = ({ needs, optional }: NpmInfo): string => `It has npm run nothing itself when it’s installed.${needs.length + optional.length ? ' The packages that come with it may.' : ''}`;

function summaryOf(ix: ProjectIndex, parts: PartIndex, installs: readonly Install[], functions: readonly Event[], scripts: number): Sentence[] {
  const info = infoOf(ix);
  const { name } = ix.project.target;
  const out: Sentence[] = [...inTheirWords(ix.project.target)];
  out.push(info.commands.length && !functions.length ? ['It’s a package for npm that adds a command.'] : ['It’s a package for npm: code that other JavaScript programs use.']);
  if (!scripts) out.push(['It has no JavaScript of its own.']);
  out.push(installs.length ? say`When somebody installs it, npm runs ${list(installs.map((i) => ref(i.command, i.events.map((n) => n.id))), 3)}, if it’s allowed to.` : [quietWords(info)]);
  if (functions.length) out.push(functions.length === 1 && functions[0]!.name === CALL ? say`Code that asks for ${ref(name, [])} gets one function.` : say`Code that asks for ${ref(name, [])} gets ${count(functions.length, 'function')}${functions.length > 3 ? ', such as' : ':'} ${list(functions.slice(0, 3).map((n) => ref(calledAs(ix, n), [n.id])), 3)}.`);
  if (info.entries.length > 1) out.push(say`It can also be asked for ${count(info.entries.length - 1, 'part')} by ${info.entries.length === 2 ? 'its name' : 'their names'}, ${info.entries.length > 4 ? 'such as ' : ''}${list(info.entries.filter((e) => e.name !== '.').slice(0, 3).map((e) => ref(asked(ix, e.name), [])), 3)}.`);
  if (info.commands.length) out.push(say`It adds the ${info.commands.length === 1 ? 'command' : 'commands'} ${list(info.commands.map((c) => ref(c.name, [])), 4)}.`);
  const shownNames = (all: readonly string[]) => list(all.map((n) => ref(n, [])), 4);
  out.push(info.needs.length ? say`${capital(count(info.needs.length, 'other package'))} ${info.needs.length === 1 ? 'is' : 'are'} installed with it: ${shownNames(info.needs)}.` : ['It needs no other packages.']);
  if (info.optional.length) out.push(say`${capital(count(info.optional.length, 'more', 'more'))} ${info.optional.length === 1 ? 'is' : 'are'} installed where ${info.optional.length === 1 ? 'it fits' : 'they fit'} the computer: ${shownNames(info.optional)}.`);
  if (info.peers.length) out.push(say`Whoever uses it has to have ${shownNames(info.peers)}.`);
  out.push(...reachSentences(ix, parts));
  return out;
}
