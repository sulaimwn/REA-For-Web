// What the explorer is showing, and how that maps to a link someone can share.
import type { IdCodec } from '@rea-studio/anatomy';

export type Tab = 'map' | 'parts' | 'files' | 'limits';
const TABS: readonly Tab[] = ['map', 'parts', 'files', 'limits'];

export interface View {
  tab: Tab;
  /** The picked part: any of its node ids. */
  part: string | null;
  /** The map shows what's around this part instead of the whole app. */
  around: string | null;
  /** The path being followed. */
  path: string | null;
  /** Nodes an answer cites. */
  cites: string[];
}
export const START: View = { tab: 'map', part: null, around: null, path: null, cites: [] };

/** Hand-made links can't ask for more than this many cited parts. */
export const MAX_CITES = 60;

const PARAMS = ['view', 'part', 'around', 'follow', 'cite'] as const;
/** Names used before T081. Old links keep working. */
const OLD_PARAMS = ['node', 'focus'] as const;

/** A path id is a node id, sometimes with `#member` after it. */
const splitPath = (id: string): [node: string, rest: string] => {
  const i = id.indexOf('#');
  return i === -1 ? [id, ''] : [id.slice(0, i), id.slice(i)];
};

export function viewFromSearch(search: string, ids: IdCodec): View {
  const p = new URLSearchParams(search);
  const tab = TABS.find((t) => t === p.get('view')) ?? 'map';
  const around = ids.full(p.get('around') ?? p.get('focus'));
  const cites = [...new Set(p.getAll('cite').map((c) => ids.full(c)).filter((c): c is string => c !== null))].slice(0, MAX_CITES);
  const follow = p.get('follow');
  let path: string | null = null;
  if (follow) {
    const [node, rest] = splitPath(follow);
    const id = ids.full(node);
    path = id ? `${id}${rest}` : follow;
  }
  return { tab, part: ids.full(p.get('part') ?? p.get('node')), around, path, cites };
}

export function searchFromView(view: View, ids: IdCodec, current = ''): string {
  const p = new URLSearchParams(current);
  for (const key of [...PARAMS, ...OLD_PARAMS]) p.delete(key);
  if (view.tab !== 'map') p.set('view', view.tab);
  if (view.part) p.set('part', ids.short(view.part));
  if (view.around) p.set('around', ids.short(view.around));
  if (view.path) {
    const [node, rest] = splitPath(view.path);
    p.set('follow', `${ids.short(node)}${rest}`);
  }
  for (const c of view.cites) p.append('cite', ids.short(c));
  const text = p.toString();
  return text ? `?${text}` : '';
}

export const sameView = (a: View, b: View) => a.tab === b.tab && a.part === b.part && a.around === b.around && a.path === b.path && a.cites.length === b.cites.length && a.cites.every((c, i) => c === b.cites[i]);
