// Native programs (Windows, Linux, macOS), read as machine code by Ghidra through REA.
//
// Two things make these hard to read: most functions in a release build have lost their names, and every
// program carries start-up code the compiler added. So the map finds where the program's own code begins,
// folds the start-up code away, and describes nameless functions by the system functions they call.
import type { StudioNode } from '@rea-studio/schema';
import { MapBuilder } from './map.js';
import { isRuntimeFunction, type PartIndex } from './parts.js';
import { basename, certaintyOf, isUnlikelyEndpoint, isUnnamedFunction, nodesOf, pushTo, shownAddress, whereOf, type NodeOf, type ProjectIndex } from './project.js';
import { everydayNote, groupByPurpose, importPurposes, type NamePurpose, type PurposeGroup } from './purposes.js';
import { isSystemLibrary } from './system-libraries.js';
import { table } from './tables.js';
import type { Card, Path, PathStep, Phrase, Sentence } from './types.js';
import type { Built } from './electron.js';
import { capital, count, list, ref, say } from './words.js';

type Fn = NodeOf<'native-function'>;
type Import = NodeOf<'native-import'>;

const MAIN_NAME = /^_*(w?main|w?WinMain)(@\d+)?$/u;
/** Programs with at most this many functions of their own are listed whole. */
const LIST_ALL = 40;
const ROWS = 12;

export interface CallGraph {
  functions: Fn[];
  callees: Map<string, Fn[]>;
  callers: Map<string, Fn[]>;
  imports: Map<string, Import[]>;
  purposeOf: Map<string, NamePurpose>;
}

export function callGraph(ix: ProjectIndex): CallGraph {
  const callees = new Map<string, Fn[]>();
  const callers = new Map<string, Fn[]>();
  const imports = new Map<string, Import[]>();
  const functions = nodesOf(ix, 'native-function');
  for (const f of functions) {
    const seen = new Set<string>();
    for (const e of ix.outgoing.get(f.id) ?? []) {
      if (e.relation !== 'calls' || seen.has(e.target) || e.target === f.id) continue;
      seen.add(e.target);
      const to = ix.byId.get(e.target);
      if (to?.kind === 'native-function') {
        pushTo(callees, f.id, to);
        pushTo(callers, to.id, f);
      } else if (to?.kind === 'native-import') pushTo(imports, f.id, to);
    }
  }
  return { functions, callees, callers, imports, purposeOf: importPurposes(nodesOf(ix, 'native-import')) };
}

/** What can be reached from these functions, they included, without going through `not`. */
function reachable(g: CallGraph, from: string[], not?: string): Set<string> {
  const seen = new Set(from.filter((id) => id !== not));
  for (const id of seen) for (const f of g.callees.get(id) ?? []) if (f.id !== not) seen.add(f.id);
  return seen;
}
/** How many other functions one leads to. */
export const reachOf = (g: CallGraph, id: string): number => reachable(g, [id]).size - 1;

export interface MainFunction {
  fn: Fn;
  sure: boolean;
  why: string;
  /** Functions the compiler put between the entry point and main. */
  before: Fn[];
}

/**
 * Where the program's own code starts. A symbol called `main` settles it. Without one, the start-up code
 * gives it away: it calls a dozen small helpers and one function that leads to nearly everything else.
 */
export function findMain(ix: ProjectIndex, g: CallGraph): MainFunction | null {
  const named = g.functions.filter((f) => MAIN_NAME.test(f.name));
  // MinGW's `wmain` only forwards to `wWinMain`.
  const inner = named.find((f) => /WinMain/u.test(f.name)) ?? named.find((f) => !/^__main$/u.test(f.name));
  if (inner) return { fn: inner, sure: true, why: 'It has the usual name for a program’s own starting function.', before: named.filter((f) => f !== inner) };
  const entries = g.functions.filter((f) => f.entryPoint);
  if (ix.project.target.format === 'macho') {
    const entry = entries[0];
    return entry ? { fn: entry, sure: true, why: 'A macOS program’s entry point is its own main function.', before: [] } : null;
  }
  for (const entry of entries) {
    let at: Fn = entry;
    const before = [entry];
    for (let depth = 0; depth < 4; depth++) {
      const next = g.callees.get(at.id) ?? [];
      const startup = (g.imports.get(at.id) ?? []).filter((i) => g.purposeOf.get(i.id)?.purpose === 'startup').length;
      if (startup >= 2 && next.length > 0) {
        const ranked = next.filter((f) => !isRuntimeFunction(f.name)).map((fn) => ({ fn, reach: reachOf(g, fn.id) })).sort((a, b) => b.reach - a.reach);
        const [first, second] = ranked;
        if (first && first.reach >= 4 && first.reach >= 3 * (second?.reach ?? 0)) {
          const n = (value: number) => value.toLocaleString('en-US');
          return { fn: first.fn, sure: false, why: `The start-up code calls ${n(next.length)} functions. This one leads to ${n(first.reach)} others, and ${second?.reach ? `none of the rest to more than ${n(second.reach)}` : 'the rest lead nowhere'}.`, before };
        }
        break;
      }
      if (next.length !== 1) break;
      at = next[0]!;
      before.push(at);
    }
  }
  // Stripped Linux programs pass main to libc as a pointer, so nothing seems to call it.
  if (ix.project.target.format === 'elf') {
    // Main calls a lot itself, so only the busiest are worth walking through the whole program for.
    const calls = (f: Fn) => g.callees.get(f.id)?.length ?? 0;
    const uncalled = g.functions.filter((f) => !f.entryPoint && !isRuntimeFunction(f.name) && !g.callers.has(f.id)).sort((a, b) => calls(b) - calls(a)).slice(0, 16)
      .map((fn) => ({ fn, reach: reachOf(g, fn.id) })).sort((a, b) => b.reach - a.reach);
    const [first, second] = uncalled;
    if (first && first.reach >= 4 && first.reach >= 2 * (second?.reach ?? 0)) return { fn: first.fn, sure: false, why: `Nothing calls it directly, as is usual for main on Linux, and it leads to ${first.reach.toLocaleString('en-US')} others.`, before: [] };
  }
  return null;
}

/** The purposes of the system functions a function calls itself, most telling first. */
export const directPurposes = (g: CallGraph, id: string): PurposeGroup<Import>[] => groupByPurpose(g.imports.get(id) ?? [], (i) => g.purposeOf.get(i.id));

const titles = (list: PurposeGroup<Import>[], max = 2) => list.slice(0, max).map((p) => p.words.noun.replace(/^the /u, '')).join(', ');

export function buildNative(ix: ProjectIndex, parts: PartIndex): Built {
  const b = new MapBuilder();
  const g = callGraph(ix);
  const main = findMain(ix, g);
  const start = b.lane('start', 'Starts at', 'Where the program begins', 'No starting function found');
  const code = b.lane('code', 'Its own code', 'Functions inside the program', 'No functions found');
  const mixed = nodesOf(ix, 'native-import').some((i) => isSystemLibrary(i.library) === false);
  const borrowed = b.lane('borrowed', mixed ? 'Borrowed functions' : 'System functions', mixed ? 'From the system and other files' : 'Borrowed, grouped by use', 'None found');
  const names = b.lane('names', 'Names inside', 'Files and addresses it mentions', 'No files or addresses found');

  const before = new Set(main?.before.map((f) => f.id));
  // In a program that kept its names, code without a name that nothing calls and that calls nothing is the linker's.
  const kept = g.functions.filter((f) => !isUnnamedFunction(f)).length > g.functions.length / 2;
  const isStub = (f: Fn) => kept && isUnnamedFunction(f) && !g.callers.has(f.id) && !g.callees.has(f.id) && !g.imports.has(f.id);
  // What only the start-up code leads to belongs to it, whatever it's called.
  const fromMain = main ? reachable(g, [main.fn.id]) : new Set<string>();
  const fromStart = main ? reachable(g, [...before, ...g.functions.filter((f) => f.entryPoint).map((f) => f.id)], main.fn.id) : new Set<string>();
  const isStartup = (f: Fn) => f.entryPoint || isRuntimeFunction(f.name) || before.has(f.id) || (fromStart.has(f.id) && !fromMain.has(f.id));
  const isOwn = (f: Fn) => f.id === main?.fn.id || (!isStartup(f) && !isStub(f));
  const own = g.functions.filter(isOwn);
  const runtime = g.functions.filter((f) => !isOwn(f));
  const big = own.length > LIST_ALL + 1;
  const describe = (f: Fn): string | null => {
    const uses = directPurposes(g, f.id);
    const telling = uses.filter((u) => u.telling);
    if (telling.length) return titles(telling);
    const calls = g.callees.get(f.id)?.length ?? 0;
    const sure = uses.filter((u) => u.sure);
    return sure.length ? titles(sure.filter((u) => u.words.id !== 'errors' || sure.length === 1), 2) || null : calls ? `calls ${calls}` : null;
  };
  const addFunction = (card: Card, f: Fn) => b.row(card, { id: f.id, label: f.name, detail: describe(f), ids: [f.id], unresolved: isUnnamedFunction(f) });

  if (main) {
    b.card(start, { id: main.fn.id, title: main.fn.name, note: main.sure ? 'its main function' : 'probably its main function', ids: [main.fn.id], code: true, family: 'runtime' });
  }
  const entries = g.functions.filter((f) => f.entryPoint && f.id !== main?.fn.id);
  if (entries.length || runtime.length) {
    const card = b.card(start, { id: 'startup', title: 'Start-up code', note: 'added by the compiler', family: 'code', quiet: Boolean(main) });
    const rest = runtime.filter((f) => !entries.includes(f));
    for (const f of [...entries, ...rest]) b.row(card, { id: f.id, label: f.name, detail: f.entryPoint ? 'entry' : null, ids: [f.id], unresolved: isUnnamedFunction(f) });
  }

  const others = own.filter((f) => f.id !== main?.fn.id && !entries.includes(f));
  if (!big) {
    if (others.length) {
      const card = b.card(code, { id: 'functions', title: capital(count(others.length, 'function')), family: 'code' });
      const order = callOrder(g, main?.fn.id ?? entries[0]?.id, others);
      for (const f of order) addFunction(card, f);
    }
  } else {
    const placed = new Set<string>();
    const add = (id: string, title: string, note: string, fns: Fn[]) => {
      const fresh = fns.filter((f) => !placed.has(f.id));
      if (!fresh.length) return;
      const card = b.card(code, { id, title, note, family: 'code' });
      for (const f of fresh) {
        placed.add(f.id);
        addFunction(card, f);
      }
    };
    const calls = (f: Fn) => (g.callees.get(f.id)?.length ?? 0) + (g.imports.get(f.id)?.length ?? 0);
    if (main) {
      const direct = (g.callees.get(main.fn.id) ?? []).filter((f) => others.includes(f));
      const reach = new Map(direct.slice(0, 200).map((f) => [f.id, reachOf(g, f.id)]));
      add('from-main', 'Called from main', 'the ones that lead furthest', [...direct].sort((x, y) => (reach.get(y.id) ?? 0) - (reach.get(x.id) ?? 0)).slice(0, ROWS));
    }
    const telling = others.filter((f) => directPurposes(g, f.id).some((p) => p.telling));
    add('reaching', 'Reach outside', 'use files, the network and so on', [...telling].sort((x, y) => directPurposes(g, y.id).length - directPurposes(g, x.id).length || calls(y) - calls(x)).slice(0, ROWS));
    add('busiest', 'Busiest', 'call the most other functions', [...others].sort((x, y) => calls(y) - calls(x)).slice(0, ROWS / 2));
    add('most-used', 'Most used', 'called from the most places', [...others].sort((x, y) => (g.callers.get(y.id)?.length ?? 0) - (g.callers.get(x.id)?.length ?? 0)).slice(0, ROWS / 2));
    const rest = others.filter((f) => !placed.has(f.id));
    const card = b.card(code, { id: 'other-functions', title: `${rest.length.toLocaleString('en-US')} more`, note: rest.some(isUnnamedFunction) ? 'most lost their names in the release build' : null, family: 'code', quiet: true });
    for (const f of rest) addFunction(card, f);
  }

  const imports = nodesOf(ix, 'native-import');
  const groups = groupByPurpose(imports, (i) => g.purposeOf.get(i.id));
  const usedBy = (i: Import) => new Set((ix.incoming.get(i.id) ?? []).map((e) => e.source)).size;
  const cardOf = new Map<string, string>();
  const addAll = (card: Card, found: Import[], detail: string | null) => {
    for (const i of [...found].sort((x, y) => usedBy(y) - usedBy(x) || x.entryPoint.localeCompare(y.entryPoint))) {
      cardOf.set(i.id, card.id);
      b.row(card, { id: i.id, label: i.entryPoint, detail, ids: [i.id] });
    }
  };
  for (const { words, items } of groups.filter((x) => x.telling)) addAll(b.card(borrowed, { id: `purpose:${words.id}`, title: words.title, note: count(items.length, 'function'), family: 'boundary' }), items, null);
  // What nearly every program borrows shares one folded card. A card for each kind buried the ones that say something.
  const everyday = groups.filter((x) => !x.telling);
  const added = imports.filter((i) => g.purposeOf.get(i.id)?.runtime);
  if (everyday.length || added.length) {
    const card = b.card(borrowed, { id: 'purpose:everyday', title: 'Everyday functions', note: everydayNote(groups), family: 'boundary', quiet: true });
    for (const { words, items } of everyday) addAll(card, items, words.noun.replace(/^the /u, ''));
    addAll(card, added, 'support code');
  }

  const stored = nodesOf(ix, 'storage');
  const addresses = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e));
  if (addresses.length) {
    const card = b.card(names, { id: 'addresses', title: 'Web addresses', note: 'named in the program', family: 'system' });
    for (const e of addresses) b.row(card, { id: e.id, label: shownAddress(e.value), ids: [e.id] });
  }
  for (const [kind, title] of [['file', 'Files'], ['registry', 'Registry keys']] as const) {
    const found = stored.filter((x) => x.storageKind === kind);
    if (!found.length) continue;
    const card = b.card(names, { id: `names:${kind}`, title, note: 'named in the program', family: 'system' });
    for (const x of found) b.row(card, { id: x.id, label: x.name ?? 'name not resolved', ids: [x.id], unresolved: x.name === null });
  }

  // Only functions in open cards get lines: ones out of the start-up code and the long tail would bury them.
  const lit = new Set([main?.fn.id, ...code.cards.filter((c) => !c.quiet).flatMap((c) => c.rows.map((r) => r.id))]);
  for (const e of ix.project.edges) {
    const to = ix.byId.get(e.target);
    if (e.relation === 'contains' || !to || !lit.has(e.source)) continue;
    if (to.kind === 'native-function') {
      if (!big || e.source === main?.fn.id) b.wire(b.at(e.source), lit.has(to.id) ? b.at(to.id) : null, 'call', certaintyOf(e));
    } else {
      // In a big program each function gets one line per purpose; the rows inside would be a tangle.
      const card = to.kind === 'native-import' ? cardOf.get(to.id) : null;
      b.wire(b.at(e.source), big && card ? card : b.at(to.id), 'use', certaintyOf(e));
    }
  }

  const paths = nativePaths(ix, g, b, main, own);
  return { b, paths, summary: nativeSummary(ix, parts, g, main, own, runtime, groups) };
}

/** Functions in the order a reader meets them: breadth first from the start, then the rest by address. */
function callOrder(g: CallGraph, from: string | undefined, fns: Fn[]): Fn[] {
  const wanted = new Set(fns.map((f) => f.id));
  const order: Fn[] = [];
  const seen = new Set<string>();
  const queue = from ? [from] : [];
  for (let i = 0; i < queue.length; i++) for (const f of [...(g.callees.get(queue[i]!) ?? [])].sort((a, b) => a.address.localeCompare(b.address))) {
    if (seen.has(f.id)) continue;
    seen.add(f.id);
    queue.push(f.id);
    if (wanted.has(f.id)) order.push(f);
  }
  return [...order, ...fns.filter((f) => !seen.has(f.id))];
}

/** Main → a function → what that function touches. */
function nativePaths(ix: ProjectIndex, g: CallGraph, b: MapBuilder, main: MainFunction | null, own: Fn[]): Path[] {
  if (!main) return [];
  const ownIds = new Set(own.map((f) => f.id));
  const out: Path[] = [];
  for (const f of g.callees.get(main.fn.id) ?? []) {
    if (!ownIds.has(f.id)) continue;
    const touches = directPurposes(g, f.id).filter((p) => p.telling);
    const named = (ix.outgoing.get(f.id) ?? []).map((e) => ({ e, n: ix.byId.get(e.target)! })).filter(({ n }) => n.kind === 'storage' || (n.kind === 'endpoint' && !isUnlikelyEndpoint(n)));
    if (!touches.length && !named.length) continue;
    const steps: PathStep[] = [
      { from: b.at(main.fn.id), at: b.at(f.id), ids: [main.fn.id, f.id], where: null, certainty: 'observed', text: say`${ref(main.fn.name, [main.fn.id])} calls ${ref(f.name, [f.id])}` },
      ...touches.map(({ words, items }): PathStep => ({
        from: b.at(f.id), at: `purpose:${words.id}`, ids: items.map((i) => i.id), where: null, certainty: 'observed',
        text: say`${words.title}: it calls ${list(items.map((i) => ref(i.entryPoint, [i.id])), 3)}`,
      })),
      ...named.map(({ e, n }): PathStep => ({ from: b.at(f.id), at: b.at(n.id), ids: [n.id], where: null, certainty: certaintyOf(e), text: say`It mentions ${ref(n.kind === 'endpoint' ? n.value : (n as NodeOf<'storage'>).name ?? 'a name', [n.id])}` })),
    ];
    out.push({ id: f.id, title: f.name, code: true, steps });
  }
  return out.slice(0, 60);
}

function nativeSummary(ix: ProjectIndex, _parts: PartIndex, g: CallGraph, main: MainFunction | null, own: Fn[], runtime: Fn[], groups: PurposeGroup<Import>[]): Sentence[] {
  const out: Sentence[] = [];
  const unnamed = own.filter(isUnnamedFunction).length;
  const total = g.functions.length;
  if (main) {
    const at = ref(main.fn.name, [main.fn.id]);
    out.push(main.sure ? say`Its own code starts in ${at}.` : say`Its own code probably starts in ${at}. ${main.why}`);
  }
  // Without names, some of the compiler's own can't be told from the program's.
  const atLeast = unnamed > own.length / 2 && runtime.length < total ? 'at least ' : '';
  const added = runtime.length ? `, ${runtime.length === total ? 'all' : `${atLeast}${count(runtime.length, '', '').trim()}`} of them added by the compiler` : '';
  const lost = !unnamed ? '' : unnamed === own.length ? ' None of its own kept their names, which is normal for a release build.'
    : unnamed > own.length / 2 ? ` Most of its own lost their names, which is normal for a release build.` : '';
  out.push(say`REA found ${count(total, 'function')}${added}.${lost}`);
  // When the authors' names survived, they tell the story best.
  const first = main ? (g.callees.get(main.fn.id) ?? []).filter((f) => own.includes(f) && !isUnnamedFunction(f)) : [];
  let told = 0;
  for (const f of first) {
    const uses = directPurposes(g, f.id).filter((p) => p.telling);
    const named = (ix.outgoing.get(f.id) ?? []).map((e) => ix.byId.get(e.target)!).filter((n): n is NodeOf<'storage'> | NodeOf<'endpoint'> => n.kind === 'storage' || (n.kind === 'endpoint' && !isUnlikelyEndpoint(n)));
    if ((!uses.length && !named.length) || told === 4) continue;
    told++;
    const does: Phrase[] = uses.map((u) => u.words.does);
    const mentions = named.length ? say`${does.length ? ' and ' : ' '}mentions ${list(named.map((n) => ref(n.kind === 'endpoint' ? n.value : n.name ?? 'a name', [n.id])), 2)}` : [];
    const doing = named.length ? does.flatMap((d, i) => (i ? [', ', d] : [d])) : list(does, 3);
    out.push(say`${ref(f.name, [f.id])}${does.length ? ' ' : ''}${doing}${mentions}.`);
  }
  const borrowed = nodesOf(ix, 'native-import');
  if (borrowed.length) {
    const telling = groups.filter((p) => p.telling);
    const largest = groups.filter((p) => ['math', 'text', 'threads', 'time'].includes(p.words.id)).sort((x, y) => y.items.length - x.items.length)[0];
    const group = (p: PurposeGroup<Import>) => ref(p.words.noun, p.items.map((i) => i.id), false);
    const foreign = borrowed.filter((i) => isSystemLibrary(i.library) === false);
    out.push(say`It borrows ${ref(count(borrowed.length, 'function'), borrowed.slice(0, 200).map((i) => i.id), false)}${foreign.length ? '' : ' from the system'}${telling.length ? say`, including ones for ${list(telling.map(group), 4)}` : ''}.${largest && largest.items.length >= borrowed.length / 5 ? say` The largest group is for ${group(largest)}, with ${largest.items.length}.` : ''}${foreign.length ? say` ${capital(count(foreign.length, '', '').trim())} ${foreign.length === 1 ? 'comes' : 'come'} from files that aren’t part of the system: ${list([...new Map(foreign.map((i) => [basename(i.library).toLowerCase(), ref(basename(i.library), [i.id])])).values()], 3)}.` : ''}`);
    if (table('native').importCaveats(borrowed.map((i) => ({ library: i.library, name: i.entryPoint }))).goRuntime) out.push(['It looks like a Go program. Those find most of the system functions they need while running, so little of it shows here.']);
  }
  if (!told) {
    const addresses = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e));
    if (addresses.length) out.push(say`It mentions ${list(addresses.map((e) => ref(e.value, [e.id])), 3)}.`);
  }
  return out;
}

export { whereOf, type StudioNode };
