// Go programs. They keep the name and the package of every function, even when they're stripped, so they can be told the
// way their authors arranged them: by package, with what each one uses of Go's own library and of other people's.
import { MapBuilder } from './map.js';
import { borrowingOf, type Built } from './built.js';
import { certaintyOf, isUnlikelyEndpoint, nodesOf, pushTo, shownAddress, type NodeOf, type ProjectIndex } from './project.js';
import { everydayNote, groupByPurpose, PURPOSES, type NamePurpose, type PurposeGroup } from './purposes.js';
import { table } from './tables.js';
import type { Path, PathStep, Phrase, Sentence } from './types.js';
import { capital, count, list, ref, say } from './words.js';

type Fn = NodeOf<'native-function'>;
const MAX_CARDS = 7;

/** The program's own module, for a map of a Go program that names its functions. */
export const goModuleOf = (ix: ProjectIndex): NodeOf<'package'> | null => nodesOf(ix, 'package').find((p) => p.main === 'main.main') ?? null;
export const isGo = (ix: ProjectIndex): boolean => nodesOf(ix, 'native-function').some((f) => f.package === 'main');

export function buildGo(ix: ProjectIndex): Built {
  const b = new MapBuilder();
  const { classifyGo, isGoLibrary } = table('go');
  const start = b.lane('start', 'Starts at', 'Where the program begins', 'No starting function found');
  const own = b.lane('own', 'Its own packages', 'Written by the authors', 'No packages found');
  const library = b.lane('library', 'Go’s library', 'Borrowed, grouped by use', 'None found');
  const others = b.lane('others', 'Libraries', 'Other people’s code inside', 'No libraries found');
  const names = b.lane('names', 'Names inside', 'Files and addresses it mentions', 'No files or addresses found');

  const module = goModuleOf(ix);
  const functions = nodesOf(ix, 'native-function').filter((f) => f.package);
  const isOwn = (f: Fn) => f.package === 'main' || (module !== null && !f.package!.includes('/vendor/') && (f.package === module.name || f.package!.startsWith(`${module.name}/`)));
  /** `internal/js_parser`: a package as its authors call it, without the address of the whole. */
  const short = (pack: string) => { const real = pack.replace(/^.*\/vendor\//u, ''); return module && real.startsWith(`${module.name}/`) ? real.slice(module.name.length + 1) : real; };
  /** `Client.Do` of `http.Client.Do`. */
  const inside = (f: Fn) => f.name.slice(f.name.indexOf('.') + 1);
  const label = (f: Fn) => `${f.name}()`;

  // A small function written inside another one is part of it: `runService.func2.1`. So is one that came along when the
  // compiler copied a function into another: `newAttachCommand.ContainerNames.func4`.
  const byName = new Map(functions.map((f) => [`${f.package} ${f.name}`, f]));
  const home = new Map<string, Fn>();
  for (const f of functions) {
    let [name, of] = [f.name.replace(/-fm$/u, ''), f];
    if (/\.(?:func\d+|deferwrap\d+|gowrap\d+)|-range\d+|-fm$/u.test(f.name)) while (name.includes('.', name.indexOf('.') + 1)) {
      name = name.slice(0, name.lastIndexOf('.'));
      const found = byName.get(`${f.package} ${name}`);
      if (found && !/\.func\d+/u.test(name)) { of = found; break; }
    }
    home.set(f.id, of);
  }
  const at = (id: string) => home.get(id)?.id ?? id;
  const written = functions.filter((f) => home.get(f.id) === f);
  const mine = written.filter(isOwn);
  const main = mine.find((f) => f.name === 'main.main');
  const pieces = new Map<Fn, string[]>();
  for (const f of functions) pushTo(pieces, home.get(f.id)!, f.id);

  const linksOf = (f: Fn) => (pieces.get(f) ?? [f.id]).flatMap((id) => ix.outgoing.get(id) ?? []);
  const purposes = new Map<string, NamePurpose>(written.filter((f) => isGoLibrary(f.package!)).map((f) => [f.id, classifyGo(f.package!, inside(f))]));
  const usesOf = (f: Fn): PurposeGroup<Fn>[] => {
    const used = [...new Set(linksOf(f).map((e) => home.get(e.target)).filter((t): t is Fn => t !== undefined && purposes.has(t.id)))];
    return groupByPurpose(used, (t) => purposes.get(t.id)).filter((g) => g.telling).map((g) => ({ ...g, items: g.items.filter((t) => !purposes.get(t.id)!.weak) }));
  };
  const uses = new Map(mine.map((f) => [f, usesOf(f)]));

  if (main) b.card(start, { id: main.id, title: 'main()', note: `in ${ix.project.target.name}`, ids: pieces.get(main)!, code: true, family: 'runtime' });

  // --- its own packages, the ones that do and hold the most first
  const byPackage = new Map<string, Fn[]>();
  for (const f of mine) if (f !== main) pushTo(byPackage, f.package!, f);
  const weight = (fns: Fn[]) => fns.length + fns.reduce((n, f) => n + uses.get(f)!.length * 6, 0);
  const ranked = [...byPackage].sort((x, y) => Number(y[0] === 'main') - Number(x[0] === 'main') || weight(y[1]) - weight(x[1]));
  const calls = (f: Fn) => linksOf(f).length;
  for (const [pack, fns] of ranked.slice(0, ranked.length > MAX_CARDS + 1 ? MAX_CARDS : ranked.length)) {
    const card = b.card(own, { id: `package:${pack}`, title: short(pack), note: count(fns.length, 'function'), ids: [], code: true, family: 'code' });
    for (const f of [...fns].sort((x, y) => uses.get(y)!.length - uses.get(x)!.length || calls(y) - calls(x))) b.row(card, { id: f.id, label: `${inside(f)}()`, detail: uses.get(f)!.slice(0, 2).map((g) => g.words.noun.replace(/^the /u, '')).join(', ') || null, ids: pieces.get(f)! });
  }
  if (ranked.length > MAX_CARDS + 1) {
    const rest = ranked.slice(MAX_CARDS);
    const card = b.card(own, { id: 'other-packages', title: `${rest.length.toLocaleString('en-US')} more packages`, family: 'code', quiet: true });
    for (const [pack, fns] of rest) {
      const row = b.row(card, { id: `package:${pack}`, label: short(pack), detail: count(fns.length, 'function'), ids: fns.slice(0, 400).map((f) => f.id) });
      for (const f of fns) for (const id of pieces.get(f)!) if (!b.places.has(id)) b.places.set(id, row.id);
    }
  }

  // --- what they use of Go's library
  const borrowed = written.filter((f) => purposes.has(f.id));
  const groups = groupByPurpose(borrowed, (f) => purposes.get(f.id));
  const usedBy = (f: Fn) => new Set((ix.incoming.get(f.id) ?? []).map((e) => at(e.source))).size;
  const byUse = (fns: readonly Fn[]) => [...fns].sort((x, y) => usedBy(y) - usedBy(x) || x.name.localeCompare(y.name));
  for (const g of groups.filter((x) => x.telling)) {
    const strong = g.items.filter((f) => !purposes.get(f.id)!.weak);
    const card = b.card(library, { id: `purpose:${g.words.id}`, title: g.words.title, note: count(strong.length, 'function'), family: 'system' });
    for (const f of byUse(strong)) b.row(card, { id: f.id, label: label(f), ids: pieces.get(f)! });
  }
  const everyday = borrowed.filter((f) => b.at(f.id) === null && !purposes.get(f.id)!.runtime);
  if (everyday.length) {
    const card = b.card(library, { id: 'purpose:everyday', title: 'Everyday functions', note: everydayNote(groups), family: 'system', quiet: true });
    for (const f of byUse(everyday)) b.row(card, { id: f.id, label: label(f), ids: pieces.get(f)! });
  }

  // --- other people's code
  const modules = nodesOf(ix, 'package').filter((p) => p !== module).sort((x, y) => y.name.length - x.name.length);
  const foreign = new Map<string, Fn[]>();
  for (const f of written) if (!isOwn(f) && !isGoLibrary(f.package!)) { const pack = short(f.package!); pushTo(foreign, modules.find((m) => pack === m.name || pack.startsWith(`${m.name}/`))?.name ?? pack.split('/').slice(0, 3).join('/'), f); }
  const nodeOf = new Map(modules.map((m) => [m.name, m]));
  if (foreign.size) {
    const card = b.card(others, { id: 'libraries', title: capital(count(foreign.size, 'library', 'libraries')), note: 'called by its own code', family: 'boundary' });
    for (const [name, fns] of [...foreign].sort((x, y) => y[1].length - x[1].length)) {
      const node = nodeOf.get(name);
      const row = b.row(card, { id: node?.id ?? `library:${name}`, label: name.replace(/^(?:github\.com|gopkg\.in)\//u, ''), detail: node?.version ?? count(fns.length, 'function'), ids: [...(node ? [node.id] : []), ...fns.slice(0, 200).map((f) => f.id)] });
      for (const f of fns) for (const id of pieces.get(f)!) if (!b.places.has(id)) b.places.set(id, row.id);
    }
  }
  const unused = modules.filter((m) => !foreign.has(m.name));
  if (unused.length) {
    const card = b.card(others, { id: 'more-libraries', title: `${unused.length.toLocaleString('en-US')} more inside`, note: 'used by those', family: 'code', quiet: true });
    for (const m of unused.sort((x, y) => x.name.localeCompare(y.name))) b.row(card, { id: m.id, label: m.name, detail: m.version, ids: [m.id] });
  }

  const addresses = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e));
  if (addresses.length) {
    const card = b.card(names, { id: 'addresses', title: 'Web addresses', note: 'named in the program', family: 'system' });
    for (const e of addresses.sort((x, y) => (ix.incoming.get(y.id)?.length ?? 0) - (ix.incoming.get(x.id)?.length ?? 0))) b.row(card, { id: e.id, label: shownAddress(e.value), ids: [e.id] });
  }
  for (const [kind, title] of [['file', 'Files'], ['registry', 'Registry keys']] as const) {
    const found = nodesOf(ix, 'storage').filter((x) => x.storageKind === kind && x.name !== null);
    if (!found.length) continue;
    const card = b.card(names, { id: `names:${kind}`, title, note: 'named in the program', family: 'system' });
    for (const x of found) b.row(card, { id: x.id, label: x.name!, ids: [x.id] });
  }

  // From package to package, and from functions to what they use. Every call would be a tangle.
  const cardOf = new Map(b.lanes.flatMap((l) => l.cards).flatMap((c) => c.rows.map((r) => [r.id, c.id] as const)));
  for (const f of mine) for (const e of linksOf(f)) {
    const to = home.get(e.target);
    const [from, target] = [b.at(f.id), b.at(at(e.target))];
    if (!from || !target || (to && purposes.has(to.id) && purposes.get(to.id)!.weak)) continue;
    const isTelling = to && purposes.has(to.id);
    const [left, right] = to && isOwn(to) && f !== main ? [cardOf.get(from) ?? from, cardOf.get(target) ?? target] : [from, isTelling ? cardOf.get(target) ?? target : target];
    b.wire(left, right, to && isOwn(to) ? 'call' : 'use', certaintyOf(e));
  }

  const paths = main ? goPaths(b, main, { mine: new Set(mine), home, linksOf, uses, label }) : [];
  const borrowing = mine.flatMap((f) => borrowingOf(f.id, linksOf(f).map((e) => at(e.target)), (id) => purposes.get(id)));
  return { b, paths, borrowing, summary: goSummary(ix, { main, ranked, uses, foreign, modules, addresses, short, inside }) };
}

interface Known { mine: ReadonlySet<Fn>; home: ReadonlyMap<string, Fn>; linksOf: (f: Fn) => ProjectIndex['project']['edges']; uses: ReadonlyMap<Fn, PurposeGroup<Fn>[]>; label: (f: Fn) => string }

/** From main, through the program's own functions, to those that reach outside: each by the shortest way, and one for each thing they do. */
function goPaths(b: MapBuilder, main: Fn, { mine, home, linksOf, uses, label }: Known): Path[] {
  const from = new Map<Fn, { by: Fn; later: boolean } | null>([[main, null]]);
  const order = [main];
  for (let i = 0; i < order.length && order.length < 6_000; i++) for (const e of linksOf(order[i]!)) {
    const to = home.get(e.target);
    if (to && mine.has(to) && !from.has(to)) { from.set(to, { by: order[i]!, later: e.details.mechanism === 'address' }); order.push(to); }
  }
  const out: { path: Path; rank: number }[] = [];
  const told = new Map<string, number>();
  for (const f of order) {
    const does = uses.get(f)!;
    if (!does.length) continue;
    const key = does.map((g) => g.words.id).join();
    const times = told.get(key) ?? 0;
    if (times >= 6) continue;
    told.set(key, times + 1);
    const way: { to: Fn; by: Fn; later: boolean }[] = [];
    for (let at: Fn = f, up = from.get(at); up; at = up.by, up = from.get(at)) way.unshift({ to: at, ...up });
    if (way.length > 7) continue;
    const steps: PathStep[] = [
      ...way.map(({ to, by, later }): PathStep => ({ from: b.at(by.id), at: b.at(to.id), ids: [by.id, to.id], where: null, certainty: 'observed', text: say`${ref(label(by), [by.id])} ${later ? 'hands over' : 'calls'} ${ref(label(to), [to.id])}${later ? ', for something to call later' : ''}` })),
      ...does.map(({ words, items }): PathStep => ({ from: b.at(f.id), at: `purpose:${words.id}`, ids: items.map((i) => i.id), where: null, certainty: 'observed', text: say`${words.title}: it calls ${list(items.map((i) => ref(label(i), [i.id])), 3)}` })),
    ];
    if (!way.length) steps.unshift({ from: null, at: b.at(f.id), ids: [f.id], where: null, certainty: 'observed', text: say`The program starts in ${ref(label(f), [f.id])}` });
    out.push({ path: { id: f.id, title: label(f), code: true, steps }, rank: Math.min(...does.map((g) => PURPOSES.indexOf(g.words))) + way.length / 10 + times * 3 });
  }
  return out.sort((x, y) => x.rank - y.rank).slice(0, 60).map((x) => x.path);
}

function goSummary(ix: ProjectIndex, { main, ranked, uses, foreign, modules, addresses, short, inside }: {
  main: Fn | undefined; ranked: [string, Fn[]][]; uses: ReadonlyMap<Fn, PurposeGroup<Fn>[]>; foreign: ReadonlyMap<string, Fn[]>; modules: NodeOf<'package'>[]; addresses: NodeOf<'endpoint'>[]; short: (pack: string) => string; inside: (f: Fn) => string;
}): Sentence[] {
  const out: Sentence[] = [];
  const { about, madeWith } = ix.project.target;
  if (about?.description && !/^\S+$/u.test(about.description)) out.push(say`In its authors’ words: “${about.description.replace(/\.$/u, '')}”.`);
  const total = ix.project.findings.find((f) => f.category === 'functions')?.count ?? 0;
  out.push(say`It’s written in ${madeWith ?? 'Go'}, which keeps the names of all ${count(total, 'function')}.`);
  const named = (pack: string, fns: Fn[]) => ref(short(pack), fns.slice(0, 200).map((f) => f.id));
  const rest = ranked.filter(([pack]) => pack !== 'main');
  if (main) out.push(say`It starts in ${ref('main()', [main.id])}${rest.length ? say` and has ${count(rest.length, 'package')} of its own: ${list(rest.map(([pack, fns]) => named(pack, fns)), 4)}` : ''}.`);
  // One sentence for each package that reaches outside, with the functions that do it.
  let told = 0;
  for (const [pack, fns] of ranked) {
    if (told === 4) break;
    const doing = fns.filter((f) => uses.get(f)!.length > 0);
    if (!doing.length) continue;
    told++;
    const does = [...new Set(doing.flatMap((f) => uses.get(f)!.map((g) => g.words)))].sort((x, y) => PURPOSES.indexOf(x) - PURPOSES.indexOf(y)).map((w): Phrase => w.does);
    out.push(say`${named(pack, fns)} ${list(does, 5)} (${list(doing.map((f) => ref(`${inside(f)}()`, [f.id])), 3)}).`);
  }
  if (foreign.size) out.push(say`Its own code calls ${count(foreign.size, 'library', 'libraries')}: ${list([...foreign].sort((x, y) => y[1].length - x[1].length).map(([name, fns]) => ref(name, [modules.find((m) => m.name === name)?.id ?? fns[0]!.id])), 4)}.`);
  if (addresses.length) out.push(say`It mentions ${count(addresses.length, 'web address', 'web addresses')}, such as ${list(addresses.map((e) => ref(shownAddress(e.value), [e.id])), 3)}.`);
  return out;
}
