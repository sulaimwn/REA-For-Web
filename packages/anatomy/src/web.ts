// Websites captured in a browser: the page, the scripts it loaded, the libraries in them and the addresses they name.
import type { Built } from './electron.js';
import { MapBuilder } from './map.js';
import type { PartIndex } from './parts.js';
import { certaintyOf, displayName, isUnlikelyEndpoint, nodesOf, pushTo, type ProjectIndex } from './project.js';
import type { Sentence } from './types.js';
import { capital, count, list, ref, say } from './words.js';

const kb = (bytes: number | null) => (bytes === null ? null : bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

export function buildWeb(ix: ProjectIndex, _parts: PartIndex): Built {
  const b = new MapBuilder();
  const page = b.lane('page', 'Page', 'What was opened', 'No page found');
  const scripts = b.lane('scripts', 'Scripts', 'Code the page loads', 'No scripts found');
  const libraries = b.lane('libraries', 'Libraries', 'Recognised in the scripts', 'No known libraries recognised');
  const reach = b.lane('addresses', 'Addresses', 'Named in the scripts', 'No likely addresses found');
  const root = ix.rootId ? ix.byId.get(ix.rootId) : undefined;
  if (root) b.card(page, { id: root.id, title: ix.project.target.name, note: 'captured in a browser', ids: [root.id], code: true, family: 'runtime' });

  const files = nodesOf(ix, 'file').filter((f) => f.id !== ix.rootId);
  const named = (id: string) => (ix.outgoing.get(id) ?? []).filter((e) => e.relation !== 'contains').length;
  if (files.length) {
    const card = b.card(scripts, { id: 'scripts-all', title: capital(count(files.length, 'script')), note: kb(files.reduce((n, f) => n + (f.bytes ?? 0), 0)), family: 'code' });
    for (const f of [...files].sort((x, y) => named(y.id) - named(x.id) || (y.bytes ?? 0) - (x.bytes ?? 0))) b.row(card, { id: f.id, label: displayName(f), detail: kb(f.bytes), ids: [f.id] });
    if (root) b.wire(root.id, card.id, 'use', 'observed');
  }
  const found = nodesOf(ix, 'external-module');
  if (found.length) {
    const card = b.card(libraries, { id: 'libraries-all', title: 'Built with', family: 'code' });
    for (const m of found) b.row(card, { id: m.id, label: m.specifier, ids: [m.id] });
  }
  const likely = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e));
  const groups = new Map<string, typeof likely>();
  for (const e of likely) pushTo(groups, /^(\w+:\/\/[^/]+)/u.exec(e.value)?.[1]?.replace(/^\w+:\/\//u, '') ?? 'Paths', e);
  for (const [host, list] of [...groups].sort((x, y) => y[1].length - x[1].length)) {
    const card = b.card(reach, { id: `host:${host}`, title: host, note: count(list.length, 'address', 'addresses'), code: host !== 'Paths', family: 'system' });
    for (const e of list) b.row(card, { id: e.id, label: e.value.replace(/^\w+:\/\/[^/]+/u, '') || '/', ids: [e.id] });
  }
  for (const e of ix.project.edges) if (e.relation !== 'contains') b.wire(b.at(e.source), b.at(e.target), 'use', certaintyOf(e));

  const summary: Sentence[] = [];
  if (files.length) summary.push(say`The page loads ${ref(count(files.length, 'script'), files.map((f) => f.id), false)}, ${kb(files.reduce((n, f) => n + (f.bytes ?? 0), 0)) ?? ''} of code in all.`);
  if (found.length) summary.push(say`REA recognised ${list(found.map((m) => ref(m.specifier, [m.id])), 5)} in them.`);
  if (likely.length) summary.push(say`The scripts name ${count(likely.length, 'likely address', 'likely addresses')}, such as ${list(likely.map((e) => ref(e.value, [e.id])).slice(0, 3), 3)}. A library can name addresses the page never contacts.`);
  return { b, paths: [], summary };
}
