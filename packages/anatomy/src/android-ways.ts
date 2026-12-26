// How far the code behind each part of an Android app gets: which screen's code leads to the camera, and through which
// functions. Worked out from the calls on the map, one part at a time.
import type { StudioEdge } from '@rea-studio/schema';
import { certaintyOf, nodesOf, weakest, type NodeOf, type ProjectIndex } from './project.js';
import type { Certainty } from './types.js';

type Component = NodeOf<'android-component'>;
/** From one part of the app to one thing outside its code. */
export interface Way { part: Component; /** Its functions on the way there, the part's own first. */ through: NodeOf<'managed-method'>[]; /** The last hop, out of the code. */ last: StudioEdge; certainty: Certainty; /** How many hops go to something that may only turn out to be it. */ guesses: number }

export interface Ways {
  /** By what's reached, the shortest way first. */
  to: Map<string, Way[]>;
  /** The other parts that a part's code opens or starts, from close by. */
  opens: Map<string, StudioEdge[]>;
  /** Classes of the app's own that a part's code gets to, and how sure that is. */
  classes: Map<string, Map<string, Certainty>>;
}

/** Few enough steps, and sure enough ones, to say what a part does rather than what it could get to. */
export const isClose = (w: Pick<Way, 'through' | 'guesses'>): boolean => w.through.length <= 5 && w.guesses <= 1;

export function waysOut(ix: ProjectIndex, holder: (id: string) => string): Ways {
  const [to, opens, classes] = [new Map<string, Way[]>(), new Map<string, StudioEdge[]>(), new Map<string, Map<string, Certainty>>()];
  const parts = nodesOf(ix, 'android-component');
  const isPart = new Set(parts.map((p) => p.id));
  const typeOf = new Map<string, string>();
  for (const e of ix.project.edges) if (e.relation === 'contains' && ix.byId.get(e.target)?.kind === 'managed-method') typeOf.set(e.target, e.source);
  const functionsOf = new Map<string, NodeOf<'managed-method'>[]>();
  for (const m of nodesOf(ix, 'managed-method')) { const h = holder(m.id); if (isPart.has(h)) { const list = functionsOf.get(h); if (list) list.push(m); else functionsOf.set(h, [m]); } }
  for (const part of parts) {
    const from = new Map<string, StudioEdge | null>((functionsOf.get(part.id) ?? []).map((m) => [m.id, null]));
    const queue = [...from.keys()];
    const found = new Set<string>();
    const seen = new Map<string, Certainty>();
    const started: StudioEdge[] = [];
    /** The hops that lead to a function, and that function's place among them. */
    const back = (at: string) => { const hops: StudioEdge[] = []; for (let e = from.get(at); e; e = from.get(e.source)) hops.unshift(e); return hops; };
    for (let i = 0; i < queue.length; i++) {
      const at = queue[i]!;
      const type = typeOf.get(at);
      if (type && type !== part.id && !seen.has(type)) seen.set(type, weakest(back(at).map(certaintyOf)));
      for (const e of ix.outgoing.get(at) ?? []) {
        const next = ix.byId.get(e.target);
        if (!next || e.relation === 'contains') continue;
        if (next.kind === 'managed-method') {
          // The code of another part is that part's story.
          const h = holder(next.id);
          if (from.has(next.id) || (isPart.has(h) && h !== part.id)) continue;
          from.set(next.id, e);
          queue.push(next.id);
        } else if (!found.has(next.id) && next.id !== part.id) {
          found.add(next.id);
          const hops = back(at);
          const through = [...hops.map((h) => h.source), at].map((id) => ix.byId.get(id) as NodeOf<'managed-method'>);
          const sure = [...hops, e].map(certaintyOf);
          const way: Way = { part, through, last: e, certainty: weakest(sure), guesses: sure.filter((c) => c !== 'observed').length };
          if (next.kind === 'android-component') { if (isClose(way)) started.push(e); continue; }
          const list = to.get(next.id);
          if (list) list.push(way); else to.set(next.id, [way]);
        }
      }
    }
    classes.set(part.id, seen);
    opens.set(part.id, started);
  }
  for (const list of to.values()) list.sort((a, b) => a.through.length - b.through.length);
  return { to, opens, classes };
}
