// The messages between an Electron app's pages and its main process, set out on the map.
import type { StudioNode } from '@rea-studio/schema';
import type { MapBuilder } from './map.js';
import type { PartIndex } from './parts.js';
import { basename, nodesOf, pushTo, whereOf, type NodeOf, type ProjectIndex } from './project.js';
import { bareTitle, readable, topicsOf, type Topic } from './topics.js';
import type { Lane } from './types.js';
import { capital, count } from './words.js';

type Channel = NodeOf<'ipc-channel'>;
/** One message, with every node REA made for it: it can keep the sending and the answering side apart. */
export interface Message { id: string; name: string | null; /** What to call it in a sentence. */ short: string | null; owner: string | null; nodes: Channel[]; ids: string[] }
/** `$eipc_message$_7dd813ba-e0f6-6ace-4e6e-1550193ff085_$_` in front of every name only hides what tells them apart. */
const LONG_START = 24;
export function messagesOf(ix: ProjectIndex, parts: PartIndex): Message[] {
  // The call inside a helper function has no name of its own. The messages it's given names for are all listed.
  const all = [...new Set(nodesOf(ix, 'ipc-channel').filter((c) => !c.namedByCallers).map((c) => parts.partOf.get(c.id)!))].map((p): Message => {
    const nodes = p.nodes.filter((n): n is Channel => n.kind === 'ipc-channel');
    return { id: p.id, name: nodes[0]!.channel, short: nodes[0]!.channel, owner: p.owner, nodes, ids: nodes.map((n) => n.id) };
  });
  const { start } = topicsOf(all.filter(isNamed), (m) => m.name);
  if (start.length > LONG_START) for (const m of all.filter(isNamed)) if (m.name.startsWith(start) && m.name.length > start.length) m.short = `…${readable(m.name.slice(start.length))}`;
  return all;
}
const isNamed = (m: Message): m is Message & { name: string } => m.owner === null && m.name !== null;

/** With more messages than this in one topic, the topics inside it are what's listed. */
const MANY_INSIDE = 40;
const insideOf = <T extends { name: string }>(items: readonly T[], start: string): Topic<T>[] | null => {
  if (items.length <= MANY_INSIDE) return null;
  const { start: more, topics } = topicsOf(items, (m) => m.name.slice(start.length));
  return topics.length > 2 ? topics.map((t) => ({ ...t, title: more + t.title })) : null;
};
/** What an app's messages are about, the biggest topics first, those inside a big one by themselves. */
export function themesOf(all: readonly Message[]): Topic<Message>[] {
  const { start, topics } = topicsOf(all.filter(isNamed), (m) => m.name);
  return topics.flatMap((t) => insideOf(t.items, start + t.title) ?? [t]).map((t) => ({ ...t, title: bareTitle(t.title) })).sort((a, b) => b.items.length - a.items.length);
}

type Direction = 'to app' | 'to page' | 'both ways' | 'to outer page';
const usagesOf = (m: Message) => m.nodes.flatMap((n) => n.usages);
export function direction(m: Message): Direction | null {
  // A page inside a page can message the one around it. That never reaches the main process.
  const all = usagesOf(m);
  const usages = all.filter((u) => u.variant !== 'send-to-host');
  if (all.length && !usages.length) return 'to outer page';
  const up = usages.some((u) => (u.side === 'renderer' && u.operation !== 'on' && u.variant !== 'to-website') || (u.side === 'main' && (u.operation === 'on' || u.operation === 'handle')));
  const down = usages.some((u) => u.variant === 'to-website' || (u.side === 'renderer' && u.operation === 'on') || (u.side === 'main' && (u.operation === 'send' || u.operation === 'invoke')));
  return up && down ? 'both ways' : up ? 'to app' : down ? 'to page' : null;
}
const waits = (m: Message) => usagesOf(m).some((u) => u.operation === 'invoke' || u.operation === 'send-sync' || u.operation === 'handle');

const ACTS: Record<Channel['usages'][number]['operation'], string> = { send: 'sends', 'send-sync': 'asks', invoke: 'asks', on: 'listens', handle: 'answers' };
const acts = (m: Message) => [...new Set(usagesOf(m).map((u) => (u.variant === 'send-to-host' ? 'sends to the page around it' : ACTS[u.operation])))].join(', ');

/** Up to here, one card holds them all. */
const FEW = 8;
/** More than this without a topic are told apart by who speaks to whom. */
const MANY_ALONE = 12;
const MANY_TOPICS = 4;
/** With more cards than this, each one shows only what it's about. */
const MANY_CARDS = 5;

/** What the two ends are called. */
interface Said { ways: Partial<Record<Direction, string | null>>; asks: string; tells: string; told: string }
const IN_AN_APP: Said = { ways: {}, asks: 'The page asks', tells: 'The page tells the app', told: 'The app tells the page' };

export function drawMessages(all: Message[], b: MapBuilder, lane: Lane, said: Said = IN_AN_APP) {
  const wayOf = (m: Message) => { const way = direction(m); return way !== null && way in said.ways ? said.ways[way]! : way; };
  const own = all.filter((m) => m.owner === null);
  const named = own.filter(isNamed);
  const { start, topics, rest } = named.length > FEW ? topicsOf(named, (m) => m.name) : { start: '', topics: [], rest: named };
  // `DISCORD_` in front of 20 topics and all their messages only hides what tells them apart.
  const unsaid = topics.length >= MANY_TOPICS || start.length > LONG_START || (topics.length === 0 && rest.length > MANY_ALONE) ? start : '';
  /** `shared`: what the card's title says of each name already. */
  const add = (id: string, title: string, note: string | null, list: typeof named, shared: string | null) => {
    const card = b.card(lane, { id, title, note, code: shared !== null, family: 'boundary' });
    const before = shared ?? (list.every((m) => m.name.startsWith(unsaid)) ? unsaid : '');
    const inside = shared === null ? null : insideOf(list, shared);
    for (const t of inside ?? []) {
      const row = b.row(card, { id: `${id}${t.title}`, label: bareTitle(t.title), alone: `…${readable(title.replace(/^…/u, '')).replace(/ › $/u, '')} › ${bareTitle(t.title)}`, detail: count(t.items.length, 'message'), ids: t.items.flatMap((m) => m.ids) });
      for (const m of t.items) b.standsFor(row, m.id);
    }
    const listed = new Set(inside?.flatMap((t) => t.items));
    for (const m of list) if (!listed.has(m)) {
      const label = m.name.startsWith(before) ? readable(m.name.slice(before.length)) : m.name;
      b.row(card, { id: m.id, label, ...(label === m.name ? {} : { alone: m.short ?? m.name }), detail: wayOf(m), ids: m.ids });
    }
  };
  const alone = () => {
    if (rest.length <= MANY_ALONE) { if (rest.length) add('messages', topics.length ? 'Other messages' : capital(count(rest.length, 'message')), null, rest, null); return; }
    const kinds: [id: string, title: string, note: string, is: (m: Message) => boolean][] = [
      ['asks', said.asks, 'and waits for the answer', (m) => direction(m) === 'to app' && waits(m)], ['tells', said.tells, '', (m) => direction(m) === 'to app' && !waits(m)],
      ['told', said.told, '', (m) => direction(m) === 'to page'], ['both', 'Both ways', '', (m) => direction(m) === 'both ways'], ['other', 'Other messages', '', () => true],
    ];
    const left = new Set(rest);
    for (const [id, title, note, is] of kinds) {
      const list = [...left].filter(is);
      for (const m of list) left.delete(m);
      const alike = topics.length === 0 && unsaid && list.length > 1 && list.every((m) => m.name.startsWith(unsaid)) ? ` that start with ${unsaid}` : '';
      if (list.length) add(`messages:${id}`, title, [`${count(list.length, 'message')}${alike}`, note].filter(Boolean).join(', '), list, null);
    }
  };
  // Whichever there's more of comes first.
  const topicsFirst = topics.length > 0 && topics.reduce((n, t) => n + t.items.length, 0) >= rest.length;
  if (!topicsFirst) alone();
  for (const t of topics) add(`messages:${start}${t.title}`, `${unsaid ? '…' : start}${readable(t.title).replace(/ › $/u, '')}`, count(t.items.length, 'message'), t.items, start + t.title);
  if (topicsFirst) alone();
  if (lane.cards.length > MANY_CARDS) for (const card of lane.cards) card.quiet = true;

  const unnamed = own.filter((c) => c.name === null);
  if (unnamed.length) {
    const card = b.card(lane, { id: 'messages:unnamed', title: `${unnamed.length} without a name`, note: 'the code passes the name in a variable', family: 'gap' });
    const byFile = new Map<string, Message[]>();
    for (const c of unnamed) pushTo(byFile, whereShort(c.nodes[0]!)?.replace(/:\d+$/u, '') ?? 'somewhere', c);
    for (const [file, found] of byFile) b.row(card, { id: found[0]!.id, label: file, alone: found.length === 1 ? 'a message without a name' : `${found.length} messages without a name`, detail: [...new Set(found.flatMap((c) => acts(c).split(', ')))].join(', '), ids: found.flatMap((c) => c.ids), unresolved: true });
  }
  const byOwner = new Map<string, Message[]>();
  for (const c of all) if (c.owner !== null) pushTo(byOwner, c.owner, c);
  for (const [owner, list] of byOwner) {
    const card = b.card(lane, { id: `messages:in:${owner}`, title: owner, note: `${count(list.length, 'message')} inside this package`, code: true, family: 'boundary', quiet: true });
    for (const c of list) b.row(card, { id: c.id, label: c.name ?? whereShort(c.nodes[0]!) ?? 'somewhere', detail: c.name ? direction(c) : acts(c), ids: c.ids, unresolved: c.name === null });
  }
}

const whereShort = (n: StudioNode) => {
  const at = whereOf(n.evidence);
  return at === null ? null : basename(at);
};
