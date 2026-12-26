// Android apps, from REA's JADX provider: the manifest says what can start the app and what it asks for;
// the decompiled code says which screens open which, and what they store and contact.
import type { StudioNode } from '@rea-studio/schema';
import { actionMeaning, eventMeaning, permissionMeaning, shortAction, upTo } from './android-words.js';
import type { Built } from './electron.js';
import { MapBuilder } from './map.js';
import type { PartIndex } from './parts.js';
import { certaintyOf, displayName, isUnlikelyEndpoint, nodesOf, pushTo, shortType, shownAddress, type NodeOf, type ProjectIndex } from './project.js';
import type { Path, PathStep, Phrase, Sentence } from './types.js';
import { capital, count, list, ref, say } from './words.js';

type Component = NodeOf<'android-component'>;
const MAIN = 'android.intent.action.MAIN';
const OPENS_THINGS = new Set(['VIEW', 'SEND', 'SEND_MULTIPLE', 'SENDTO', 'EDIT'].map((a) => `android.intent.action.${a}`));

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

export function buildAndroid(ix: ProjectIndex, parts: PartIndex): Built {
  const b = new MapBuilder();
  const ways = b.lane('ways', 'Ways in', 'What can start it', 'No way in found');
  const screens = b.lane('screens', 'Screens', 'What people see', 'No screens found');
  const behind = b.lane('behind', 'Background', 'Works without a screen', 'No background parts found');
  const reach = b.lane('reach', 'Reaches', 'Stored data and addresses', 'No stored data or addresses found');
  const asks = b.lane('asks', 'Asks for', 'Permissions', 'No permissions found');

  const holder = holderFinder(ix);
  const components = nodesOf(ix, 'android-component');
  const own = components.filter((c) => parts.partOf.get(c.id)!.owner === null);
  const foreign = components.filter((c) => parts.partOf.get(c.id)!.owner !== null);
  const launchers = own.filter((c) => c.launcher);
  const activities = own.filter((c) => c.componentType === 'activity').sort((x, y) => Number(y.launcher) - Number(x.launcher) || linkCount(ix, y) - linkCount(ix, x));

  if (activities.length) {
    const card = b.card(screens, { id: 'screens-own', title: capital(count(activities.length, 'screen')), family: 'runtime' });
    for (const c of activities) b.row(card, { id: c.id, label: displayName(c), detail: c.launcher ? 'opens first' : null, ids: [c.id] });
  }
  for (const [type, title, note] of [['service', 'service', 'for work in the background'], ['receiver', 'receiver', 'for when something happens'], ['provider', 'data provider', 'for sharing the app’s data']] as const) {
    const found = own.filter((c) => c.componentType === type);
    if (!found.length) continue;
    const card = b.card(behind, { id: `behind:${type}`, title: capital(count(found.length, title)), note, family: 'runtime' });
    for (const c of found) b.row(card, { id: c.id, label: displayName(c), ids: [c.id] });
  }
  // Classes that aren't components but do something worth showing, such as the application class.
  const doing = new Set<string>();
  for (const e of ix.project.edges) {
    const to = ix.byId.get(e.target);
    if (to && ['storage', 'endpoint', 'external-member', 'bridge-api'].includes(to.kind)) doing.add(holder(e.source));
  }
  const helpers = nodesOf(ix, 'managed-type').filter((t) => doing.has(t.id) && b.at(t.id) === null);
  if (helpers.length) {
    const card = b.card(behind, { id: 'helpers', title: capital(count(helpers.length, 'other class', 'other classes')), note: `with data or addresses in ${helpers.length === 1 ? 'it' : 'them'}`, family: 'code' });
    for (const t of helpers) b.row(card, { id: t.id, label: shortType(t.fullName), ids: [t.id] });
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
  for (const c of own) for (const a of new Set(c.intentActions)) {
    if (a === MAIN) continue;
    if (eventMeaning(a) !== null || (c.componentType === 'receiver' && actionMeaning(a) === null)) pushTo(wakes, a, c);
    else if (c.exported !== false) pushTo(doors, a, c);
  }
  const byName = own.filter((c) => c.exported === true && !c.launcher && c.intentActions.length === 0);
  if (doors.size || byName.length) {
    const card = b.card(ways, { id: 'way:apps', title: 'Other apps', note: 'may ask it to…', family: 'boundary' });
    for (const [action, list] of doors) {
      // Which links and file types, for the doors that are about opening something.
      const what = OPENS_THINGS.has(action) ? [...new Set(list.flatMap((c) => c.opens ?? []))].map(shownAddress) : [];
      b.row(card, { id: `door:${action}`, label: actionMeaning(action) ?? shortAction(action), detail: what.length ? `${what.slice(0, 2).join(', ')}${what.length > 2 ? ` and ${what.length - 2} more` : ''}` : null, ids: list.map((c) => c.id), code: actionMeaning(action) === null });
      for (const c of list) b.wire(`door:${action}`, b.at(c.id), 'call', 'observed');
    }
    if (byName.length) {
      b.row(card, { id: 'door:name', label: 'open a screen by name', detail: byName.length > 1 ? `${byName.length} screens` : null, ids: byName.map((c) => c.id), code: false });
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

  const addresses = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e));
  if (addresses.length) {
    const card = b.card(reach, { id: 'addresses', title: 'Web addresses', note: 'named in the code', family: 'system' });
    for (const e of addresses) b.row(card, { id: e.id, label: shownAddress(e.value), ids: [e.id] });
  }
  const network = nodesOf(ix, 'external-member');
  if (network.length) {
    const card = b.card(reach, { id: 'network', title: 'Network calls', note: 'connects using', family: 'system' });
    for (const n of network) b.row(card, { id: n.id, label: n.name.split('.').slice(-2).join('.'), ids: [n.id] });
  }
  const stored = nodesOf(ix, 'storage');
  if (stored.length) {
    const card = b.card(reach, { id: 'storage', title: 'Stored data', note: 'on the phone', family: 'system' });
    for (const x of stored) b.row(card, { id: x.id, label: x.name ?? 'name not resolved', detail: ({ sqlite: 'database', 'shared-preferences': 'settings', file: 'file' } as Record<string, string>)[x.storageKind] ?? null, ids: [x.id], unresolved: x.name === null });
  }
  const bridges = nodesOf(ix, 'bridge-api');
  for (const api of bridges) {
    const card = b.card(reach, { id: api.id, title: `window.${api.apiKey ?? '?'}`, note: 'web pages inside the app may call', ids: [api.id], code: true, family: 'boundary' });
    for (const m of api.members) b.row(card, { id: `${api.id}#${m}`, label: `${m}()`, ids: [api.id] });
  }
  const pages = nodesOf(ix, 'file').filter((f) => f.path !== '' && (ix.incoming.get(f.id) ?? []).some((e) => e.relation === 'loads'));
  if (pages.length) {
    const card = b.card(reach, { id: 'pages', title: 'Web pages inside', note: 'shown in the app', family: 'system' });
    for (const f of pages) b.row(card, { id: f.id, label: f.path, ids: [f.id] });
  }

  const permissions = nodesOf(ix, 'android-permission').map((p) => ({ p, m: permissionMeaning(p.name) }));
  const grant = (m: ReturnType<typeof permissionMeaning>) => (m?.reserved ? 'reserved' : m?.sensitive ? 'sensitive' : 'normal');
  for (const [id, title, note] of [['sensitive', 'Asks the user first', 'Android shows a prompt or setting'], ['normal', 'Granted on install', 'no prompt is shown'], ['reserved', 'Only for system apps', 'an ordinary app won’t get these']] as const) {
    const found = permissions.filter(({ m }) => grant(m) === id);
    if (!found.length) continue;
    const card = b.card(asks, { id: `asks:${id}`, title, note, family: 'system', quiet: id !== 'sensitive' && permissions.some(({ m }) => m?.sensitive) });
    for (const { p, m } of found) b.row(card, { id: p.id, label: m?.label ?? displayName(p), detail: upTo(p.maxSdkVersion), ids: [p.id], code: m === null });
  }

  for (const e of ix.project.edges) {
    if (e.relation === 'contains') continue;
    const to = ix.byId.get(e.target);
    if (!to) continue;
    const from = b.at(e.source) ?? b.at(holder(e.source));
    const target = b.at(e.target) ?? b.at(holder(e.target));
    b.wire(from, target, to.kind === 'android-component' ? 'call' : 'use', certaintyOf(e));
  }

  const opens = (id: string) => ix.project.edges.filter((e) => e.relation === 'invokes' && ix.byId.get(e.target)?.kind === 'android-component' && holder(e.source) === id);
  const paths = androidPaths(ix, b, launchers, wakes, opens, holder);
  return { b, paths, summary: androidSummary(ix, own, launchers, doors, byName, opens, permissions, addresses) };
}

const linkCount = (ix: ProjectIndex, n: StudioNode) => (ix.outgoing.get(n.id)?.length ?? 0) + (ix.incoming.get(n.id)?.length ?? 0);

type Opens = (id: string) => ProjectIndex['project']['edges'];

function androidPaths(ix: ProjectIndex, b: MapBuilder, launchers: Component[], wakes: Map<string, Component[]>, opens: Opens, holder: (id: string) => string): Path[] {
  const reaches = (id: string): PathStep[] => ix.project.edges
    .filter((e) => holder(e.source) === id && ['storage', 'endpoint', 'external-member'].includes(ix.byId.get(e.target)?.kind ?? ''))
    .map((e) => {
      const n = ix.byId.get(e.target)!;
      return { from: b.at(id), at: b.at(n.id), ids: [n.id, e.source], where: null, certainty: certaintyOf(e), text: say`It ${n.kind === 'endpoint' ? 'mentions' : n.kind === 'storage' ? 'stores data in' : 'connects with'} ${ref(displayName(n).replace(/\(\)$/u, ''), [n.id])}` };
    });
  const follow = (first: Component, how: Phrase): PathStep[] => {
    const steps: PathStep[] = [{ from: null, at: b.at(first.id), ids: [first.id], where: 'AndroidManifest.xml', certainty: 'observed', text: say`${how} ${ref(displayName(first), [first.id])}` }];
    const seen = new Set([first.id]);
    let at = first.id;
    for (let i = 0; i < 4; i++) {
      const next = opens(at).filter((e) => !seen.has(e.target));
      const e = next[0];
      if (!e) break;
      const to = ix.byId.get(e.target) as Component;
      seen.add(to.id);
      steps.push({ from: b.at(at), at: b.at(to.id), ids: [to.id, e.source], where: null, certainty: certaintyOf(e), text: say`${ref(displayName(ix.byId.get(at)!), [at])} ${to.componentType === 'activity' ? 'opens' : 'starts'} ${ref(displayName(to), [to.id])}${next.length > 1 ? `, and ${count(next.length - 1, 'other screen')}` : ''}` });
      at = to.id;
    }
    return [...steps, ...reaches(at).slice(0, 3)];
  };
  const out: Path[] = launchers.map((c) => ({ id: `open:${c.id}`, title: 'Opening the app', code: false, steps: follow(c, 'Tapping the icon opens') }));
  for (const [action, list] of wakes) for (const c of list) {
    const when = eventMeaning(action);
    out.push({ id: `wake:${action}:${c.id}`, title: when ? `When ${when}` : shortAction(action), code: when === null, steps: follow(c, 'The system wakes') });
  }
  return out.filter((p) => p.steps.length > 1).slice(0, 40);
}

function androidSummary(
  ix: ProjectIndex, own: Component[], launchers: Component[], doors: Map<string, Component[]>, byName: Component[], opens: Opens,
  permissions: { p: NodeOf<'android-permission'>; m: ReturnType<typeof permissionMeaning> }[], addresses: NodeOf<'endpoint'>[],
): Sentence[] {
  const out: Sentence[] = [];
  const name = (c: StudioNode) => ref(displayName(c), [c.id]);
  const first = launchers[0];
  if (first) {
    const next = opens(first.id).map((e) => ix.byId.get(e.target)!)[0];
    out.push(say`It opens with ${name(first)}${next ? say`, which leads to ${name(next)}` : ''}.`);
  }
  const by = (type: Component['componentType']) => own.filter((c) => c.componentType === type);
  const kinds = ([['activity', 'screen'], ['service', 'service'], ['receiver', 'receiver'], ['provider', 'data provider']] as const).filter(([t]) => by(t).length).map(([t, word]) => ref(count(by(t).length, word), by(t).map((c) => c.id), false));
  if (kinds.length) out.push(say`It’s made of ${list(kinds)}.`);
  const open = [...new Set([...doors.values()].flat().concat(byName))];
  if (open.length) {
    const asks = [...doors.keys()].map(actionMeaning).filter((x): x is string => x !== null);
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
  if (stored.length) out.push(say`It stores data in ${list(stored.map((x) => ref(x.name ?? 'a file with an unread name', [x.id])), 3)}.`);
  for (const api of nodesOf(ix, 'bridge-api').slice(0, 2)) out.push(say`Web pages shown inside the app can call ${ref(`window.${api.apiKey ?? '?'}`, [api.id])}, which offers ${list(api.members.map((m) => ref(`${m}()`, [api.id])), 4)}.`);
  return out;
}
