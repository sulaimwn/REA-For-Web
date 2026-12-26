// .NET programs, from REA's managed static analysis.
import { MapBuilder } from './map.js';
import type { PartIndex } from './parts.js';
import { certaintyOf, isUnlikelyEndpoint, memberName, nodesOf, pushTo, shortType, shownAddress, type NodeOf, type ProjectIndex } from './project.js';
import { everydayNote, groupByPurpose, memberPurpose, type MemberPurpose, type PurposeGroup } from './purposes.js';
import { table } from './tables.js';
import type { Lane, Path, PathStep, Sentence } from './types.js';
import type { Built } from './electron.js';
import { capital, count, list, ref, say } from './words.js';

type Method = NodeOf<'managed-method'>;

type Borrowed = NodeOf<'external-member'>;

/** A nested type's own name: `Notes.Sync/<PushAsync>d__0` → `<PushAsync>d__0`. */
const ownName = (type: string) => type.split(/[./+](?![^<]*>)/u).pop() ?? type;
/** `<PushAsync>d__0.MoveNext` is the body the compiler made for `PushAsync`. */
const generatedFrom = (name: string) => table('dotnet').dotnetGenerated(ownName(name))?.of ?? null;
/** Written by the compiler or a design tool rather than a person. */
export const isGeneratedType = (fullName: string) => table('dotnet').dotnetGenerated(ownName(fullName)) !== null || table('dotnet').DOTNET_GENERATED_TYPES.test(fullName);
/** `File.WriteAllText()` when the analysis names the class, else `WriteAllText()`. */
const borrowedName = (n: Borrowed) => (n.name === '.ctor' && !n.declaringType ? 'constructors' : memberName(n.name, n.declaringType ? shortType(n.declaringType) : null));
const methodLabel = (m: Method) => (m.name === '.ctor' ? 'new()' : memberName(m.name));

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
  const made = new Map<string, boolean>();
  const generated = (m: Method): boolean => {
    let is = made.get(m.declaringType);
    if (is === undefined) made.set(m.declaringType, is = (typeByName.get(m.declaringType)?.compilerGenerated ?? false) || isGeneratedType(m.declaringType));
    return is;
  };
  const written = methods.filter((m) => !generated(m));

  // Compiler-made bodies (async methods, lambdas) count as the method they came from.
  const standsFor = new Map<string, Method>();
  /** Everything a method is made of: itself, and the bodies the compiler made for it. */
  const bodies = new Map<Method, string[]>(written.map((m) => [m, [m.id]]));
  const byName = new Map<string, Method[]>();
  for (const m of written) pushTo(byName, m.name, m);
  for (const m of methods) {
    if (!generated(m)) continue;
    const name = generatedFrom(m.declaringType) ?? generatedFrom(m.name);
    const candidates = name === null ? [] : byName.get(name) ?? [];
    const owner = candidates.find((o) => !m.declaringType.includes('.') || m.declaringType.startsWith(o.declaringType)) ?? candidates[0];
    if (!owner) continue;
    standsFor.set(m.id, owner);
    pushTo(bodies, owner, m.id);
  }
  const shown = (id: string) => standsFor.get(id)?.id ?? id;

  if (entry) b.card(start, { id: entry.id, title: `${shortType(entry.declaringType)}.${entry.name}`, note: assembly ? `in ${assembly.moduleName ?? assembly.name}` : null, ids: [entry.id], code: true, family: 'runtime' });
  else if (assembly) b.card(start, { id: assembly.id, title: assembly.name, note: 'a library: other programs call into it', ids: [assembly.id], code: true, family: 'runtime' });

  const byType = new Map<string, Method[]>();
  for (const m of written) if (m !== entry) pushTo(byType, m.declaringType, m);
  const callsOut = (id: string) => (ix.outgoing.get(id) ?? []).filter((e) => e.relation === 'calls').length;
  const weight = (list: Method[]) => list.reduce((n, m) => n + callsOut(m.id) + (ix.incoming.get(m.id)?.length ?? 0), 0);
  const ranked = [...byType].sort((x, y) => weight(y[1]) - weight(x[1]));
  const MAX_CARDS = 7;
  for (const [name, list] of ranked.slice(0, ranked.length > MAX_CARDS + 1 ? MAX_CARDS : ranked.length)) {
    const type = typeByName.get(name);
    const handsOver = list.every((m) => m.pinvoke);
    const card = b.card(types, { id: type?.id ?? `type:${name}`, title: shortType(name), note: handsOver ? 'hands work to native code' : null, ids: type ? [type.id] : [], code: true, family: 'code' });
    for (const m of [...list].sort((x, y) => callsOut(y.id) - callsOut(x.id))) b.row(card, { id: m.id, label: methodLabel(m), ids: bodies.get(m)! });
  }
  if (ranked.length > MAX_CARDS + 1) {
    const rest = ranked.slice(MAX_CARDS);
    const card = b.card(types, { id: 'other-types', title: `${rest.length} more classes`, family: 'code', quiet: true });
    for (const [name, list] of rest) {
      const type = typeByName.get(name);
      const row = b.row(card, { id: type?.id ?? `type:${name}`, label: shortType(name), detail: count(list.length, 'method'), ids: type ? [type.id] : [] });
      for (const m of list) if (!b.places.has(m.id)) b.places.set(m.id, row.id);
    }
  }
  const empty = nodesOf(ix, 'managed-type').filter((t) => !t.compilerGenerated && !isGeneratedType(t.fullName) && !byType.has(t.fullName) && t.fullName !== entry?.declaringType);
  if (empty.length) {
    const card = b.card(types, { id: 'data-types', title: `${count(empty.length, 'type')} without methods`, note: 'enums, interfaces and plain data', family: 'code', quiet: true });
    for (const t of empty) b.row(card, { id: t.id, label: shortType(t.fullName), ids: [t.id] });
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
  const everyday = groups.filter((g) => !g.telling);
  const support = members.filter((m) => purposes.get(m.id)!.runtime);
  if (everyday.length || support.length) {
    const card = b.card(library, { id: 'purpose:everyday', title: 'Everyday methods', note: everydayNote(groups), family: 'system', quiet: true });
    for (const [items, detail] of [...everyday.map((g) => [g.items, g.words.noun.replace(/^the /u, '')] as const), [support, 'support code'] as const])
      for (const [label, ids] of namesOf(items)) if (b.at(ids[0]) === null) b.row(card, { id: ids[0]!, label, detail, ids });
  }
  if (names) namedThings(ix, b, names);
  const imports = nodesOf(ix, 'native-import');
  const byLibrary = new Map<string, typeof imports>();
  for (const i of imports) pushTo(byLibrary, i.library || 'library not named', i);
  for (const [name, list] of byLibrary) {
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
    const uses = byPurpose([...new Set(targets.map(({ n }) => n).filter((n): n is Borrowed => n.kind === 'external-member'))]).filter((g) => g.telling);
    return { uses, natives: targets.filter((t): t is { e: typeof t.e; n: NodeOf<'native-import'> } => t.n.kind === 'native-import') };
  };
  const called = entry ? [...new Set((ix.outgoing.get(entry.id) ?? []).filter((e) => e.relation === 'calls').map((e) => shown(e.target)))].map((id) => ix.byId.get(id)).filter((n): n is Method => n?.kind === 'managed-method') : [];
  const paths: Path[] = [];
  for (const m of called) {
    const { uses, natives } = usesOf(m);
    if (!uses.length && !natives.length) continue;
    const label = memberName(m.name, shortType(m.declaringType));
    const steps: PathStep[] = [
      { from: b.at(entry!.id), at: b.at(m.id), ids: [entry!.id, m.id], where: null, certainty: 'observed', text: say`${ref(`${shortType(entry!.declaringType)}.${entry!.name}`, [entry!.id])} ${m.name === '.ctor' ? 'creates' : 'calls'} ${ref(label, [m.id])}` },
      ...uses.map(({ words, items }): PathStep => ({
        from: b.at(m.id), at: `purpose:${words.id}`, ids: items.map((x) => x.id), where: null, certainty: items.every((x) => purposes.get(x.id)!.sure) ? 'observed' : 'heuristic',
        text: say`${words.title}: it calls ${list(items.map((x) => (x.name === '.ctor' && borrowedName(x) === 'constructors' ? ref('a constructor', [x.id], false) : ref(borrowedName(x), [x.id]))), 3)}`,
      })),
      ...natives.map(({ n }): PathStep => ({ from: b.at(m.id), at: b.at(n.id), ids: [n.id], where: null, certainty: 'observed', text: say`It hands over to ${ref(n.entryPoint, [n.id])} in ${ref(n.library, [n.id])}` })),
    ];
    paths.push({ id: m.id, title: label, code: true, steps });
  }
  // Methods that only prepare an object come after the ones that do something with it.
  paths.sort((x, y) => Number(x.title.startsWith('new ')) - Number(y.title.startsWith('new ')));
  return { b, paths, summary: dotnetSummary(ix, parts, entry, byType, usesOf, groups, members.every((m) => purposes.get(m.id)!.sure || purposes.get(m.id)!.runtime)) };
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

function dotnetSummary(
  ix: ProjectIndex, _parts: PartIndex, entry: Method | undefined, methodsOf: Map<string, Method[]>,
  usesOf: (m: Method) => { uses: PurposeGroup<Borrowed>[]; natives: { n: NodeOf<'native-import'> }[] }, groups: PurposeGroup<Borrowed>[], sure: boolean,
): Sentence[] {
  const out: Sentence[] = [];
  const types = nodesOf(ix, 'managed-type').filter((t) => !t.compilerGenerated && !isGeneratedType(t.fullName));
  const own = types.filter((t) => t.fullName !== entry?.declaringType);
  if (entry) out.push(say`It starts in ${ref(`${shortType(entry.declaringType)}.${entry.name}()`, [entry.id])}${own.length ? say` and has ${count(own.length, 'other class', 'other classes')} of its own: ${list(own.map((t) => ref(shortType(t.fullName), [t.id])), 4)}` : ''}.`);
  else if (types.length) out.push(say`It has no starting method, so it’s probably a library. It defines ${count(types.length, 'class', 'classes')}, including ${list(types.map((t) => ref(shortType(t.fullName), [t.id])), 4)}.`);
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
    out.push(say`${ref(shortType(t.fullName), [t.id])} ${list(does, 2)} (${list(who, 3)}).`);
  }
  if (told && !sure) out.push(['That’s judging by the names of the library methods they call.']);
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
