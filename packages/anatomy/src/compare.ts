// Two versions of one app side by side: what the newer one gained, what it lost, and what only changed. Made from the two
// maps alone, by the names that things keep from one version to the next. Nothing here says why.
import type { StudioNode, StudioProject } from '@rea-studio/schema';
import { eventMeaning, permissionMeaning } from './android-words.js';
import { basename, bridgeFunctions, displayName, indexProject, isUnlikelyEndpoint, nodesOf, shownAddress, type NodeOf, type ProjectIndex } from './project.js';
import { importPurposes, PURPOSE } from './purposes.js';
import { table } from './tables.js';
import { isNodeBuiltin } from './words.js';

export interface Item {
  label: string;
  /** A few words on what it is or does. */
  note: string | null;
  code: boolean;
  /** Its nodes: in the newer map, or in the older one for something that's gone. */
  ids: string[];
}
export interface Moved extends Item { from: string; to: string }
/** One kind of thing, such as permissions. Only kinds with a difference are listed. */
export interface Section { id: string; title: string; added: Item[]; gone: Item[]; changed: Moved[] }
export interface Comparison {
  /** The very same file. */
  isSame: boolean;
  /** Both seem to be the same app. When not, the differences say little. */
  isOneApp: boolean;
  sections: Section[];
  /** How many things of these kinds both have. */
  shared: number;
}

interface Known extends Item { /** What may change while the name stays: a version, a state. */ state?: string }
type Kind = [id: string, title: string, of: (ix: ProjectIndex) => Iterable<[key: string, item: Known]>];

const item = (label: string, ids: string[], note: string | null = null, code = false): Known => ({ label, note, code, ids });
const own = (n: { path?: string | null }) => !/(?:^|\/)node_modules\//u.test(n.path ?? '');

/** The most telling first. */
const KINDS: Kind[] = [
  ['permissions', 'Permissions', function* (ix) { for (const p of nodesOf(ix, 'android-permission')) { const m = permissionMeaning(p.name); yield [p.name, item(m?.label ?? displayName(p), [p.id], m?.reserved ? 'only for system apps' : m?.sensitive ? 'Android asks the user first' : m ? 'granted on install' : null, m === null)]; } }],
  ['features', 'What its code uses of the phone', function* (ix) {
    if (ix.project.target.appKind !== 'android') return;
    const { ANDROID_FEATURES } = table('androidParts');
    const by = new Map<string, string[]>();
    for (const n of nodesOf(ix, 'external-member')) if (n.feature && ANDROID_FEATURES[n.feature]) by.set(n.feature, [...by.get(n.feature) ?? [], n.id]);
    for (const [id, words] of Object.entries(ANDROID_FEATURES)) { const ids = by.get(id); if (ids) yield [id, item(words.title, ids, words.does)]; }
  }],
  ['libraries', 'Libraries and packages', function* (ix) {
    const android = ix.project.target.appKind === 'android' ? table('androidParts') : null;
    for (const p of nodesOf(ix, 'package')) {
      if (p.main !== null && p.path === '') continue;
      if (p.path !== '' && own(p)) continue;
      const kind = android?.libraryKind(p.name);
      yield [p.name, { ...item(p.name, [p.id], kind && kind !== 'plain' ? android!.LIBRARY_KINDS[kind].does : null), ...(p.version ? { state: p.version } : {}) }];
    }
    for (const m of nodesOf(ix, 'external-module')) {
      const name = m.specifier.startsWith('@') ? m.specifier.split('/').slice(0, 2).join('/') : m.specifier.split('/')[0]!;
      if (/^[a-z@][\w@/.-]*$/iu.test(name) && name !== 'electron' && !isNodeBuiltin(m.specifier)) yield [name, item(name, [m.id])];
    }
    for (const a of nodesOf(ix, 'assembly')) for (const r of a.references) yield [r.name, { ...item(r.name, [a.id]), ...(r.version ? { state: r.version } : {}) }];
  }],
  ['addresses', 'Web addresses', function* (ix) { for (const e of nodesOf(ix, 'endpoint')) if (!isUnlikelyEndpoint(e)) yield [e.value.replace(/\/+$/u, ''), item(shownAddress(e.value), [e.id], null, true)]; }],
  ['doors', 'Ways in for other apps', function* (ix) {
    for (const c of nodesOf(ix, 'android-component')) if (c.exported && !c.launcher) yield [c.className, { ...item(displayName(c), [c.id], c.intentActions.map((a) => eventMeaning(a)).find(Boolean) ?? null, true), state: c.permission ? 'only with a permission' : 'open to every app' }];
    for (const l of nodesOf(ix, 'link-scheme')) if (l.scheme) yield [l.scheme, item(`${l.scheme}://`, [l.id], 'links of its own', true)];
  }],
  ['screens', 'Screens and pages', function* (ix) {
    for (const c of nodesOf(ix, 'android-component')) if (c.componentType === 'activity') yield [c.className, item(displayName(c), [c.id], c.title ? `“${c.title}”` : null, true)];
    for (const p of nodesOf(ix, 'process')) if (p.role === 'renderer' && own(p)) yield [plainFile(p.path), item(basename(p.path), [p.id], null, true)];
  }],
  ['background', 'Background parts', function* (ix) { for (const c of nodesOf(ix, 'android-component')) if (c.componentType !== 'activity') yield [c.className, item(displayName(c), [c.id], { service: 'service', receiver: 'receiver', provider: 'data provider' }[c.componentType], true)]; }],
  ['messages', 'Messages between page and app', function* (ix) { for (const m of nodesOf(ix, 'ipc-channel')) if (m.channel !== null) yield [m.channel, item(m.channel, [m.id], null, true)]; }],
  ['bridges', 'What pages may call', function* (ix) { for (const api of nodesOf(ix, 'bridge-api')) for (const f of bridgeFunctions(api)) yield [`${api.apiKey}.${f}`, item(`window.${api.apiKey ?? '?'}.${f}()`, [api.id], null, true)]; }],
  ['stored', 'Stored data', function* (ix) { for (const x of nodesOf(ix, 'storage')) if (x.name !== null) yield [`${x.storageKind} ${x.name}`, { ...item(x.name, [x.id], ({ sqlite: 'database', 'shared-preferences': 'settings', 'local-storage': 'setting', registry: 'registry', file: 'file' } as Record<string, string>)[x.storageKind] ?? null, true), ...(x.tables ? { state: `tables: ${[...x.tables].sort().join(', ')}` } : {}) }]; }],
  ['borrowed', 'Borrowed functions', function* (ix) {
    const imports = nodesOf(ix, 'native-import');
    const purposes = ix.project.target.appKind === 'native' ? importPurposes(imports) : null;
    for (const i of imports) { const p = purposes?.get(i.id); if (p?.runtime) continue; yield [`${i.library.toLowerCase()}!${i.entryPoint}`, item(i.entryPoint, [i.id], p && p.purpose !== 'other' ? `for ${PURPOSE.get(p.purpose)!.noun}` : i.library || null, true)]; }
  }],
  ['native-files', 'Native code files', function* (ix) {
    for (const a of nodesOf(ix, 'native-addon')) yield [basename(a.path), item(basename(a.path), [a.id], null, true)];
    for (const f of nodesOf(ix, 'file')) if (/^lib\/.+\.so$/u.test(f.path)) yield [basename(f.path), item(basename(f.path), [f.id], ix.project.target.appKind === 'android' ? table('androidParts').nativeFileWords(basename(f.path)) : null, true)];
  }],
  ['classes', 'Classes and packages of its own', function* (ix) {
    for (const t of nodesOf(ix, 'managed-type')) if (!t.renamed && !t.compilerGenerated && !/[<>]/u.test(t.fullName)) yield [t.fullName, item(t.fullName, [t.id], null, true)];
    const packages = new Map<string, NodeOf<'native-function'>[]>();
    for (const f of nodesOf(ix, 'native-function')) if (f.package?.includes('.')) packages.set(f.package, [...packages.get(f.package) ?? [], f]);
    for (const [name, fns] of packages) yield [name, item(name, fns.slice(0, 50).map((f) => f.id), null, true)];
  }],
  ['files', 'Files of code', function* (ix) { for (const f of nodesOf(ix, 'file')) if (f.path !== '' && f.fileKind === 'javascript' && own(f)) yield [plainFile(f.path), item(f.path, [f.id], null, true)]; }],
];

/** Build tools put a mark of a file's contents into its name, which changes with every version: `main.3f9a1c2e.js`. */
const plainFile = (path: string) => path.replace(/([.-])(?=[\da-f]*\d)(?=\d*[a-f])[\da-f]{8,40}(?=\.\w+$)|([.-])(?=\w*\d)(?=\w*[A-Za-z])[\w-]{8}(?=\.\w+$)/gu, '$1$2*');

/** Await `prepareAnatomy` for this kind of app first. */
export function compareMaps(before: StudioProject, after: StudioProject): Comparison {
  const [a, b] = [indexProject(before), indexProject(after)];
  const sections: Section[] = [];
  let shared = 0;
  const gather = (ix: ProjectIndex, of: Kind[2]) => { const out = new Map<string, Known>(); for (const [key, x] of of(ix)) { const known = out.get(key); if (known) known.ids.push(...x.ids); else out.set(key, { ...x, ids: [...x.ids] }); } return out; };
  const plain = ({ label, note, code, ids }: Known): Item => ({ label, note, code, ids });
  for (const [id, title, of] of KINDS) {
    const [old, now] = [gather(a, of), gather(b, of)];
    const added = [...now].filter(([key]) => !old.has(key)).map(([, x]) => plain(x));
    const gone = [...old].filter(([key]) => !now.has(key)).map(([, x]) => plain(x));
    const changed = [...now].flatMap(([key, x]): Moved[] => { const was = old.get(key); return was && was.state !== undefined && x.state !== undefined && was.state !== x.state ? [{ ...plain(x), from: was.state, to: x.state }] : []; });
    shared += [...now.keys()].filter((key) => old.has(key)).length;
    if (added.length || gone.length || changed.length) sections.push({ id, title, added, gone, changed });
  }
  const { target: x } = before;
  const { target: y } = after;
  const stem = (name: string) => name.toLowerCase().replace(/\.(?:exe|dll|apk|aab|asar|elf|so)$/u, '').replace(/[\s._-]*v?\d[\w.-]*$/u, '');
  return { isSame: x.sha256 === y.sha256, isOneApp: x.appKind === y.appKind && (stem(x.name) === stem(y.name) || (x.about?.productName !== undefined && x.about.productName === y.about?.productName)), sections, shared };
}

export type { StudioNode };
