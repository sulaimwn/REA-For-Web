// .NET programs, from REA's managed static analysis.
import { MapBuilder } from './map.js';
import { ownTypeName, type PartIndex } from './parts.js';
import { certaintyOf, isUnlikelyEndpoint, memberName, nodesOf, pushTo, shortType, shownAddress, typeLabels, type NodeOf, type ProjectIndex } from './project.js';
import { everydayNote, groupByPurpose, memberPurpose, PURPOSES, type MemberPurpose, type PurposeGroup } from './purposes.js';
import { table } from './tables.js';
import type { Lane, Path, PathStep, Sentence } from './types.js';
import { borrowingOf, type Built } from './built.js';
import { capital, count, list, ref, say } from './words.js';

type Method = NodeOf<'managed-method'>;

type Borrowed = NodeOf<'external-member'>;

/** `<PushAsync>d__0.MoveNext` is the body the compiler made for `PushAsync`. */
const generatedFrom = (name: string) => table('dotnet').dotnetGenerated(ownTypeName(name))?.of ?? null;
/** `File.WriteAllText()` when the analysis names the class, else `WriteAllText()`. */
const borrowedName = (n: Borrowed) => (n.name === '.ctor' && !n.declaringType ? 'constructors' : memberName(n.name, n.declaringType ? shortType(n.declaringType) : null));
/** `System.Collections.IList.Insert` in a class is its way of being an `IList`: `IList.Insert()`. */
const methodLabel = (m: Method) => {
  const own = /^(.*\.)?([^.]+)\.([^.]+)$/u.exec(m.name);
  return m.name === '.ctor' ? 'new()' : own ? memberName(own[3]!, shortType(own[2]!)) : memberName(m.name);
};

/** Where a call into native code stands among the purposes: after files, the network, the registry and other programs. */
const MOST_TELLING = 5;
const UI = PURPOSES.findIndex((x) => x.id === 'ui');
/** So many of the other files it uses get a card of their own. */
const OTHER_FILES = 6;

export function buildDotnet(ix: ProjectIndex, parts: PartIndex): Built {
  const b = new MapBuilder();
  const start = b.lane('start', 'Starts at', 'Where the program begins', 'No starting method found (it may be a library)');
  const types = b.lane('types', 'Its own classes', 'Written by the authors', 'No classes found');
  const library = b.lane('library', '.NET library', 'Borrowed, grouped by use', 'None found');
  // Analyses from before REA read a program's texts can't say whether it names anything, so they get no lane for it.
  const names = ix.project.findings.some((f) => f.category === 'endpoints') ? b.lane('names', 'Names', 'Written in its code', 'No addresses or files named') : null;
  const native = b.lane('native', 'Native code', 'Outside .NET', 'No calls into native libraries found');

  const assembly = nodesOf(ix, 'assembly')[0];
  const methods = nodesOf(ix, 'managed-method');
  const entry = methods.find((m) => m.entryPoint);
  const typeByName = new Map(nodesOf(ix, 'managed-type').map((t) => [t.fullName, t]));
  const labels = typeLabels([...typeByName.keys()]);
  const typeLabel = (fullName: string) => labels.get(fullName) ?? shortType(fullName);
  const roleOf = roles(typeByName);
  const ownerOf = (m: Method) => parts.partOf.get(m.id)!.owner;
  const generated = (m: Method) => ownerOf(m) === 'the compiler';
  /** The compiler also puts bodies of its own into the program's classes: `<Save>b__3_0` is a small function written inside `Save`. */
  const isBody = (m: Method) => generated(m) || m.name.startsWith('<');
  const written = methods.filter((m) => !isBody(m));

  // Compiler-made bodies (async methods, lambdas) count as the method they came from.
  const standsFor = new Map<string, Method>();
  /** Everything a method is made of: itself, and the bodies the compiler made for it. */
  const bodies = new Map<Method, string[]>(written.map((m) => [m, [m.id]]));
  const byName = new Map<string, Method[]>();
  for (const m of written) pushTo(byName, m.name, m);
  for (const m of methods) {
    if (!isBody(m)) continue;
    const name = generatedFrom(m.declaringType) ?? generatedFrom(m.name);
    const candidates = name === null ? [] : byName.get(name) ?? [];
    const owner = candidates.find((o) => m.declaringType === o.declaringType) ?? candidates.find((o) => !m.declaringType.includes('.') || m.declaringType.startsWith(o.declaringType)) ?? candidates[0];
    if (!owner) continue;
    standsFor.set(m.id, owner);
    pushTo(bodies, owner, m.id);
  }
  const shown = (id: string) => standsFor.get(id)?.id ?? id;

  if (entry) b.card(start, { id: entry.id, title: `${typeLabel(entry.declaringType)}.${entry.name}`, note: assembly ? `in ${assembly.moduleName ?? assembly.name}` : null, ids: [entry.id], code: true, family: 'runtime' });
  else if (assembly) b.card(start, { id: assembly.id, title: assembly.name, note: 'a library: other programs call into it', ids: [assembly.id], code: true, family: 'runtime' });

  const byType = new Map<string, Method[]>();
  for (const m of written) if (m !== entry && ownerOf(m) === null) pushTo(byType, m.declaringType, m);
  /** Libraries whose classes were packed into the program's own file. */
  const packed = new Map<string, Method[]>();
  for (const m of written) { const owner = ownerOf(m); if (owner !== null) pushTo(packed, owner, m); }
  const callsOut = (id: string) => (ix.outgoing.get(id) ?? []).filter((e) => e.relation === 'calls').length;
  const weight = (list: Method[]) => list.reduce((n, m) => n + callsOut(m.id) + (ix.incoming.get(m.id)?.length ?? 0), 0);
  // A window or a web page is what people meet, so it counts for more than a class that does as much out of sight.
  const ranked = [...byType].map((x) => ({ x, weight: weight(x[1]) * (roleOf(x[0]) ? 2 : 1) })).sort((a, b) => b.weight - a.weight).map(({ x }) => x);
  const MAX_CARDS = 7;
  for (const [name, list] of ranked.slice(0, ranked.length > MAX_CARDS + 1 ? MAX_CARDS : ranked.length)) {
    const type = typeByName.get(name);
    const handsOver = list.every((m) => m.pinvoke);
    const card = b.card(types, { id: type?.id ?? `type:${name}`, title: typeLabel(name), note: roleOf(name)?.is ?? (handsOver ? 'hands work to native code' : null), ids: type ? [type.id] : [], code: true, family: 'code' });
    for (const m of [...list].sort((x, y) => callsOut(y.id) - callsOut(x.id))) b.row(card, { id: m.id, label: methodLabel(m), ids: bodies.get(m)! });
  }
  if (ranked.length > MAX_CARDS + 1) {
    const listed = (card: ReturnType<MapBuilder['card']>, found: typeof ranked) => {
      for (const [name, list] of found) {
        const type = typeByName.get(name);
        const row = b.row(card, { id: type?.id ?? `type:${name}`, label: typeLabel(name), detail: count(list.length, 'method'), ids: type ? [type.id] : [] });
        for (const m of list) if (!b.places.has(m.id)) b.places.set(m.id, row.id);
      }
    };
    let rest = ranked.slice(MAX_CARDS);
    // The ones whose kind is known get a card per kind, as long as there are a few.
    const kinds = new Map<string, typeof ranked>();
    for (const x of rest) { const role = roleOf(x[0]); if (role) pushTo(kinds, role.many, x); }
    for (const [many, found] of kinds) {
      if (found.length < 2) continue;
      listed(b.card(types, { id: `role:${many}`, title: `${count(found.length, '', '').trim()} more ${many}`.replace(/^\w/u, (c) => c.toUpperCase()), family: 'code' }), found);
      rest = rest.filter((x) => !found.includes(x));
    }
    if (rest.length) listed(b.card(types, { id: 'other-types', title: `${rest.length.toLocaleString('en-US')} more ${rest.length === 1 ? 'class' : 'classes'}`, family: 'code', quiet: true }), rest);
  }
  if (packed.size) {
    const card = b.card(types, { id: 'packed', title: packed.size === 1 ? 'A library packed into it' : `${capital(count(packed.size, 'library', 'libraries'))} packed into it`, note: 'other people’s code, in the same file', family: 'code', quiet: true });
    for (const [name, list] of [...packed].sort((x, y) => y[1].length - x[1].length)) {
      const classes = [...new Set(list.map((m) => m.declaringType))];
      const row = b.row(card, { id: `library:${name}`, label: name, detail: count(classes.length, 'class', 'classes'), ids: classes.flatMap((c) => typeByName.get(c)?.id ?? []).slice(0, 400) });
      for (const m of list) if (!b.places.has(m.id)) b.places.set(m.id, row.id);
    }
  }
  const empty = nodesOf(ix, 'managed-type').filter((t) => parts.partOf.get(t.id)!.owner === null && !byType.has(t.fullName) && t.fullName !== entry?.declaringType);
  if (empty.length) {
    const card = b.card(types, { id: 'data-types', title: `${count(empty.length, 'type')} without methods`, note: 'enums, interfaces and plain data', family: 'code', quiet: true });
    for (const t of empty) b.row(card, { id: t.id, label: typeLabel(t.fullName), ids: [t.id] });
  }

  const members = nodesOf(ix, 'external-member');
  const purposes = new Map<string, MemberPurpose>(members.map((m) => [m.id, memberPurpose(m)]));
  const byPurpose = (list: readonly Borrowed[]) => groupByPurpose(list, (m) => purposes.get(m.id));
  const groups = byPurpose(members);
  // Overloads share a name, so they share a row.
  const namesOf = (found: readonly Borrowed[]) => {
    const names = new Map<string, string[]>();
    for (const m of found) pushTo(names, borrowedName(m), m.id);
    return names;
  };
  for (const { words, items } of groups.filter((g) => g.telling)) {
    const names = namesOf(items);
    const card = b.card(library, { id: `purpose:${words.id}`, title: words.title, note: items.every((m) => purposes.get(m.id)!.sure) ? count(names.size, 'method') : 'judging by the method names', family: 'system' });
    for (const [label, ids] of names) b.row(card, { id: ids[0]!, label, ids });
  }
  // What it takes from files of its own, or of libraries nobody here knows, says more about it than lists and texts do.
  const isElsewhere = (m: Borrowed) => m.library !== undefined && purposes.get(m.id)!.purpose === 'other';
  const elsewhere = new Map<string, Borrowed[]>();
  for (const m of members) if (isElsewhere(m)) pushTo(elsewhere, m.library!, m);
  const files = [...elsewhere].sort((x, y) => y[1].length - x[1].length);
  const cardOf = new Map<string, string>();
  const shownFiles = files.length > OTHER_FILES + 1 ? files.slice(0, OTHER_FILES) : files;
  for (const [file, found] of shownFiles) {
    const names = namesOf(found);
    const card = b.card(library, { id: `library:${file}`, title: `From ${file}.dll`, note: count(names.size, 'method'), family: 'system', code: true });
    cardOf.set(file, card.id);
    for (const [label, ids] of names) b.row(card, { id: ids[0]!, label, ids });
  }
  if (shownFiles.length < files.length) {
    const card = b.card(library, { id: 'library:others', title: `From ${count(files.length - shownFiles.length, 'other file')}`, family: 'system', quiet: true });
    for (const [file, found] of files.slice(shownFiles.length)) { cardOf.set(file, card.id); for (const [label, ids] of namesOf(found)) b.row(card, { id: ids[0]!, label, detail: file, ids }); }
  }
  const everyday = groups.filter((g) => !g.telling).map((g) => ({ ...g, items: g.items.filter((m) => !isElsewhere(m)) })).filter((g) => g.items.length);
  const support = members.filter((m) => purposes.get(m.id)!.runtime);
  if (everyday.length || support.length) {
    const card = b.card(library, { id: 'purpose:everyday', title: 'Everyday methods', note: everydayNote(groups), family: 'system', quiet: true });
    for (const [items, detail] of [...everyday.map((g) => [g.items, g.words.noun.replace(/^the /u, '')] as const), [support, 'support code'] as const])
      for (const [label, ids] of namesOf(items)) if (b.at(ids[0]) === null) b.row(card, { id: ids[0]!, label, detail, ids });
  }
  if (names) namedThings(ix, b, names);
  const imports = nodesOf(ix, 'native-import');
  // Windows doesn't care how a file's name is written, and one program may write it several ways.
  const byLibrary = new Map<string, typeof imports>();
  for (const i of imports) pushTo(byLibrary, i.library.toLowerCase() || 'library not named', i);
  for (const [key, list] of byLibrary) {
    const name = list[0]!.library || key;
    const card = b.card(native, { id: `library:${name}`, title: name, note: null, code: true, family: 'boundary' });
    for (const i of list) b.row(card, { id: i.id, label: i.entryPoint, ids: [i.id] });
  }
  for (const e of ix.project.edges) {
    if (e.relation === 'contains') continue;
    b.wire(b.at(shown(e.source)), b.at(shown(e.target)), ix.byId.get(e.target)?.kind === 'managed-method' ? 'call' : 'use', certaintyOf(e));
  }

  const usesOf = (m: Method) => {
    const ids = bodies.get(m) ?? [m.id];
    const targets = ids.flatMap((id) => ix.outgoing.get(id) ?? []).map((e) => ({ e, n: ix.byId.get(e.target)! }));
    const outside = [...new Set(targets.map(({ n }) => n).filter((n): n is Borrowed => n.kind === 'external-member'))];
    const uses = byPurpose(outside).filter((g) => g.telling);
    const others = new Map<string, Borrowed[]>();
    for (const n of outside) if (isElsewhere(n)) pushTo(others, n.library!, n);
    return { uses, others: [...others], natives: targets.filter((t): t is { e: typeof t.e; n: NodeOf<'native-import'> } => t.n.kind === 'native-import') };
  };
  const linksOf = (m: Method) => (bodies.get(m) ?? [m.id]).flatMap((id) => ix.outgoing.get(id) ?? []).filter((e) => e.relation === 'calls');
  const ownAt = (id: string): Method | null => { const n = ix.byId.get(shown(id)); return n?.kind === 'managed-method' && ownerOf(n) === null ? n : null; };
  const label = (m: Method) => memberName(m.name, typeLabel(m.declaringType));
  const doesSomething = (m: Method) => { const { uses, natives, others } = usesOf(m); return uses.length > 0 || natives.length > 0 || others.length > 0; };
  /** How much what a method does itself says, as a place in the list of purposes. Another file of the program comes right before what's drawn. */
  const worth = (m: Method) => { const { uses, natives, others } = usesOf(m); return Math.min(natives.length ? MOST_TELLING : Infinity, others.length ? UI - 0.5 : Infinity, ...uses.map((u) => PURPOSES.indexOf(u.words))); };
  /** Of several ways, the one whose end says the most. The first of them when they're equal. */
  const telling = (ways: Method[][]): Method[] | undefined => {
    return ways.map((way) => ({ way, value: worth(way.at(-1)!) + (way.length - 1) / 10 })).sort((x, y) => x.value - y.value)[0]?.way;
  };
  /** From a method through the program's own ones, to those that reach something outside: each with the shortest way there. */
  const waysFrom = (from: Method, depth: number, most: number): Method[][] => {
    const found: Method[][] = [];
    const seen = new Set([from]);
    let now: Method[][] = [[from]];
    for (let step = 0; now.length && step <= depth && found.length < most && seen.size < 600; step++) {
      const next: Method[][] = [];
      for (const way of now) {
        const at = way.at(-1)!;
        if (doesSomething(at)) found.push(way);
        // What's handed to an event waits for that, and has a path of its own.
        for (const e of linksOf(at)) { const to = e.details.event ? null : ownAt(e.target); if (to && !seen.has(to)) { seen.add(to); next.push([...way, to]); } }
      }
      now = next;
    }
    return found.slice(0, most);
  };
  /** A path: how it starts, the way through the program's own methods, and what the last of them does. */
  const pathOf = (id: Method, way: readonly Method[], first: PathStep[]): Path => {
    const m = way.at(-1)!;
    const { uses, natives, others } = usesOf(m);
    const steps: PathStep[] = [
      ...first,
      ...way.slice(1).map((to, i): PathStep => {
        // `new Thread(Work)` and `Task.Run(Work)` don't call Work themselves.
        const isLater = linksOf(way[i]!).filter((e) => ownAt(e.target) === to).every((e) => e.details.mechanism === 'ldftn');
        return { from: b.at(way[i]!.id), at: b.at(to.id), ids: [way[i]!.id, to.id], where: null, certainty: 'observed', text: say`${ref(label(way[i]!), [way[i]!.id])} ${isLater ? 'hands over' : to.name === '.ctor' ? 'creates' : 'calls'} ${ref(label(to), [to.id])}${isLater ? ', for something to call later' : ''}` };
      }),
      ...uses.map(({ words, items }): PathStep => ({
        from: b.at(m.id), at: `purpose:${words.id}`, ids: items.map((x) => x.id), where: null, certainty: items.every((x) => purposes.get(x.id)!.sure) ? 'observed' : 'heuristic',
        text: say`${words.title}: it calls ${list(items.map((x) => (x.name === '.ctor' && borrowedName(x) === 'constructors' ? ref('a constructor', [x.id], false) : ref(borrowedName(x), [x.id]))), 3)}`,
      })),
      ...others.map(([file, items]): PathStep => ({
        from: b.at(m.id), at: cardOf.get(file) ?? null, ids: items.map((x) => x.id), where: null, certainty: 'observed',
        text: say`From ${ref(`${file}.dll`, items.map((x) => x.id))}: it calls ${list(items.map((x) => ref(borrowedName(x), [x.id])), 3)}`,
      })),
      ...natives.map(({ n }): PathStep => ({ from: b.at(m.id), at: b.at(n.id), ids: [n.id], where: null, certainty: 'observed', text: say`It hands over to ${ref(n.entryPoint, [n.id])} in ${ref(n.library, [n.id])}` })),
    ];
    return { id: id.id, title: label(id), code: true, steps };
  };
  const paths = new Map<string, Path>();
  /** What the end of a path does, as a place in the list of purposes: files before windows. */
  const rank = new Map<string, number>();
  const add = (id: Method, way: readonly Method[] | undefined, first: PathStep[]) => {
    if (!way || paths.has(id.id)) return;
    paths.set(id.id, pathOf(id, way, first));
    rank.set(id.id, worth(way.at(-1)!));
  };
  // What happens when someone clicks: the program's code hands a method to an event.
  for (const from of written) for (const e of ownerOf(from) === null ? linksOf(from) : []) {
    const to = e.details.event ? ownAt(e.target) : null;
    if (to && ix.byId.get(e.target) === to) add(to, telling(waysFrom(to, 4, 12)), [{ from: b.at(from.id), at: b.at(to.id), ids: [from.id, to.id], where: null, certainty: certaintyOf(e), text: say`On the event ${ref(e.details.event!, [to.id])}, ${ref(typeLabel(from.declaringType), typeByName.has(from.declaringType) ? [typeByName.get(from.declaringType)!.id] : [from.id])} runs ${ref(to.declaringType === from.declaringType ? methodLabel(to) : label(to), [to.id])}` }]);
  }
  // What answers a web request, or keeps running in the background.
  for (const m of written) {
    const role = ownerOf(m) === null ? roleOf(m.declaringType)?.is : undefined;
    const starts = role === 'answers web requests' || role === 'a web page' || role === 'keeps a live line to web pages' ? !/^(?:[gs]et_|\.c?ctor$|Dispose|BuildRenderTree$)/u.test(m.name) : role === 'runs in the background' && /^(?:ExecuteAsync|StartAsync|OnStart|OnStop)$/u.test(m.name);
    if (starts) add(m, telling(waysFrom(m, 4, 12)), [{ from: null, at: b.at(m.id), ids: [m.id], where: null, certainty: 'inferred', text: say`${ref(label(m), [m.id])} ${role === 'runs in the background' ? 'runs in the background' : 'answers when a page or another program asks'}` }]);
  }
  // A library waits for other programs to call it.
  const order = new Map(ranked.map(([name], i) => [name, i]));
  const offered = written.filter((m) => m.exported && ownerOf(m) === null && !/^(?:\.c?ctor$|[gs]et_|add_|remove_|Dispose$|ToString$|Equals$|GetHashCode$|InitializeComponent$)/u.test(m.name)).sort((x, y) => (order.get(x.declaringType) ?? Infinity) - (order.get(y.declaringType) ?? Infinity));
  for (const m of offered.slice(0, 1_500)) { if (paths.size >= 120) break; add(m, telling(waysFrom(m, 4, 12)), [{ from: null, at: b.at(m.id), ids: [m.id], where: null, certainty: 'observed', text: say`Another program calls ${ref(label(m), [m.id])}` }]); }
  const events = new Set(paths.values());
  for (const way of entry ? waysFrom(entry, 4, 40) : []) add(way.at(-1)!, way, way.length > 1 ? [] : [{ from: null, at: b.at(entry!.id), ids: [entry!.id], where: null, certainty: 'observed', text: say`The program starts in ${ref(label(entry!), [entry!.id])}` }]);
  // Clicks and requests first, then what the program does by itself. Ways that only draw something come last, and so do
  // methods that only prepare an object.
  const onlyDraws = (p: Path) => rank.get(p.id)! >= UI;
  const place = (p: Path) => (p.title.startsWith('new ') ? 4 : 0) + (onlyDraws(p) ? 2 : 0) + (events.has(p) ? 0 : 1);
  const told = [...paths.values()].sort((x, y) => place(x) - place(y) || (events.has(x) ? rank.get(x.id)! - rank.get(y.id)! : 0));
  const borrowing = written.filter((m) => ownerOf(m) === null).flatMap((m) => borrowingOf(m.id, linksOf(m).map((e) => e.target), (id) => purposes.get(id)));
  return { b, paths: told.slice(0, 120), borrowing, summary: dotnetSummary(ix, parts, ranked.map(([name]) => name), [...packed].sort((x, y) => y[1].length - x[1].length), entry, byType, usesOf, groups, members.every((m) => purposes.get(m.id)!.sure || purposes.get(m.id)!.runtime), typeLabel) };
}

/** Addresses, files and registry keys written in the program. Being named doesn't show they're used. */
function namedThings(ix: ProjectIndex, b: MapBuilder, lane: Lane) {
  const addresses = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e));
  if (addresses.length) {
    const card = b.card(lane, { id: 'addresses', title: 'Web addresses', family: 'system' });
    for (const e of addresses) b.row(card, { id: e.id, label: shownAddress(e.value), ids: [e.id] });
  }
  for (const [kind, title] of [['file', 'Files'], ['registry', 'Windows registry']] as const) {
    const found = nodesOf(ix, 'storage').filter((x) => x.name !== null && x.storageKind === kind);
    if (!found.length) continue;
    const card = b.card(lane, { id: `names:${kind}`, title, family: 'system' });
    for (const x of found) b.row(card, { id: x.id, label: x.name!, ids: [x.id] });
  }
}

/** What each class is, by the class it builds on, however many of the program's own stand in between. */
function roles(typeByName: ReadonlyMap<string, NodeOf<'managed-type'>>): (name: string) => { is: string; many: string } | null {
  const known = new Map<string, { is: string; many: string } | null>();
  const of = (name: string, depth = 0): { is: string; many: string } | null => {
    const before = known.get(name);
    if (before !== undefined) return before;
    const base = depth < 12 ? typeByName.get(name)?.extends : null;
    const role = !base ? null : table('dotnet').DOTNET_ROLES.find((r) => r.test.test(base)) ?? of(base, depth + 1);
    known.set(name, role);
    return role;
  };
  return of;
}

/** Tools that make a program hard to read give everything in it a few random letters for a name, or signs that nobody can type. */
const areScrambled = (names: readonly string[]): boolean => names.length >= 12 && names.filter((n) => n.length <= 3 || /[^\x20-\x7e]/u.test(n) || /^[A-Za-z]*\d[A-Za-z\d]*$/u.test(n) && n.length <= 5).length > names.length * 0.6;

function dotnetSummary(
  ix: ProjectIndex, parts: PartIndex, ranked: readonly string[], packed: readonly [string, Method[]][], entry: Method | undefined, methodsOf: Map<string, Method[]>,
  usesOf: (m: Method) => { uses: PurposeGroup<Borrowed>[]; natives: { n: NodeOf<'native-import'> }[] }, groups: PurposeGroup<Borrowed>[], sure: boolean, typeLabel: (fullName: string) => string,
): Sentence[] {
  const out: Sentence[] = [];
  const place = new Map(ranked.map((name, i) => [name, i]));
  const types = nodesOf(ix, 'managed-type').filter((t) => parts.partOf.get(t.id)!.owner === null).sort((x, y) => (place.get(x.fullName) ?? ranked.length) - (place.get(y.fullName) ?? ranked.length));
  const own = types.filter((t) => t.fullName !== entry?.declaringType);
  const assembly = nodesOf(ix, 'assembly')[0];
  const { description } = ix.project.target.about ?? {};
  if (description) out.push(say`In its authors’ words: “${description.replace(/\.$/u, '')}”.`);
  const isUsed = (uses: RegExp) => nodesOf(ix, 'external-member').some((m) => !m.declaringType || uses.test(m.declaringType)) || nodesOf(ix, 'managed-type').some((t) => t.extends && uses.test(t.extends));
  const kit = table('dotnet').DOTNET_KITS.find((k) => assembly?.references.some((r) => k.test.test(r.name)) && (!k.uses || isUsed(k.uses)));
  if (kit || assembly?.framework) out.push(say`It’s made ${assembly?.framework ? `for ${assembly.framework}` : ''}${kit && assembly?.framework ? ', ' : ''}${kit ? `with ${kit.name}, ${kit.what}` : ''}.`);
  if (areScrambled(types.map((t) => t.name))) out.push(['The names in it were scrambled when it was built, so its parts are only known by what they do.']);
  if (entry) out.push(say`It starts in ${ref(`${typeLabel(entry.declaringType)}.${entry.name}()`, [entry.id])}${own.length ? say` and has ${count(own.length, 'other class', 'other classes')} of its own: ${list(own.map((t) => ref(typeLabel(t.fullName), [t.id])), 4)}` : ''}.`);
  else if (types.length) out.push(say`It has no starting method, so it’s probably a library. It defines ${count(types.length, 'class', 'classes')}, including ${list(types.map((t) => ref(typeLabel(t.fullName), [t.id])), 4)}.`);
  // One sentence per class that reaches outside, naming the methods that do it.
  let told = 0;
  for (const t of own) {
    if (told === 4) break;
    const doing = (methodsOf.get(t.fullName) ?? []).map((m) => ({ m, purposes: usesOf(m).uses.map((u) => u.words) })).filter((x) => x.purposes.length);
    if (!doing.length) continue;
    told++;
    const does = [...new Set(doing.flatMap((x) => x.purposes))].map((p) => p.does);
    const named = doing.filter((x) => x.m.name !== '.ctor');
    const who = (named.length ? named : doing).map(({ m }) => ref(m.name === '.ctor' ? 'when it’s created' : memberName(m.name), [m.id], m.name !== '.ctor'));
    out.push(say`${ref(typeLabel(t.fullName), [t.id])} ${list(does, 2)} (${list(who, 3)}).`);
  }
  if (told && !sure) out.push(['That’s judging by the names of the library methods they call.']);
  if (packed.length) out.push(say`${packed.length === 1 ? 'A library is' : `${capital(count(packed.length, 'library', 'libraries'))} are`} packed into the same file: ${list(packed.map(([name, found]) => ref(name, found.slice(0, 200).map((m) => m.id))), 5)}.`);
  const files = new Map<string, string[]>();
  for (const m of nodesOf(ix, 'external-member')) if (m.library) pushTo(files, m.library, m.id);
  if (files.size) out.push(say`It also uses ${count(files.size, 'file')} that ${files.size === 1 ? 'isn’t' : 'aren’t'} part of .NET: ${list([...files].sort((x, y) => y[1].length - x[1].length).map(([name, ids]) => ref(`${name}.dll`, ids.slice(0, 200))), 4)}.`);
  const imports = nodesOf(ix, 'native-import');
  if (imports.length) out.push(say`It calls ${count(imports.length, 'native function')} outside .NET: ${list(imports.map((i) => ref(`${i.entryPoint} (${i.library})`, [i.id])), 3)}.`);
  const addresses = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e));
  if (addresses.length) out.push(say`Its code names ${count(addresses.length, 'web address', 'web addresses')}: ${list(addresses.map((e) => ref(shownAddress(e.value), [e.id])), 3)}.`);
  const stored = nodesOf(ix, 'storage').filter((x) => x.name !== null);
  if (stored.length) out.push(say`It also names ${list(stored.map((x) => ref(x.name!, [x.id])), 3)}.`);
  const telling = groups.filter((g) => g.telling);
  if (!told && telling.length) out.push(say`The library methods it calls suggest it ${list(telling.map((g) => ref(g.words.does, g.items.map((x) => x.id), false)), 4)}.`);
  return out;
}
