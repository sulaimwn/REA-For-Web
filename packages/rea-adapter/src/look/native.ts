// A map of a program made of machine code, from the file alone: its functions, what each one calls, what they borrow from
// the system, and the addresses, files and settings they name. No Ghidra, no server, and nothing is run.
import type { StudioNode, StudioProject } from '@rea-studio/schema';
import { assessEndpoints } from '../heuristics.js';
import { isTellingString, STRING_LIMITATION, stringNode, stringUse } from '../program-strings.js';
import { follow, type Graph } from './follow.js';
import { Areas, type Borrowed, type Image } from './image.js';
import { classTables, methodNames } from './classes.js';
import { goFunctions, goName } from './go.js';
import { goModule, librariesInside } from './inside.js';
import { findMain } from './main.js';
import { madeWith } from './made-with.js';
import { aboutFrom, Draft, found, seenBy, type LookedAt } from './program.js';
import { readableSymbol } from './symbols.js';
import { textAt, textsIn } from './texts.js';

/** A big browser has half a million functions. A map holds the ones that say the most about the program. */
const MOST = { offers: 20_000, functions: 5_000, imports: 6_000, texts: 1_500 };
const hex = (n: number) => n.toString(16).padStart(8, '0');

/** Null when it's for a processor this can't read, or holds no code. */
export function mapOfImage(image: Image, bytes: Uint8Array, app: LookedAt): StudioProject | null {
  if (!image.cpu || !image.areas.some((a) => a.runs && a.bytes.length > 0)) return null;
  // The tables of a program's classes also say where functions start that nothing calls directly.
  const classes = classTables(image);
  for (const c of classes) for (const at of c.methods) image.starts.add(at);
  const go = goFunctions(image);
  if (go) for (const [at, name] of go) { image.starts.add(at); if (!image.names.has(at)) image.names.set(at, name); }
  const graph = follow(image);
  if (!graph.starts.length) return null;
  const symbols = image.names.size;
  if (classes.length) { const used = new Set([...graph.names.values()].flatMap((s) => [...s])); for (const [at, name] of methodNames(classes, used, image.cpu === 'x86' ? 4 : 8)) if (!image.names.has(at)) image.names.set(at, name); }
  const by = madeWith(image, bytes) ?? (go ? 'Go' : null);
  const areas = new Areas(image.areas);
  const d = new Draft(app);
  const seen = { evidence: [d.seen], origin: seenBy('Found by reading the program’s code from end to end.') };
  d.nodes.push({ ...seen, id: 'program', kind: 'file', label: app.name, path: '', fileKind: 'other', bytes: bytes.length, parseStatus: null, analysisIssue: null });

  // --- what the code borrows
  const borrowedId = (b: Borrowed) => `import:${b.library}!${b.name}`;
  const imports = new Map<string, Borrowed>();
  for (const b of image.borrowed) if (imports.size < MOST.imports && !imports.has(borrowedId(b))) imports.set(borrowedId(b), b);
  for (const [id, { library, name }] of imports) d.nodes.push({ ...seen, id, kind: 'native-import', label: library ? `${library}!${name}` : name, library, entryPoint: name, managedName: null, callingConvention: null, charSet: null });

  for (const { name, version } of librariesInside(image)) d.nodes.push({ evidence: [{ ...d.seen, state: 'inferred', confidence: 'high' }], origin: seenBy('It leaves its name in every program that has its code.'), id: `package:${name}`, kind: 'package', label: name, name, version, path: '', main: null });

  // --- the texts it names, and those that say something without anyone seen to use them
  const texts = new Map<number, string>();
  const users = new Map<string, Set<number>>();
  const runs = by === 'Rust' || by?.startsWith('Go') ? Float64Array.from(new Set([...graph.names.values()].flatMap((s) => [...s]))).sort() : null;
  const textOf = (at: number) => { let text = texts.get(at); if (text === undefined) texts.set(at, text = textFrom(areas, image, at, runs ? nextAfter(runs, at) : undefined) ?? ''); return text; };
  // Where texts run into each other, "https://" is easily read on into the next one.
  const isTelling = (text: string) => isTellingString(text) && !(runs && /^\w+:\/\/(?![^\s/?#]*\w\.\w|localhost)/u.test(text));
  for (const [fn, places] of graph.names) for (const at of places) {
    const text = textOf(at);
    if (text && isTelling(text)) { const all = users.get(text); if (all) all.add(fn); else users.set(text, new Set([fn])); }
  }
  // One that no function was seen to name has to end in a zero, unless this language writes none: bytes of a certificate run on.
  for (const area of areas) if (!area.runs) for (const { text, isWhole } of textsIn(area)) if ((isWhole || runs) && !users.has(text) && users.size < MOST.texts && isTelling(text)) users.set(text, new Set());

  // --- which functions to show
  const offered = new Set<number>();
  for (const [name, at] of image.offers ?? []) {
    const i = graph.at(at);
    if (i < 0) continue;
    offered.add(i);
    // What's offered may only jump to the function that does it.
    if (!image.names.has(graph.starts[i]!)) image.names.set(graph.starts[i]!, name);
  }
  const entry = image.entry === null ? -1 : graph.at(image.entry);
  const main = findMain(image, graph, entry, by);
  // A program built from copies of its libraries doesn't name its module, but the copies are kept inside that.
  const module = go ? goModule(image) ?? vendored(go) : null;
  if (module) d.nodes.push({ ...seen, id: 'module', kind: 'package', label: module.name, name: module.name, version: module.version, path: '', main: 'main.main' });
  const shown = go ? goShown(graph, image, module?.name ?? null) : graph.starts.length <= MOST.functions ? graph.starts.map((_, i) => i) : telling(graph, image, main ? [main.fn, entry] : [...[...offered].slice(0, 1_000), entry], users);
  const isShown = new Set(shown);
  const readable = (name: string) => readableSymbol(image.format === 'macho' ? name.replace(/^_/u, '') : name);
  const symbolOf = (i: number) => { const name = image.names.get(graph.starts[i]!); return name && readable(name); };
  const offers = image.offers?.size && image.offers.size <= MOST.offers ? [...new Set([...image.offers.keys()].map(readable))].sort() : null;
  const nameOf = (i: number) => symbolOf(i) ?? (i === entry ? 'entry' : `FUN_${hex(graph.starts[i]!)}`);
  const id = (i: number) => `fn:0x${hex(graph.starts[i]!)}`;
  for (const i of shown) {
    const inGo = go ? goName(image.names.get(graph.starts[i]!) ?? '') : null;
    const said = [...new Set([...graph.names.get(i) ?? []].map(textOf).filter(isWords).map((t) => t.replace(/\s+/gu, ' ').trim().slice(0, 160)))].sort((x, y) => says(y) - says(x)).slice(0, 6);
    d.nodes.push({ ...seen, id: id(i), kind: 'native-function', label: inGo?.package ? inGo.name : nameOf(i), address: `0x${hex(graph.starts[i]!)}`, name: inGo?.package ? inGo.name : nameOf(i), entryPoint: i === entry, ...(inGo?.package ? { package: inGo.package } : {}), ...(said.length ? { texts: said } : {}), ...(i === main?.fn ? { startsHere: main.why } : {}), ...(offered.has(i) ? { exported: true } : {}) });
    d.link('program', 'contains', id(i), 'The function is in the program.');
  }
  for (const i of shown) {
    for (const [to, times] of graph.calls.get(i) ?? []) if (isShown.has(to)) d.link(id(i), 'calls', id(to), 'The function’s code calls it.', { callSites: times });
    for (const to of graph.hands.get(i) ?? []) if (isShown.has(to) && !graph.calls.get(i)?.has(to)) d.link(id(i), 'calls', id(to), 'The function’s code hands this one’s address over, for something to call later.', { mechanism: 'address' });
    for (const [what, times] of graph.borrows.get(i) ?? []) if (imports.has(borrowedId(what))) d.link(id(i), 'calls', borrowedId(what), 'The function’s code calls it.', { callSites: times });
  }
  for (const [text, by] of users) {
    const node = stringNode(`text:${text}`, text, d.seen);
    d.nodes.push(node);
    for (const fn of by) if (isShown.has(fn)) { const use = stringUse(id(fn), node, d.seen, 'The function’s code names this text.'); d.edges.set(use.id, use); }
  }
  assessEndpoints(d.nodes);

  const total = graph.starts.length;
  const truncated = graph.truncated || shown.length < total;
  const coverage = truncated ? 'partial' : 'complete';
  const named = shown.filter((i) => image.names.has(graph.starts[i]!)).length;
  const count = (kind: StudioNode['kind']) => d.nodes.filter((n) => n.kind === kind).length;
  const libraries = [...new Set([...imports.values()].map((b) => b.library).filter(Boolean))];
  const { ProductName: product, FileDescription: description, CompanyName: author, ProductVersion, FileVersion } = image.about;
  const name = app.name;
  const project = d.project({
    target: { name, version: (ProductVersion || FileVersion || '').trim().slice(0, 40) || null, format: image.format, appKind: 'native', 
      // Windows shows the description as the program's name: `Notepad`, where the product is all of Windows.
      about: aboutFrom(description && description.length <= 48 ? { product: description, author } : { product, description, author }, name) },
    limitations: [
      'REA had no part in this map. This site read the program’s code by itself.',
      ...(shown.length < total ? [`The program has ${total.toLocaleString('en-US')} functions. This map shows the ${shown.length.toLocaleString('en-US')} that say the most: where it starts, what that leads to, and what reaches outside.`] : []),
      'Calls through pointers and tables are known only when the program runs, so some are missing.', STRING_LIMITATION.replace('REA-reported', 'reported'),
    ],
    truncated,
    findings: [
      { ...found('functions', total, coverage, [`${Math.min(named, symbols)} named by symbols; the rest are FUN_<address> names`]) },
      found('native-imports', count('native-import'), coverage, libraries.length ? [`Libraries: ${libraries.join(', ')}`] : []),
      found('endpoints', count('endpoint'), coverage, ['URLs found as strings in the program']),
      found('storage', count('storage'), coverage, ['Registry paths and data-file names found as strings']),
    ],
  });
  return { ...project, target: { ...project.target, ...(by ? { madeWith: by === 'Rust' && classes.length > 20 ? 'C++ and Rust' : by } : {}), ...(image.needs?.length ? { needs: image.needs } : {}), ...(offers ? { offers } : {}) } };
}

function vendored(go: ReadonlyMap<number, string>): { name: string; version: null } | null {
  for (const name of go.values()) { const at = name.indexOf('/vendor/'); if (at > 0) return { name: name.slice(0, at), version: null }; }
  return null;
}

/** Of a Go program: its own functions, nearest to the start first, and the ones of Go and of libraries that they call themselves. */
function goShown(graph: Graph, image: Image, module: string | null): number[] {
  const packageOf = (i: number) => goName(image.names.get(graph.starts[i]!) ?? '').package;
  const isOwn = (i: number) => { const p = packageOf(i); return p === 'main' || (module !== null && !p.includes('/vendor/') && (p === module || p.startsWith(`${module}/`))); };
  const own = new Set(graph.starts.flatMap((_, i) => (isOwn(i) ? [i] : [])));
  const next = (i: number) => [...graph.calls.get(i)?.keys() ?? [], ...graph.hands.get(i) ?? []];
  const start = graph.starts.findIndex((at) => image.names.get(at) === 'main.main');
  const near = new Set(start >= 0 ? [start] : []);
  for (const i of near) for (const to of next(i)) if (own.has(to)) near.add(to);
  const kept = new Set([...near, ...own].slice(0, MOST.functions * 0.7));
  for (const i of [...kept]) for (const to of next(i)) if (kept.size < MOST.functions && packageOf(to)) kept.add(to);
  return [...kept].sort((a, b) => a - b);
}

function nextAfter(list: Float64Array, x: number): number {
  let [low, high] = [0, list.length];
  while (low < high) { const middle = (low + high) >> 1; if (list[middle]! > x) high = middle; else low = middle + 1; }
  return list[low] ?? Infinity;
}

/** Something a person wrote for a person, rather than `%s` or the name of a setting. */
const isWords = (text: string) => text.length >= 4 && /[A-Za-z]{3}/u.test(text) && !/^[\s%\w.*-]{0,5}$/u.test(text);
/** How much a text says about the code that names it: a sentence says more than a word, and a word more than a list of letters. */
const says = (text: string) => Math.min(6, text.trim().split(/\s+/u).length) + (/%[a-z]/iu.test(text) ? -0.5 : 0) + (/^[\w.:/\\-]+$/u.test(text) && text.length > 40 ? -2 : 0) + (/(?:error|fail|cannot|can't|unable|invalid|could not)/iu.test(text) ? 1 : 0);

/** The text at a place the code names, or the one that place points to: `const char *home = "https://…"`. */
function textFrom(areas: Areas, image: Image, at: number, until?: number): string | null {
  const area = areas.at(at);
  if (!area || area.runs) return null;
  const here = textAt(area, at, until);
  if (here !== null && here.length > 3) return here;
  const p = at - area.from;
  const size = image.cpu === 'x86' ? 4 : 8;
  if (p % size || p + size > area.bytes.length) return here;
  const v = new DataView(area.bytes.buffer, area.bytes.byteOffset, area.bytes.byteLength);
  // A program that's put anywhere keeps its addresses in a list. The number in the place itself counts from somewhere else.
  const to = image.points?.get(at) ?? (image.format === 'elf' && !image.isFixed ? 0 : size === 4 ? v.getUint32(p, true) : Number(v.getBigUint64(p, true) - (image.lift ?? 0n)));
  const there = to ? areas.at(to) : null;
  return (there && !there.runs ? textAt(there, to) : null) ?? here;
}

/** The functions that say the most about a program that has too many: near its start, reaching outside, naming things, and used everywhere. */
function telling(graph: Graph, image: Image, start: number[], users: ReadonlyMap<string, ReadonlySet<number>>): number[] {
  const from = start.filter((i) => i >= 0);
  const kept = new Set<number>();
  const take = (all: Iterable<number>, most: number) => { let n = 0; for (const i of all) { if (n >= most || kept.size >= MOST.functions) return; if (!kept.has(i)) { kept.add(i); n++; } } };
  for (const all of users.values()) take(all, 20);
  if (from.length) {
    const way = [...from];
    const seen = new Set(way);
    for (let i = 0; i < way.length && way.length < 1_500; i++) for (const to of [...graph.calls.get(way[i]!)?.keys() ?? [], ...graph.hands.get(way[i]!) ?? []]) if (!seen.has(to)) { seen.add(to); way.push(to); }
    take(way, 1_500);
  }
  const named = graph.starts.flatMap((at, i) => (image.names.has(at) ? [i] : []));
  const callers = new Map<number, number>();
  for (const all of graph.calls.values()) for (const to of all.keys()) callers.set(to, (callers.get(to) ?? 0) + 1);
  take([...graph.borrows].sort((a, b) => b[1].size - a[1].size).map(([i]) => i), 1_800);
  take([...callers].sort((a, b) => b[1] - a[1]).map(([i]) => i), 400);
  take(named.sort((a, b) => (graph.calls.get(b)?.size ?? 0) - (graph.calls.get(a)?.size ?? 0)), MOST.functions);
  take([...graph.calls].sort((a, b) => b[1].size - a[1].size).map(([i]) => i), MOST.functions);
  return [...kept].sort((a, b) => a - b);
}
