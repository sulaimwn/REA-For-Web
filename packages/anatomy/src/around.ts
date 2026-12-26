// The neighbourhood of one part, in the same lanes-and-cards shape as the map: what leads to it, the
// part itself, and what it leads to. This is how a reader walks through code the map has no room for.
import { MapBuilder } from './map.js';
import { partRank, type PartIndex } from './parts.js';
import { ownerWords } from './plain.js';
import { isUnlikelyEndpoint, isUnnamedFunction, pushTo, whereOf, type ProjectIndex } from './project.js';
import type { Lane, Part, PartLink, Wire } from './types.js';
import { capital, count } from './words.js';

export interface Around {
  part: Part;
  lanes: Lane[];
  wires: Wire[];
  places: Map<string, string>;
}

export function buildAround(ix: ProjectIndex, parts: PartIndex, part: Part): Around {
  const b = new MapBuilder();
  const into = b.lane('in', 'Leads here', 'What uses it', 'REA found nothing that leads here');
  const self = b.lane('self', part.type, part.where ?? '', '');
  const out = b.lane('out', 'Leads to', 'What it uses', 'REA found nothing it leads to');
  const me = b.card(self, { id: part.id, title: part.name, note: ownerWords(ix, part), ids: part.nodes.map((n) => n.id), code: true, family: part.family });

  const fill = (lane: Lane, links: PartLink[], side: 'from' | 'to') => {
    const groups = new Map<string, { link: PartLink; other: Part }[]>();
    for (const link of links) pushTo(groups, side === 'from' ? link.passive : link.verb, { link, other: parts.partOf.get(link[side])! });
    // The most telling relations come first; "inside" and "contains" are only bookkeeping.
    const quiet = (words: string) => words === 'inside' || words === 'contains' || words === 'part of' || words === 'has';
    for (const [words, group] of [...groups].sort((x, y) => Number(quiet(x[0])) - Number(quiet(y[0])))) {
      const card = b.card(lane, { id: `${side}:${words}`, title: capital(words), family: 'code' });
      group.sort((x, y) => partRank(x.other) - partRank(y.other) || Number(isUnnamedFunction(x.other.nodes[0])) - Number(isUnnamedFunction(y.other.nodes[0])) || x.other.name.localeCompare(y.other.name));
      // Text that only looks like an address, by the dozen in some files, says nothing one by one.
      const likely = group.filter(({ other }) => !isUnlikelyEndpoint(other.nodes[0]!));
      for (const { link, other } of likely) {
        const sites = link.edges.length;
        b.row(card, {
          id: `${side}:${words}:${other.id}`, label: other.name, detail: sites > 1 ? `×${sites}` : link.edges[0] ? lineIn(whereOf(link.edges[0].evidence)) : null, ids: other.nodes.map((n) => n.id),
          unresolved: isUnnamedFunction(other.nodes[0]),
        });
      }
      if (likely.length < group.length) b.row(card, { id: `${side}:${words}:unlikely`, label: `${count(group.length - likely.length, 'piece')} of text, probably not ${group.length - likely.length === 1 ? 'an address' : 'addresses'}`, code: false, unresolved: true });
      const certainty = group.reduce((best, { link }) => (link.certainty === 'observed' ? 'observed' : best === 'observed' ? best : link.certainty === 'inferred' ? 'inferred' : best), 'heuristic' as PartLink['certainty']);
      const message = /sen[dt]|answer/u.test(words);
      if (side === 'from') b.wire(card.id, me.id, message ? 'message' : 'call', certainty);
      else b.wire(me.id, card.id, message ? 'message' : 'call', certainty);
    }
  };
  fill(into, parts.incoming.get(part.id) ?? [], 'from');
  fill(out, parts.outgoing.get(part.id) ?? [], 'to');
  return { part, lanes: b.lanes, wires: b.wires(), places: b.places };
}

const lineIn = (where: string | null) => (where && /:\d+$/u.test(where) ? where.slice(where.lastIndexOf(':')) : null);
