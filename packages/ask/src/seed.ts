// The obvious lookups for a question, done in the browser before the model is asked. The free model rarely
// looks anything up by itself, and lookups here cost none of its allowance.
import { isUnlikelyEndpoint, isUnnamedFunction, whereOf, type IdCodec, type Part, type PartIndex, type PartLink } from '@rea-studio/anatomy';
import { cleanLabel } from './brief.js';

/** Words that say nothing about which part is meant. */
const FILLER = new Set(('a about all an and any anywhere app application are as at be by can click could did do does for each from get give happen happens has have how i if in into is it its it’s '
  + 'me my new of on or our over please see show so start step tell than that the their them then there these they thing this those to up us use used uses using was way we what what’s when where which who whom '
  + 'why will with work works would you your computer phone device program put together built made access reach touch safe safety private privacy secure security data code part parts likely').split(' '));
/** What people say, and what code is called. */
const ALSO: Record<string, string[]> = {
  save: ['write', 'store', 'persist'], keep: ['store', 'save'], remember: ['store', 'save', 'settings'], open: ['load', 'read'], delete: ['remove'], close: ['quit', 'exit'], quit: ['exit', 'close'],
  send: ['post', 'upload', 'push'], upload: ['post', 'push', 'send'], share: ['send', 'upload'], internet: ['http', 'https', 'fetch', 'net'], online: ['http', 'fetch'], connect: ['http', 'socket', 'net'], server: ['http', 'fetch', 'post'],
  password: ['credential', 'keytar', 'token', 'secret'], login: ['auth', 'credential', 'token'], sign: ['auth', 'login', 'credential', 'token'], account: ['auth', 'credential'],
  administrator: ['admin', 'sudo', 'elevated'], command: ['exec', 'spawn', 'child_process', 'shell'], print: ['printer'], update: ['updater'], picture: ['image', 'photo'], notification: ['notify'], scan: ['scan', 'barcode', 'decode'],
};

const stem = (w: string) => (w.length > 4 ? w.replace(/(?:ing|ed|es|s|e)$/u, '') : w);
/** `elementPicked` gives element and picked, and the whole name too, so `GitHub` still matches github. */
function nameWords(name: string): string[] {
  const whole = name.toLowerCase().split(/[^\p{L}\p{N}_]+/u);
  const split = name.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2').toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return [...new Set([...whole, ...split])].filter(Boolean);
}
const namesOf = (p: Part) => [p.name, ...p.nodes.flatMap((n) => (n.kind === 'bridge-api' ? n.members : n.kind === 'module' ? n.exportNames : []))].join(' ');
const useless = (p: Part) => {
  const n = p.nodes[0]!;
  return ['analysis-gap', 'package', 'source-map', 'bundle-chunk'].includes(n.kind) || isUnlikelyEndpoint(n) || isUnnamedFunction(n) || p.owner === 'the compiler'
    || ((n.kind === 'ipc-channel' || n.kind === 'ipc-handler') && n.channel === null) || (n.kind === 'storage' && n.name === null) || (n.kind === 'file' && n.path === '');
};

export interface Seed {
  /** For the `search_nodes` call shown to the model. */
  query: string;
  text: string;
  /** Whether any part's name matched. */
  found: boolean;
}

/** Null when the question has no word worth searching; the overview answers those. */
export function seedLookups(parts: PartIndex, ids: Pick<IdCodec, 'short'>, question: string, max = 4_000): Seed | null {
  const asked = [...new Set(question.toLowerCase().match(/[\p{L}\p{N}_’]{3,}/gu) ?? [])].filter((w) => !FILLER.has(w));
  if (!asked.length) return null;
  const wanted = new Map<string, number>();
  for (const w of asked) {
    wanted.set(stem(w), 3);
    for (const s of ALSO[w] ?? ALSO[w.replace(/s$/u, '')] ?? []) if (!wanted.has(stem(s))) wanted.set(stem(s), 2);
  }
  const linksOf = (p: Part) => (parts.outgoing.get(p.id)?.length ?? 0) + (parts.incoming.get(p.id)?.length ?? 0);
  const found: { p: Part; score: number }[] = [];
  for (const p of parts.parts) {
    if (useless(p)) continue;
    const have = nameWords(namesOf(p));
    let score = 0;
    for (const [w, weight] of wanted) if (have.some((h) => h === w || (w.length > 3 && h.startsWith(w)))) score += weight;
    if (score) found.push({ p, score: score * 10 + Math.min(linksOf(p), 5) - (p.owner ? 12 : 0) });
  }
  const link = (p: Part) => `[${cleanLabel(p.name, 80)}](node:${ids.short(p.id)})`;
  const joined = (links: PartLink[] | undefined, end: 'from' | 'to') => {
    const by = new Map<string, string[]>();
    for (const l of links ?? []) {
      const verb = end === 'from' ? l.passive : l.verb;
      if (verb === 'inside' || verb === 'contains') continue;
      const list = by.get(verb) ?? [];
      if (list.length < 8) list.push(link(parts.partOf.get(l[end])!));
      by.set(verb, list);
    }
    return [...by].map(([verb, list]) => `\n  ${verb}: ${list.join(', ')}`).join('');
  };
  let text = 'PARTS WHOSE NAMES MATCH THE QUESTION';
  for (const { p } of found.sort((a, b) => b.score - a.score).slice(0, 6)) {
    const at = whereOf(p.nodes.flatMap((n) => n.evidence));
    const row = `\n- ${link(p)}, ${p.type.toLowerCase()}${at ? ` (${at})` : ''}${joined(parts.incoming.get(p.id), 'from')}${joined(parts.outgoing.get(p.id), 'to')}`;
    if (text.length + row.length > max) break;
    text += row;
  }
  return { query: asked.slice(0, 4).join(' '), found: found.length > 0, text: found.length ? text : 'No part has a name that matches the question. That doesn’t prove the app lacks it.' };
}
