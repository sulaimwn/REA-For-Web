// .NET programs, from REA's managed static analysis.
import { MapBuilder } from './map.js';
import type { PartIndex } from './parts.js';
import { certaintyOf, nodesOf, pushTo, shortType, type NodeOf, type ProjectIndex } from './project.js';
import { memberPurpose, PURPOSE, PURPOSES, type Purpose } from './purposes.js';
import type { Path, PathStep, Sentence } from './types.js';
import type { Built } from './electron.js';
import { capital, count, list, methodName, ref, say } from './words.js';

type Method = NodeOf<'managed-method'>;

/** `<PushAsync>d__0.MoveNext` is the body the compiler made for `PushAsync`. */
const generatedFrom = (type: string) => /(?:^|[./+])<([^<>]+)>[a-z]?__/u.exec(type)?.[1] ?? null;
const methodLabel = (m: Method) => (m.name === '.ctor' ? 'new()' : m.name === '.cctor' ? 'static set-up' : `${m.name}()`);

export function buildDotnet(ix: ProjectIndex, parts: PartIndex): Built {
  const b = new MapBuilder();
  const start = b.lane('start', 'Starts at', 'Where the program begins', 'No starting method found (it may be a library)');
  const types = b.lane('types', 'Its own classes', 'Written by the authors', 'No classes found');
  const library = b.lane('library', '.NET library', 'Borrowed, grouped by use', 'None found');
  const native = b.lane('native', 'Native code', 'Outside .NET', 'No calls into native libraries found');

  const assembly = nodesOf(ix, 'assembly')[0];
  const methods = nodesOf(ix, 'managed-method');
  const entry = methods.find((m) => m.entryPoint);
  const typeByName = new Map(nodesOf(ix, 'managed-type').map((t) => [t.fullName, t]));
  const generated = (m: Method) => typeByName.get(m.declaringType)?.compilerGenerated ?? m.declaringType.includes('<');

  // Compiler-made bodies (async methods, lambdas) count as the method they came from.
  const standsFor = new Map<string, Method>();
  for (const m of methods) {
    if (!generated(m)) continue;
    const name = generatedFrom(m.declaringType) ?? generatedFrom(m.name);
    const owner = methods.find((o) => !generated(o) && o.name === name && (!m.declaringType.includes('.') || m.declaringType.startsWith(o.declaringType)))
      ?? methods.find((o) => !generated(o) && o.name === name);
    if (owner) standsFor.set(m.id, owner);
  }
  const shown = (id: string) => standsFor.get(id)?.id ?? id;

  if (entry) b.card(start, { id: entry.id, title: `${shortType(entry.declaringType)}.${entry.name}`, note: assembly ? `in ${assembly.moduleName ?? assembly.name}` : null, ids: [entry.id], code: true, family: 'runtime' });
  else if (assembly) b.card(start, { id: assembly.id, title: assembly.name, note: 'a library: other programs call into it', ids: [assembly.id], code: true, family: 'runtime' });

  const byType = new Map<string, Method[]>();
  for (const m of methods) if (!generated(m) && m !== entry) pushTo(byType, m.declaringType, m);
  const callsOut = (id: string) => (ix.outgoing.get(id) ?? []).filter((e) => e.relation === 'calls').length;
  const weight = (list: Method[]) => list.reduce((n, m) => n + callsOut(m.id) + (ix.incoming.get(m.id)?.length ?? 0), 0);
  const ranked = [...byType].sort((x, y) => weight(y[1]) - weight(x[1]));
  const MAX_CARDS = 7;
  for (const [name, list] of ranked.slice(0, ranked.length > MAX_CARDS + 1 ? MAX_CARDS : ranked.length)) {
    const type = typeByName.get(name);
    const handsOver = list.every((m) => m.pinvoke);
    const card = b.card(types, { id: type?.id ?? `type:${name}`, title: shortType(name), note: handsOver ? 'hands work to native code' : null, ids: type ? [type.id] : [], code: true, family: 'code' });
    for (const m of [...list].sort((x, y) => callsOut(y.id) - callsOut(x.id))) b.row(card, { id: m.id, label: methodLabel(m), ids: [m.id, ...[...standsFor].filter(([, o]) => o === m).map(([id]) => id)] });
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
  const empty = nodesOf(ix, 'managed-type').filter((t) => !t.compilerGenerated && !byType.has(t.fullName) && t.fullName !== entry?.declaringType);
  if (empty.length) {
    const card = b.card(types, { id: 'data-types', title: `${count(empty.length, 'type')} without methods`, note: 'enums, interfaces and plain data', family: 'code', quiet: true });
    for (const t of empty) b.row(card, { id: t.id, label: shortType(t.fullName), ids: [t.id] });
  }

  const groups = new Map<Purpose, NodeOf<'external-member'>[]>();
  for (const m of nodesOf(ix, 'external-member')) pushTo(groups, memberPurpose(m), m);
  for (const p of PURPOSES) {
    const found = groups.get(p.id);
    if (!found) continue;
    const names = new Map<string, string[]>();
    for (const m of found) pushTo(names, m.name === '.ctor' ? 'constructors' : `${m.name}()`, m.id);
    const card = b.card(library, { id: `purpose:${p.id}`, title: p.title, note: p.everyday ? count(names.size, 'method') : 'judging by the method names', family: 'system', quiet: p.everyday });
    for (const [label, ids] of names) b.row(card, { id: ids[0]!, label, ids });
  }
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
    const ids = [m.id, ...[...standsFor].filter(([, o]) => o === m).map(([id]) => id)];
    const targets = ids.flatMap((id) => ix.outgoing.get(id) ?? []).map((e) => ({ e, n: ix.byId.get(e.target)! }));
    const by = new Map<Purpose, NodeOf<'external-member'>[]>();
    for (const { n } of targets) if (n.kind === 'external-member') pushTo(by, memberPurpose(n), n);
    return { by, natives: targets.filter((t): t is { e: typeof t.e; n: NodeOf<'native-import'> } => t.n.kind === 'native-import') };
  };
  const called = entry ? [...new Set((ix.outgoing.get(entry.id) ?? []).filter((e) => e.relation === 'calls').map((e) => shown(e.target)))].map((id) => ix.byId.get(id)).filter((n): n is Method => n?.kind === 'managed-method') : [];
  const paths: Path[] = [];
  for (const m of called) {
    const { by, natives } = usesOf(m);
    const telling = PURPOSES.filter((p) => !p.everyday && by.has(p.id));
    if (!telling.length && !natives.length) continue;
    const label = methodName(shortType(m.declaringType), m.name);
    const steps: PathStep[] = [
      { from: b.at(entry!.id), at: b.at(m.id), ids: [entry!.id, m.id], where: null, certainty: 'observed', text: say`${ref(`${shortType(entry!.declaringType)}.${entry!.name}`, [entry!.id])} ${m.name === '.ctor' ? 'creates' : 'calls'} ${ref(label, [m.id])}` },
      ...telling.map((p): PathStep => ({ from: b.at(m.id), at: `purpose:${p.id}`, ids: by.get(p.id)!.map((x) => x.id), where: null, certainty: 'heuristic', text: say`${p.title}: it calls ${list(by.get(p.id)!.map((x) => ref(x.name === '.ctor' ? 'a constructor' : `${x.name}()`, [x.id])), 3)}` })),
      ...natives.map(({ n }): PathStep => ({ from: b.at(m.id), at: b.at(n.id), ids: [n.id], where: null, certainty: 'observed', text: say`It hands over to ${ref(n.entryPoint, [n.id])} in ${ref(n.library, [n.id])}` })),
    ];
    paths.push({ id: m.id, title: label, code: true, steps });
  }
  // Methods that only prepare an object come after the ones that do something with it.
  paths.sort((x, y) => Number(x.title.startsWith('new ')) - Number(y.title.startsWith('new ')));
  return { b, paths, summary: dotnetSummary(ix, parts, entry, methods.filter((m) => !generated(m) && m !== entry), usesOf, groups) };
}

function dotnetSummary(
  ix: ProjectIndex, _parts: PartIndex, entry: Method | undefined, methods: Method[],
  usesOf: (m: Method) => { by: Map<Purpose, NodeOf<'external-member'>[]>; natives: { n: NodeOf<'native-import'> }[] }, groups: Map<Purpose, NodeOf<'external-member'>[]>,
): Sentence[] {
  const out: Sentence[] = [];
  const types = nodesOf(ix, 'managed-type').filter((t) => !t.compilerGenerated);
  const own = types.filter((t) => t.fullName !== entry?.declaringType);
  if (entry) out.push(say`It starts in ${ref(`${shortType(entry.declaringType)}.${entry.name}()`, [entry.id])}${own.length ? say` and has ${count(own.length, 'other class', 'other classes')} of its own: ${list(own.map((t) => ref(shortType(t.fullName), [t.id])), 4)}` : ''}.`);
  else if (types.length) out.push(say`It has no starting method, so it’s probably a library. It defines ${count(types.length, 'class', 'classes')}, including ${list(types.map((t) => ref(shortType(t.fullName), [t.id])), 4)}.`);
  // One sentence per class that reaches outside, naming the methods that do it.
  let told = 0;
  for (const t of own) {
    const doing = methods.filter((m) => m.declaringType === t.fullName).map((m) => ({ m, purposes: PURPOSES.filter((p) => !p.everyday && usesOf(m).by.has(p.id)) })).filter((x) => x.purposes.length);
    if (!doing.length || told === 4) continue;
    told++;
    const does = [...new Set(doing.flatMap((x) => x.purposes))].map((p) => p.does);
    const named = doing.filter((x) => x.m.name !== '.ctor');
    const who = (named.length ? named : doing).map(({ m }) => ref(m.name === '.ctor' ? 'when it’s created' : `${m.name}()`, [m.id], m.name !== '.ctor'));
    out.push(say`${ref(shortType(t.fullName), [t.id])} ${list(does, 2)} (${list(who, 3)}).`);
  }
  if (told) out.push(['That’s judging by the names of the library methods they call.']);
  const imports = nodesOf(ix, 'native-import');
  if (imports.length) out.push(say`It calls ${count(imports.length, 'native function')} outside .NET: ${list(imports.map((i) => ref(`${i.entryPoint} (${i.library})`, [i.id])), 3)}.`);
  const telling = PURPOSES.filter((p) => !p.everyday && groups.has(p.id));
  if (!told && telling.length) out.push(say`The library methods it calls suggest it ${list(telling.map((p) => ref(p.does, groups.get(p.id)!.map((x) => x.id), false)), 4)}.`);
  return out;
}
