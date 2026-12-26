// Which cards, rows and wires light up when you pick something on the map.
import type { Lane, Path, Wire } from '@rea-studio/anatomy';

export interface Light {
  anchors: Set<string>;
  wires: Set<string>;
}

interface Ends { from: string[]; to: string[] }

/** Card id for every row, and every row of every card. */
export function cardsOf(lanes: readonly Lane[]) {
  const cardOf = new Map<string, string>();
  const rowsOf = new Map<string, string[]>();
  for (const lane of lanes) for (const card of lane.cards) {
    rowsOf.set(card.id, card.rows.map((r) => r.id));
    for (const r of card.rows) cardOf.set(r.id, card.id);
  }
  return { cardOf, rowsOf };
}

/** Both ends of a wire, with the rows a bundled end stands for. */
function endsOf(w: Wire, cardOf: Map<string, string>): Ends {
  const side = (end: string) => [end, ...w.through.filter((id) => cardOf.get(id) === end)];
  return { from: side(w.from), to: side(w.to) };
}

export function light(anchors: Iterable<string>, lanes: readonly Lane[], wires: readonly Wire[]): Light {
  const { cardOf } = cardsOf(lanes);
  const lit = new Set(anchors);
  const on = new Set<string>();
  for (const w of wires) {
    const { from, to } = endsOf(w, cardOf);
    if (from.some((id) => lit.has(id)) && to.some((id) => lit.has(id))) on.add(w.id);
  }
  return { anchors: lit, wires: on };
}

/** Following a path lights its steps and the wires between them. */
export function lightPath(path: Path, lanes: readonly Lane[], wires: readonly Wire[]): Light {
  return light(path.steps.flatMap((s) => (s.at ? [s.at] : [])), lanes, wires);
}

/** A few paths through one spot are worth lighting end to end. Past that, only what's joined to it directly. */
const FEW_PATHS = 3;

export function lightFrom(anchor: string, lanes: readonly Lane[], wires: readonly Wire[], paths: readonly Path[]): Light {
  const { cardOf, rowsOf } = cardsOf(lanes);
  const mine = new Set([anchor, ...(rowsOf.get(anchor) ?? [])]);
  const through = paths.filter((p) => p.steps.some((s) => s.at !== null && mine.has(s.at)));
  const anchors = new Set<string>([anchor]);
  if (through.length > 0 && through.length <= FEW_PATHS) for (const p of through) for (const s of p.steps) if (s.at) anchors.add(s.at);
  const on = new Set<string>();
  for (const w of wires) {
    const { from, to } = endsOf(w, cardOf);
    const starts = from.some((id) => mine.has(id));
    if (!starts && !to.some((id) => mine.has(id))) continue;
    on.add(w.id);
    for (const id of starts ? to : from) anchors.add(id);
    for (const id of starts ? from : to) if (mine.has(id)) anchors.add(id);
  }
  for (const id of light(anchors, lanes, wires).wires) on.add(id);
  return { anchors, wires: on };
}
