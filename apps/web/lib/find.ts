// Finding parts by name, file or id. Every match stays reachable; only the order is a judgement.
import { partRank, type Part, type PartIndex } from '@rea-studio/anatomy';
import { searchableText } from '@rea-studio/ask/tools';

export interface Findable { part: Part; name: string; text: string }

/** Lower-cased text for each part, built once so typing stays quick on big apps. */
export function indexParts(parts: readonly Part[]): Findable[] {
  return parts.map((part) => {
    const files = new Set(part.nodes.flatMap((n) => n.evidence.map((e) => e.location?.file)).filter(Boolean));
    return { part, name: part.name.toLowerCase(), text: [part.name, part.where, part.type, part.owner, ...part.nodes.map(searchableText), ...files].filter(Boolean).join(' ').toLowerCase() };
  });
}

/** Exact names and ids first, then names that contain the text, then everything that mentions every word. */
export function findParts(index: readonly Findable[], query: string): Part[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const words = q.split(/\s+/u);
  const exact: Part[] = [];
  const named: Part[] = [];
  const rest: Part[] = [];
  for (const { part, name, text } of index) {
    if (name === q || part.nodes.some((n) => n.id.toLowerCase() === q)) exact.push(part);
    else if (!words.every((w) => text.includes(w))) continue;
    else if (name.includes(q)) named.push(part);
    else rest.push(part);
  }
  const order = (a: Part, b: Part) => partRank(a) - partRank(b);
  return [...exact.sort(order), ...named.sort(order), ...rest.sort(order)];
}

/** Parts worth listing: all but the app itself, which contains everything. */
export const listable = (parts: PartIndex) => parts.parts.filter((p) => p.id !== parts.rootId).sort((a, b) => partRank(a) - partRank(b) || a.name.localeCompare(b.name));
