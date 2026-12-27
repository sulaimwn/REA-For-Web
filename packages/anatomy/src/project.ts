// Index and names over a StudioProject. No REA types, no DOM.
import type { Evidence, FindingCoverage, StudioEdge, StudioNode, StudioNodeKind, StudioProject } from '@rea-studio/schema';
import type { SourceRange } from './code.js';
import { tableIf } from './tables.js';
import { readableName, readableProject } from './text.js';
import type { Certainty, KindFamily } from './types.js';

export interface ProjectIndex {
  project: StudioProject;
  byId: Map<string, StudioNode>;
  outgoing: Map<string, StudioEdge[]>;
  incoming: Map<string, StudioEdge[]>;
  byKind: Map<StudioNodeKind, StudioNode[]>;
  /** The artifact root `file` node (path ''), which `contains` almost everything. */
  rootId: string | null;
  /** Who read the app, for sentences about what was and wasn't found. */
  reader: Reader;
}

export type Reader = 'REA' | 'this site';
/** A map made in the browser alone (first-look.ts in the adapter) says nothing in REA's name. */
export const readerOf = ({ analysis }: Pick<StudioProject, 'analysis'>): Reader => (analysis.engine.package === 'rea-for-web' ? 'this site' : 'REA');

export function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

export function indexProject(given: StudioProject): ProjectIndex {
  const project = readableProject(given);
  const byId = new Map(project.nodes.map((n) => [n.id, n]));
  const outgoing = new Map<string, StudioEdge[]>();
  const incoming = new Map<string, StudioEdge[]>();
  const byKind = new Map<StudioNodeKind, StudioNode[]>();
  for (const e of project.edges) {
    pushTo(outgoing, e.source, e);
    pushTo(incoming, e.target, e);
  }
  for (const n of project.nodes) pushTo(byKind, n.kind, n);
  const root = project.nodes.find((n) => n.kind === 'file' && n.path === '');
  return { project, byId, outgoing, incoming, byKind, rootId: root?.id ?? null, reader: readerOf(project) };
}

/** What people call the app. Its package can have another name: GitHub Desktop's is `desktop`. */
export const titleOf = ({ target }: Pick<StudioProject, 'target'>): string => readableName(target.about?.productName ?? target.name);

export type NodeOf<K extends StudioNodeKind> = Extract<StudioNode, { kind: K }>;

/** Nodes of one kind, typed. */
export function nodesOf<K extends StudioNodeKind>(ix: Pick<ProjectIndex, 'byKind'>, kind: K): NodeOf<K>[] {
  return (ix.byKind.get(kind) ?? []) as NodeOf<K>[];
}

export const KIND_FAMILY: Record<StudioNodeKind, KindFamily> = {
  process: 'runtime', window: 'runtime', worker: 'runtime', assembly: 'runtime', 'android-component': 'runtime',
  'link-scheme': 'boundary', 'bridge-api': 'boundary', 'ipc-channel': 'boundary', 'ipc-handler': 'boundary', 'native-import': 'boundary',
  'native-addon': 'system', storage: 'system', endpoint: 'system', 'external-member': 'system', 'android-permission': 'system', 'browser-permission': 'boundary',
  package: 'code', file: 'code', module: 'code', 'external-module': 'code', 'bundle-chunk': 'code', 'source-file': 'code',
  'source-map': 'code', 'managed-type': 'code', 'managed-method': 'code', 'native-function': 'code',
  'analysis-gap': 'gap',
};

/** The order parts are listed in when nothing better decides it. Noisy, unfiltered kinds go last. */
export const KIND_ORDER: readonly StudioNodeKind[] = [
  'process', 'android-component', 'window', 'bridge-api', 'ipc-channel', 'ipc-handler', 'link-scheme', 'native-addon', 'worker', 'storage',
  'assembly', 'native-import', 'managed-type', 'managed-method', 'native-function', 'android-permission', 'browser-permission',
  'package', 'file', 'module', 'bundle-chunk', 'external-module', 'external-member', 'source-file', 'endpoint', 'source-map', 'analysis-gap',
];

export function basename(path: string): string {
  const end = path.endsWith('/') ? path.replace(/\/+$/u, '') : path;
  const i = end.lastIndexOf('/');
  return i === -1 ? end : end.slice(i + 1);
}

/** A script on another site, by its file name when it has one, else by its address: `js.stripe.com/v3`. */
function scriptName(address: string): string {
  const plain = address.replace(/^\w+:\/\//u, '').replace(/[?#].*$/u, '').replace(/\/+$/u, '');
  return /\.\w{1,5}$/u.test(basename(plain)) && plain.includes('/') ? basename(plain) : plain;
}

/** What a page finds a bridge under: `window.notesApi`, `window["notes.api"]`. */
export const onWindow = (key: string | null): string => (key === null ? 'window.?' : /^[\w$]+$/u.test(key) ? `window.${key}` : `window["${key}"]`);

/** What a page can call on a bridge. REA also lists the groups functions are kept in, such as `files` for `files.save`. */
export function bridgeFunctions(api: Pick<NodeOf<'bridge-api'>, 'members' | 'readMembers'>): string[] {
  const all = api.readMembers ?? api.members;
  const groups = new Set(all.flatMap((m) => m.split('.').map((_, i, parts) => parts.slice(0, i).join('.'))));
  return all.filter((m) => !groups.has(m));
}

/** The folder part of a path without its trailing slash, or null at the top level. */
export function dirname(path: string): string | null {
  const i = path.lastIndexOf('/');
  return i <= 0 ? null : path.slice(0, i);
}

/** `TinyNotes.NoteStore` → `NoteStore`, keeping compiler-made names such as `<PushAsync>d__0` intact. */
export function shortType(fullName: string): string {
  if (fullName.startsWith('<')) return fullName;
  const i = fullName.lastIndexOf('.');
  // .NET writes `List<T>` as `List\`1`.
  // A class inside another one is written `Outer/Inner` in the program and `Outer.Inner` in its source.
  return (i === -1 ? fullName : fullName.slice(i + 1)).replaceAll('/', '.').replace(/`([1-9])(?!\d)/gu, (_, n: string) => `<${['T', 'U', 'V', 'W'].slice(0, Number(n)).join(', ')}${Number(n) > 4 ? ', …' : ''}>`);
}

/** Short names for classes, with as much of the namespace as it takes to tell apart those that share one: `Settings.ShellPage`. */
export function typeLabels(fullNames: readonly string[]): Map<string, string> {
  const labels = new Map(fullNames.map((name) => [name, shortType(name)]));
  for (let more = 1; more < 5; more++) {
    const by = new Map<string, string[]>();
    for (const [name, label] of labels) pushTo(by, label, name);
    const same = [...by.values()].filter((names) => names.length > 1).flat();
    if (!same.length) break;
    for (const name of same) { const before = name.split('.').slice(0, -1).slice(-more); if (before.length === more) labels.set(name, `${before.join('.')}.${shortType(name)}`); }
  }
  return labels;
}

/** A method the way C# code would write it: `Save()`, the property `Count` for `get_Count`, `new NoteStore()` for a constructor. */
export function memberName(name: string, type: string | null = null): string {
  const of = type ? `${type}.` : '';
  if (name === '.ctor' || name === '<init>') return type ? `new ${type}()` : 'constructor';
  if (name === '.cctor' || name === '<clinit>') return type ? `${type} set-up` : 'static set-up';
  const property = /^(get|set)_(.+)$/u.exec(name);
  return property ? `${property[1] === 'set' ? 'set ' : ''}${of}${property[2]}` : `${of}${name}()`;
}

/** Ghidra's placeholder names for unnamed code (stripped release builds). */
const GENERIC_FUNCTION = /^(thunk_)?(FUN|SUB|LAB)_[0-9a-f]+$/iu;
export const isUnnamedFunction = (n: StudioNode | undefined): boolean => n?.kind === 'native-function' && GENERIC_FUNCTION.test(n.name);

/** An REA endpoint candidate the `endpoint-shape` heuristic judged unlikely (T012). Shown last, never removed. */
export function isUnlikelyEndpoint(n: StudioNode): boolean {
  return n.kind === 'endpoint' && n.assessment?.verdict === 'unlikely';
}

/** The number to show for a finding. Endpoints leave out the unlikely candidates; the notes still give both totals (T078). */
export function findingCount(ix: Pick<ProjectIndex, 'byKind'>, f: FindingCoverage): number {
  return f.category === 'endpoints' ? (ix.byKind.get('endpoint') ?? []).filter((n) => !isUnlikelyEndpoint(n)).length : f.count;
}

/** `new Worker('./job.js')` → `job.js`, for a worker whose file isn't in the app. Null when the code works the name out. */
export function workerFile(n: NodeOf<'worker'>): string | null {
  const file = /^(?:new (?:Shared)?Worker|[\w.]*serviceWorker\.register)\(\s*(['"`])([^'"`$]+)\1/u.exec(n.expression ?? '')?.[2];
  return file ? basename(file) : null;
}

/** A short, human name for a node. REA labels are sometimes internal (e.g. `BrowserWindow@6:14-13:4`). */
/** Events and requests between apps go by a name of Android's: `android.intent.action.SCREEN_OFF`. */
const isAction = (n: StudioNode) => n.kind === 'external-member' && (n.feature === 'events' || n.feature === 'handoffs');

export function displayName(n: StudioNode): string {
  switch (n.kind) {
    case 'ipc-channel':
      return n.channel ?? `${n.channelExpression ?? '?'} (name not read)`;
    case 'ipc-handler':
      return n.channel ?? `${n.channelExpression ?? '?'} (name not read)`;
    case 'window':
      return `Window in ${basename(n.sourcePath)}`;
    case 'process':
      return basename(n.path) || n.path;
    case 'bridge-api':
      return onWindow(n.apiKey);
    case 'storage':
      return n.name ?? 'key not resolved';
    case 'worker':
      return n.resolvedPath ? basename(n.resolvedPath) : workerFile(n) ?? (n.expression && n.expression.length > 48 ? `${/^new (?:Shared)?Worker/u.exec(n.expression)?.[0] ?? 'worker'}(…)` : n.expression ?? 'worker');
    case 'link-scheme':
      return n.scheme ? `${n.scheme}://` : `${n.schemeExpression ?? '?'} (name not read)`;
    case 'file':
      // A website's root is its page; show the URL (T021).
      return n.path === '' ? (/^https?:\/\//u.test(n.label) ? n.label : 'the whole app') : /^https?:\/\//u.test(n.path) ? scriptName(n.path) : basename(n.path);
    case 'endpoint':
      return n.value.trim() === '' ? '(blank value)' : n.value;
    case 'analysis-gap':
      return basename(n.path) || n.label;
    case 'source-file':
    case 'module':
    case 'native-addon':
    case 'bundle-chunk':
      return basename(n.path);
    case 'source-map':
      return n.path ? basename(n.path) : n.label;
    case 'external-module':
      return n.specifier || '(name not resolved)';
    case 'package':
      return n.name;
    case 'assembly':
      return n.name;
    case 'managed-type':
      return shortType(n.fullName);
    case 'managed-method':
      return memberName(n.name, shortType(n.declaringType)).replace(/\(\)$/u, '');
    case 'native-import': {
      // Borrowed by its number, which for a few of Windows' own libraries everybody knows.
      const number = /^#(\d+)$/u.exec(n.entryPoint)?.[1];
      return (number && tableIf('native')?.ORDINAL_NAMES[n.library.toLowerCase()]?.[Number(number)]) || n.entryPoint;
    }
    case 'external-member':
      // What makes a package's code run: `build()`, `node install.js`.
      if (n.feature === 'events' && /^(?:call|run):|^(?:load|(?:pre|post)?install)$/u.test(n.name)) return n.label;
      if (isAction(n)) return n.name.replace(/^android\.(?:\w+\.)*/u, '');
      // Android keeps some of the phone's lists behind a fixed value rather than a method.
      return n.feature !== undefined && /^[A-Z][A-Z\d_]+$/u.test(n.name) ? `${n.declaringType ? `${shortType(n.declaringType)}.` : ''}${n.name}` : memberName(n.name, n.declaringType ? shortType(n.declaringType) : null);
    case 'native-function':
      return n.name;
    case 'android-component':
      return shortType(n.className).replaceAll('$', '.');
    case 'android-permission':
      return n.name.replace(/^android\.permission\./u, '');
    case 'browser-permission':
      return n.name;
  }
}

const listOf = (evidence: readonly Evidence[] | Evidence) => (Array.isArray(evidence) ? (evidence as readonly Evidence[]) : [evidence as Evidence]);
/** The first exact place, if REA recorded one. */
export function exactly(evidence: readonly Evidence[] | Evidence): SourceRange | null {
  for (const { location } of listOf(evidence)) if (location?.kind === 'source-range') return location;
  return null;
}
/** `src/main.js:17`, or the file alone, or null when REA recorded no place. For packed code, where it was written. */
export function whereOf(evidence: readonly Evidence[] | Evidence): string | null {
  const at = exactly(evidence);
  if (at) return `${(at.original ?? at).file}:${(at.original ?? at).start.line}`;
  return listOf(evidence).find((e) => e.location)?.location?.file ?? null;
}

/** A step's place and how sure it is, from the record behind it. */
export function seenAt(evidence: readonly Evidence[] | Evidence): { where: string | null; range?: SourceRange } {
  const at = exactly(evidence);
  return { where: whereOf(evidence), ...(at ? { range: at } : {}) };
}

/** The line alone, for where the file is named already: `:17`. Packed code came from many files, so there it's `menu.ts:84`. */
export function lineOf(evidence: readonly Evidence[] | Evidence): string | null {
  const at = exactly(evidence);
  return at && (at.original ? `${basename(at.original.file)}:${at.original.start.line}` : `:${at.start.line}`);
}
/** A place in a file that isn't named yet: `main.js:17`, or `menu.ts:84` in packed code. */
export const spotIn = (file: string, evidence: readonly Evidence[] | Evidence): string => { const line = lineOf(evidence); return line === null ? file : line.startsWith(':') ? file + line : line; };

/** An address as it's shown: https is the norm and left out, anything else is worth seeing. */
export const shownAddress = (value: string) => value.replace(/^https:\/\//u, '');

/** What this site read in the app's code itself, step by step, rather than guessed from how something looks. */
const READ_IN_CODE = new Set(['code-reading', 'handler-reach']);
/** What's plain to see in the app's files, such as a page's script tag. */
const SEEN_IN_FILES = 'first-look';
/** Something this site guessed, rather than read. */
export const isGuess = ({ origin }: Pick<StudioNode, 'origin'>): boolean => origin.source !== 'rea' && !READ_IN_CODE.has(origin.heuristic) && origin.heuristic !== SEEN_IN_FILES;

export function certaintyOf(e: StudioEdge): Certainty {
  if (isGuess(e)) return 'heuristic';
  if (e.origin.source !== 'rea' && e.origin.heuristic !== SEEN_IN_FILES) return 'inferred';
  return e.evidence.state === 'observed' ? 'observed' : 'inferred';
}

const RANK: Record<Certainty, number> = { observed: 0, inferred: 1, heuristic: 2 };
/** Several edges for one link: the strongest one decides how it's drawn. */
export const strongest = (list: readonly Certainty[]): Certainty => list.reduce((a, b) => (RANK[b] < RANK[a] ? b : a), 'heuristic' as Certainty);
/** Several steps in a row: the chain is only as sure as its weakest step. */
export const weakest = (list: readonly Certainty[]): Certainty => list.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'observed' as Certainty);

/**
 * Node ids carry a 64-digit digest: of the node itself, or of the whole app in front of a readable name.
 * The short form keeps 8 digits of the one and drops the other, for links and for models to quote.
 */
export const shortId = (id: string) => /^jag_node_([0-9a-f]{8})[0-9a-f]{56}$/u.exec(id)?.[1] ?? (id.replace(/^[a-z-]+:[0-9a-f]{64}:/u, '') || id);

export interface IdCodec {
  short(id: string): string;
  /** The full id for a short or full one, or null when it names nothing in this project. */
  full(text: string | null | undefined): string | null;
}

/** Short ids for one project. Where two nodes would share one, both keep their full ids. */
export function idCodec(ix: Pick<ProjectIndex, 'byId'>): IdCodec {
  let shorts: Map<string, string | null> | null = null;
  const all = () => {
    if (shorts) return shorts;
    shorts = new Map();
    for (const id of ix.byId.keys()) {
      const s = shortId(id);
      shorts.set(s, shorts.has(s) ? null : id);
    }
    return shorts;
  };
  return {
    short: (id) => (all().get(shortId(id)) === id ? shortId(id) : id),
    full: (text) => (!text ? null : ix.byId.has(text) ? text : all().get(text) ?? null),
  };
}
