// The lookups a model uses to answer questions about one app. Read-only, deterministic and size-capped.
// They speak in the page's own terms: a file, its module and its process are one part, and links read "sends",
// "answered by" or "used by", as they do on the map.
import type Anthropic from '@anthropic-ai/sdk';
import {
  buildAnatomy, buildParts, codeIn, codeText, indexProject, isGuess, isUnlikelyEndpoint, partRank, purposeOf, titleOf, TYPE_MEANING, whereOf,
  type Anatomy, type FindCode, type IdCodec, type Part, type PartIndex, type PartLink, type ProjectIndex,
} from '@rea-studio/anatomy';
import { NODE_KINDS, type Evidence, type StudioNode, type StudioProject } from '@rea-studio/schema';
import { APP_WORDS, askBrief, ShortIds, type AboutApp } from './brief.js';
import { searchableText } from './graph.js';

export { citedNodeIds } from './answer.js';
export { APP_WORDS } from './brief.js';
export { nodeName, searchableText } from './graph.js';

/** One app, indexed once for every question about it. */
export interface AppIndex {
  ix: ProjectIndex;
  parts: PartIndex;
  anatomy: Anatomy;
  about: AboutApp;
  /** The app's own code at a place, when the analysis kept it. */
  code: FindCode;
}

/** An app that's already indexed for the page, ready for questions. */
export function askable(ix: ProjectIndex, parts: PartIndex, anatomy: Anatomy, title: string): AppIndex {
  const { target, analysis: a } = ix.project;
  const lost = a.filesWithAnalysisIssues;
  const partly = a.coverage.status === 'complete' && !a.coverage.truncated ? null
    : `The analysis is incomplete${lost ? `: for ${lost.toLocaleString('en-US')} files it couldn’t record what they’re joined to` : ''}. Missing facts don’t mean the app lacks something.`;
  // An app's package name can be short and odd (`desktop`), so a model gets both names when they differ.
  const named = title.toLowerCase() === target.name.toLowerCase() ? title : `${title} (called ${target.name} in its own files)`;
  const code = codeIn(ix.project);
  return { ix, parts, anatomy, code, about: { title: named, version: target.version, what: APP_WORDS[target.appKind], partly, code } };
}

/** Await `prepareAnatomy(project.target.appKind)` first. */
export function indexApp(project: StudioProject, title = titleOf(project)): AppIndex {
  const ix = indexProject(project);
  const parts = buildParts(ix);
  return askable(ix, parts, buildAnatomy(project, ix, parts), title);
}

/** Short ids for one conversation, which also know the app's part names. */
export function idsFor(app: AppIndex): ShortIds {
  let byName: Map<string, string | null> | null = null;
  return new ShortIds((id) => app.ix.byId.has(id), (name) => {
    if (!byName) {
      byName = new Map();
      for (const p of app.parts.parts) byName.set(p.name, byName.has(p.name) ? null : p.id);
    }
    return byName.get(name) ?? null;
  });
}

const obj = (properties: Record<string, unknown>, required: string[]) => ({ type: 'object' as const, properties, required, additionalProperties: false });

/**
 * Names and inputs stay as they were before T083: the upload site runs its own copy of this page and asks its
 * questions through this site, so its lookups must keep working.
 */
export const ASK_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'project_overview',
    description: 'The app in plain words: a summary, the paths through it from start to finish, its parts in reading order, and things worth knowing. Every name is a link with its id. Read this first.',
    input_schema: obj({}, []),
    strict: true,
  },
  {
    name: 'search_nodes',
    description: 'Find parts whose name, path, exports or members contain the words of the query (case-insensitive). Optionally restrict to one kind. Returns up to 25 matches with ids, best first. An empty query with a kind lists that kind.',
    input_schema: obj({
      query: { type: 'string', description: 'Words to match, e.g. "clipboard" or "settings store".' },
      kind: { type: 'string', enum: [...NODE_KINDS, 'any'], description: 'Kind to restrict to, or "any".' },
    }, ['query', 'kind']),
    strict: true,
  },
  {
    name: 'get_node',
    description: 'Everything recorded about one part: what it is, its facts, where it was seen (file:line) and how sure the analysis is.',
    input_schema: obj({ id: { type: 'string', description: 'Id from another result.' } }, ['id']),
    strict: true,
  },
  {
    name: 'get_neighbors',
    description: 'What a part is joined to: which parts lead to it and which it leads to, with the relation in words and where it was seen. Use it to follow messages, calls, imports and stored data.',
    input_schema: obj({
      id: { type: 'string', description: 'Part id.' },
      direction: { type: 'string', enum: ['out', 'in', 'both'], description: '"out" for what it leads to, "in" for what leads to it.' },
    }, ['id', 'direction']),
    strict: true,
  },
  {
    name: 'find_path',
    description: 'The most direct chain between two parts, preferring calls and messages over shared imports. Use it to trace a feature end to end.',
    input_schema: obj({
      from_id: { type: 'string', description: 'Start part id.' },
      to_id: { type: 'string', description: 'End part id.' },
    }, ['from_id', 'to_id']),
    strict: true,
  },
];

/** What the app's code says at the first of these places that was kept. */
function codeAt(app: AppIndex, evidence: Evidence[], lines: number, max: number): string | null {
  for (const e of evidence) {
    const found = e.location?.kind === 'source-range' ? app.code(e.location, { lines }) : null;
    if (found) return codeText(found).slice(0, max);
  }
  return null;
}

const LIST_CAP = 40;
const NAME_CAP = 120;
const nameOf = (p: Part) => (p.name.length > NAME_CAP ? `${p.name.slice(0, NAME_CAP)}…` : p.name);
const partRef = (p: Part, ids: IdCodec) => ({
  id: ids.short(p.id), name: nameOf(p), type: p.type, ...(p.where ? { where: p.where } : {}), ...(p.owner ? { from: p.owner } : {}), ...(isUnlikelyEndpoint(p.nodes[0]!) ? { unlikelyAddress: true } : {}),
});
const exact = (evidence: Evidence[]) => {
  const at = whereOf(evidence);
  return at && /:\d+$/u.test(at) ? at : null;
};

/** Far more than anyone needs to name a part, and little enough to look through a big app quickly. */
const LONGEST_QUERY = 200;

function search(app: AppIndex, query: string, kind: string, ids: IdCodec) {
  if (query.length > LONGEST_QUERY) return { error: `Search for a few words, at most ${LONGEST_QUERY} characters.` };
  const words = [...new Set(query.toLowerCase().split(/\s+/u).filter(Boolean))];
  if (words.length === 0 && kind === 'any') return { error: 'Empty query.' };
  const pool = app.parts.parts.filter((p) => p.id !== app.parts.rootId && (kind === 'any' || p.nodes.some((n) => n.kind === kind)));
  const q = query.trim().toLowerCase();
  const scored = pool.map((p) => {
    const text = `${p.name} ${p.type} ${p.nodes.map(searchableText).join(' ')}`.toLowerCase();
    const name = p.name.toLowerCase();
    return { p, found: words.filter((w) => text.includes(w)).length, near: name === q ? 0 : name.includes(q) ? 1 : 2 };
  });
  const order = (a: (typeof scored)[number], b: (typeof scored)[number]) => a.near - b.near || partRank(a.p) - partRank(b.p) || a.p.name.length - b.p.name.length;
  const all = scored.filter((s) => s.found === words.length).sort(order);
  if (all.length) return { total: all.length, matches: all.slice(0, 25).map(({ p }) => ({ ...partRef(p, ids), ...(exact(evidenceOf(p)) ? { at: exact(evidenceOf(p)) } : {}) })) };
  // Rather than nothing: parts that share some of the words, then the usual parts of that kind.
  const some = scored.filter((s) => s.found > 0).sort((a, b) => b.found - a.found || order(a, b)).slice(0, 10);
  const closest = (some.length ? some : kind === 'any' ? [] : scored.sort(order).slice(0, 10)).map(({ p }) => partRef(p, ids));
  return {
    total: 0, matches: [],
    note: closest.length ? 'Nothing matches all of those words, which doesn’t mean the app lacks it. Look at `closest` instead of searching again.' : 'No match, which doesn’t mean the app lacks it.',
    closest,
  };
}

const evidenceOf = (p: Part) => p.nodes.flatMap((n) => n.evidence);
const NOT_FACTS = new Set(['id', 'kind', 'label', 'evidence', 'origin']);
function facts(n: StudioNode): Record<string, unknown> {
  return Object.fromEntries(Object.entries(n)
    .filter(([k, v]) => !NOT_FACTS.has(k) && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0))
    .map(([k, v]) => [k, Array.isArray(v) && v.length > LIST_CAP ? [...v.slice(0, LIST_CAP), `… ${v.length - LIST_CAP} more`] : v]));
}

function read(app: AppIndex, p: Part, ids: IdCodec) {
  const evidence = evidenceOf(p);
  const caveats = [...new Set(evidence.flatMap((e) => e.limitations))];
  // In a map made without REA everything is this site's reading, and saying so of each part tells nothing.
  const guess = p.nodes.find((n) => (app.ix.reader === 'REA' ? n.origin.source !== 'rea' : isGuess(n)))?.origin;
  const purpose = p.nodes.map((n) => purposeOf(app.ix, n)).find((x) => x !== null);
  return {
    ...partRef(p, ids),
    ...(TYPE_MEANING[p.type] ? { meaning: TYPE_MEANING[p.type] } : {}),
    ...(purpose ? { purpose } : {}),
    ...(guess?.source === 'studio-heuristic' ? { guess: `${app.ix.reader === 'REA' ? 'This site’s own inference, not a finding by REA' : 'Only a guess'}: ${guess.basis}` } : {}),
    facts: Object.assign({}, ...[...p.nodes].reverse().map(facts)) as Record<string, unknown>,
    seen: evidence.slice(0, 8).map((e, i) => {
      // A file's own record covers all of it, and its first lines say little.
      const code = i < 4 && !p.nodes.some((n) => n.kind === 'file' || n.kind === 'module') ? codeAt(app, [e], 10, 700) : null;
      return { at: whereOf([e]), state: e.state, confidence: e.confidence, ...(code ? { code } : {}) };
    }),
    ...(evidence.length > 8 ? { seenElsewhere: evidence.length - 8 } : {}),
    ...(caveats.length ? { caveats: caveats.slice(0, 4) } : {}),
    links: { leadsHere: app.parts.incoming.get(p.id)?.length ?? 0, leadsTo: app.parts.outgoing.get(p.id)?.length ?? 0 },
  };
}

const isInside = (l: PartLink) => l.verb === 'contains' || l.verb === 'has';
/** Bookkeeping links come after ones that say what the app does. */
const linkWeight = (l: PartLink) => (isInside(l) ? 2 : /source map/u.test(l.verb) ? 1 : 0);

function joined(app: AppIndex, p: Part, direction: string, ids: IdCodec) {
  const links = [
    ...(direction !== 'in' ? (app.parts.outgoing.get(p.id) ?? []).map((l) => ({ l, end: l.to, words: l.verb })) : []),
    ...(direction !== 'out' ? (app.parts.incoming.get(p.id) ?? []).map((l) => ({ l, end: l.from, words: l.passive })) : []),
  ].sort((a, b) => linkWeight(a.l) - linkWeight(b.l) || partRank(app.parts.partOf.get(a.end)!) - partRank(app.parts.partOf.get(b.end)!));
  const caveats = [...new Set(links.slice(0, LIST_CAP).flatMap(({ l }) => l.edges.flatMap((e) => e.evidence.limitations)))];
  return {
    part: partRef(p, ids),
    links: links.slice(0, LIST_CAP).map(({ l, end, words }, i) => {
      const evidence = l.edges.map((e) => e.evidence);
      const at = exact(evidence);
      const code = i < 12 && !isInside(l) ? codeAt(app, evidence, 2, 240) : null;
      return { relation: words, ...partRef(app.parts.partOf.get(end)!, ids), ...(at ? { at } : {}), ...(code ? { code } : {}), ...(l.certainty === 'observed' ? {} : { certainty: l.certainty === 'inferred' ? 'worked out from the code' : 'this site’s guess' }) };
    }),
    ...(links.length > LIST_CAP ? { omitted: links.length - LIST_CAP } : {}),
    ...(caveats.length ? { caveats: caveats.slice(0, 3).map((c) => c.slice(0, 200)) } : {}),
  };
}

const MAX_HOPS = 8;
/** Two files that both import `fs` aren't connected by it, so a path never passes through shared things like that. */
const isShared = (p: Part) => p.nodes.every((n) => n.kind === 'external-module' || n.kind === 'package' || n.kind === 'source-map' || n.kind === 'native-import' || n.kind === 'external-member');
const hopCost = (l: PartLink) => (linkWeight(l) ? 4 : l.verb === 'uses' || l.verb === 'refers to' ? 1.5 : 1);

function pathBetween(app: AppIndex, from: Part, to: Part, ids: IdCodec) {
  // Dijkstra. The frontier is sorted into buckets by cost, in steps of a tenth, which every hop cost is made of.
  const best = new Map<string, { cost: number; hops: number; via: { part: string; link: PartLink } | null }>([[from.id, { cost: 0, hops: 0, via: null }]]);
  const buckets: string[][] = [[from.id]];
  const done = new Set<string>();
  search: for (let step = 0; step < buckets.length; step++) for (let i = 0; i < (buckets[step]?.length ?? 0); i++) {
    const at = buckets[step]![i]!;
    // A part can wait in several buckets; the cheapest one comes first.
    if (done.has(at)) continue;
    done.add(at);
    if (at === to.id) break search;
    const here = best.get(at)!;
    if (here.hops >= MAX_HOPS || (at !== from.id && isShared(app.parts.partOf.get(at)!))) continue;
    for (const l of [...(app.parts.outgoing.get(at) ?? []), ...(app.parts.incoming.get(at) ?? [])]) {
      const next = l.from === at ? l.to : l.from;
      if (next === app.parts.rootId) continue;
      // Up into a folder or program and down again: two things in one place, which doesn't join them.
      if (isInside(l) && l.from === at && here.via && isInside(here.via.link) && here.via.link.to === here.via.part) continue;
      // Going against a link is allowed, but a path along the arrows reads better.
      const cost = here.cost + hopCost(l) + (l.from === at ? 0 : 0.6);
      const known = best.get(next);
      if (known && known.cost <= cost) continue;
      best.set(next, { cost, hops: here.hops + 1, via: { part: at, link: l } });
      (buckets[Math.round(cost * 10)] ??= []).push(next);
    }
  }
  if (!best.has(to.id)) return { found: false, note: `No chain of ${MAX_HOPS} or fewer links found. That doesn’t prove there is none; the analysis may not have resolved it.` };
  const steps: object[] = [];
  for (let id = to.id; id !== from.id;) {
    const via = best.get(id)!.via!;
    const forward = via.link.from === via.part;
    const at = exact(via.link.edges.map((e) => e.evidence));
    steps.unshift({ from: partRef(app.parts.partOf.get(via.part)!, ids), relation: forward ? via.link.verb : via.link.passive, to: partRef(app.parts.partOf.get(id)!, ids), ...(at ? { at } : {}), ...(via.link.certainty === 'observed' ? {} : { certainty: via.link.certainty === 'inferred' ? 'worked out from the code' : 'this site’s guess' }) });
    id = via.part;
  }
  return { found: true, hops: steps.length, steps };
}

/** What was looked at and what couldn't be read, for clients that show it as data. */
export function coverageOf(app: AppIndex) {
  const a = app.ix.project.analysis;
  return {
    engine: `${a.engine.package}@${a.engine.version}`, coverage: a.coverage.status, filesWithMissingLinks: a.filesWithAnalysisIssues, unreadParts: app.ix.byKind.get('analysis-gap')?.length ?? 0,
    found: Object.fromEntries(app.ix.project.findings.map((f) => [f.category, f.status === 'found' ? f.count : 'none found'])),
  };
}

const MAX_RESULT = 32_000;

/** Runs one lookup. Unknown names and bad input give `{ error }` instead of throwing. */
export function runLookup(app: AppIndex, name: string, input: unknown, ids: IdCodec): string {
  const args = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const str = (k: string) => (typeof args[k] === 'string' ? (args[k] as string) : '');
  const part = (k: string): Part | { error: string } => app.parts.partOf.get(ids.full(str(k)) ?? '') ?? { error: `Nothing has the id ${str(k).slice(0, 80) || '(none given)'}. Use an id from another result.` };
  let result: unknown;
  switch (name) {
    case 'project_overview':
      return askBrief(app.anatomy, app.about, ids, '', 12_000);
    case 'search_nodes':
      result = search(app, str('query'), str('kind') || 'any', ids);
      break;
    case 'get_node': {
      const p = part('id');
      result = 'error' in p ? p : read(app, p, ids);
      break;
    }
    case 'get_neighbors': {
      const p = part('id');
      result = 'error' in p ? p : joined(app, p, str('direction') || 'both', ids);
      break;
    }
    case 'find_path': {
      const [a, z] = [part('from_id'), part('to_id')];
      result = 'error' in a ? a : 'error' in z ? z : pathBetween(app, a, z, ids);
      break;
    }
    default:
      result = { error: `Unknown tool ${name}.` };
  }
  const json = JSON.stringify(result);
  return json.length > MAX_RESULT ? JSON.stringify({ error: 'This result is too large. Search for a more specific part, or look at fewer links.', truncated: true }) : json;
}

