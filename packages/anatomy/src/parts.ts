// Parts: the things a reader would point at. One JavaScript file is a `process`, a `file` and a `module`
// in REA's graph; here it's one part, with one name and one set of links.
import type { StudioEdge, StudioNode } from '@rea-studio/schema';
import { basename, certaintyOf, dirname, displayName, exactly, isUnlikelyEndpoint, KIND_FAMILY, KIND_ORDER, nodesOf, pushTo, strongest, whereOf, type ProjectIndex } from './project.js';
import { table } from './tables.js';
import type { Part, PartLink } from './types.js';
import { relationWords, typeName } from './words.js';

export interface PartIndex {
  parts: Part[];
  /** Any node id → its part. */
  partOf: Map<string, Part>;
  outgoing: Map<string, PartLink[]>;
  incoming: Map<string, PartLink[]>;
  /** The part for the whole app, if REA gave it a node. It contains everything, so it has no links here. */
  rootId: string | null;
}

/** A nested .NET type's own name: `Notes.Sync/<PushAsync>d__0` → `<PushAsync>d__0`. */
export const ownTypeName = (type: string) => type.split(/[./+](?![^<]*>)/u).pop() ?? type;
/** Written by the compiler or a design tool rather than a person. */
const isGeneratedType = (fullName: string) => table('dotnet').dotnetGenerated(ownTypeName(fullName)) !== null || table('dotnet').DOTNET_GENERATED_TYPES.test(fullName);

/** Which node speaks for a part when several describe it. */
const MAIN_NODE_ORDER = ['process:main', 'process:preload', 'process:renderer', 'process:utility', 'process:content-script', 'package', 'file', 'module'];
function mainNodeRank(n: StudioNode): number {
  const i = MAIN_NODE_ORDER.indexOf(n.kind === 'process' ? `process:${n.role}` : n.kind);
  return i === -1 ? MAIN_NODE_ORDER.length : i;
}

/** Nodes with the same key describe one thing. */
function sameThing(n: StudioNode, ownerOf: (n: StudioNode) => string | null): string | null {
  const path = filePath(n);
  if (path !== null) return `file ${path}`;
  // REA keeps the sending and the answering side of a message apart unless it could follow every import in the app.
  // One name is one message.
  return n.kind === 'ipc-channel' && n.channel !== null ? `message ${ownerOf(n) ?? ''} ${n.channel}` : null;
}

/** The shipped file a node stands for, when it's one of the kinds that describe a file. */
function filePath(n: StudioNode): string | null {
  switch (n.kind) {
    // A bundler packs many modules into one file. The file is what ships, and what a reader can open.
    case 'process':
    case 'file':
    case 'module':
    case 'bundle-chunk':
      return n.path || null;
    case 'package':
      return n.path.endsWith('package.json') ? n.path : null;
    default:
      return null;
  }
}

/**
 * Names that compilers, the C runtime and its start-up code put in every program. They say nothing about this one.
 * Leading underscores vary by platform. They're optional only where the rest is a name nobody else would pick:
 * `report_error` or `tls_connect` is the program's own, `__report_error` and `__dyn_tls_init` aren't.
 */
const RUNTIME_FUNCTION = new RegExp([
  '^_*(mingw_|w64_mingw|pei386|libc_csu|scrt_|GSHandler|acrt_|vcrt_|do_global_)',
  '^_+(gcc_|gnu_|dyn_tls|tls_|security_|report_|configure_|initialize_|lock$|unlock$)',
  '^__main$',
  '^_+(?:cxa|gxx|cfi|clang|llvm|gcov|asan|ubsan|tsan|hwasan|sanitizer|emutls)_\\w+$',
  '^(?:std|stdext|type_info|Concurrency|__crt\\w*|__cxxabiv1|__gnu_cxx)::',
  '^_*(ValidateImageBase|FindPESection\\w*|GetPEImageBase|IsNonwritableInCurrentImage|matherr|setargv|wsetargv|fpreset|onexit|atexit|at_quick_exit|amsg_exit|initterm(_e)?|p__\\w+|iob_func|tlregdtor|tmainCRTStartup|cexit|c_exit|get_initial_\\w+_environment|raise_securityfailure|C_specific_handler|except_handler\\w*|chkstk\\w*|alloca_probe\\w*)$',
  '^(pre_c_init|pre_cpp_init|register_frame_ctor|_get_invalid_parameter_handler|_set_invalid_parameter_handler|_get_startup_wideargs|mark_section_writable|frame_dummy|register_tm_clones|deregister_tm_clones|tls_callback_\\d+|entry|_start|_init|_fini|atexit|my_lconv_init|duplicate_ppstrings|check_managed_app|mainCRTStartup|WinMainCRTStartup|wmainCRTStartup|wWinMainCRTStartup|DllMainCRTStartup|_DllMainCRTStartup|DllEntryPoint)$',
].join('|'), 'u');
/** `.part.0`, `.cold`: GCC splits functions, and names the pieces after the whole. */
export const isRuntimeFunction = (name: string) => RUNTIME_FUNCTION.test(name.replace(/(?:\.(?:part|cold|constprop|isra|lto_priv)(?:\.\d+)?)+$/u, ''));

/** The package a file is kept in: `node_modules/react/index.js` is React's. Of a package inside a package, the inner one. */
export const inPackage = (path: string): string | null => /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)\/(?!(?:.*\/)?node_modules\/)/u.exec(path)?.[1] ?? null;

/** Answers "whose code is this?" for every node of a project. */
function ownerFinder(ix: ProjectIndex): (n: StudioNode) => string | null {
  const kind = ix.project.target.appKind;
  if (kind === 'android') {
    const { androidLibraryOf } = table('android');
    const app = nodesOf(ix, 'package')[0]?.name ?? '';
    // The app may itself be one of these libraries' own apps.
    const self = androidLibraryOf(`${app}.X`)?.name ?? (app.startsWith('com.google.') ? androidLibraryOf('com.google.android.libraries.X')?.name : undefined);
    return (n) => {
      const name = n.kind === 'android-component' ? n.className : n.kind === 'managed-type' ? n.fullName : n.kind === 'managed-method' ? n.declaringType : null;
      if (name === null || (app && name.startsWith(`${app}.`))) return null;
      const library = androidLibraryOf(name)?.name ?? null;
      return library === self ? null : library;
    };
  }
  if (kind === 'dotnet') {
    const generated = new Set(nodesOf(ix, 'managed-type').filter((t) => t.compilerGenerated).map((t) => t.fullName));
    const program = nodesOf(ix, 'assembly')[0]?.name ?? '';
    // Classes that a design tool wrote to hold an app's texts and pictures: a property for each, and one for all of them.
    for (const m of nodesOf(ix, 'managed-method')) if (m.name === 'get_ResourceManager') generated.add(m.declaringType);
    const owners = new Map<string, string | null>();
    return (n) => {
      const type = n.kind === 'managed-type' ? n.fullName : n.kind === 'managed-method' ? n.declaringType : null;
      if (type === null) return null;
      let owner = owners.get(type);
      if (owner === undefined) owners.set(type, owner = generated.has(type) || isGeneratedType(type) ? 'the compiler' : table('dotnet').dotnetOwner(type, program));
      return owner;
    };
  }
  if (kind === 'native') return (n) => (n.kind === 'native-function' && isRuntimeFunction(n.name) ? 'the C runtime' : null);

  // JavaScript: the nearest package.json above a file decides, so vendored SDKs count as dependencies too.
  const packages = nodesOf(ix, 'package')
    .filter((p) => p.path.endsWith('package.json'))
    .map((p) => ({ dir: p.path.slice(0, -'package.json'.length), name: p.name }))
    .filter((p) => p.dir !== '')
    .sort((a, b) => b.dir.length - a.dir.length);
  const cache = new Map<string, string | null>();
  const ofPath = (path: string): string | null => {
    const dir = path.slice(0, path.lastIndexOf('/') + 1);
    const known = cache.get(dir);
    if (known !== undefined) return known;
    const owner = packages.find((p) => dir.startsWith(p.dir))?.name ?? inPackage(path);
    cache.set(dir, owner);
    return owner;
  };
  return (n) => {
    if ('path' in n && typeof n.path === 'string') return ofPath(n.path);
    const at = n.evidence.find((e) => e.location)?.location;
    // Packed into one of the app's own files, a package is still a package.
    const written = at?.kind === 'source-range' && at.original ? inPackage(at.original.file) : null;
    if (n.kind === 'window') return written ?? ofPath(n.sourcePath);
    const file = at?.file;
    return file && (n.kind === 'ipc-channel' || n.kind === 'ipc-handler' || n.kind === 'bridge-api' || n.kind === 'storage' || n.kind === 'worker' || n.kind === 'endpoint' || n.kind === 'link-scheme') ? written ?? ofPath(file) : null;
  };
}

function whereFor(n: StudioNode): string | null {
  const path = filePath(n) ?? ('path' in n && typeof n.path === 'string' ? n.path : null);
  if (path) return dirname(path);
  switch (n.kind) {
    case 'native-import': return n.library ? basename(n.library) : null;
    case 'native-function': return n.address;
    case 'managed-type': return n.namespace || null;
    case 'android-component': return n.className.split('.').slice(0, -1).join('.') || null;
    // Two windows are both opened in main.js. The line says which is which.
    default: return exactly(n.evidence) ? whereOf(n.evidence) : null;
  }
}

/** For a row that has the file's folder next to it, or above. */
export const fileRow = (p: Part): { label: string; alone?: string } => (p.short === undefined ? { label: p.name } : { label: p.short, alone: p.name });
/** Some apps have an `index.js` in every folder. Those are called by as much of their path as it takes to tell them apart: `background/index.js`. */
function tellApart(parts: readonly Part[]): void {
  const alike = new Map<string, { part: Part; path: string[] }[]>();
  for (const part of parts) {
    const n = part.nodes[0]!;
    if (part.owner === null && (n.kind === 'file' || n.kind === 'module' || n.kind === 'process') && n.path.endsWith(`/${part.name}`) && !/^\w+:\/\//u.test(n.path)) pushTo(alike, part.name, { part, path: n.path.split('/') });
    else if (part.owner === null && 'path' in n && n.path === part.name) pushTo(alike, part.name, { part, path: [part.name] });
  }
  for (const [name, same] of alike) {
    if (same.length < 2) continue;
    let left = same;
    for (let depth = 2; left.length; depth++) {
      const by = new Map<string, number>();
      for (const { path } of same) { const end = path.slice(-depth).join('/'); by.set(end, (by.get(end) ?? 0) + 1); }
      left = left.filter(({ part, path }) => {
        // One at the top of the app has no more to its path.
        if (path.length < depth) return false;
        const end = path.slice(-depth).join('/');
        if (by.get(end)! > 1 && path.length > depth) return true;
        Object.assign(part, { name: end, short: name });
        return false;
      });
    }
  }
}

export function buildParts(ix: ProjectIndex): PartIndex {
  const ownerOf = ownerFinder(ix);
  const known = new Map<string, StudioNode[]>();
  const groups: StudioNode[][] = [];
  for (const n of ix.project.nodes) {
    const key = sameThing(n, ownerOf);
    const group = key === null ? undefined : known.get(key);
    if (group) {
      group.push(n);
      continue;
    }
    const fresh = [n];
    if (key !== null) known.set(key, fresh);
    groups.push(fresh);
  }
  const partOf = new Map<string, Part>();
  const parts = groups.map((nodes): Part => {
    nodes.sort((a, b) => mainNodeRank(a) - mainNodeRank(b));
    const main = nodes[0]!;
    // A package.json is known by its package's name; everything else by its own.
    const part: Part = {
      id: main.id, nodes, name: displayName(main), where: whereFor(main), type: typeName(main), family: KIND_FAMILY[main.kind], owner: ownerOf(main),
    };
    for (const n of nodes) partOf.set(n.id, part);
    return part;
  });

  tellApart(parts);

  const outgoing = new Map<string, PartLink[]>();
  const incoming = new Map<string, PartLink[]>();
  const links = new Map<string, PartLink>();
  for (const e of ix.project.edges) {
    const from = ix.byId.get(e.source);
    const to = ix.byId.get(e.target);
    if (!from || !to) continue;
    const a = partOf.get(from.id)!;
    const b = partOf.get(to.id)!;
    if (a === b || (e.relation === 'contains' && e.source === ix.rootId)) continue;
    // REA also pairs a sender with the handler behind the channel. The channel link already says it.
    if (to.kind === 'ipc-handler' && (e.relation === 'invokes' || e.relation === 'sends') && sendsItsChannel(ix, from, to)) continue;
    const [verb, passive] = relationWords(e, from, to);
    const key = `${a.id}|${b.id}|${verb}`;
    const known = links.get(key);
    if (known) {
      known.edges.push(e);
      continue;
    }
    const link: PartLink = { from: a.id, to: b.id, verb, passive, certainty: 'heuristic', edges: [e] };
    links.set(key, link);
    pushTo(outgoing, a.id, link);
    pushTo(incoming, b.id, link);
  }
  for (const link of links.values()) link.certainty = strongest(link.edges.map(certaintyOf));
  return { parts, partOf, outgoing, incoming, rootId: ix.rootId };
}

function sendsItsChannel(ix: ProjectIndex, from: StudioNode, handler: StudioNode): boolean {
  const channels = new Set((ix.outgoing.get(handler.id) ?? []).filter((e) => e.relation === 'handles').map((e) => e.target));
  return (ix.outgoing.get(from.id) ?? []).some((e) => channels.has(e.target));
}

/** Sort key for lists of parts: meaningful kinds first, unlikely addresses and gaps last. */
export function partRank(p: Part): number {
  const n = p.nodes[0]!;
  return (p.owner ? 100 : 0) + (isUnlikelyEndpoint(n) ? 1000 : 0) + KIND_ORDER.indexOf(n.kind);
}

/** Every node of a part that has this kind. */
export function partNode<K extends StudioNode['kind']>(p: Part, kind: K): Extract<StudioNode, { kind: K }> | undefined {
  return p.nodes.find((n): n is Extract<StudioNode, { kind: K }> => n.kind === kind);
}

/** Edges out of any node of a part. */
export function edgesFrom(ix: ProjectIndex, p: Part): StudioEdge[] {
  return p.nodes.flatMap((n) => ix.outgoing.get(n.id) ?? []);
}
export function edgesInto(ix: ProjectIndex, p: Part): StudioEdge[] {
  return p.nodes.flatMap((n) => ix.incoming.get(n.id) ?? []);
}
