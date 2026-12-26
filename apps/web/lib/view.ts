// What the explorer is showing, and how that maps to a link someone can share.
import type { IdCodec } from '@rea-studio/anatomy';

export type Tab = 'map' | 'parts' | 'files' | 'limits' | 'changes';
const TABS: readonly Tab[] = ['map', 'parts', 'files', 'limits', 'changes'];
export type Side = 'about' | 'ask' | 'notes';
const SIDES: readonly Side[] = ['about', 'ask', 'notes'];

export interface View {
  tab: Tab;
  /** The picked part: any of its node ids. */
  part: string | null;
  /** The card or row that was picked, when the part has several places on the map. A bridge has a row for each function. */
  at: string | null;
  /** The map shows what's around this part instead of the whole app. */
  around: string | null;
  /** The path being followed. */
  path: string | null;
  /** Parts marked together, such as the ones an answer cites. */
  cites: string[];
  /** What the panel shows. */
  side: Side;
  /** Whether the panel is open over the page, on screens too small to have both. */
  open: boolean;
}
export const START: View = { tab: 'map', part: null, at: null, around: null, path: null, cites: [], side: 'about', open: false };

/** Hand-made links can't ask for more than this many cited parts. */
export const MAX_CITES = 60;

const PARAMS = ['view', 'part', 'at', 'around', 'follow', 'cite'] as const;
/** Names used before T081. Old links keep working. */
const OLD_PARAMS = ['node', 'focus'] as const;

/** Paths and places are a node id, sometimes with `#member` after it, or a name of the map's own. */
const splitPath = (id: string): [node: string, rest: string] => {
  const i = id.indexOf('#');
  return i === -1 ? [id, ''] : [id.slice(0, i), id.slice(i)];
};
const shorten = (place: string, ids: IdCodec) => {
  const [node, rest] = splitPath(place);
  return `${ids.short(node)}${rest}`;
};
const lengthen = (place: string | null, ids: IdCodec): string | null => {
  if (!place) return null;
  const [node, rest] = splitPath(place);
  const id = ids.full(node);
  return id ? `${id}${rest}` : place;
};

export function viewFromSearch(search: string, ids: IdCodec): View {
  const p = new URLSearchParams(search);
  const cites = [...new Set(p.getAll('cite').map((c) => ids.full(c)).filter((c): c is string => c !== null))].slice(0, MAX_CITES);
  const part = ids.full(p.get('part') ?? p.get('node'));
  return { ...START, tab: TABS.find((t) => t === p.get('view')) ?? 'map', part, at: part && lengthen(p.get('at'), ids), around: ids.full(p.get('around') ?? p.get('focus')), path: lengthen(p.get('follow'), ids), cites };
}

/** The panel isn't in the address: it's about this visit, not about the app. */
export function searchFromView(view: View, ids: IdCodec, current = ''): string {
  const p = new URLSearchParams(current);
  for (const key of [...PARAMS, ...OLD_PARAMS]) p.delete(key);
  if (view.tab !== 'map') p.set('view', view.tab);
  if (view.part) p.set('part', ids.short(view.part));
  if (view.part && view.at) p.set('at', shorten(view.at, ids));
  if (view.around) p.set('around', ids.short(view.around));
  if (view.path) p.set('follow', shorten(view.path, ids));
  for (const c of view.cites) p.append('cite', ids.short(c));
  const text = p.toString();
  return text ? `?${text}` : '';
}

/** What the browser keeps with an address, for Back to bring the panel back as well. */
export const besideAddress = ({ side, open }: View) => ({ side, open });
export function fromBesideAddress(kept: unknown): Pick<View, 'side' | 'open'> {
  const k = (typeof kept === 'object' && kept ? kept : {}) as { side?: unknown; open?: unknown };
  return { side: SIDES.find((s) => s === k.side) ?? 'about', open: k.open === true };
}

export const sameView = (a: View, b: View) => a.tab === b.tab && a.part === b.part && a.at === b.at && a.around === b.around && a.path === b.path && a.side === b.side && a.open === b.open
  && a.cites.length === b.cites.length && a.cites.every((c, i) => c === b.cites[i]);
