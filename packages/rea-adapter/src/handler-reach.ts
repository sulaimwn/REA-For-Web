// What a message really does: from each message handler in the main process to what its code uses outside the app.
//
// REA records which function each call and read sits in and what it refers to, but not where that leads in the end.
// This follows those facts from the handler, through the app's own functions, to the first thing that isn't the app's
// own code: `notes:save` → saveNote → `fs.writeFileSync`. Every step is REA's; walking them is Studio's (origin
// `handler-reach`). It finds what the code can reach, not what happens each time, and leaves out what it can't follow.
import type { StudioEdge, StudioNode } from '@rea-studio/schema';
import { AppCode, placeIn, samePlace, type Fn, type Owner, type Place } from './app-code.js';
import { Names, type Outside, type Stretch } from './names.js';
import { str } from './read.js';
import type { ReaNode, ReaResult } from './rea-types.js';

export const HANDLER_REACH = 'handler-reach';

/** How many of the app's own functions a chain may go through. */
const MAX_LEVELS = 6;
/** For one handler: how much is kept, and how much is looked at before stopping. */
const MAX_FOUND = 40;
const MAX_CANDIDATES = 200;
const MAX_FUNCTIONS = 1000;

type Via = NonNullable<StudioEdge['details']['via']>;
/** Something from outside the app that its code uses. */
interface Thing {
  target: StudioNode;
  member: string;
  at: Place;
  /** Where the object it is a member of was made, if it is one, and the call that gave it (see names.ts). */
  madeAt: readonly Place[];
  givenBy: string | null;
}
type Found = Thing & { via: Via };
/** What a stretch of code does itself, each thing once: what it uses, the app's own functions it leads to, and the ones written in it. */
interface Doing { things: ReadonlyMap<string, Thing>; next: ReadonlySet<Fn>; inner: Fn[] }
type Handler = Extract<StudioNode, { kind: 'ipc-handler' }>;

const placeKey = (p: Place) => `${p.file}:${p.start.line}:${p.start.column}-${p.end.line}:${p.end.column}`;

/** Parts that say more about a call than the function it calls: the window it opens, the address it asks, the worker it starts, the data it keeps. */
function partsByPlace(nodes: readonly StudioNode[]): Map<string, StudioNode> {
  const parts = new Map<string, StudioNode>();
  for (const n of nodes) {
    const tells = n.kind === 'window' || n.kind === 'worker' || n.kind === 'storage' || (n.kind === 'endpoint' && n.assessment?.verdict !== 'unlikely');
    for (const { location } of tells ? n.evidence : []) if (location?.kind === 'source-range') parts.set(placeKey(location), n);
  }
  return parts;
}

/** Where a handler's code is: the function itself, or the expression that names it. */
function handlerPlace(n: ReaNode): Place | null {
  // REA can add other observations to a handler, such as a check on the sender inside it.
  const registration = n.observations?.find((o) => str(o.properties, 'handler_kind') !== null);
  return registration && str(registration.properties, 'handler_kind') !== 'missing' ? placeIn(registration.evidence) : null;
}

/** `writeFileSync`, `promises.readFile`, `app.getPath`; nothing for the module itself, which compiled code calls `default`. */
function memberName(members: readonly string[]): string {
  const first = members.findIndex((m) => m !== 'default');
  return first === -1 ? '' : members.slice(first).join('.');
}

class Walk {
  private readonly names: Names;
  private readonly parts: ReadonlyMap<string, StudioNode>;
  /** Functions that answer a message, and the places where one is handed over to do so: `saveNote` in `ipcMain.handle('save', saveNote)`. */
  private readonly answers = new Set<Fn>();
  private readonly handedOver = new Set<string>();
  /** Many handlers can lead to the same function, so what it does is worked out once. */
  private readonly done = new Map<Fn, Doing | null>();

  /** `handlers`: each one is a function, or the place of the expression that gives one. */
  constructor(private readonly code: AppCode, nodes: readonly StudioNode[], private readonly nodeFor: (reaId: string) => StudioNode | undefined, handlers: readonly (Fn | Place)[]) {
    this.names = new Names(code);
    this.parts = partsByPlace(nodes);
    for (const h of handlers) {
      const given = 'at' in h ? null : this.names.expression(h);
      for (const fn of 'at' in h ? [h] : given?.inner ?? []) this.answers.add(fn);
      for (const { at, meaning } of given?.uses ?? []) {
        this.handedOver.add(placeKey(at));
        if (meaning.kind === 'own') this.answers.add(meaning.fn);
      }
    }
  }

  /** What a function does itself, or null when REA didn't read its whole file. */
  private doing(fn: Fn): Doing | null {
    let doing = this.done.get(fn);
    if (doing === undefined) {
      const code = this.names.inside(fn);
      // Setting up a handler for another message doesn't run it.
      doing = code && this.sumUp({ ...code, uses: code.uses.filter(({ at }) => !this.handedOver.has(placeKey(at))), inner: code.inner.filter((f) => !this.answers.has(f)) });
      this.done.set(fn, doing);
    }
    return doing;
  }

  private sumUp(code: Stretch): Doing {
    const things = new Map<string, Thing>();
    for (const thing of this.outside(code)) {
      const key = [thing.target.id, thing.member, ...thing.madeAt.slice(0, 1).map(placeKey)].join('\0');
      if (!things.has(key)) things.set(key, thing);
    }
    // A function without a name that is written right here, as in `(() => { … })()`, is part of this code.
    const here = new Set(code.inner);
    const next = new Set<Fn>();
    for (const { meaning } of code.uses) if (meaning.kind === 'own' && !(meaning.fn.name === null && here.has(meaning.fn))) next.add(meaning.fn);
    return { things, next, inner: code.inner };
  }

  /** From a handler that is a function, or from the expression that gives one. */
  from(handler: Fn | Place): Found[] {
    const given = 'at' in handler ? null : this.names.expression(handler);
    const start = 'at' in handler ? this.doing(handler) : given && this.sumUp(given);
    if (!start) return [];
    const candidates = new Map<string, Found>();
    const seen = new Set<Owner>('at' in handler ? [handler] : []);
    const kept = () => {
      const found = new Map<string, Found>();
      for (const c of candidates.values()) {
        const key = `${c.target.id}\0${c.member}`;
        // An object made on the way (`server = fork(file)`) was told where it was made, so `server.on(…)` adds nothing.
        if (!found.has(key) && !c.madeAt.some((at) => seen.has(this.code.ownerOf(at)))) found.set(key, c);
      }
      return [...found.values()].slice(0, MAX_FOUND);
    };
    // One level of calls at a time, so that each thing keeps the shortest way to it.
    let level: { code: Doing; via: Via }[] = [{ code: start, via: [] }];
    for (let depth = 0; level.length > 0; depth++) {
      const next: typeof level = [];
      const enter = (fn: Fn, via: Via, into: typeof level) => {
        if (seen.has(fn) || seen.size >= MAX_FUNCTIONS) return;
        seen.add(fn);
        const code = this.doing(fn);
        if (code) into.push({ code, via });
      };
      for (let i = 0; i < level.length; i++) {
        const { code, via } = level[i]!;
        for (const [key, thing] of code.things) {
          if (!candidates.has(key)) candidates.set(key, { ...thing, via });
          if (candidates.size === MAX_CANDIDATES) return kept();
        }
        if (depth < MAX_LEVELS) for (const fn of code.next) enter(fn, [...via, { name: fn.name, file: fn.at.file, line: fn.at.start.line }], next);
        // Callbacks are part of the code they are written in.
        for (const fn of code.inner) enter(fn, via, level);
      }
      level = next;
    }
    return kept();
  }

  /** What a stretch of code uses from outside the app, in reading order. */
  private *outside({ uses, calls }: Stretch): Generator<Thing> {
    const told = new Set<string>();
    for (const at of calls) {
      const target = this.parts.get(placeKey(at));
      if (!target) continue;
      told.add(placeKey(at));
      yield { target, member: '', at, madeAt: [], givenBy: null };
    }
    for (const { at, meaning } of uses) {
      if (meaning.kind !== 'outside' || told.has(placeKey(at))) continue;
      const kept = this.keptData(meaning);
      const target = kept ?? this.nodeFor(meaning.from.target);
      if (target) yield { target, member: kept ? '' : memberName(meaning.members), at, madeAt: meaning.madeAt, givenBy: kept ? null : meaning.givenBy };
    }
  }

  /** `db.prepare()` on a database opened somewhere else: the database is a better answer than the package. */
  private keptData({ madeAt }: Outside): StudioNode | undefined {
    const [part, ...others] = new Set(madeAt.map((at) => this.parts.get(placeKey(at))));
    return others.length === 0 && part?.kind === 'storage' ? part : undefined;
  }
}

const messageOf = (h: Handler) => (h.channel === null ? 'a message whose name is set while running' : `“${h.channel}”`);
function labelOf({ target, member, givenBy }: Found): string {
  switch (target.kind) {
    case 'external-module': {
      if (!member) return target.specifier;
      // `child_process` itself has no `kill`.
      return givenBy === null ? `${member} from ${target.specifier}` : `${member} on what ${givenBy && `${givenBy} from `}${target.specifier} gave back`;
    }
    case 'window': return 'a window it opens';
    case 'worker': return 'a worker it starts';
    case 'storage': return target.name === null ? 'data the app keeps' : `the stored data “${target.name}”`;
    case 'endpoint': return target.value;
    default: return member ? `${member} from ${target.label}` : target.label;
  }
}

function reachEdge(handler: Handler, f: Found): StudioEdge {
  const through = f.via.map((v) => v.name ?? 'an unnamed function').join(', then ');
  return {
    id: `heuristic:${HANDLER_REACH}:${handler.id}->${f.target.id}${f.member && `:${f.member}`}`,
    source: handler.id,
    target: f.target.id,
    relation: 'calls',
    origin: {
      source: 'studio-heuristic',
      heuristic: HANDLER_REACH,
      basis: `Following the code that answers ${messageOf(handler)}${through && ` through ${through}`} leads to ${labelOf(f)}.`,
    },
    evidence: {
      state: 'inferred',
      confidence: 'medium',
      authority: 'studio-heuristic',
      extractor: HANDLER_REACH,
      location: { kind: 'source-range', ...f.at },
      limitations: ['The code can get here. Whether it does each time isn’t known, and calls that couldn’t be followed are missing.'],
    },
    details: { ...(f.member ? { member: f.member } : {}), via: f.via },
  };
}

/** Adds nothing when REA has no function-level facts, or stopped before the end of the files a handler needs. */
export function handlerReachEdges(result: ReaResult['normalized_result'], nodes: readonly StudioNode[], studioId: (reaId: string) => string | undefined): StudioEdge[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const nodeFor = (reaId: string) => byId.get(studioId(reaId) ?? '');
  const answering = result.graph.nodes.flatMap((n) => {
    const handler = n.kind === 'ipc-handler' ? nodeFor(n.node_id) : undefined;
    const at = handler ? handlerPlace(n) : null;
    return at && handler?.kind === 'ipc-handler' ? [{ handler, at }] : [];
  });
  if (!answering.some(({ handler }) => handler.side === 'main')) return [];
  const code = AppCode.from(result.semantic_graph, result.graph);
  if (!code) return [];
  const handlers = answering.map(({ handler, at }) => ({ handler, code: code.functionsIn(at).find((fn) => samePlace(fn.at, at)) ?? at }));
  const walk = new Walk(code, nodes, nodeFor, handlers.map((h) => h.code));
  return handlers.flatMap(({ handler, code }) => (handler.side === 'main' ? walk.from(code).map((f) => reachEdge(handler, f)) : []));
}
