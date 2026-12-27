// Two versions of one app side by side: what the newer one gained, what it lost, and what only changed. Made from the two
// maps alone, by the names that things keep from one version to the next. Nothing here says why.
import type { StudioProject } from '@rea-studio/schema';
import { entriesOf, eventMeaning, isOpenDoor, permissionMeaning, upTo } from './android-words.js';
import { buildInstalling } from './installing.js';
import { abilitiesBrief, abilitiesOf } from './machine.js';
import { inPackage } from './parts.js';
import { basename, bridgeFunctions, displayName, indexProject, isUnlikelyEndpoint, isUnnamedFunction, nodesOf, pushTo, shownAddress, titleOf, type NodeOf, type ProjectIndex } from './project.js';
import { memberDoing } from './members.js';
import { computerDoes, computerWords, UNNAMED } from './names/computer.js';
import { importKey } from './package-uses.js';
import { importPurposes, PURPOSE } from './purposes.js';
import { ELECTRON_REACH, NODE_REACH, TELLING_REACH } from './reach.js';
import { madeUp } from './scrambled.js';
import { growthOf, sizeText as size, spaceOf, type Growth } from './space.js';
import { table } from './tables.js';
import { readableName } from './text.js';
import { capital, count, isNodeBuiltin, list, plainText, wordFor } from './words.js';

/** Where a file's text is: in the app itself, or in one of its source maps. */
export interface TextAt { file: string; map?: string }
export interface Item {
  label: string;
  /** A few words on what it is or does. */
  note: string | null;
  code: boolean;
  /** Its nodes: in the newer map, or in the older one for something that's gone. */
  ids: string[];
  /** Worth a sentence of its own when it's new or gone. */
  big?: true;
  /** For a file: where its text can be read. In the version that `ids` are of. */
  text?: TextAt;
}
export interface Moved extends Item {
  from: string;
  to: string;
  /** For something that looks the same from the outside, `from` and `to` being equal, and isn't: what's different. */
  edited?: string;
  /** For machine code: what it could ask the system for in only one of the two versions. */
  gains?: string[];
  loses?: string[];
  /** Its nodes in the older map, and its text there. */
  was: string[];
  wasText?: TextAt;
}
/** A word that many of these have in their names, and the rest of the app mostly doesn't, with how many do. */
export type Topic = [word: string, n: number];
/** One kind of thing, such as permissions. Only kinds with a difference are listed. */
export interface Section { id: string; title: string; added: Item[]; gone: Item[]; changed: Moved[]; /** What the new and the gone ones are about, as far as names tell. */ topics?: { added: Topic[]; gone: Topic[] } }
export interface Release {
  name: string;
  version: string | null;
  reader: ProjectIndex['reader'];
  /** Which release of that reader made the map. */
  made: string;
  /** The app wasn't read in full, and the map doesn't say what's missing. */
  isPart: boolean;
}
export interface Comparison {
  before: Release;
  after: Release;
  /** The very same file, with nothing next to it that differs. */
  isSame: boolean;
  /** The very same file, and yet there are differences: they're next to it, or in what this site learned to read. */
  isSameCode?: true;
  /** Both seem to be the same app. When not, the differences say little. */
  isOneApp: boolean;
  /** Some classes lost their names when the app was built. */
  isCut: boolean;
  /** Kinds that a map of this app only has the most telling ones of, by their ids. Two such lists can't be held against each other. */
  tooMany: string[];
  sections: Section[];
  /** How many things of these kinds both have. */
  shared: number;
  /** How many things only one of the maps could have told, because the other didn't read where they are. */
  unsure?: number;
  /** How many scripts of each weren't read, of those that differ. The rest of what wasn't read is the same in both. */
  blind?: { before: number; after: number };
  /** Only one of the two says what it was built from, in its source maps. */
  oneSided?: 'before' | 'after';
  /** Its functions had names in the other version, and have none in this one. */
  stripped?: 'before' | 'after';
  /** What became of its size, when both are known as a whole and it's worth a word. */
  grew?: Growth;
  /** What whoever made this comparison has to say about it. */
  note?: string;
}

interface Known extends Item {
  /** What may change while the name stays, in words: a version, a size. */
  state?: string;
  /** The contents of its files, where the words can't tell. Files that only one of the two uses are no change to it. */
  marks?: ReadonlyMap<string, string>;
  /** How much of it there is, to put what changed the most first. */
  size?: number;
  /** What it can ask the system for that few programs can. */
  can?: ReadonlyMap<string, string>;
  /** A compiler puts it into every program, so it's no news when it comes or goes. */
  quiet?: true;
}
/** `other`: the map it's held against, for what only makes sense when both have it. */
type Of = (ix: ProjectIndex, other: ProjectIndex) => Iterable<[key: string, item: Known]>;
interface Kind {
  id: string;
  title: string;
  /** One and several of them, for "two new messages". */
  noun: readonly [one: string, many: string];
  of: Of;
  /** Whether the map has all of them. */
  isWhole?: (ix: ProjectIndex) => boolean;
}
/** Whether a map has all there are of something. */
const hasRoomFor = (what: NonNullable<StudioProject['analysis']['shortened']>[number]) => (ix: ProjectIndex) => !ix.project.analysis.shortened?.includes(what);
const kind = (id: string, title: string, one: string, many: string, of: Of, isWhole?: Kind['isWhole']): Kind => ({ id, title, noun: [one, many], of, ...(isWhole ? { isWhole } : {}) });

const item = (label: string, ids: string[], note: string | null = null, code = false): Known => ({ label, note, code, ids });
const own = (path: string | null | undefined) => !/(?:^|\/)node_modules\//u.test(path ?? '');
const hasSources = (ix: ProjectIndex) => nodesOf(ix, 'source-file').length > 0;
const isEditors = (ix: ProjectIndex) => ix.project.target.appKind === 'editor-extension';
const isPackages = (ix: ProjectIndex) => ix.project.target.appKind === 'npm-package';
const isScripted = (ix: ProjectIndex) => ix.project.target.appKind === 'electron' || ix.project.target.appKind === 'javascript' || isEditors(ix) || isPackages(ix);
const number = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
/** Some names have a part that's made up anew for every build. */
const MADE_UP = /[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}|(?<![\da-z])(?=[\da-f]*\d)(?=\d*[a-f])[\da-f]{16,}(?![\da-z])/giu;
const steady = (name: string) => name.replace(MADE_UP, '…');
/** An address that's only written down somewhere, with no code seen that asks for it. */
const WRITTEN = 'string-literal';
const hasAll = (category: 'functions' | 'types', of: 'native-function' | 'managed-type') => (ix: ProjectIndex) => (ix.project.findings.find((f) => f.category === category)?.count ?? 0) <= nodesOf(ix, of).length;
/** Where pnpm keeps a package says its version as well. */
const versionIn = (path: string) => /\/\.pnpm\/(?:@[^/+]+\+)?[^/@]+@(\d[^/_(]*)/u.exec(`/${path}`)?.[1];

/** Of what the browser offers extensions, those that say something about the person come first. This many do. */
const MANY_TELLING = 18;
const MANY_TELLING_THERE = 14;
/** What an extension's code asks of the browser, or of the pages it's in. */
function* usesOf(ix: ProjectIndex, module: string, of: (member: string) => { name: string; does: string | null; isBig: boolean } | null): Generator<[string, Known]> {
  const found = new Map<string, Known>();
  for (const m of nodesOf(ix, 'external-module')) if (m.specifier === module) for (const e of ix.incoming.get(m.id) ?? []) {
    const f = e.details.member === undefined ? null : of(e.details.member);
    if (f && !found.has(f.name)) found.set(f.name, { ...item(f.name, [e.source], f.does, f.does !== null), ...(f.isBig ? { big: true } : {}) });
  }
  yield* found;
}

/** What's behind one of the things that install code gets at, in a few words. Null for what says little, such as looking at a file. */
function deedOf(to: NodeOf<'external-module'>, member: string): string | null {
  if (to.specifier === UNNAMED) return 'starts another program';
  if (to.specifier.startsWith('program:')) return `starts ${to.label}`;
  if (to.specifier === 'computer') return member ? computerDoes(member) : null;
  const doing = memberDoing(to.specifier.replace(/^node:/u, ''), member);
  return doing && doing.rank < 3 ? doing.does : null;
}
/** Every bit of what npm runs was read. Else something that's missing on this side may be there all the same. */
const readInstalls = (ix: ProjectIndex): boolean => { const issues = new Set(nodesOf(ix, 'file').flatMap((f) => (f.analysisIssue ? [f.path] : []))); return (ix.project.npm?.installs ?? []).every((i) => !i.unread?.length && ![...i.files, ...i.loads ?? []].some((f) => issues.has(f))); };
/** The most telling first. */
const KINDS: readonly Kind[] = [
  kind('installs', 'What npm runs when it’s installed', 'command that npm runs when it’s installed', 'commands that npm runs when it’s installed', function* (ix) {
    for (const i of ix.project.npm?.installs ?? []) yield [i.when, { ...item(i.command, nodesOf(ix, 'external-member').flatMap((n) => (n.feature === 'events' && n.name === i.when ? [n.id] : [])), i.when, true), big: true, state: i.command }];
  }),
  kind('install-deeds', 'What the code does that npm runs then', 'thing that it does when it’s installed', 'things that it does when it’s installed', function* (ix) {
    if (!isPackages(ix)) return;
    for (const n of nodesOf(ix, 'external-member')) if (n.feature === 'events' && /^(?:pre|post)?install$/u.test(n.name)) for (const e of ix.outgoing.get(n.id) ?? []) {
      const to = e.relation === 'calls' ? ix.byId.get(e.target) : undefined;
      const words = to?.kind === 'endpoint' ? isUnlikelyEndpoint(to) ? null : `asks ${shownAddress(to.value)}` : to?.kind === 'external-module' ? deedOf(to, e.details.member ?? '') : null;
      if (words) yield [words, { ...item(words, [n.id]), big: true }];
    }
  }, readInstalls),
  // Whatever these do, any change in one of them is worth a look before it runs.
  kind('install-files', 'Code that runs when it’s installed', 'file that runs when it’s installed', 'files that run when it’s installed', function* (ix) {
    const files = new Map(nodesOf(ix, 'file').map((f) => [f.path, f]));
    for (const path of new Set((ix.project.npm?.installs ?? []).flatMap((i) => [...i.files, ...i.loads ?? [], ...i.unread ?? []]))) { const f = files.get(path); yield [path, { ...item(path, f ? [f.id] : [], f && !f.analysisIssue ? null : 'not read here', true), big: true, marks: new Map([['text', f?.print ?? String(f?.bytes ?? '')]]) }]; }
  }),
  kind('elsewhere', 'Packages from somewhere else than npm’s registry', 'package from somewhere else than npm’s registry', 'packages from somewhere else than npm’s registry', function* (ix) {
    for (const x of ix.project.npm?.elsewhere ?? []) yield [`${x.name} ${x.from}`, { ...item(`${x.name} from ${x.from}`, [], null, true), big: true }];
  }),
  kind('needs', 'Packages that are installed with it', 'package that’s installed with it', 'packages that are installed with it', function* (ix) {
    for (const [all, note] of [[ix.project.npm?.needs, null], [ix.project.npm?.optional, 'if it fits the computer']] as const) for (const name of all ?? []) yield [name, { ...item(name, [], note, true), big: true }];
  }),
  kind('permissions', 'Permissions', 'permission', 'permissions', function* (ix) {
    for (const p of nodesOf(ix, 'android-permission')) {
      const m = permissionMeaning(p.name);
      yield [p.name, { ...item(m?.label ?? displayName(p), [p.id], m?.reserved ? 'only for system apps' : m?.sensitive ? 'Android asks the user first' : m ? 'granted on install' : null, m === null), ...(m?.sensitive && !m.reserved ? { big: true } : {}), state: upTo(p.maxSdkVersion) ?? 'on every version' }];
    }
    if (ix.project.target.appKind === 'extension') for (const p of nodesOf(ix, 'browser-permission')) if (!p.isHost) {
      const m = table('extension').permissionMeaning(p.name);
      yield [p.name, { ...item(p.name, [p.id], m?.allows.split('. ')[0] ?? null, true), ...(m?.isNotable && !p.isOptional ? { big: true } : {}), state: p.isOptional ? 'later, if at all' : 'when it’s installed' }];
    }
  }),
  kind('sites', 'Websites it may read and change', 'website it may read and change', 'websites it may read and change', function* (ix) {
    if (ix.project.target.appKind !== 'extension') return;
    const { siteOf } = table('extension');
    const found = new Map<string, { ids: string[]; isScripted: boolean; isOptional: boolean }>();
    const add = (pattern: string, id: string, isScripted: boolean, isOptional: boolean) => { const { name } = siteOf(pattern); const known = found.get(name) ?? { ids: [], isScripted: false, isOptional: true }; known.ids.push(id); known.isScripted ||= isScripted; known.isOptional &&= isOptional; found.set(name, known); };
    for (const p of nodesOf(ix, 'browser-permission')) if (p.isHost) add(p.name, p.id, false, p.isOptional);
    for (const p of nodesOf(ix, 'process')) for (const on of p.runs?.on ?? []) add(on, p.id, true, false);
    for (const [name, f] of found) yield [name, { ...item(name, [...new Set(f.ids)]), state: f.isScripted ? 'its scripts run there' : f.isOptional ? 'only if it asks for that later' : 'whenever its code wants to', ...(f.isOptional ? {} : { big: true }) }];
  }),
  kind('in-sites', 'What its scripts do in websites', 'thing that its scripts do in websites', 'things that its scripts do in websites', function* (ix) {
    if (ix.project.target.appKind === 'extension') yield* usesOf(ix, 'page', (member) => { const what = table('extension').onPage(member); return what ? { name: what, does: null, isBig: true } : null; });
  }),
  kind('browser', 'What its code uses of the browser', 'part of the browser that its code uses', 'parts of the browser that its code uses', function* (ix) {
    if (ix.project.target.appKind === 'extension') yield* usesOf(ix, 'browser', (member) => { const f = table('extension').featureOf(member); return f ? { name: f.name, does: f.does, isBig: f.rank < MANY_TELLING } : null; });
  }),
  kind('starts', 'Programs that it starts', 'program that it starts', 'programs that it starts', function* (ix) { for (const m of nodesOf(ix, 'external-module')) if (m.specifier.startsWith('program:') && ix.project.target.appKind !== 'extension') yield [m.label, { ...item(m.label, [m.id], null, true), big: true }]; }),
  kind('on-computer', 'What else its code does', 'thing that its code does', 'things that its code does', function* (ix) {
    if (isEditors(ix) || isPackages(ix)) yield* usesOf(ix, 'computer', (member) => { const name = computerWords(member); return { name, does: null, isBig: true }; });
  }),
  kind('editor', 'What its code uses of the editor', 'part of the editor that its code uses', 'parts of the editor that its code uses', function* (ix) {
    if (isEditors(ix)) yield* usesOf(ix, 'vscode', (member) => { const f = table('editor').featureOf(member); return f ? { name: f.label, does: f.does, isBig: f.rank < MANY_TELLING_THERE } : null; });
  }),
  kind('reach', 'What its code uses of the computer', 'part of the computer that its code uses', 'parts of the computer that its code uses', function* (ix) {
    if (!isScripted(ix)) return;
    const [modules, features] = [new Map(NODE_REACH), new Map<string, string[]>()];
    for (const e of ix.project.edges) {
      const [from, to] = [ix.byId.get(e.source), ix.byId.get(e.target)];
      if (e.relation !== 'imports' || to?.kind !== 'external-module' || !from || !('path' in from) || typeof from.path !== 'string' || !own(from.path)) continue;
      const name = importKey(to.specifier)?.replace(/^node:/u, '');
      const feature = name === 'electron' ? e.details.importedName : name;
      if (feature && (name === 'electron' ? Object.hasOwn(ELECTRON_REACH, feature) : modules.has(feature)) && !features.get(feature)?.includes(to.id)) pushTo(features, feature, to.id);
    }
    for (const [name, ids] of features) yield [name, { ...item(name, ids, modules.get(name) ?? ELECTRON_REACH[name]!, true), ...(Object.hasOwn(TELLING_REACH, name) ? { big: true } : {}) }];
  }),
  kind('features', 'What its code uses of the phone', 'use of the phone', 'uses of the phone', function* (ix) {
    if (ix.project.target.appKind !== 'android') return;
    const { ANDROID_FEATURES } = table('androidParts');
    const by = new Map<string, string[]>();
    for (const n of nodesOf(ix, 'external-member')) if (n.feature && ANDROID_FEATURES[n.feature]) pushTo(by, n.feature, n.id);
    for (const [id, words] of Object.entries(ANDROID_FEATURES)) { const ids = by.get(id); if (ids) yield [id, { ...item(words.title, ids, words.does), ...(words.personal ? { big: true } : {}) }]; }
  }),
  kind('libraries', 'Libraries and packages', 'library or package', 'libraries and packages', function* (ix, other) {
    const android = ix.project.target.appKind === 'android' ? table('androidParts') : null;
    // An app often has two versions of one package, the second inside another package.
    const versions = new Map<string, Set<string>>();
    const packages = nodesOf(ix, 'package').filter((p) => !(p.main !== null && p.path === '') && !(p.path !== '' && own(p.path)));
    for (const p of packages) if (p.version) versions.set(p.name, (versions.get(p.name) ?? new Set()).add(p.version));
    const all = (name: string) => plainText(list([...versions.get(name) ?? []].sort(compareVersions), 6));
    for (const p of packages) {
      const of = android?.libraryKind(p.name);
      yield [p.name, { ...item(p.name, [p.id], of && of !== 'plain' ? android!.LIBRARY_KINDS[of].does : null), ...(versions.has(p.name) ? { state: all(p.name) } : {}), ...(of === 'ads' || of === 'tracking' ? { big: true } : {}) }];
    }
    // A bundle holds packages too. Its source map says which, and what every file of theirs looked like.
    const bundled = new Map<string, NodeOf<'source-file'>[]>();
    if (hasSources(other)) for (const s of nodesOf(ix, 'source-file')) { const name = inPackage(s.path); if (name) pushTo(bundled, name, s); }
    for (const [name, files] of bundled) {
      const version = versionIn(files[0]!.path);
      yield [name, { ...item(name, files.slice(0, 50).map((f) => f.id)), ...(version ? { state: version } : {}), marks: new Map(files.flatMap((f) => (f.print ? [[f.path.split(`${name}/`).at(-1)!, f.print] as const] : []))) }];
    }
    for (const m of nodesOf(ix, 'external-module')) {
      const name = m.specifier.startsWith('@') ? m.specifier.split('/').slice(0, 2).join('/') : m.specifier.split('/')[0]!;
      if (/^[a-z@][\w@/.-]*$/iu.test(name) && !/^(?:electron|vscode|computer|web)$/u.test(name) && !isNodeBuiltin(m.specifier)) yield [name, item(name, [m.id])];
    }
    for (const a of nodesOf(ix, 'assembly')) for (const r of a.references) yield [r.name, { ...item(r.name, [a.id]), ...(r.version ? { state: r.version } : {}) }];
    for (const name of ix.project.target.needs ?? []) yield [name.replace(/\.so[\d.]*$/u, ''), { ...item(name, nodesOf(ix, 'native-import').filter((i) => i.library === name).slice(0, 50).map((i) => i.id), 'needed to start', true), state: name }];
  }, hasRoomFor('packages')),
  kind('addresses', 'Web addresses', 'web address', 'web addresses', function* (ix) { for (const e of nodesOf(ix, 'endpoint')) if (!isUnlikelyEndpoint(e) && !(isScripted(ix) && e.mechanism === WRITTEN)) yield [e.value.replace(/\/+$/u, ''), item(shownAddress(e.value), [e.id], null, true)]; }),
  kind('servers', 'Servers it names', 'server', 'servers', function* (ix) {
    for (const e of nodesOf(ix, 'endpoint')) {
      const server = isUnlikelyEndpoint(e) ? null : /^\w+:\/\/(?:[^/?#@]*@)?(?:www\.)?([^/?#…]+)/iu.exec(e.value)?.[1]?.toLowerCase();
      if (server && !/^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::|$)/u.test(server)) yield [server, item(server, [e.id], null, true)];
    }
  }),
  kind('doors', 'Ways in for other apps', 'way in for other apps', 'ways in for other apps', function* (ix) {
    for (const c of nodesOf(ix, 'android-component')) {
      // Before Android 12, a part that says what it answers to was open without saying so. Another name for it can be a door too.
      const open = entriesOf(c).filter((e) => {
        const isAsked = e.actions.some((a) => a !== 'android.intent.action.MAIN' && eventMeaning(a) === null);
        return !e.launcher && !/^android\.permission\.BIND_/u.test(e.permission ?? '') && isOpenDoor(e) && (isAsked || !c.launcher);
      });
      if (open.length) yield [c.className, { ...item(displayName(c), [c.id], null, true), state: open.every((e) => typeof e.permission === 'string') ? 'only with a permission' : 'open to every app' }];
    }
    for (const l of nodesOf(ix, 'link-scheme')) if (l.scheme) yield [l.scheme, item(`${l.scheme}://`, [l.id], 'links of its own', true)];
  }),
  kind('windows', 'How its windows are set up', 'way its windows are set up', 'ways its windows are set up', function* (ix) {
    // Which window is which can't be told from one version to the next: a new one above them in the file moves them all.
    const alike = new Map<string, string[]>();
    for (const w of nodesOf(ix, 'window')) if (own(w.sourcePath)) pushTo(alike, w.webPreferences.flatMap((p) => (typeof p.value === 'boolean' ? [`${p.name} ${p.value ? 'on' : 'off'}`] : [])).sort().join(', ') || 'nothing set', w.id);
    for (const [set, ids] of alike) yield [set, { ...item(`Window with ${set}`, ids), state: count(ids.length, 'window') }];
  }),
  kind('screens', 'Screens and pages', 'screen or page', 'screens and pages', function* (ix) {
    for (const c of nodesOf(ix, 'android-component')) if (c.componentType === 'activity') yield [c.className, item(displayName(c), [c.id], c.title ? `“${c.title}”` : null, true)];
    for (const p of nodesOf(ix, 'process')) if (p.role === 'renderer' && own(p.path)) yield [plainFile(p.path), item(basename(p.path), [p.id], null, true)];
  }),
  kind('background', 'Background parts', 'background part', 'background parts', function* (ix) { for (const c of nodesOf(ix, 'android-component')) if (c.componentType !== 'activity') yield [c.className, wokenBy(c, item(displayName(c), [c.id], { service: 'service', receiver: 'receiver', provider: 'data provider' }[c.componentType], true))]; }),
  kind('events', 'What it waits for', 'thing that it waits for', 'things that it waits for', function* (ix) {
    if (ix.project.target.appKind === 'extension') for (const n of nodesOf(ix, 'external-member')) if (n.feature === 'events') { const words = table('extension').eventWords(n.name); yield [n.name, item(words ? capital(words) : n.name, [n.id], words ? n.name : null, words === null)]; }
    if (isEditors(ix)) for (const n of nodesOf(ix, 'external-member')) { const words = n.feature === 'events' && n.name !== 'activate' ? table('editor').eventWords(n.name) : null; if (words) yield [words, item(capital(words), [n.id], n.name)]; }
  }),
  kind('commands', 'Its commands', 'command', 'commands', function* (ix) {
    if (isPackages(ix)) for (const c of ix.project.npm?.commands ?? []) yield [c.name, item(c.name, nodesOf(ix, 'external-member').flatMap((n) => (n.name === `run:${c.name}` ? [n.id] : [])), null, true)];
    if (!isEditors(ix)) return;
    const titles = new Map((ix.project.editor?.commands ?? []).map((c) => [c.id, c.title]));
    for (const m of nodesOf(ix, 'ipc-channel')) if (m.channel !== null && titles.has(m.channel)) yield [m.channel, item(titles.get(m.channel)!, [m.id], m.channel)];
  }),
  kind('offers', 'Functions that it offers', 'function that it offers', 'functions that it offers', function* (ix) { if (isPackages(ix)) for (const n of nodesOf(ix, 'external-member')) if (n.name.startsWith('call:')) yield [n.name, { ...item(n.label, [n.id], null, true), big: true }]; }),
  kind('letters', 'Messages between its parts', 'message between its parts', 'messages between its parts', function* (ix) { if (ix.project.target.appKind === 'extension') for (const m of nodesOf(ix, 'ipc-channel')) if (m.channel !== null) yield [steady(m.channel), item(m.channel, [m.id], null, true)]; }, hasRoomFor('messages')),
  kind('messages', 'Messages between page and app', 'message between page and app', 'messages between page and app', function* (ix) { if (ix.project.target.appKind !== 'extension' && !isEditors(ix) && !isPackages(ix)) for (const m of nodesOf(ix, 'ipc-channel')) if (m.channel !== null) yield [m.channel, item(steady(m.channel), [m.id], null, true)]; }, hasRoomFor('messages')),
  kind('bridges', 'What pages may call', 'function that pages may call', 'functions that pages may call', function* (ix) { for (const api of nodesOf(ix, 'bridge-api')) for (const f of bridgeFunctions(api)) yield [`${api.apiKey}.${f}`, item(`window.${api.apiKey ?? '?'}.${f}()`, [api.id], null, true)]; }),
  kind('stored', 'Stored data', 'place where data is stored', 'places where data is stored', function* (ix) {
    for (const x of nodesOf(ix, 'storage')) if (x.name !== null) yield [`${x.storageKind} ${x.name}`, { ...item(x.name, [x.id], wordFor<string>({ sqlite: 'database', 'shared-preferences': 'settings', 'local-storage': 'setting', 'settings-file': 'setting', registry: 'registry', file: 'file' }, x.storageKind) ?? null, true), ...(x.tables ? { state: `tables: ${[...x.tables].sort().join(', ')}` } : {}) }];
  }),
  kind('sources', 'The original files it was built from', 'original file', 'original files', function* (ix, other) {
    if (!hasSources(other)) return;
    // A map can name the folder it was built in, and that's another one with every build.
    const base = isBuildFolder(sharedFolder(nodesOf(ix, 'source-file').map((s) => s.path)));
    for (const s of nodesOf(ix, 'source-file')) if (own(s.path)) yield [s.path.slice(base), { ...item(s.path, [s.id], s.lines === undefined ? null : number(s.lines, 'line'), true), ...(s.contentAvailable ? { text: { file: s.path, map: s.sourceMapPath } } : {}), ...(s.lines === undefined || !s.print ? {} : { state: number(s.lines, 'line'), marks: new Map([['text', s.print]]), size: s.lines }) }];
  }, hasRoomFor('sources')),
  kind('offers', 'What it offers other programs', 'function for other programs', 'functions for other programs', function* (ix) {
    const shown = nodesOf(ix, 'native-function').filter((f) => f.exported && !isUnnamedFunction(f));
    const ids = new Map(shown.map((f) => [f.name, f.id]));
    for (const name of ix.project.target.offers ?? ids.keys()) yield [name, item(name, ids.has(name) ? [ids.get(name)!] : [], null, true)];
  }, (ix) => ix.project.target.offers !== undefined || hasAll('functions', 'native-function')(ix)),
  kind('borrowed', 'Borrowed functions', 'borrowed function', 'borrowed functions', function* (ix) {
    const imports = nodesOf(ix, 'native-import');
    const purposes = ix.project.target.appKind === 'native' ? importPurposes(imports) : null;
    // Whether one counts as part of every program depends on what else is borrowed, so that's asked of both versions.
    for (const i of imports) { const p = purposes?.get(i.id); yield [`${i.library.toLowerCase()}!${i.entryPoint}`, { ...item(i.entryPoint, [i.id], p && p.purpose !== 'other' ? `for ${PURPOSE.get(p.purpose)!.noun}` : i.library || null, true), ...(p?.runtime ? { quiet: true as const } : {}) }]; }
  }),
  // Two installers can be held against each other, and an installer can't be against a folder.
  kind('installing', 'What installing it does', 'thing that installing it does', 'things that installing it does', function* (ix, other) {
    if (ix.project.installer && other.project.installer) for (const d of buildInstalling(ix.project.installer)) yield [d.id, { ...item(d.title, [], plainText(d.text)), state: steady(plainText(d.text)), ...(d.isNotable ? { big: true as const } : {}) }];
  }),
  kind('programs', 'Programs it brings along', 'program that comes along', 'programs that come along', function* (ix) {
    for (const f of [...ix.project.contents ?? [], ...ix.project.around ?? []]) if (/\.exe$/iu.test(f.path) && !f.files) yield [basename(f.path).toLowerCase(), { ...item(basename(f.path), [], null, true), state: size(f.bytes), size: f.bytes }];
  }),
  kind('native-files', 'Native code files', 'native code file', 'native code files', function* (ix) {
    const inside = ({ bytes, print, ...n }: Pick<NodeOf<'native-addon'>, 'bytes' | 'print' | 'borrows'>): Pick<Known, 'state' | 'size' | 'marks' | 'can'> => {
      const abilities = abilitiesOf(n);
      return { ...(bytes === null ? {} : { state: size(bytes), size: bytes }), ...(print ? { marks: new Map([['bytes', print]]) } : {}), ...(abilities ? { can: new Map(abilities.can.map((x) => [x.id, x.says])) } : {}) };
    };
    for (const a of nodesOf(ix, 'native-addon')) yield [basename(a.path), { ...item(basename(a.path), [a.id], abilitiesBrief(a), true), ...inside(a) }];
    // An Android app has one of each for every kind of processor. The first stands for all.
    const seen = new Set<string>();
    for (const f of nodesOf(ix, 'file')) {
      const name = basename(f.path);
      if (!/^lib\/.+\.so$/u.test(f.path)) continue;
      yield [name, { ...item(name, [f.id], ix.project.target.appKind === 'android' ? table('androidParts').nativeFileWords(name) : null, true), ...(seen.has(name) ? {} : inside(f)) }];
      seen.add(name);
    }
  }),
  kind('classes', 'Classes', 'class', 'classes', function* (ix) {
    // How much code a class has says whether it was worked on, where the program tells.
    const code = new Map<string, { methods: number; bytes: number }>();
    if (ix.project.target.appKind === 'dotnet') for (const m of nodesOf(ix, 'managed-method')) if (m.ilSize) { const c = code.get(m.declaringType) ?? { methods: 0, bytes: 0 }; c.methods++; c.bytes += m.ilSize; code.set(m.declaringType, c); }
    const isMadeUp = madeUp(nodesOf(ix, 'managed-type').filter((t) => !t.compilerGenerated).map((t) => t.name));
    for (const t of nodesOf(ix, 'managed-type')) {
      if (t.renamed || t.compilerGenerated || /[<>]/u.test(t.fullName) || isMadeUp(t.name)) continue;
      const c = code.get(t.fullName);
      yield [t.fullName, { ...item(t.fullName, [t.id], null, true), ...(c ? { state: `${number(c.methods, 'method')}, ${number(c.bytes, 'byte')} of code`, size: c.bytes } : {}) }];
    }
  }, hasAll('types', 'managed-type')),
  kind('packages', 'Go packages', 'Go package', 'Go packages', function* (ix) {
    const packages = new Map<string, string[]>();
    for (const f of nodesOf(ix, 'native-function')) if (f.package?.includes('.')) pushTo(packages, f.package, f.id);
    for (const [name, ids] of packages) yield [name, item(name, ids.slice(0, 50), null, true)];
  }, hasAll('functions', 'native-function')),
  kind('functions', 'Functions that go by a name', 'named function', 'named functions', function* (ix) {
    for (const f of nodesOf(ix, 'native-function')) if (!f.exported && f.name !== 'entry' && !isUnnamedFunction(f) && !/^_|\b(?:std|__\w+)::|::virtual_\d+$/u.test(f.name) && (f.package === undefined || f.package === 'main')) yield [f.name, item(f.name, [f.id], null, true)];
  }, hasAll('functions', 'native-function')),
  kind('files', 'Files of code', 'file of code', 'files of code', function* (ix) {
    // Pieces of a bundle that only differ in the made-up part of their names are told together. `chunk-bbozeimx.js` could be a word, unless there are many like it.
    // Of the web pages only those that run something: an app may bring along a whole manual.
    const pages = new Set(nodesOf(ix, 'process').map((p) => p.path));
    const files = nodesOf(ix, 'file').filter((f) => f.path !== '' && (f.fileKind === 'javascript' || (f.fileKind === 'html' && pages.has(f.path))) && own(f.path));
    const alike = new Map<string, number>();
    const ending = (f: NodeOf<'file'>) => f.path.replace(EIGHT, '$1*');
    for (const f of files) alike.set(ending(f), (alike.get(ending(f)) ?? 0) + 1);
    const pieces = new Map<string, NodeOf<'file'>[]>();
    for (const f of files) pushTo(pieces, alike.get(ending(f))! > 3 ? ending(f) : plainFile(f.path), f);
    for (const [key, all] of pieces) {
      const [bytes, isKnown] = [all.reduce((n, f) => n + (f.bytes ?? 0), 0), all.every((f) => f.bytes !== null)];
      const state = `${all.length > 1 ? `${number(all.length, 'file')}, ` : ''}${size(bytes)}`;
      // Two files of the same size can still differ, and two that seem the same size by a few bytes.
      const one = all.length === 1 ? all[0]! : null;
      const marks = new Map([...(one?.print ? [['text', one.print] as const] : []), ...(isKnown ? [['bytes', String(bytes)] as const] : [])]);
      yield [key, { ...item(key, all.map((f) => f.id), isKnown ? state : null, true), marks, ...(isKnown ? { state, size: bytes } : {}), ...(one ? { text: { file: one.path } } : {}) }];
    }
  }, hasRoomFor('files')),
  kind('made', 'How big it is, and what it was made with', 'number', 'numbers', function* (ix) {
    const { project } = ix;
    const whole = nodesOf(ix, 'file').find((f) => f.path === '');
    const bytes = project.contents ? project.contents.reduce((n, f) => n + f.bytes, 0) : whole?.bytes ?? null;
    const lines = nodesOf(ix, 'source-file').reduce((n, s) => n + (own(s.path) ? s.lines ?? 0 : 0), 0);
    if (lines) yield ['lines', { ...item('Lines in the original files', []), state: lines.toLocaleString('en-US') }];
    // Of a folder it's known what it takes up as a whole, and what for.
    const space = project.around ? spaceOf(project) : null;
    if (space) yield ['folder', { ...item('Its whole folder', []), state: size(space.bytes) }];
    for (const s of space?.shares ?? []) if (s.id !== 'rest') yield [`space:${s.id}`, { ...item(s.title, []), state: size(s.bytes) }];
    if (bytes) yield ['size', { ...item(project.contents ? 'Everything in it, unpacked' : 'Size', []), state: size(bytes) }];
    for (const [category, label] of [['functions', 'Functions found'], ['types', 'Classes found'], ['methods', 'Methods found']] as const) { const f = project.findings.find((x) => x.category === category); if (f?.count) yield [category, { ...item(label, []), state: f.count.toLocaleString('en-US') }]; }
    const { runsOn } = project.target;
    if (runsOn) yield ['engine', { ...item('The Electron it runs on', []), state: `${runsOn.electron} with Chromium ${runsOn.chromium}` }];
    if (project.target.madeWith) yield ['by', { ...item('Made with', []), state: project.target.madeWith }];
    const framework = nodesOf(ix, 'assembly')[0]?.framework;
    if (framework) yield ['for', { ...item('Made for', []), state: framework }];
  }),
];

/** Build tools put a mark of a file's contents into its name, which changes with every version: `main.3f9a1c2e.js`, `shared-C8mmSgEa.js`, `4711.js`. */
const HEX = /(^|[/._-])(?=[\da-f]*\d)(?=\d*[a-f])[\da-f]{8,40}(?=[/._-]|$)/gu;
/** Only with something in front of it in the file's own name: `settings.js` and `key_hook.js` have eight letters as well. */
const EIGHT = /(?<=[^/])([.-])([\w-]{8})(?=(?:\.\w+){1,3}$)/u;
/** Of six letters or ten, and one or two after each other: `main.C8mmSg.DxR3pQ9_aZ.js`. */
const MARK = /(?<=[^/])([.-])([\w-]{6,12})(?=(?:[.-]\*)?(?:\.\w+){1,3}$)/u;
/** A piece of a bundle goes by its number, which the next build gives to another: `4711.js`, `8615-3f9a1c2e.js`, `048.bundle.js`. */
const ONLY_NUMBER = /(^|\/)\d+(?=[.-])/u;
/** A folder that's named after one build: `_next/static/xT4b9QzW1nLkR7vYc2MdE/`. */
const BUILD_FOLDER = /(^|\/)(?=[\w-]*\d)(?=[\w-]*[a-z])(?=[\w-]*[A-Z])[\w-]{20,24}(?=\/)/gu;
/** `mainView`, `renderer`, `worker01` and `es2017` mean something. */
const WORDS = /^[A-Z]?[a-z]{2,}(?:[A-Z][a-z]{2,})*\d{0,2}$|^[a-z-]+$|^(?:es|v)\d+$/u;
const unmarked = (path: string): string => path.replace(MARK, (whole, before: string, end: string) => (WORDS.test(end) ? whole : `${before}*`));
const plainFile = (path: string): string => unmarked(unmarked(path.replace(BUILD_FOLDER, '$1*').replace(HEX, '$1*').replace(ONLY_NUMBER, '$1*')));

/** Everything that's compared and can be new, by its short name. */
export const COMPARED: readonly { id: string; title: string }[] = KINDS.filter(({ id }) => id !== 'made').map(({ id, title }) => ({ id, title }));

/** Which of two releases came first, by their numbers. A trial release comes before the one it's a trial of. 0 when they don't say. */
export function compareVersions(a: string | null, b: string | null): number {
  const parts = (v: string | null) => {
    const m = /\d+(?:\.\d+)*/u.exec(v ?? '');
    if (!m) return null;
    const trial = /^[-.+_ ]?(alpha|a|beta|b|rc|pre|preview|dev|nightly|canary|insiders?)[-._ ]?(\d*)/iu.exec(v!.slice(m.index + m[0].length));
    return { numbers: m[0].split('.').map(Number), stage: trial ? ['dev', 'nightly', 'canary', 'pre', 'insider', 'preview', 'a', 'alpha', 'b', 'beta', 'rc'].indexOf(trial[1]!.toLowerCase().replace(/^insiders$/u, 'insider')) : 99, trial: Number(trial?.[2] || 0) };
  };
  const [x, y] = [parts(a), parts(b)];
  if (!x || !y) return 0;
  for (let i = 0; i < Math.max(x.numbers.length, y.numbers.length); i++) { const d = (x.numbers[i] ?? 0) - (y.numbers[i] ?? 0); if (d) return d; }
  return x.stage - y.stage || x.trial - y.trial;
}

/** What a background part of an Android app waits for. */
const wokenBy = (c: NodeOf<'android-component'>, x: Known): Known => {
  const events = [...new Set(entriesOf(c).flatMap((e) => e.actions.map((a) => eventMeaning(a) ?? [])).flat())].sort();
  return { ...x, state: events.length ? `runs when ${plainText(list(events, 6, 'or'))}` : 'nothing in the system wakes it' };
};
/** How long the path is that all of these begin with. */
function sharedFolder(paths: readonly string[]): string {
  let shared = paths[0]?.slice(0, paths[0].lastIndexOf('/') + 1) ?? '';
  for (const p of paths) while (shared && !p.startsWith(shared)) shared = shared.slice(0, shared.lastIndexOf('/', shared.length - 2) + 1);
  return shared;
}
/** `home/runner/work/notes-1041/` is where something was built. `app/src/` is how its authors arranged it. */
const isBuildFolder = (folder: string): number => (/^\/?(?:home|Users|root|builds?|tmp|var|opt|github|[A-Z]:)\//u.test(folder) ? folder.length : 0);

function gather(ix: ProjectIndex, of: Of, other: ProjectIndex): Map<string, Known> {
  const out = new Map<string, Known>();
  for (const [name, x] of of(ix, other)) { const key = steady(name); const known = out.get(key); if (known) known.ids.push(...x.ids); else out.set(key, { ...x, ids: [...x.ids] }); }
  return out;
}

/** The scripts that a map says nothing about: there was no room for them, or no sense in them. What's in those can't be told as new or gone. */
const unread = (ix: ProjectIndex) => new Set(nodesOf(ix, 'file').flatMap((f) => (f.analysisIssue ? [f.path] : [])));
const bundleOf = (s: NodeOf<'source-file'>) => plainFile(s.sourceMapPath.replace(/\.map$/u, ''));
/** Bundles that are there and don't say what they were built from, although others of the app do. */
function silent(ix: ProjectIndex): Set<string> {
  const sources = nodesOf(ix, 'source-file');
  if (!sources.length) return new Set();
  const telling = new Set(sources.map(bundleOf));
  return new Set(nodesOf(ix, 'file').flatMap((f) => (f.fileKind === 'javascript' && !telling.has(plainFile(f.path)) ? [plainFile(f.path)] : [])));
}
/** Files with the very same text under another name. Only where both are the only ones with it: many files hold the same few lines. */
function movesBetween(gone: readonly [string, Known][], added: readonly [string, Known][]): Map<string, Known> {
  const by = (items: readonly [string, Known][]) => { const at = new Map<string, [string, Known] | null>(); for (const x of items) { const print = x[1].marks?.get('text'); if (print) at.set(print, at.has(print) ? null : x); } return at; };
  const [from, moves] = [by(gone), new Map<string, Known>()];
  if (from.size) for (const [print, to] of by(added)) { const was = from.get(print); if (to && was) moves.set(to[0], was[1]); }
  return moves;
}
/** The files that say something is there. */
const saidIn = (ix: ProjectIndex, ids: readonly string[]): string[] => ids.flatMap((id) => (ix.byId.get(id)?.evidence ?? []).flatMap(({ location: at }) => (at?.kind === 'source-range' ? [at.file] : [])));

/**
 * Await `prepareFor` both maps first. `shown`: the map that people look at, when that's yet another one
 * of the newer version. What's new or changed then leads to its parts.
 */
export function compareMaps(before: StudioProject, after: StudioProject, shown?: StudioProject): Comparison {
  const [a, b, seen] = [indexProject(before), indexProject(after), shown && indexProject(shown)];
  const sections: Section[] = [];
  const tooMany: string[] = [];
  let [shared, differ, unsure] = [0, 0, 0];
  const [lostA, lostB] = [unread(a), unread(b)];
  const [scriptsA, scriptsB] = [a, b].map((ix) => new Map(nodesOf(ix, 'file').map((f) => [f.path, f])));
  /** The very same script in both, as far as anyone looked. Whatever is in there was there before. */
  const isUntouched = (path: string) => { const [f, g] = [scriptsA!.get(path), scriptsB!.get(path)]; return f !== undefined && g !== undefined && (f.print !== undefined && g.print !== undefined ? f.print === g.print : f.bytes === g.bytes); };
  const [silentA, silentB] = [silent(a), silent(b)];
  /** Leaves out what the other map may only have missed, and what's in every program. */
  const sure = (ix: ProjectIndex, other: ProjectIndex, lost: ReadonlySet<string>, quietly: ReadonlySet<string>, items: [string, Known][]) => items.filter(([, x]) => {
    if (x.quiet) return false;
    const [files, api] = [lost.size && isScripted(ix) ? saidIn(ix, x.ids) : [], ix.byId.get(x.ids[0] ?? '')];
    if (files.length > 0 && files.every((f) => lost.has(f))) { if (!files.every(isUntouched)) unsure++; return false; }
    // One that's put together while the app runs can have the same functions as before, or none that can be named.
    if (api?.kind === 'bridge-api' && nodesOf(other, 'bridge-api').some((o) => o.apiKey === api.apiKey && (o.unknownMemberCount > 0 || !bridgeFunctions(o).length))) { unsure++; return false; }
    // What a bundle was built from is only known where its source map comes along.
    if (quietly.size && api?.kind === 'source-file' && x.ids.every((id) => { const s = ix.byId.get(id); return s?.kind === 'source-file' && quietly.has(bundleOf(s)); })) { unsure++; return false; }
    return true;
  });
  const oneSided = hasSources(a) === hasSources(b) ? null : hasSources(a) ? 'before' as const : 'after' as const;
  let stripped: 'before' | 'after' | null = null;
  const plain = ({ label, note, code, ids, big, text }: Known): Item => ({ label, note, code, ids, ...(big ? { big } : {}), ...(text ? { text } : {}) });
  for (const { id, title, of, isWhole = () => true } of KINDS) {
    if (!isWhole(a) || !isWhole(b)) { tooMany.push(id); continue; }
    const [old, now, here] = [gather(a, of, b), gather(b, of, a), seen && gather(seen, of, a)];
    // Names that a linker threw away aren't functions that are gone.
    if (id === 'functions' && (old.size === 0) !== (now.size === 0) && nodesOf(old.size ? b : a, 'native-function').length > 0) { stripped = now.size ? 'before' : 'after'; continue; }
    const at = (key: string, x: Known): Known => (here ? { ...x, ids: here.get(key)?.ids ?? [] } : x);
    const [came, went] = [sure(b, a, lostA, silentA, [...now].filter(([key]) => !old.has(key))), sure(a, b, lostB, silentB, [...old].filter(([key]) => !now.has(key)))];
    const moves = movesBetween(went, came);
    const added = came.filter(([key]) => !moves.has(key)).map(([key, x]) => plain(at(key, x)));
    const isMoved = new Set(moves.values());
    const gone = went.filter(([, x]) => !isMoved.has(x)).map(([, x]) => plain(x));
    const moved = came.flatMap(([key, x]): Moved[] => { const was = moves.get(key); if (!was) return []; const { text: _, ...same } = plain(at(key, x)); return [{ ...same, note: null, from: was.label, to: x.label, edited: `moved from ${was.label}`, was: was.ids }]; });
    const changed = [...[...now].flatMap(([key, x]) => {
      const was = old.get(key);
      const isOther = was && ((was.state !== undefined && x.state !== undefined && was.state !== x.state) || [...x.marks ?? []].some(([file, mark]) => (was.marks?.get(file) ?? mark) !== mark));
      const [from, to] = [was?.state ?? '', x.state ?? ''];
      const only = (one: Known, other: Known) => (one.can && other.can ? [...one.can].flatMap(([id, says]) => (other.can!.has(id) ? [] : [says])) : []);
      const [gains, loses] = was ? [only(x, was), only(was, x)] : [[], []];
      return isOther ? [{ by: Math.abs((x.size ?? 0) - (was.size ?? 0)), moved: { ...plain(at(key, x)), note: x.note === to ? null : x.note, from, to, ...(from === to ? { edited: id === 'native-files' ? `another build${to && `, ${to}`}` : to ? `${to}, edited` : 'another version' } : {}), ...(gains.length ? { gains } : {}), ...(loses.length ? { loses } : {}), was: was.ids, ...(was.text ? { wasText: was.text } : {}) } satisfies Moved }] : [];
    }).sort((x, y) => y.by - x.by).map((x) => x.moved), ...moved];
    shared += [...now.keys()].filter((key) => old.has(key)).length;
    // Something that only one of the two maps can say at all is no difference between the apps.
    if (id === 'made') { if (changed.length) sections.push({ id, title, added: [], gone: [], changed }); continue; }
    differ += added.length + gone.length;
    const topics = WORDY.has(id) ? { added: topicsOf(added, [...old.values()]), gone: topicsOf(gone, [...now.values()]) } : null;
    if (added.length || gone.length || changed.length) sections.push({ id, title, added, gone, changed, ...(topics?.added.length || topics?.gone.length ? { topics } : {}) });
  }
  const growth = growthOf(a.project, b.project);
  const isWorthAWord = growth !== null && Math.abs(growth.to - growth.from) > Math.max(5 * 1_048_576, growth.from / 10);
  const blind = { before: [...lostA].filter((path) => !isUntouched(path)).length, after: [...lostB].filter((path) => !isUntouched(path)).length };
  const [x, y] = [a.project.target, b.project.target];
  const stem = (name: string) => name.toLowerCase().replace(/\.(?:exe|dll|apk|apks|xapk|apkm|aab|asar|elf|macho|so)$/u, '').replace(/[\s._-]*v?\d[\w.-]*$/u, '');
  // An Android app goes by one name for as long as it lives.
  const id = (ix: ProjectIndex) => (ix.project.target.appKind === 'android' ? nodesOf(ix, 'package').find((p) => p.path === 'AndroidManifest.xml')?.name : undefined);
  const isNamedTheSame = id(a) !== undefined && id(b) !== undefined ? id(a) === id(b) : stem(x.name) === stem(y.name) || (x.about?.productName !== undefined && x.about.productName === y.about?.productName) || (shared > 10 && shared > differ);
  const release = (ix: ProjectIndex): Release => ({
    name: titleOf(ix.project), version: ix.project.target.version, reader: ix.reader, made: ix.project.analysis.engine.version, isPart: ix.project.analysis.coverage.status !== 'complete' && tooMany.length === 0 && (ix.reader === 'REA' || unread(ix).size === 0),
  });
  return {
    before: release(a), after: release(b), isSame: x.sha256 === y.sha256 && !sections.length, ...(x.sha256 === y.sha256 && sections.length ? { isSameCode: true as const } : {}), ...(unsure ? { unsure } : {}), ...(blind.before || blind.after ? { blind } : {}), ...(oneSided ? { oneSided } : {}), ...(stripped ? { stripped } : {}), ...(isWorthAWord ? { grew: growth } : {}), isOneApp: x.appKind === y.appKind && isNamedTheSame,
    isCut: [a, b].some((ix) => { const types = nodesOf(ix, 'managed-type').filter((t) => !t.compilerGenerated); const isMadeUp = madeUp(types.map((t) => t.name)); return types.some((t) => t.renamed || isMadeUp(t.name)); }), tooMany, sections, shared,
  };
}

/** The same two the other way round: what was new is gone. */
export function turned(c: Comparison): Comparison {
  return { ...c, before: c.after, after: c.before, ...(c.grew ? { grew: { from: c.grew.to, to: c.grew.from, most: c.grew.most && { ...c.grew.most, isNew: false } } } : {}), sections: c.sections.map((s) => ({ ...s, added: s.gone, gone: s.added, ...(s.topics ? { topics: { added: s.topics.gone, gone: s.topics.added } } : {}), changed: s.changed.map(({ text, wasText, gains, loses, ...x }) => ({ ...x, from: x.to, to: x.from, ids: x.was, was: x.ids, ...(loses ? { gains: loses } : {}), ...(gains ? { loses: gains } : {}), ...(wasText ? { text: wasText } : {}), ...(text ? { wasText: text } : {}) })) })) };
}

/** What may make two maps differ although the apps don't. */
export function doubtsAbout({ before: a, after: b, isOneApp, isCut, tooMany, unsure, blind, oneSided, stripped }: Comparison): string[] {
  const [n, m] = [blind?.before ?? 0, blind?.after ?? 0];
  return [
    ...(isOneApp ? [] : ['These look like two different apps, so most of this says little.']),
    ...(a.reader !== b.reader ? ['REA made one of these maps and this site made the other. They read different things, so some of this may be about them and not about the app. Dropping both versions here compares like with like.']
      : a.made !== b.made ? [`${a.reader === 'REA' ? 'Two releases of REA' : 'Two releases of this site'} made these maps, and the newer one may read more. Something that seems new or gone may then be neither. Reading both versions again settles it.`] : []),
    ...(n || m ? [`${capital([n && `${count(n, 'script')} of the older one`, m && `${count(m, 'script')} of the newer one`].filter(Boolean).join(' and '))} that ${n + m === 1 ? 'differs wasn’t' : 'differ weren’t'} read, so something may only seem to be ${n && m ? 'new or gone' : n ? 'new' : 'gone'}.`] : []),
    ...(a.isPart || b.isPart ? [`${a.isPart && b.isPart ? 'Neither was' : `The ${a.isPart ? 'older' : 'newer'} one wasn’t`} read in full, so something may only seem to be new or gone.`] : []),
    ...(unsure ? [`Whether ${count(unsure, 'more thing')} ${unsure === 1 ? 'is' : 'are'} new or gone can’t be told: only one of the two maps could read where ${unsure === 1 ? 'it is' : 'they are'}.`] : []),
    ...(oneSided ? [`Only the ${oneSided === 'after' ? 'newer' : 'older'} one says what it was built from, so its original files and the packages in its bundles aren’t compared.`] : []),
    ...(stripped ? [`The ${stripped === 'after' ? 'newer' : 'older'} one was built without the names of its functions, so those aren’t compared.`] : []),
    ...(tooMany.length ? [`An app this big has more ${plainText(list(KINDS.filter((k) => tooMany.includes(k.id) && k.id !== 'packages' && !(k.id === 'offers' && tooMany.includes('functions'))).map((k) => k.noun[1].replace('named ', ''))))} than a map shows, so those are only counted here.`] : []),
    ...(isCut && !tooMany.includes('classes') ? ['Names that were cut when the app was built change with every version, so classes without a name of their own are left out.'] : []),
  ];
}

/** Kinds whose names were made up by the app's authors, one for each piece of work. */
const WORDY: ReadonlySet<string> = new Set(['sources', 'classes', 'packages', 'functions', 'files']);
const wordsIn = (label: string) => new Set((label.split(/[/.]/u).slice(-2).join('/').replace(/\.\w+$/u, '').match(/[A-Z]?[a-z]{3,}|[A-Z]{3,}(?![a-z])/gu) ?? []).map((w) => w.toLowerCase().replace(/(?<=[a-z]{2}[^aious])s$/u, '')));
/** The words that these have in their names and everything in the other version mostly doesn't. */
function topicsOf(items: readonly Item[], others: readonly Item[]): Topic[] {
  if (items.length < 5) return [];
  const tally = (items: readonly Item[]) => { const n = new Map<string, number>(); for (const x of items) for (const w of wordsIn(x.label)) n.set(w, (n.get(w) ?? 0) + 1); return n; };
  const [now, before] = [tally(items), tally(others)];
  // A word such as "dialog" is in names all over an app, whatever it's about.
  const usual = (w: string) => (before.get(w) ?? 0) / Math.max(40, others.length);
  return [...now].filter(([w, n]) => n >= 3 && n / items.length >= 0.12 && n / items.length > 3 * usual(w) && usual(w) < 0.04).sort((x, y) => y[1] - x[1]).slice(0, 4);
}

/** What stands out, in sentences: what it can do now that it couldn't, and what its authors worked on. */
export function tellChanges({ sections, isSame, isSameCode, before, after, tooMany, stripped, grew }: Comparison): string[] {
  if (isSame) return ['Nothing can have changed: this is the very same file.'];
  if (!sections.length) return ['The two files differ, but nothing that’s compared here does.'];
  const same = isSameCode && (before.made === after.made && before.reader === after.reader ? 'The app’s own code is the very same file. What differs lies next to it.' : 'This is the very same file. What’s listed here was there all along: the newer map only reads more.');
  if (sections.every((s) => s.id === 'made')) return [same || (tooMany.length || stripped ? 'Of what could be compared, nothing is new or gone. Its size or its numbers changed.' : 'Nothing that goes by a name is new or gone. Only its size or its numbers changed.')];
  const out: string[] = same ? [same] : [];
  const said = (items: readonly Item[], of: (x: Item) => string = (x) => x.label) => plainText(list(items.map(of), 6));
  const by = (id: string) => sections.find((s) => s.id === id);
  const big = (id: string, side: 'added' | 'gone') => (by(id)?.[side] ?? []).filter((x) => x.big);
  const tell = (id: string, side: 'added' | 'gone', of: (items: Item[]) => string) => { const items = big(id, side); if (items.length) out.push(of(items)); };
  const small = (d: Item) => d.label[0]!.toLowerCase() + d.label.slice(1);
  tell('installing', 'added', (x) => `Installing it now does more: ${said(x, small)}.`);
  tell('installing', 'gone', (x) => `Installing it no longer does this: ${said(x, small)}.`);
  tell('installs', 'added', (x) => `Installing it now runs ${said(x)}.`);
  tell('installs', 'gone', (x) => `Installing it no longer runs ${said(x)}.`);
  tell('install-deeds', 'added', (x) => `When it’s installed it now also ${said(x)}.`);
  tell('install-deeds', 'gone', (x) => `When it’s installed it no longer ${said(x)}.`);
  tell('install-files', 'added', (x) => `More of its code runs when it’s installed: ${said(x)}.`);
  const edited = by('install-files')?.changed ?? [];
  if (edited.length) out.push(`Code that runs when it’s installed was changed: ${said(edited)}.`);
  tell('elsewhere', 'added', (x) => `Not from npm’s registry: ${said(x)}.`);
  tell('needs', 'added', (x) => `${x.length === 1 ? 'One more package is' : 'More packages are'} installed with it: ${said(x)}.`);
  tell('needs', 'gone', (x) => `No longer installed with it: ${said(x)}.`);
  tell('offers', 'gone', (x) => `Code can no longer call ${said(x)}.`);
  tell('permissions', 'added', (x) => `It asks the user for ${x.length === 1 ? 'one more thing' : 'more'}: ${said(x)}.`);
  tell('permissions', 'gone', (x) => `It no longer asks for ${said(x)}.`);
  tell('sites', 'added', (x) => `It may now also read and change ${said(x)}.`);
  tell('sites', 'gone', (x) => `It may no longer read and change ${said(x)}.`);
  tell('in-sites', 'added', (x) => `In websites it now also does this: ${said(x)}.`);
  tell('in-sites', 'gone', (x) => `In websites it no longer does this: ${said(x)}.`);
  tell('browser', 'added', (x) => `Its code can now also ${said(x, (f) => f.note!)}.`);
  tell('browser', 'gone', (x) => `No code was found any more to ${said(x, (f) => f.note!)}.`);
  tell('starts', 'added', (x) => `It now also starts ${said(x)}.`);
  tell('starts', 'gone', (x) => `It no longer starts ${said(x)}.`);
  tell('on-computer', 'added', (x) => `New in its code: it ${said(x, small)}.`);
  tell('on-computer', 'gone', (x) => `No longer in its code: it ${said(x, small)}.`);
  tell('editor', 'added', (x) => `In the editor its code can now also ${said(x, (f) => f.note!)}.`);
  tell('editor', 'gone', (x) => `In the editor, no code was found any more to ${said(x, (f) => f.note!)}.`);
  tell('features', 'added', (x) => `Its code now also ${said(x, (f) => f.note!)}.`);
  tell('features', 'gone', (x) => `No code was found any more that ${said(x, (f) => f.note!)}.`);
  tell('reach', 'added', (x) => `Its code can now also ${said(x, (r) => TELLING_REACH[r.label]!)}.`);
  tell('reach', 'gone', (x) => `No code was found any more to ${said(x, (r) => TELLING_REACH[r.label]!)}.`);
  tell('libraries', 'added', (x) => `It brings along new code for ads or tracking: ${said(x)}.`);
  tell('libraries', 'gone', (x) => `Code for ads or tracking is gone: ${said(x)}.`);
  for (const x of (by('native-files')?.changed ?? []).filter((x) => x.gains?.length).slice(0, 3)) out.push(`By the functions it borrows, ${x.label} can now also ${plainText(list(x.gains!, 4))}.`);
  const sources = by('sources');
  if (sources) {
    const parts = [sources.added.length && `${number(sources.added.length, 'is', 'are')} new`, sources.changed.length && `${number(sources.changed.length, 'was', 'were')} changed`, sources.gone.length && `${number(sources.gone.length, 'is', 'are')} gone`].filter((x): x is string => typeof x === 'string');
    out.push(`Of the original files it was built from, ${plainText(list(parts))}.`);
  }
  const wordy = sections.find((s) => s.topics?.added.length);
  if (wordy) out.push(`Names say what the new ${wordy.id === 'sources' ? 'ones' : KINDS.find((k) => k.id === wordy.id)!.noun[1]} are about: ${plainText(list(wordy.topics!.added.map(([word, n], i) => `${n.toLocaleString('en-US')} have “${word}”${i ? '' : ' in them'}`)))}.`);
  if (grew) out.push(`It ${grew.to > grew.from ? 'grew' : 'shrank'} from ${size(grew.from)} to ${size(grew.to)}.${grew.most ? ` Most of that is ${readableName(grew.most.name)}${grew.most.isNew ? ', which is new' : ''}: ${size(grew.most.bytes)}.` : ''}`);
  return out;
}

/** How much of everything is new, gone and changed. */
function countChanges({ sections }: Comparison): string[] {
  const out: string[] = [];
  const numbers = (side: 'added' | 'gone') => sections.filter((s) => s.id !== 'sources' && s[side].length).map((s) => { const { noun } = KINDS.find((k) => k.id === s.id)!; return count(s[side].length, noun[0], noun[1]); });
  const [added, gone, versions] = [numbers('added'), numbers('gone'), sections.find((s) => s.id === 'libraries')?.changed.length ?? 0];
  if (added.length) out.push(`New: ${plainText(list(added, 8))}.`);
  if (gone.length) out.push(`Gone: ${plainText(list(gone, 8))}.`);
  if (versions) out.push(`${capital(count(versions, 'library or package', 'libraries and packages'))} came in another version.`);
  return out;
}

/** What a check on every build stops at: things that are new, and doors or windows that are less closed than they were. */
export function newIn({ sections }: Comparison, id: string): string[] {
  const s = sections.find((x) => x.id === id);
  if (!s) return [];
  const opened = id === 'install-files' ? s.changed : id === 'doors' ? s.changed.filter((x) => x.to === 'open to every app') : id === 'windows' ? [] : id === 'native-files' ? s.changed.filter((x) => x.gains?.length) : id === 'permissions' ? s.changed.filter((x) => x.to === 'on every version' || x.to === 'when it’s installed') : [];
  return [...s.added.map((x) => x.label), ...opened.map((x) => `${x.label}: ${changeWords(x)}`)];
}
/** Kinds that come from an app's scripts. What a map has of these depends on how much of them was read. */
const FROM_SCRIPTS: ReadonlySet<string> = new Set(['reach', 'browser', 'editor', 'starts', 'on-computer', 'install-deeds', 'install-files', 'offers', 'in-sites', 'letters', 'events', 'addresses', 'servers', 'windows', 'messages', 'bridges', 'stored']);
/** Why it can't be told whether something of this kind is new, or null when it can. */
export function cantTell({ tooMany, before, after, unsure, blind, oneSided }: Comparison, id: string): string | null {
  if (tooMany.includes(id)) return 'an app this big has more of them than a map holds';
  // A big app is never read in full. That only matters where something that wasn't read isn't what it was before.
  if (FROM_SCRIPTS.has(id) && blind?.after) return `${count(blind.after, 'script')} ${blind.after === 1 ? 'that’s new or was changed wasn’t' : 'that are new or were changed weren’t'} read`;
  if (FROM_SCRIPTS.has(id) && unsure) return `${count(unsure, 'thing')} may have been there before, in a script that only one of the maps read`;
  if (FROM_SCRIPTS.has(id) && (before.isPart || after.isPart)) return 'not all of its scripts were read';
  return oneSided && (id === 'sources' || id === 'libraries') ? 'only one of the two says what it was built from' : null;
}

/** How something changed: `3.5.1 → 3.6.0`. */
export const changeWords = ({ from, to, edited, gains, loses }: Pick<Moved, 'from' | 'to' | 'edited' | 'gains' | 'loses'>, arrow = '→'): string =>
  [edited ?? `${from} ${arrow} ${to}`, gains?.length ? `can now also ${plainText(list(gains, 4))}` : '', loses?.length ? `can no longer ${plainText(list(loses, 4, 'or'))}` : ''].filter(Boolean).join(', ');

/** All of it as text, to keep or to send. */
export function changesText(c: Comparison): string {
  const release = (r: Release) => [r.name, r.version].filter(Boolean).join(' ');
  // Some notes are whole sentences.
  const note = (x: Item) => (!x.note ? '' : x.note.endsWith('.') ? `. ${x.note}` : ` (${x.note})`);
  const lines = [`${release(c.before)} -> ${release(c.after)}`, '', ...tellChanges(c), ...countChanges(c), ...doubtsAbout(c).map((n) => `(${n})`)];
  for (const s of c.sections) lines.push('', s.title, ...s.added.map((x) => `+ ${x.label}${note(x)}`), ...s.gone.map((x) => `- ${x.label}${note(x)}`), ...s.changed.map((x) => `~ ${x.label}: ${changeWords(x, '->')}`));
  return `${lines.join('\n')}\n`;
}
