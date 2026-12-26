// REA 6.5.0 traces each contextBridge member to the IPC call it makes. Each path is a chain of
// `javascript-expression` nodes in the `electron-call-path-step` namespace (exposure → function →
// terminal) sharing one `path_id`, linked by contains/maps_to/calls edges. StudioProject has no
// expression kind, so instead of drawing the steps each path becomes one REA edge from the bridge
// API to its IPC channel, e.g. `window.notesApi --invokes--> notes:save` (T061).
import type { Evidence, IpcChannelNode, IpcOperation, IpcVariant, Relation, StudioEdge, StudioNode } from '@rea-studio/schema';
import { toEvidence } from './evidence.js';
import { toIpcCall } from './nodes.js';
import type { ReaNode, ReaObservation } from './rea-types.js';
import { str } from './read.js';

export const isCallPathStep = (n: ReaNode) =>
  n.kind === 'javascript-expression' && n.identity?.namespace === 'electron-call-path-step';

const RENDERER_CALLS: ReadonlyMap<string, string> = new Map([
  ['invoke', 'invoke'], ['send', 'send'], ['sendSync', 'send-sync'], ['postMessage', 'post-message'], ['sendToHost', 'send-to-host'],
  ['on', 'on'], ['addListener', 'on'], ['once', 'once'],
]);

/** The IPC call a path ends in: `electron.ipcRenderer.invoke` and friends. A bridge function can also listen for a message. */
function terminalCall(terminal: string | null): { relation: Relation; operation: IpcOperation; variant?: IpcVariant } | null {
  const method = /^electron\.ipcRenderer\.(\w+)$/u.exec(terminal ?? '')?.[1];
  const call = toIpcCall(RENDERER_CALLS.get(method ?? '') ?? null);
  return call && { ...call, relation: call.operation === 'invoke' ? 'invokes' : call.operation === 'on' ? 'handles' : 'sends' };
}

function artifact(n: ReaNode, o: ReaObservation): string | null {
  const sha = o.evidence?.artifact?.sha256;
  return typeof sha === 'string' && /^[a-f0-9]{64}$/u.test(sha)
    && n.identity?.artifact_sha256 === sha ? sha : null;
}

/**
 * The exact source range as a key. Two facts about one call share it: an exposure step and its bridge, a path's last
 * step and its message.
 */
function placeOf({ location }: Pick<Evidence, 'location'>): string | null {
  return location?.kind === 'source-range'
    ? JSON.stringify([location.file, location.start, location.end]) : null;
}

function add<V>(map: Map<string, Set<V>>, key: string, value: V) {
  const known = map.get(key);
  if (known) known.add(value);
  else map.set(key, new Set([value]));
}

/** The one thing a key stands for; nothing when there are several to choose from. */
const only = <V>(found: ReadonlySet<V> | undefined): V | undefined => (found?.size === 1 ? [...found][0] : undefined);

/**
 * One edge per traced bridge-member path whose bridge API and literal channel are both in the
 * project. Paths REA couldn't tie to a known bridge or channel are counted, not guessed.
 */
export function callPathEdges(steps: readonly ReaNode[], nodes: readonly StudioNode[], rawNodes: readonly ReaNode[]): { edges: StudioEdge[]; unlinked: number } {
  const byId = new Map(nodes.map(n => [n.id, n]));
  // One name can have several channel nodes: when a `require` anywhere in the app can't be followed, REA keeps the
  // sending and the answering side apart. The place of the call says which one a path ends in; the name alone is
  // enough only when there is a single node.
  const channels = new Map<string, Set<IpcChannelNode>>();
  const channelsAt = new Map<string, Set<IpcChannelNode>>();
  for (const n of nodes) {
    if (n.kind !== 'ipc-channel' || n.channel === null) continue;
    add(channels, n.channel, n);
    for (const e of n.evidence) add(channelsAt, JSON.stringify([n.channel, placeOf(e)]), n);
  }
  const bridges = new Map<string, Set<string>>();
  for (const n of rawNodes) {
    if (n.kind !== 'context-bridge-api') continue;
    for (const o of n.observations ?? []) {
      const sha = artifact(n, o);
      const api = str(o.properties, 'api_key');
      const location = placeOf(toEvidence(o.evidence));
      if (sha === null || api === null || location === null) continue;
      add(bridges, JSON.stringify([sha, api, location]), n.node_id);
    }
  }
  const exposures = new Map<string, Set<string>>();
  for (const step of steps) {
    for (const o of step.observations ?? []) {
      const p = o.properties ?? {};
      const sha = artifact(step, o);
      const pathId = str(p, 'path_id');
      const location = placeOf(toEvidence(o.evidence));
      if (str(p, 'step_kind') !== 'exposure' || sha === null || pathId === null || location === null) continue;
      add(exposures, `${sha}:${pathId}`, location);
    }
  }
  const edges = new Map<string, StudioEdge>();
  let unlinked = 0;
  for (const step of steps) {
    for (const o of step.observations ?? []) {
      const p = o.properties ?? {};
      if (str(p, 'step_kind') !== 'terminal') continue;
      const pathId = str(p, 'path_id');
      const sha = artifact(step, o);
      const pathKey = sha === null || pathId === null ? null : `${sha}:${pathId}`;
      const locations = pathKey === null ? undefined : exposures.get(pathKey);
      const entryPath = Array.isArray(p['entry_path']) && p['entry_path'].every((s): s is string => typeof s === 'string') ? p['entry_path'] : [];
      const channel = str(p, 'channel');
      const call = terminalCall(str(p, 'terminal'));
      const evidence = toEvidence(o.evidence);
      // API names can repeat in different preloads/worlds. Match REA's artifact
      // and exposure range, and retain uncertainty if more than one bridge fits.
      const matches = new Set<string>();
      for (const location of locations ?? []) {
        for (const id of bridges.get(JSON.stringify([sha, entryPath[0], location])) ?? []) matches.add(id);
      }
      const bridge = byId.get(only(matches) ?? '');
      const here = placeOf(evidence);
      const target = channel === null ? undefined
        : (here === null ? undefined : only(channelsAt.get(JSON.stringify([channel, here])))) ?? only(channels.get(channel));
      if (pathKey === null || entryPath.length < 2 || str(p, 'entry_kind') !== 'bridge-member'
        || !call || bridge?.kind !== 'bridge-api' || !target) {
        unlinked++;
        continue;
      }
      if (edges.has(pathKey)) continue;
      edges.set(pathKey, {
        id: `call-path:${pathKey}`,
        source: bridge.id,
        target: target.id,
        relation: call.relation,
        // REA marks these paths as candidates: its evidence state (inferred) carries that.
        evidence,
        origin: { source: 'rea' },
        details: {
          channel,
          channelResolution: 'literal',
          side: 'renderer',
          operation: call.operation,
          ...(call.variant ? { variant: call.variant } : {}),
          pairingBasis: `electron-call-path ${entryPath.join('.')} (${str(p, 'resolution') ?? 'unknown'})`,
        },
      });
    }
  }
  return { edges: [...edges.values()], unlinked };
}
