// Android apps. The manifest says what can start the app and what it asks for; the code says which screens open which,
// what they use of the phone, and what they store and contact. REA reads the code with its JADX provider; this site's own
// reader (look/android.ts in the adapter) also says which functions lead there, and which libraries came along.
import type { StudioNode } from '@rea-studio/schema';
import { isClose, waysOut, type Way, type Ways } from './android-ways.js';
import { actionMeaning, eventMeaning, permissionMeaning, shortAction, upTo } from './android-words.js';
import type { Built } from './built.js';
import { MapBuilder } from './map.js';
import type { FeatureWords } from './names/android-parts.js';
import { table } from './tables.js';
import type { PartIndex } from './parts.js';
import { basename, bridgeFunctions, certaintyOf, displayName, isUnlikelyEndpoint, nodesOf, pushTo, seenAt, shortType, shownAddress, type NodeOf, type ProjectIndex } from './project.js';
import type { Path, PathStep, Phrase, Sentence } from './types.js';
import { capital, count, list, ref, say } from './words.js';

type Component = NodeOf<'android-component'>;
type Method = NodeOf<'managed-method'>;
type Borrowed = NodeOf<'external-member'>;
type Type = NodeOf<'managed-type'>;
const MAIN = 'android.intent.action.MAIN';
const SHARES = new Set(['SEND', 'SEND_MULTIPLE'].map((a) => `android.intent.action.${a}`));
const OPENS_THINGS = new Set([...SHARES, ...['VIEW', 'SENDTO', 'EDIT'].map((a) => `android.intent.action.${a}`)]);
/** Methods Android calls by itself when a part starts. The rest wait for a press, a menu or an answer from another screen. */
const RUNS_BY_ITSELF = /^(?:<init>|<clinit>|onCreate|onStart|onResume|onPostCreate|onPostResume|onNewIntent|onStartCommand|onHandleIntent|onHandleWork|onStartJob|doWork|onReceive)$/u;
/** Buttons and the like that the app draws itself. There can be dozens, and they say little about it. */
const CONTROLS = 'controls of its own';
/** Without the permission that goes with these, Android refuses outright. */
const REFUSED_WITHOUT = new Set(['camera', 'microphone', 'location', 'contacts', 'messages', 'call-log', 'calendar']);

/**
 * What a part says it opens, for one of its doors. The record doesn't say which of its doors each entry belongs to, so
 * for a part with both kinds, sharing gets the file types and opening gets the addresses.
 */
function openedBy(c: Component, action: string): string[] {
  const all = c.opens ?? [];
  const both = c.intentActions.some((a) => SHARES.has(a)) && c.intentActions.some((a) => OPENS_THINGS.has(a) && !SHARES.has(a));
  return both ? all.filter((x) => /^[^:]+\/[^:]+$/u.test(x) === SHARES.has(action)) : all;
}

/** The class a method or inner class belongs to, up to the component if there is one. */
function holderFinder(ix: ProjectIndex): (id: string) => string {
  const parent = new Map<string, string>();
  for (const e of ix.project.edges) {
    const from = ix.byId.get(e.source);
    if (e.relation === 'contains' && (from?.kind === 'android-component' || from?.kind === 'managed-type')) parent.set(e.target, e.source);
  }
  return (id) => {
    let at = id;
    for (let i = 0; i < 8; i++) {
      const up = parent.get(at);
      if (!up) return at;
      at = up;
    }
    return at;
  };
}

/** Something the app's code uses of the phone, and the functions it does that with. */
interface Used { id: string; words: FeatureWords; members: Borrowed[]; ways: Way[] }
/** The strongest first: what's about the person, then what more of the app's parts use. */
function featuresUsed(ix: ProjectIndex, ways: Ways): Used[] {
  const { ANDROID_FEATURES } = table('androidParts');
  const by = new Map<string, Borrowed[]>();
  for (const n of nodesOf(ix, 'external-member')) if (n.feature !== undefined && Object.hasOwn(ANDROID_FEATURES, n.feature)) pushTo(by, n.feature, n);
  return Object.entries(ANDROID_FEATURES).flatMap(([id, words]) => {
    const members = by.get(id);
    return members ? [{ id, words, members, ways: members.flatMap((m) => ways.to.get(m.id) ?? []).sort((a, b) => length(a) - length(b)) }] : [];
  });
}
/** Names that say nothing make a way harder to follow. */
const length = (w: Way) => w.through.length + w.through.filter((m) => isCutName(m.declaringType)).length * 2;
const isCutName = (type: string) => !type.includes('.') || /^[a-z]{1,2}\d?$/iu.test(shortType(type)) || /^X\.\w{3,4}$/u.test(type);

export function buildAndroid(ix: ProjectIndex, parts: PartIndex): Built {
  const b = new MapBuilder();
  const ways = b.lane('ways', 'Ways in', 'What can start it', 'No way in found');
  const screens = b.lane('screens', 'Screens', 'What people see', 'No screens found');
  const behind = b.lane('behind', 'Background', 'Works without a screen', 'No background parts found');
  const reach = b.lane('reach', 'Reaches', 'The phone, stored data and addresses', 'No stored data or addresses found');
  const asks = b.lane('asks', 'Asks for', 'Permissions', 'No permissions found');

  const holder = holderFinder(ix);
  const out = waysOut(ix, holder);
  const { androidRole, libraryKind, LIBRARY_KINDS, nativeFileWords } = table('androidParts');
  const components = nodesOf(ix, 'android-component');
  const own = components.filter((c) => parts.partOf.get(c.id)!.owner === null);
  const foreign = components.filter((c) => parts.partOf.get(c.id)!.owner !== null);
  const icons = own.filter((c) => c.launcher);
  // A car shows its own list of apps, and a service can be in that one.
  const launchers = icons.some((c) => c.componentType === 'activity') ? icons.filter((c) => c.componentType === 'activity') : icons;
  const activities = own.filter((c) => c.componentType === 'activity').sort((x, y) => Number(y.launcher) - Number(x.launcher) || linkCount(ix, y) - linkCount(ix, x));
  const types = nodesOf(ix, 'managed-type');
  const named = types.filter((t) => !t.renamed && !t.compilerGenerated && parts.partOf.get(t.id)!.owner === null);
  const titled = (c: Component) => (launchers.includes(c) ? 'opens first' : c.title ? `“${c.title}”` : null);

  if (activities.length) {
    const card = b.card(screens, { id: 'screens-own', title: capital(count(activities.length, 'screen')), family: 'runtime' });
    for (const c of activities) b.row(card, { id: c.id, label: displayName(c), detail: titled(c), ids: [c.id] });
  }
  // A class inside another one is part of it.
  const roles = new Map(named.filter((t) => holder(t.id) === t.id || ix.byId.get(holder(t.id))?.kind === 'android-component').map((t) => [t, androidRole(t.extends)] as const));
  const byRole = new Map<string, Type[]>();
  for (const [t, role] of roles) if (role) pushTo(byRole, role.many, t);
  const roleCard = (seen: boolean) => {
    for (const [many, found] of byRole) {
      const role = androidRole(found[0]!.extends)!;
      if (role.seen !== seen) continue;
      const card = b.card(seen ? screens : behind, { id: `role:${many}`, title: capital(count(found.length, role.is.replace(/^an? /u, ''), many)), note: 'judging by what they build on', family: seen ? 'runtime' : 'code', quiet: many === CONTROLS });
      for (const t of found.sort((x, y) => linkCount(ix, y) - linkCount(ix, x))) b.row(card, { id: t.id, label: shortType(t.fullName), ids: [t.id] });
    }
  };
  roleCard(true);
  // React Native, Flutter, Unity and the like keep the app's own code in a file that Android knows nothing of.
  const elsewhere = nodesOf(ix, 'file').filter((f) => f.ownCode !== undefined);
  if (elsewhere.length) {
    const card = b.card(behind, { id: 'own-code', title: 'Its own code', note: `${[...new Set(elsewhere.map((f) => f.ownCode!))].join(' and ')}, kept apart from Android’s`, family: 'runtime' });
    for (const f of elsewhere) { const n = (ix.outgoing.get(f.id) ?? []).filter((e) => ix.byId.get(e.target)?.kind === 'endpoint').length; b.row(card, { id: f.id, label: basename(f.path), detail: n ? `names ${count(n, 'address', 'addresses')}` : 'only its texts were read', ids: [f.id] }); }
  }
  const first = types.find((t) => t.runsFirst);
  if (first) b.card(behind, { id: first.id, title: first.renamed ? 'Start-up class' : shortType(first.fullName), note: 'runs first, before any part of the app does', ids: [first.id], code: !first.renamed, family: 'runtime' });
  for (const [type, title, note] of [['service', 'service', 'for work in the background'], ['receiver', 'receiver', 'for when something happens'], ['provider', 'data provider', 'for sharing the app’s data']] as const) {
    const found = own.filter((c) => c.componentType === type);
    if (!found.length) continue;
    const card = b.card(behind, { id: `behind:${type}`, title: capital(count(found.length, title)), note, family: 'runtime' });
    for (const c of found) b.row(card, { id: c.id, label: displayName(c), detail: titled(c), ids: [c.id] });
  }
  roleCard(false);
  // Classes that aren't components but do something worth showing, such as the application class.
  const doing = new Set<string>();
  for (const e of ix.project.edges) {
    const to = ix.byId.get(e.target);
    if (to && ['storage', 'endpoint', 'external-member', 'bridge-api'].includes(to.kind)) doing.add(holder(e.source));
  }
  const isOurs = ix.reader !== 'REA';
  const helpers = types.filter((t) => doing.has(t.id) && b.at(t.id) === null);
  if (helpers.length) {
    const cut = helpers.filter((t) => t.renamed);
    const card = b.card(behind, { id: 'helpers', title: capital(count(helpers.length, 'other class', 'other classes')), note: `with data or addresses in ${helpers.length === 1 ? 'it' : 'them'}`, family: 'code', quiet: isOurs });
    for (const t of helpers) if (!t.renamed) b.row(card, { id: t.id, label: shortType(t.fullName), ids: [t.id] });
    if (cut.length) {
      const row = b.row(card, { id: 'helpers:cut', label: `${cut.length.toLocaleString('en-US')} with cut names`, ids: cut.slice(0, 400).map((t) => t.id), code: false });
      for (const t of cut) if (!b.places.has(t.id)) b.places.set(t.id, row.id);
    }
  }

  // Other companies' code, the kinds that people ask about first.
  const libraries = nodesOf(ix, 'package').filter((p) => p.path === '').map((p) => ({ p, kind: libraryKind(p.name) }));
  const watching = libraries.filter(({ kind }) => kind === 'ads' || kind === 'tracking' || kind === 'location');
  const services = libraries.filter(({ kind }) => kind !== 'plain' && !watching.some((w) => w.kind === kind));
  const plain = libraries.filter(({ kind }) => kind === 'plain');
  for (const [id, title, found] of [['ads', 'Ads and tracking', watching], ['services', 'Other companies’ services', services]] as const) {
    if (!found.length) continue;
    const card = b.card(behind, { id: `libraries:${id}`, title, note: count(found.length, 'library inside', 'libraries inside'), family: 'boundary' });
    for (const { p, kind } of found) b.row(card, { id: p.id, label: p.name, detail: kind === 'plain' ? null : LIBRARY_KINDS[kind].does, ids: [p.id], code: false });
  }
  if (plain.length) {
    const card = b.card(behind, { id: 'libraries:plain', title: capital(count(plain.length, 'other library', 'other libraries')), note: 'building blocks many apps use', family: 'code', quiet: true });
    for (const { p } of plain) b.row(card, { id: p.id, label: p.name, detail: p.version ?? (p.classes ? count(p.classes, 'class', 'classes') : null), ids: [p.id], code: false });
  }
  if (foreign.length) {
    const card = b.card(behind, { id: 'library-components', title: `${foreign.length} from libraries`, note: 'came with code the app uses', family: 'code', quiet: true });
    for (const c of foreign) b.row(card, { id: c.id, label: displayName(c), detail: parts.partOf.get(c.id)!.owner, ids: [c.id] });
  }

  if (launchers.length) {
    b.card(ways, { id: 'way:launcher', title: 'Home screen', note: 'tapping the app’s icon', ids: [], family: 'runtime' });
    for (const c of launchers) b.wire('way:launcher', b.at(c.id), 'call', 'observed');
  }
  const doors = new Map<string, Component[]>();
  const wakes = new Map<string, Component[]>();
  const itself: Component[] = [];
  // Parts from libraries count too: an open door is open, whoever built it.
  for (const c of components) for (const a of new Set(c.intentActions)) {
    if (a === MAIN || (foreign.includes(c) && typeof c.permission === 'string')) continue;
    // Only the system holds the permissions that start with BIND_.
    if (eventMeaning(a) !== null || /^android\.permission\.BIND_/u.test(c.permission ?? '')) pushTo(wakes, a, c);
    else if (c.exported !== false) pushTo(doors, a, c);
    else if (c.componentType === 'receiver' && !itself.includes(c)) itself.push(c);
  }
  const byName = components.filter((c) => c.exported === true && !c.launcher && c.intentActions.length === 0 && !/^android\.permission\.BIND_/u.test(c.permission ?? '') && !(foreign.includes(c) && typeof c.permission === 'string'));
  if (doors.size || byName.length) {
    const card = b.card(ways, { id: 'way:apps', title: 'Other apps', note: 'may ask it to…', family: 'boundary' });
    for (const [action, list] of doors) {
      // Which links and file types, for the doors that are about opening something.
      const what = OPENS_THINGS.has(action) ? [...new Set(list.flatMap((c) => openedBy(c, action)))].map(shownAddress) : [];
      b.row(card, { id: `door:${action}`, label: actionMeaning(action) ?? shortAction(action), detail: what.length ? `${what.slice(0, 2).join(', ')}${what.length > 2 ? ` and ${what.length - 2} more` : ''}` : null, ids: list.map((c) => c.id), code: actionMeaning(action) === null });
      for (const c of list) b.wire(`door:${action}`, b.at(c.id), 'call', 'observed');
    }
    if (byName.length) {
      b.row(card, { id: 'door:name', label: 'start a part by its name', detail: byName.length > 1 ? count(byName.length, 'part') : null, ids: byName.map((c) => c.id), code: false });
      for (const c of byName) b.wire('door:name', b.at(c.id), 'call', 'observed');
    }
  }
  if (wakes.size) {
    const card = b.card(ways, { id: 'way:system', title: 'The system', note: 'wakes it when…', family: 'boundary' });
    for (const [action, list] of wakes) {
      b.row(card, { id: `wake:${action}`, label: eventMeaning(action) ?? shortAction(action), ids: list.map((c) => c.id), code: eventMeaning(action) === null });
      for (const c of list) b.wire(`wake:${action}`, b.at(c.id), 'call', 'observed');
    }
  }

  if (itself.length) {
    b.card(ways, { id: 'way:self', title: 'The app itself', note: `wakes ${itself.length === 1 ? 'a receiver' : count(itself.length, 'receiver')} of its own`, ids: [], family: 'code' });
    for (const c of itself) b.wire('way:self', b.at(c.id), 'call', 'observed');
  }

  const permissionNodes = nodesOf(ix, 'android-permission');
  const requested = new Map(permissionNodes.map((p) => [p.name, p]));
  const used = featuresUsed(ix, out);
  for (const [id, title, note, found] of [['personal', 'Your data and sensors', 'its code uses', used.filter((u) => u.words.personal)], ['features', 'Other features', 'its code uses', used.filter((u) => !u.words.personal)]] as const) {
    if (!found.length) continue;
    const card = b.card(reach, { id: `uses:${id}`, title, note, family: 'system' });
    for (const u of found) {
      const refused = REFUSED_WITHOUT.has(u.id) && !u.words.needs!.some((n) => requested.has(n));
      b.row(card, { id: `feature:${u.id}`, label: u.words.title, detail: refused ? 'asks for no permission' : null, ids: u.members.map((m) => m.id), code: false });
    }
  }
  const addresses = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e));
  if (addresses.length) {
    const card = b.card(reach, { id: 'addresses', title: 'Web addresses', note: 'named in the code', family: 'system' });
    for (const e of addresses.sort((x, y) => (out.to.get(y.id)?.length ?? 0) - (out.to.get(x.id)?.length ?? 0))) b.row(card, { id: e.id, label: shownAddress(e.value), ids: [e.id] });
  }
  const network = nodesOf(ix, 'external-member').filter((n) => n.feature === undefined);
  if (network.length) {
    const card = b.card(reach, { id: 'network', title: 'Network calls', note: 'connects using', family: 'system' });
    for (const n of network) b.row(card, { id: n.id, label: n.name.split('.').slice(-2).join('.'), ids: [n.id] });
  }
  const stored = nodesOf(ix, 'storage');
  if (stored.length) {
    const card = b.card(reach, { id: 'storage', title: 'Stored data', note: 'on the phone', family: 'system' });
    for (const x of stored) {
      const what = ({ sqlite: 'database', 'shared-preferences': 'settings', file: 'file' } as Record<string, string>)[x.storageKind] ?? null;
      b.row(card, { id: x.id, label: x.name ?? (x.tables ? x.label : 'name not resolved'), detail: x.tables?.length ? `${x.name ? 'database with ' : ''}${count(x.tables.length, 'table')}` : what, ids: [x.id], unresolved: x.name === null && !x.tables });
    }
  }
  const bridges = nodesOf(ix, 'bridge-api');
  for (const api of bridges) {
    const card = b.card(reach, { id: api.id, title: `window.${api.apiKey ?? '?'}`, note: 'web pages inside the app may call', ids: [api.id], code: true, family: 'boundary' });
    for (const m of bridgeFunctions(api)) b.row(card, { id: `${api.id}#${m}`, label: `${m}()`, ids: [api.id] });
  }
  const files = nodesOf(ix, 'file').filter((f) => f.path !== '');
  const pages = files.filter((f) => !f.path.startsWith('lib/') && (ix.incoming.get(f.id) ?? []).some((e) => e.relation === 'loads'));
  if (pages.length) {
    const card = b.card(reach, { id: 'pages', title: 'Web pages inside', note: 'shown in the app', family: 'system' });
    for (const f of pages) b.row(card, { id: f.id, label: f.path, ids: [f.id] });
  }
  const machine = files.filter((f) => f.path.startsWith('lib/') && f.ownCode === undefined);
  if (machine.length) {
    const card = b.card(reach, { id: 'machine-code', title: 'Machine code inside', note: 'made for the phone’s processor; not read here', family: 'code', quiet: machine.length > 6 });
    for (const f of machine) b.row(card, { id: f.id, label: basename(f.path), detail: nativeFileWords(basename(f.path)), ids: [f.id] });
  }

  // AndroidX puts one in every app that only keeps other apps out. It asks for nothing.
  const { ANDROID_OWN_RECEIVER_PERMISSION } = table('android');
  const permissions = permissionNodes.filter((p) => !ANDROID_OWN_RECEIVER_PERMISSION.test(p.name)).map((p) => ({ p, m: permissionMeaning(p.name) }));
  const grant = (m: ReturnType<typeof permissionMeaning>) => (m === null ? 'unknown' : m.reserved ? 'reserved' : m.sensitive ? 'sensitive' : 'normal');
  for (const [id, title, note] of [['sensitive', 'Asks the user first', 'Android shows a prompt or setting'], ['unknown', 'Not known to this site', 'often another app’s own; may ask first'], ['normal', 'Granted on install', 'no prompt is shown'], ['reserved', 'Only for system apps', 'an ordinary app won’t get these']] as const) {
    const found = permissions.filter(({ m }) => grant(m) === id);
    if (!found.length) continue;
    const card = b.card(asks, { id: `asks:${id}`, title, note, family: 'system', quiet: id !== 'sensitive' && permissions.some(({ m }) => m?.sensitive) });
    for (const { p, m } of found) b.row(card, { id: p.id, label: m?.label ?? displayName(p), detail: upTo(p.maxSdkVersion), ids: [p.id], code: m === null });
  }

  if (isOurs) wireWays();
  else for (const e of ix.project.edges) {
    if (e.relation === 'contains') continue;
    const to = ix.byId.get(e.target);
    if (!to) continue;
    b.wire(b.at(e.source) ?? b.at(holder(e.source)), b.at(e.target) ?? b.at(holder(e.target)), to.kind === 'android-component' ? 'call' : 'use', certaintyOf(e));
  }

  /** From each part straight to what its code gets to. The classes on the way are in the path, not on the map. */
  function wireWays(): void {
    for (const e of ix.project.edges) {
      const [from, to] = [holder(e.source), ix.byId.get(e.target)];
      if (e.relation === 'contains' || !to) continue;
      if (to.kind === 'android-component') b.wire(b.at(from), b.at(to.id), 'call', certaintyOf(e));
      else if (ix.byId.get(e.source)?.kind === 'bridge-api') b.wire(b.at(e.source), b.at(holder(e.target)), 'use', certaintyOf(e));
      // Nothing seen leads to this class from a part, so the class itself is where it starts. Files of code have no parts.
      else if (to.kind !== 'managed-method' && (!out.to.has(to.id) || ix.byId.get(e.source)?.kind === 'file')) b.wire(b.at(from), b.at(to.id), 'use', certaintyOf(e));
    }
    const goesWith = new Map<string, Set<string>>();
    for (const u of used) for (const name of u.words.needs ?? []) {
      const p = requested.get(name);
      if (!p) continue;
      b.wire(`feature:${u.id}`, b.at(p.id), 'use', 'inferred');
      goesWith.set(p.id, new Set([...goesWith.get(p.id) ?? [], ...u.ways.map((w) => w.part.id)]));
    }
    // A part that names a permission checks it or asks for it. When it also does what the permission is for, that says it already.
    for (const [target, found] of out.to) for (const w of found) if (!goesWith.get(target)?.has(w.part.id)) b.wire(b.at(w.part.id), b.at(target), 'use', w.certainty);
    for (const [part, reached] of out.classes) for (const [id, sure] of reached) { const t = ix.byId.get(id); if (t?.kind === 'managed-type' && roles.get(t)) b.wire(b.at(part), b.at(id), 'call', sure); }
    for (const [part, started] of out.opens) for (const e of started) b.wire(b.at(part), b.at(e.target), 'call', certaintyOf(e));
  }

  const opens = (id: string) => (isOurs ? out.opens.get(id) ?? [] : ix.project.edges.filter((e) => e.relation === 'invokes' && ix.byId.get(e.target)?.kind === 'android-component' && holder(e.source) === id));
  const paths = [...androidPaths(ix, b, launchers, wakes, opens, holder, out, used), ...featurePaths(ix, b, used, requested)];
  return { b, paths, summary: androidSummary(ix, { own, launchers, doors, byName, opens, permissions, addresses, used, watching, seen: [...byRole].filter(([, [t]]) => androidRole(t!.extends)!.seen) }) };
}

const linkCount = (ix: ProjectIndex, n: StudioNode) => (ix.outgoing.get(n.id)?.length ?? 0) + (ix.incoming.get(n.id)?.length ?? 0);

type Opens = (id: string) => ProjectIndex['project']['edges'];
/** The file and line it was written on, when the app says so. The app's own file is where everything here is. */
const spotOf = (ix: ProjectIndex, e: ProjectIndex['project']['edges'][number]) => { const at = ix.reader === 'REA' ? null : seenAt(e.evidence); return at?.range ? at : { where: null }; };
const called = (m: Method): Phrase => ref(displayName(m) + (/^<(?:cl)?init>$/u.test(m.name) ? '' : '()'), [m.id]);

function androidPaths(ix: ProjectIndex, b: MapBuilder, launchers: Component[], wakes: Map<string, Component[]>, opens: Opens, holder: (id: string) => string, out: Ways, used: readonly Used[]): Path[] {
  const featureOf = new Map(used.flatMap((u) => u.members.map((m) => [m.id, u] as const)));
  const rank = (id: string) => { const u = featureOf.get(id); return u ? (u.words.personal ? 0 : u.id === 'network' ? 3 : 4) : ix.byId.get(id)?.kind === 'storage' ? 1 : 2; };
  const reaches = (id: string): PathStep[] => {
    const all = ix.reader === 'REA'
      ? ix.project.edges.filter((e) => holder(e.source) === id && ['storage', 'endpoint', 'external-member'].includes(ix.byId.get(e.target)?.kind ?? '')).map((e) => ({ e, certainty: certaintyOf(e) }))
      // A long way round says that the code could get there, not that this is what happens next.
      : [...out.to].flatMap(([target, ways]) => { const w = ways.find((x) => x.part.id === id); const n = ix.byId.get(target)!; return w && isClose(w) && (n.kind === 'storage' ? n.name !== null : n.kind === 'endpoint' || n.kind === 'external-member') ? [{ e: w.last, certainty: w.certainty }] : []; }).sort((x, y) => rank(x.e.target) - rank(y.e.target));
    const said = new Set<string>();
    return all.flatMap(({ e, certainty }) => {
      const n = ix.byId.get(e.target)!;
      const u = featureOf.get(n.id);
      const key = u?.id ?? n.id;
      if (said.has(key)) return [];
      said.add(key);
      const text = u ? say`It ${u.words.does}, with ${ref(displayName(n), [n.id])}` : say`It ${n.kind === 'endpoint' ? 'mentions' : n.kind === 'storage' ? 'stores data in' : 'connects with'} ${ref(displayName(n).replace(/\(\)$/u, ''), [n.id])}`;
      return [{ from: b.at(id), at: b.at(n.id), ids: [n.id, e.source], ...spotOf(ix, e), certainty, text }];
    });
  };
  const follow = (first: Component, how: Phrase, from: string): PathStep[] => {
    const steps: PathStep[] = [{ from: b.has(from), at: b.at(first.id), ids: [first.id], where: 'AndroidManifest.xml', certainty: 'observed', text: say`${how} ${ref(displayName(first), [first.id])}` }];
    const seen = new Set([first.id]);
    const name = (id: string) => ref(displayName(ix.byId.get(id)!), [id]);
    let at = first.id;
    for (let i = 0; i < 4; i++) {
      const next = opens(at).filter((e) => !seen.has(e.target));
      const targets = [...new Set(next.map((e) => e.target))];
      if (!targets.length) break;
      const e = next[0]!;
      const by = ix.byId.get(e.source);
      const screens = targets.map((id) => (ix.byId.get(id) as Component).componentType === 'activity');
      const spot = spotOf(ix, e);
      // One way on, in code that runs without anyone's doing, is what happens next. Anything else is where it can go.
      if (targets.length > 1 || by?.kind !== 'managed-method' || !RUNS_BY_ITSELF.test(by.name)) {
        steps.push({ from: b.at(at), at: b.at(targets[0]!), ids: targets, ...(targets.length > 1 ? { where: null } : spot), certainty: certaintyOf(e), text: say`From there it can ${screens.every(Boolean) ? 'open' : screens.some(Boolean) ? 'open or start' : 'start'} ${list(targets.map(name), 4)}` });
        return steps;
      }
      const to = ix.byId.get(e.target) as Component;
      seen.add(to.id);
      steps.push({ from: b.at(at), at: b.at(to.id), ids: [to.id, e.source], ...spot, certainty: certaintyOf(e), text: say`${name(at)} ${to.componentType === 'activity' ? 'opens' : 'starts'} ${name(to.id)}` });
      at = to.id;
    }
    return [...steps, ...reaches(at).slice(0, 3)];
  };
  const found: Path[] = launchers.map((c) => ({ id: `open:${c.id}`, title: 'Opening the app', code: false, steps: follow(c, 'Tapping the icon opens', 'way:launcher') }));
  for (const [action, list] of wakes) for (const c of list) {
    const when = eventMeaning(action);
    found.push({ id: `wake:${action}:${c.id}`, title: when ? `When ${when}` : shortAction(action), code: when === null, steps: follow(c, 'The system wakes', `wake:${action}`) });
  }
  return found.filter((p) => p.steps.length > 1).slice(0, 40);
}

/** For what's about the person: which code gets to it, function by function, and what Android has to say about it. */
function featurePaths(ix: ProjectIndex, b: MapBuilder, used: readonly Used[], requested: ReadonlyMap<string, NodeOf<'android-permission'>>): Path[] {
  return used.filter((u) => u.words.personal && u.ways.length > 0).map((u): Path => {
    const way = u.ways[0]!;
    const { part, through, last } = way;
    const [row, feature] = [b.at(part.id), `feature:${u.id}`];
    const steps: PathStep[] = [];
    const isNamed = (m: Method) => !isCutName(m.declaringType);
    const [start, end] = [through[0]!, through.at(-1)!];
    const between = through.slice(1, -1);
    const step = (from: Method, to: Method) => { const e = (ix.outgoing.get(from.id) ?? []).find((x) => x.target === to.id); steps.push({ from: row, at: b.at(to.id) ?? row, ids: [from.id, to.id], where: null, certainty: e ? certaintyOf(e) : way.certainty, text: say`${called(from)} calls ${called(to)}` }); };
    if (through.length > 1) {
      if (between.length > 3 || !between.every(isNamed)) steps.push({ from: row, at: row, ids: through.map((m) => m.id), where: null, certainty: way.certainty, text: say`${ref(displayName(part), [part.id])} gets there from ${called(start)}, through ${count(between.length + (isNamed(end) ? 0 : 1), 'more function')}${through.every(isNamed) ? '' : ' with cut names'}` });
      else for (let i = 1; i < through.length; i++) step(through[i - 1]!, through[i]!);
    }
    const member = ix.byId.get(last.target) as Borrowed;
    const isPlace = /^[A-Z][A-Z\d_]+$/u.test(member.name);
    steps.push({ from: row, at: feature, ids: [member.id, last.source], ...spotOf(ix, last), certainty: certaintyOf(last), text: say`${isNamed(end) || steps.at(-1)?.ids.at(-1) === end.id && steps.at(-1)!.ids.length === 2 ? called(end) : 'The last of them'} ${isPlace ? 'uses' : 'calls'} ${ref(displayName(member), [member.id])}` });
    const others = new Set(u.ways.map((w) => w.part.id)).size - 1;
    if (others > 0) { const more = [...new Set(u.ways.map((w) => w.part))].filter((p) => p !== part); steps.push({ from: null, at: feature, ids: more.map((p) => p.id), where: null, certainty: 'inferred', text: say`${list(more.map((p) => ref(displayName(p), [p.id])), 3)} ${more.length === 1 ? 'gets' : 'get'} there too` }); }
    const permission = (u.words.needs ?? []).map((n) => requested.get(n)).find((p) => p !== undefined);
    const meaning = permission && permissionMeaning(permission.name);
    if (permission && meaning) steps.push({ from: feature, at: b.at(permission.id), ids: [permission.id], where: 'AndroidManifest.xml', certainty: 'inferred', text: meaning.reserved ? say`Only apps from the phone’s maker get the permission: ${ref(meaning.label, [permission.id], false)}` : meaning.sensitive ? say`Android asks the user first: ${ref(meaning.label, [permission.id], false)}` : say`Android allows it without asking: ${ref(meaning.label, [permission.id], false)}` });
    else if (REFUSED_WITHOUT.has(u.id)) steps.push({ from: null, at: feature, ids: u.members.map((m) => m.id), where: 'AndroidManifest.xml', certainty: 'inferred', text: say`The app doesn’t ask for the permission this needs, so Android refuses it` });
    return { id: `use:${u.id}`, title: `How it ${u.words.does}`, code: false, steps };
  });
}

/** Tools that keep the app's own code outside of Android's. What this map shows is then only the part that holds it. */
const ELSEWHERE: Record<string, string> = {
  Flutter: 'compiled Dart code in libapp.so', Unity: 'a game made with Unity', 'Unreal Engine': 'a game made with Unreal Engine', Godot: 'a game made with Godot', 'Cocos2d-x': 'machine code made with Cocos2d-x', 'React Native': 'JavaScript in a file of its own',
  Capacitor: 'web pages and JavaScript in its files', Cordova: 'web pages and JavaScript in its files', '.NET MAUI': '.NET code in files of its own', '.NET for Android': '.NET code in files of its own', Qt: 'machine code made with Qt', NativeScript: 'JavaScript in its files', Titanium: 'JavaScript in its files', Kivy: 'Python in its files', Delphi: 'machine code made with Delphi',
};
/** Where an app's own code is, when that isn't where Android's is. */
export const ownCodeElsewhere = (madeWith: string | undefined): string | null => (madeWith !== undefined && Object.hasOwn(ELSEWHERE, madeWith) ? ELSEWHERE[madeWith]! : null);

function androidSummary(ix: ProjectIndex, { own, launchers, doors, byName, opens, permissions, addresses, used, watching, seen }: {
  own: Component[]; launchers: Component[]; doors: Map<string, Component[]>; byName: Component[]; opens: Opens; permissions: { p: NodeOf<'android-permission'>; m: ReturnType<typeof permissionMeaning> }[]; addresses: NodeOf<'endpoint'>[];
  used: readonly Used[]; watching: { p: NodeOf<'package'> }[]; seen: [string, Type[]][];
}): Sentence[] {
  const out: Sentence[] = [];
  const name = (c: StudioNode) => ref(displayName(c), [c.id]);
  const { madeWith } = ix.project.target;
  const elsewhere = ownCodeElsewhere(madeWith);
  if (launchers[0]?.className === 'android.app.NativeActivity') out.push(say`Its screen is drawn by machine code in ${list(nodesOf(ix, 'file').filter((f) => f.path.startsWith('lib/')).map((f) => ref(basename(f.path), [f.id])), 3)}, which isn’t on this map: what’s here is the Android side of it.`);
  else if (elsewhere) {
    const read = nodesOf(ix, 'file').filter((f) => f.ownCode !== undefined);
    const named = new Set(read.flatMap((f) => ix.outgoing.get(f.id) ?? []).map((e) => e.target).filter((id) => ix.byId.get(id)?.kind === 'endpoint'));
    out.push(say`It was made with ${madeWith!}. Its own code is ${elsewhere}. ${read.length ? say`This map shows the Android side of it, and ${named.size ? ref(`the ${count(named.size, 'web address', 'web addresses')}`, [...named].slice(0, 200), false) : 'no web address'} that code names.` : 'It isn’t on this map: what’s here is the Android side of it.'}`);
  }
  else if (madeWith) out.push(say`It’s written in ${madeWith}.`);
  const first = launchers[0];
  if (first) {
    const next = [...new Set(opens(first.id).map((e) => ix.byId.get(e.target)!))];
    out.push(say`It opens with ${name(first)}${next.length ? say`, which ${next.length === 1 ? 'leads' : 'can lead'} to ${list(next.map(name), 3)}` : ''}.`);
  }
  const by = (type: Component['componentType']) => own.filter((c) => c.componentType === type);
  const kinds = ([['activity', 'screen'], ['service', 'service'], ['receiver', 'receiver'], ['provider', 'data provider']] as const).filter(([t]) => by(t).length).map(([t, word]) => ref(count(by(t).length, word), by(t).map((c) => c.id), false));
  const pieces = seen.filter(([many]) => many !== CONTROLS).map(([many, found]) => ref(count(found.length, many === 'pop-ups' ? 'pop-up' : 'part of a screen', many), found.map((t) => t.id), false));
  if (kinds.length) out.push(say`It’s made of ${list([...kinds.slice(0, 1), ...pieces, ...kinds.slice(1)], 6)}.`);
  const personal = used.filter((u) => u.words.personal && u.ways.length > 0);
  if (personal.length) out.push(say`It has code that ${list(personal.map((u) => ref(u.words.does, u.members.map((m) => m.id), false)), 5)}.`);
  if (watching.length) out.push(say`It brings along code for ads and tracking: ${list(watching.map(({ p }) => ref(p.name, [p.id], false)), 4)}.`);
  // One that asks its callers for a permission isn't open to just anyone.
  const free = (c: Component) => typeof c.permission !== 'string';
  const open = [...new Set([...doors.values()].flat().concat(byName))].filter(free);
  if (open.length) {
    const asks = [...doors].filter(([, list]) => list.some(free)).map(([action]) => actionMeaning(action)).filter((x): x is string => x !== null);
    out.push(say`Other apps can open ${count(open.length, 'part')} of it directly, including ${list(open.map(name), 2)}${asks.length ? `, for example to ${[...new Set(asks)].slice(0, 2).join(' or ')}` : ''}.`);
  }
  if (permissions.length) {
    const sensitive = permissions.filter(({ m }) => m?.sensitive);
    // Ones for old phones only say little about the app on this one, so they come last and say so.
    const shown = [...(sensitive.length ? sensitive : permissions)].sort((x, y) => Number(x.p.maxSdkVersion != null) - Number(y.p.maxSdkVersion != null));
    out.push(say`It asks for ${count(permissions.length, 'permission')}${shown.length === permissions.length ? ': ' : sensitive.length ? '. The ones Android checks with the user are ' : '. They include '}${list(shown.map(({ p, m }) => { const max = upTo(p.maxSdkVersion); return say`${ref(m?.label ?? displayName(p), [p.id], m === null)}${max ? ` (${max})` : ''}`; }), 6)}.`);
  }
  if (addresses.length) out.push(say`Its code names ${count(addresses.length, 'web address', 'web addresses')}: ${list(addresses.map((e) => ref(shownAddress(e.value), [e.id])), 3)}.`);
  const stored = nodesOf(ix, 'storage');
  if (stored.length) out.push(say`It stores data in ${list(stored.map((x) => (x.name === null && x.tables ? say`a database with ${ref(x.tables.slice(0, 2).join(' and '), [x.id])}` : ref(x.name ?? 'a file with an unread name', [x.id]))), 3)}.`);
  for (const api of nodesOf(ix, 'bridge-api').slice(0, 2)) out.push(say`Web pages shown inside the app can call ${ref(`window.${api.apiKey ?? '?'}`, [api.id])}${bridgeFunctions(api).length ? say`, which offers ${list(bridgeFunctions(api).map((m) => ref(`${m}()`, [api.id])), 4)}` : ''}.`);
  const renamed = nodesOf(ix, 'managed-type').filter((t) => t.renamed).length;
  if (renamed > 20) out.push(say`Most of its classes had their names cut when it was built, so parts of it are known only by what they do.`);
  return out;
}
