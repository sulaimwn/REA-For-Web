// The app's own JavaScript, laid out file by file from REA's output: its functions and what is written in each one,
// its variables, and what it imports and exports. names.ts works out from this what a name in the code stands for.
//
// The semantic graph has the place of every function, call, variable and read, and ties them together; the
// application graph has the imports and exports between files. Nothing is parsed here.
import { toLocation } from './evidence.js';
import type { ReaEvidence, ReaGraph, ReaProps, ReaSemanticGraph, ReaSemanticNode, ReaSemanticRelation } from './rea-types.js';
import { str, strings } from './read.js';

interface Point { line: number; column: number }
export interface Place { file: string; start: Point; end: Point }

/** A function, method or class. */
export interface Fn {
  name: string | null;
  kind: 'function' | 'method' | 'class';
  at: Place;
  /** The function it is written in, if any, and the ones written in it. */
  outer: Fn | null;
  inner: Fn[];
  /** The calls and reads in it, without those of the functions inside it. */
  written: ReaSemanticNode[];
  loadedHere: Import[];
}

/** One import, as far as it says what a name stands for. */
export interface Import {
  /** REA's node for what it leads to. */
  target: string;
  specifier: string;
  /** The file in the app it leads to. Null for anything else: `fs`, a package that isn't shipped, a `.node` add-on. */
  file: string | null;
  /** What it takes: `['app']` for `const { app } = require('electron')`, nothing for the whole module. */
  members: string[];
  at: Place;
}

export interface Variable {
  name: string;
  at: Place;
  /** Declared for the whole file rather than inside a function. */
  shared: boolean;
  /** How REA says it is declared: `variable`, `function`, `class`, `parameter`, `import`, … */
  declared: string | null;
  /** Where it is given something again later on: `save = other`. */
  givenAgain: Place[];
  /** `const { mkdirSync } = fs`: the variable and members it was taken from. */
  takenFrom: Member[];
  /** `db = new Database(file)`: the calls it is given the result of. */
  madeBy: Call[];
}
interface Member { of: string; members: string[] }

/** `this.db = new Database(file)` in a class: the place of `this.db`, and of what is read on the other side. */
export interface FieldSet { at: Place; given: Place[] }

export interface Call { at: Place; isNew: boolean; /** The functions of the same file REA worked out it runs. */ runs: Fn[] }

/** A name the code reads, with the members after it: `saveNote`, `fs.writeFileSync`, `require('fs').rmSync`, `this.write`. */
export interface Read { at: Place; name: string; members: string[]; of: { variable: Variable } | { loaded: Import } | 'this' | 'unknown' }
export interface Body { reads: Read[]; calls: Call[]; /** The innermost call that runs what a read stands for. */ callOf: Map<Read, Call> }

/** `isModule`: written with `export`, not `exports.save = …`. */
export interface Export { name: string; localName: string | null; isModule: boolean; at: Place }

export interface CodeFile {
  /** How many facts REA kept about it. */
  size: number;
  /** In reading order. */
  fns: Fn[];
  /** The calls and reads outside any function, and what is loaded there without a name. */
  written: ReaSemanticNode[];
  loadedHere: Import[];
  /** By REA's id for them, in reading order, and by name in reading order. */
  variables: Map<string, Variable>;
  variablesInOrder: Variable[];
  variablesByName: Map<string, Variable[]>;
  /** By the name the file gives them. */
  imports: Map<string, Import[]>;
  exports: Map<string, Export[]>;
  /** Exports that come straight from another module, by exported name; `*` for `export * from`. */
  passedOn: Map<string, Import[]>;
}
/** Where code is written: in a function, or in a file outside any function. */
export type Owner = Fn | CodeFile;
export const isFile = (owner: Owner): owner is CodeFile => 'fns' in owner;

export const compare = (a: Point, b: Point) => a.line - b.line || a.column - b.column;
export const within = (outer: Place, inner: Place) => outer.file === inner.file && compare(outer.start, inner.start) <= 0 && compare(inner.end, outer.end) <= 0;
export const samePlace = (a: Place, b: Place) => within(a, b) && within(b, a);
/** Reading order, with the longer of two things that start together first. */
export const inOrder = (a: { at: Place }, b: { at: Place }) => compare(a.at.start, b.at.start) || compare(b.at.end, a.at.end);

/** Where a list in reading order first has something that starts at a point or after it. */
export function startingFrom(list: readonly { at: Place }[], p: Point): number {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (compare(list[middle]!.at.start, p) < 0) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** What a list in reading order has in a place. */
export function inPlace<T extends { at: Place }>(list: readonly T[], at: Place): T[] {
  const out: T[] = [];
  for (let i = startingFrom(list, at.start); i < list.length && compare(list[i]!.at.start, at.end) < 0; i++) if (within(at, list[i]!.at)) out.push(list[i]!);
  return out;
}

/** The read that says what a call runs: the first thing in it, give or take `new` and a bracket, as in `new Store()` and `(0, fs.stat)()`. */
export function calleeOf(reads: readonly Read[], call: Call): Read | undefined {
  const read = reads[startingFrom(reads, call.at.start)];
  if (!read || read.at.start.line !== call.at.start.line || read.at.start.column - call.at.start.column > 5) return undefined;
  return within(call.at, read.at) && !samePlace(call.at, read.at) ? read : undefined;
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

const pointOf = (p: { line?: number; column?: number } | undefined): Point | null =>
  typeof p?.line === 'number' && typeof p.column === 'number' ? { line: p.line, column: p.column } : null;
function placeOf(n: ReaSemanticNode): Place | null {
  const file = n.identity?.module_path;
  const start = pointOf(n.identity?.source_range?.start);
  const end = pointOf(n.identity?.source_range?.end);
  return typeof file === 'string' && start && end ? { file, start, end } : null;
}
export function placeIn(e: ReaEvidence | null | undefined): Place | null {
  const l = toLocation(e?.location);
  return l?.kind === 'source-range' ? { file: l.file, start: l.start, end: l.end } : null;
}

const roleOf = (n: ReaSemanticNode) => str(n.identity as ReaProps | null | undefined, 'role_key') ?? '';
const isCall = (n: ReaSemanticNode) => n.kind === 'call-site' && roleOf(n).startsWith('call:');
/** `reference:15:read:app` → `app`. */
const nameRead = (n: ReaSemanticNode) => /^reference:\d+:read:(.+)$/u.exec(roleOf(n))?.[1] ?? null;
const membersOf = (n: ReaSemanticNode) => strings(n.properties, 'property_path');
const isMemberRead = (n: ReaSemanticNode) => n.properties?.['operation_kind'] === 'read' && membersOf(n).length > 0;
/** `this.write`: no name in front of the member, and exactly the room `this` takes. */
const startsWithThis = (at: Place, members: string[]) => at.start.line === at.end.line && at.end.column - at.start.column === ['this', ...members].join('.').length;

/** The class `this` is an object of. In a method of some other object written out inside a class, `this` is that object. */
export function classAround(owner: Owner): Fn | null {
  let fn = isFile(owner) ? null : owner;
  while (fn && fn.kind !== 'class') fn = fn.kind === 'method' && fn.outer?.kind !== 'class' ? null : fn.outer;
  return fn;
}

export class AppCode {
  private readonly files = new Map<string, CodeFile>();
  private readonly fnOf = new Map<ReaSemanticNode, Fn>();
  private readonly callOf = new Map<ReaSemanticNode, Call>();
  private readonly variableOf = new Map<ReaSemanticNode, Variable>();
  /** What a read reads: a variable, or a member of one. */
  private readonly variableRead = new Map<ReaSemanticNode, Variable>();
  private readonly memberRead = new Map<ReaSemanticNode, Member>();
  private readonly fieldSetOf = new Map<ReaSemanticNode, FieldSet>();
  private readonly fields = new Map<Fn, Map<string, FieldSet[]>>();
  private readonly bodies = new Map<Owner, Body>();

  /** Null when REA kept no semantic graph, or one that was cut in a way that can't be tied to a file. The map is fine without it, so a damaged one is no reason to stop either. */
  static from(semantic: ReaSemanticGraph | null | undefined, graph: ReaGraph): AppCode | null {
    if (!semantic || !Array.isArray(semantic.nodes) || !Array.isArray(semantic.relations) || semantic.nodes.some((n) => typeof n?.node_id !== 'string')) return null;
    const byId = new Map(semantic.nodes.map((n) => [n.node_id, n]));
    // REA keeps a relation only when it kept both ends, so a loose end means the graph was trimmed after REA wrote it.
    if (semantic.relations.some((r) => !byId.has(r?.source_node_id) || !byId.has(r?.target_node_id))) return null;
    // REA 7 stops at a number of facts for the whole app. Some file is then half read, and it doesn't say which one.
    const limits = Array.isArray(semantic.coverage?.limits) ? semantic.coverage.limits : [];
    const limit = (name: string) => limits.find((l) => l?.name === name)?.value ?? Infinity;
    if (semantic.nodes.length >= limit('semantic_graph_node_ceiling')) return null;
    return new AppCode(semantic.nodes, semantic.relations, byId, graph, limit('semantic_graph_file_node_ceiling'));
  }

  private constructor(
    nodes: ReaSemanticNode[], relations: ReaSemanticRelation[], byId: ReadonlyMap<string, ReaSemanticNode>, graph: ReaGraph,
    /** REA stops reading a file at this many facts. */
    private readonly fullAt: number,
  ) {
    this.readFunctions(nodes);
    for (const n of nodes) this.sortIntoFile(n, byId);
    for (const n of nodes) {
      // The first definition is where it's declared; each one after that gives it something else.
      const [, id, nth] = /^definition:(.+):(\d+)$/u.exec(roleOf(n)) ?? [];
      const variable = id && this.files.get(n.identity?.module_path ?? '')?.variables.get(id);
      if (!variable) continue;
      const at = placeOf(n);
      if (nth === '0') variable.declared = n.label ?? null;
      else if (at) variable.givenAgain.push(at);
    }
    for (const f of this.files.values()) {
      f.variablesInOrder = [...f.variables.values()].sort(inOrder);
      for (const v of f.variablesInOrder) push(f.variablesByName, v.name, v);
    }
    for (const r of relations) this.tie(r.relation, byId.get(r.source_node_id)!, byId.get(r.target_node_id)!);
    this.readImports(graph);
    this.readExports(graph);
  }

  private readFunctions(nodes: ReaSemanticNode[]) {
    for (const n of nodes) {
      const kind = n.kind === 'function' ? /^callable:callable:(\w+):/u.exec(roleOf(n))?.[1] : undefined;
      const at = kind ? placeOf(n) : null;
      if (!at) continue;
      const fn: Fn = { name: str(n.properties, 'name'), kind: kind === 'class' || kind === 'method' ? kind : 'function', at, outer: null, inner: [], written: [], loadedHere: [] };
      this.fnOf.set(n, fn);
      this.file(at.file).fns.push(fn);
    }
    for (const { fns } of this.files.values()) {
      fns.sort(inOrder);
      const open: Fn[] = [];
      for (const fn of fns) {
        while (open.length > 0 && !within(open.at(-1)!.at, fn.at)) open.pop();
        fn.outer = open.at(-1) ?? null;
        fn.outer?.inner.push(fn);
        open.push(fn);
      }
    }
  }

  private sortIntoFile(n: ReaSemanticNode, byId: ReadonlyMap<string, ReaSemanticNode>) {
    const path = n.identity?.module_path;
    if (typeof path !== 'string') return;
    const f = this.file(path);
    f.size++;
    const at = placeOf(n);
    if (!at) return;
    const id = /^binding:(.+)$/u.exec(roleOf(n))?.[1];
    if (id) {
      const variable: Variable = { name: id.slice(id.lastIndexOf(':') + 1), at, shared: id.startsWith('scope:program:'), declared: null, givenAgain: [], takenFrom: [], madeBy: [] };
      this.variableOf.set(n, variable);
      f.variables.set(id, variable);
    } else if (isCall(n) || nameRead(n) !== null || isMemberRead(n)) {
      if (isCall(n)) this.callOf.set(n, { at, isNew: n.label === 'construct', runs: [] });
      this.writtenIn(n, f, byId).written.push(n);
    } else if (n.properties?.['operation_kind'] === 'write' && membersOf(n).length === 1 && startsWithThis(at, membersOf(n))) {
      const cls = classAround(this.writtenIn(n, f, byId));
      if (!cls) return;
      const set: FieldSet = { at, given: [] };
      this.fieldSetOf.set(n, set);
      const known = this.fields.get(cls) ?? new Map<string, FieldSet[]>();
      this.fields.set(cls, known);
      push(known, membersOf(n)[0]!, set);
    }
  }

  private writtenIn(n: ReaSemanticNode, f: CodeFile, byId: ReadonlyMap<string, ReaSemanticNode>): Owner {
    const fn = n.function_node_id ? byId.get(n.function_node_id) : undefined;
    return (fn && this.fnOf.get(fn)) ?? f;
  }

  private tie(relation: string, from: ReaSemanticNode, to: ReaSemanticNode) {
    const variable = this.variableOf.get(to);
    const call = this.callOf.get(from);
    const member = from.kind === 'property-slot' ? { of: str(from.properties, 'object_binding_id') ?? '', members: membersOf(from) } : null;
    if (relation === 'reads' && this.variableOf.has(from)) this.variableRead.set(to, this.variableOf.get(from)!);
    else if (relation === 'reads-property' && member) this.memberRead.set(to, member);
    else if (relation === 'destructures' && member && variable) variable.takenFrom.push(member);
    else if (relation === 'calls' && call && this.fnOf.has(to)) call.runs.push(this.fnOf.get(to)!);
    else if (relation === 'aliases' && call && variable) variable.madeBy.push(call);
    else if (relation === 'defines' && placeOf(from)) this.fieldSetOf.get(to)?.given.push(placeOf(from)!);
  }

  private readImports(graph: ReaGraph) {
    const kindOf = new Map(graph.nodes.map((n) => [n.node_id, n.kind]));
    for (const e of graph.edges) {
      const p = e.properties;
      // Most imports are listed twice. This is the one that has the name it gets in the file; `import('x')` has only the other.
      const isLink = e.relation === 'imports' && (str(p, 'module_link_kind') !== null || str(p, 'kind') === 'dynamic-import');
      const at = isLink ? placeIn(e.evidence) : null;
      if (!at) continue;
      const members = strings(p, 'imported_path');
      const from: Import = {
        target: e.target_node_id, specifier: str(p, 'specifier') ?? '', at,
        file: kindOf.get(e.target_node_id) === 'native-addon' ? null : str(p, 'resolved_path'),
        members: (members.length > 0 ? members : [str(p, 'imported_name') ?? '*']).filter((m) => m !== '*'),
      };
      const exported = str(p, 'exported_name');
      const local = str(p, 'local_name');
      if (exported !== null) push(this.file(at.file).passedOn, exported, from);
      else if (local !== null) push(this.file(at.file).imports, local, from);
      else this.ownerOf(at).loadedHere.push(from);
    }
  }

  private readExports(graph: ReaGraph) {
    for (const n of graph.nodes) {
      if (n.kind !== 'javascript-module') continue;
      for (const o of n.observations ?? []) {
        const name = str(o.properties, 'exported_name');
        const at = str(o.properties, 'semantic_role') === 'export-binding' ? placeIn(o.evidence) : null;
        if (name !== null && at) push(this.file(at.file).exports, name, { name, localName: str(o.properties, 'local_name'), isModule: str(o.properties, 'relationship_kind') === 'export', at });
      }
    }
  }

  /** Where a class fills in one of its objects' fields: `this.db = …`. */
  fieldSets(cls: Fn, name: string): readonly FieldSet[] {
    return this.fields.get(cls)?.get(name) ?? [];
  }

  file(path: string): CodeFile {
    let f = this.files.get(path);
    if (!f) {
      f = { size: 0, fns: [], written: [], loadedHere: [], variables: new Map(), variablesInOrder: [], variablesByName: new Map(), imports: new Map(), exports: new Map(), passedOn: new Map() };
      this.files.set(path, f);
    }
    return f;
  }

  /** False when REA stopped before the end of a file, so that part of what it does may be missing. */
  isWhole(path: string): boolean {
    return this.file(path).size < this.fullAt;
  }

  /** The innermost function a place is written in, or its file. */
  ownerOf(at: Place): Owner {
    const f = this.file(at.file);
    // One column on, so that a function starting right there counts too.
    let fn: Fn | null = f.fns[startingFrom(f.fns, { line: at.start.line, column: at.start.column + 1 }) - 1] ?? null;
    while (fn && !within(fn.at, at)) fn = fn.outer;
    return fn ?? f;
  }

  /** The functions written in a place, without the ones inside those. */
  functionsIn(at: Place): Fn[] {
    const found = new Set(inPlace(this.file(at.file).fns, at));
    return [...found].filter((fn) => !fn.outer || !found.has(fn.outer));
  }

  /** The reads and calls of a function, or of a file outside its functions, in reading order. */
  body(owner: Owner): Body {
    const known = this.bodies.get(owner);
    if (known) return known;
    const calls: Call[] = [];
    const starts = new Map<string, { facts: ReaSemanticNode[]; loaded?: Import }>();
    const startingAt = ({ start }: Place) => {
      const key = `${start.line}:${start.column}`;
      let here = starts.get(key);
      if (!here) starts.set(key, here = { facts: [] });
      return here;
    };
    for (const n of owner.written) {
      const call = this.callOf.get(n);
      if (call) calls.push(call);
      else startingAt(placeOf(n)!).facts.push(n);
    }
    for (const load of owner.loadedHere) startingAt(load.at).loaded = load;
    const reads = [...starts.values()].flatMap(({ facts, loaded }) => this.readFrom(facts, loaded) ?? []).sort(inOrder);
    const body: Body = { reads, calls: calls.sort(inOrder), callOf: new Map() };
    // Longer calls come first, so the innermost one is what's left: `fs.stat(p)` rather than `fs.stat(p).then(done)`.
    for (const c of body.calls) {
      const callee = calleeOf(reads, c);
      if (callee) body.callOf.set(callee, c);
    }
    this.bodies.set(owner, body);
    return body;
  }

  /** Several facts can start in one place: `fs`, `fs.promises.stat` and the `then` behind its call. This is what the code reads there. */
  private readFrom(facts: ReaSemanticNode[], loaded: Import | undefined): Read | null {
    const chains = facts.filter(isMemberRead).sort((a, b) => compare(placeOf(a)!.end, placeOf(b)!.end));
    const known = chains.filter((n) => this.memberRead.has(n)).at(-1);
    if (known) {
      const at = placeOf(known)!;
      const { of, members } = this.memberRead.get(known)!;
      const variable = this.file(at.file).variables.get(of);
      return { at, name: members.at(-1) ?? '', members, of: variable ? { variable } : 'unknown' };
    }
    const first = chains[0];
    const at = first && placeOf(first)!;
    if (loaded) {
      const members = at && within(at, loaded.at) ? membersOf(first) : [];
      return { at: members.length > 0 ? at! : loaded.at, name: members.at(-1) ?? '', members, of: { loaded } };
    }
    const bare = facts.find((n) => nameRead(n) !== null);
    const variable = bare && this.variableRead.get(bare);
    if (bare && (variable || !first)) return { at: placeOf(bare)!, name: nameRead(bare)!, members: [], of: variable ? { variable } : 'unknown' };
    // `Object.defineProperty` is of nothing in the file, but its name still says something.
    return first ? { at: at!, name: membersOf(first).at(-1)!, members: membersOf(first), of: !bare && startsWithThis(at!, membersOf(first)) ? 'this' : 'unknown' } : null;
  }
}
