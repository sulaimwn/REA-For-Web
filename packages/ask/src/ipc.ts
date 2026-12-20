import type { Evidence, StudioNode } from '@rea-studio/schema';
import { nodeName, type ProjectGraph } from './graph.js';

function location(e: Evidence) {
  const loc = e.location;
  if (!loc) return null;
  return loc.kind === 'source-range' ? loc.file + ':' + loc.start.line : loc.file;
}

// Node text and filenames come from untrusted input. Keep them inside one
// citation label, never inside the link destination or a new Markdown block.
function cite(n: StudioNode, label: string) {
  return '[' + label.replace(/[\[\]\x60*\r\n]/gu, ' ') + '](node:' + n.id + ')';
}

function referenceable(node: StudioNode) {
  return /^[a-zA-Z0-9:_.-]+$/u.test(node.id) && node.origin.source === 'rea';
}

/** Resolve a specific Electron channel/registration question locally. A
 * shared method name alone does not establish which channel a bridge uses. */
export function ipcAnswer(g: ProjectGraph, question: string): string | null {
  if (g.project.target.appKind !== 'electron') return null;
  // Only answer identification requests. A question about what a handler
  // writes, or a comparison mentioning a channel, still needs the model.
  const lookup = /\b(?:which|what)\s+(?:(?:ipc|source|main|process|main-process)\s+)*(?:channel|file|handler)\b/iu;
  const registration = /\b(?:where (?:is|does)|who handles|locate|find|identify|trace)\b.*\b(?:ipc|channel|handles?|handler|registered)\b/iu;
  if ((!lookup.test(question) && !registration.test(question)) ||
      /\b(?:compare|contrast|versus|vs|why|how|explain|behavior|payload|writes?|returns?|stores?)\b/iu.test(question)) return null;
  const tokens = new Set(question.match(/[\w$]+(?:[.:\-/][\w$]+)*/gu) ?? []);
  const channels = new Map<string, StudioNode>();
  const paths = [];
  for (const node of g.project.nodes) {
    if (!referenceable(node)) continue;
    if (node.kind === 'ipc-channel' && node.resolution === 'literal' && node.channel &&
        tokens.has(node.channel) && /[:./-]/u.test(node.channel)) channels.set(node.id, node);
    if (node.kind !== 'bridge-api' || !node.apiKey) continue;
    for (const e of g.outgoing.get(node.id) ?? []) {
      if (e.origin.source !== 'rea' || (e.relation !== 'invokes' && e.relation !== 'sends')) continue;
      const member = /^electron-call-path (\S+) \(/u.exec(e.details.pairingBasis ?? '')?.[1];
      if (!member?.startsWith(node.apiKey + '.') || !(tokens.has(member) || tokens.has('window.' + member))) continue;
      const channel = g.byId.get(e.target);
      if (channel?.kind !== 'ipc-channel' || channel.resolution !== 'literal' ||
          !channel.channel || channel.channel !== e.details.channel || !referenceable(channel)) continue;
      channels.set(channel.id, channel);
      paths.push({ node, member, edge: e });
    }
  }
  if (channels.size !== 1 || paths.length > 1) return null;
  const channel = [...channels.values()][0]!;
  if (channel.kind !== 'ipc-channel' || !channel.channel) return null;
  const handlers = new Map<string, string>();
  for (const edge of g.incoming.get(channel.id) ?? []) {
    if (edge.relation !== 'handles' || edge.origin.source !== 'rea') continue;
    const n = g.byId.get(edge.source);
    if (n?.kind !== 'ipc-handler' || n.channel !== channel.channel || !referenceable(n)) continue;
    const at = n.evidence.map(location).find(Boolean) ?? location(edge.evidence);
    handlers.set(n.id, cite(n, nodeName(n) + (at ? ' in ' + at : ' (location unavailable)')));
  }
  if (!handlers.size || handlers.size > 8) return null;
  const path = paths[0];
  const target = cite(channel, channel.channel);
  const lines = ['IPC channel ' + target + '.', 'Registered handlers: ' + [...handlers.values()].join(', ') + '.'];
  if (path) {
    const at = location(path.edge.evidence);
    const bridge = cite(path.node, 'window.' + path.member + (at ? ' at ' + at : ''));
    lines[0] = 'REA infers that ' + bridge + ' ' + path.edge.relation + ' ' + target + '.';
  }
  lines.push('Static evidence only. Runtime execution is unverified.');
  if (g.project.analysis.coverage.status !== 'complete') lines.push('Coverage is partial. Other registrations may be missing.');
  return lines.join('\n\n');
}
