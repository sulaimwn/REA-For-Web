// Which cards, rows and wires light up when you pick something on the map, and where a path's steps go.
import type { Lane, Path, Wire } from '@rea-studio/anatomy';

export interface Light {
  anchors: Set<string>;
  wires: Set<string>;
}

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
function endsOf(w: Wire, cardOf: Map<string, string>) {
  const side = (end: string) => [end, ...w.through.filter((id) => cardOf.get(id) === end)];
  return { from: side(w.from), to: side(w.to) };
}

/** Lines that stand for others, which are there to be drawn one at a time. */
const bundlesIn = (wires: readonly Wire[]) => new Set(wires.flatMap((w) => (w.within ? [w.within] : [])));
/** The lines drawn while `light` is on: one between two cards for many, and of those only the ones that are lit. */
export const drawnWires = (wires: readonly Wire[], light: Light | null): Wire[] => wires.filter((w) => !w.within || (light?.wires.has(w.id) ?? false));

export function light(anchors: Iterable<string>, lanes: readonly Lane[], wires: readonly Wire[]): Light {
  const { cardOf } = cardsOf(lanes);
  const lit = new Set(anchors);
  const on = new Set<string>();
  const bundles = bundlesIn(wires);
  // A lit card speaks for its rows.
  const isOn = (id: string) => lit.has(id) || lit.has(cardOf.get(id) ?? '');
  for (const w of wires) {
    // Between two lit cards the line that stands for all is enough. For a lit row it says too much.
    const whole = lit.has(cardOf.get(w.from) ?? w.from) && lit.has(cardOf.get(w.to) ?? w.to);
    if (bundles.has(w.id) ? !whole : w.within && whole) continue;
    const { from, to } = endsOf(w, cardOf);
    if (from.some(isOn) && to.some(isOn)) on.add(w.id);
  }
  return { anchors: lit, wires: on };
}

/** Every place a path passes on the map. */
export const placesOn = (path: Path) => [...spots(path), ...path.steps.flatMap((s) => (s.file ? [s.file] : []))];

/** The places a path goes to and from. */
export const spots = (path: Path) => path.steps.flatMap((s) => [s.from, s.at]).filter((id): id is string => id !== null);

/** Following a path lights every place it passes, the files its code is in, and the wires it runs along. */
export function lightPath(path: Path, lanes: readonly Lane[], wires: readonly Wire[]): Light {
  const along = new Set(hopsOf(path, lanes, wires).flatMap((h) => (h.wire ? [h.wire] : [])));
  return { anchors: new Set(placesOn(path)), wires: along };
}

export interface Hop {
  /** The step's number, from 1. */
  n: number;
  /** The wire it runs along, when one is drawn, and whether it runs the way the wire was drawn. */
  wire: string | null;
  forward: boolean;
  /** Where it arrives. */
  at: string | null;
}

/** Where each step of a path goes on the map. */
export function hopsOf(path: Path, lanes: readonly Lane[], wires: readonly Wire[]): Hop[] {
  const { cardOf } = cardsOf(lanes);
  // The line between the very rows, if there is one, rather than one that stands for many.
  const bundles = bundlesIn(wires);
  const ends = [...wires].sort((a, b) => Number(bundles.has(a.id)) - Number(bundles.has(b.id))).map((w) => ({ w, ...endsOf(w, cardOf) }));
  return path.steps.map((s, i) => {
    const { from, at } = s;
    const along = from && at ? ends.find((e) => e.from.includes(from) && e.to.includes(at)) : undefined;
    const against = from && at && !along ? ends.find((e) => e.to.includes(from) && e.from.includes(at)) : undefined;
    return { n: i + 1, wire: (along ?? against)?.w.id ?? null, forward: !against, at };
  });
}

/** A few paths through one spot are worth lighting end to end. Past that, only what's joined to it directly. */
const FEW_PATHS = 3;

/** What pointing at something hints at. Nothing new is drawn for it, so a line that stands for many speaks for one of them. */
export function hintFrom(anchor: string, lanes: readonly Lane[], wires: readonly Wire[], paths: readonly Path[]): Light {
  const lit = lightFrom(anchor, lanes, wires, paths);
  for (const w of wires) if (w.within && lit.wires.has(w.id)) lit.wires.add(w.within);
  return lit;
}

export function lightFrom(anchor: string, lanes: readonly Lane[], wires: readonly Wire[], paths: readonly Path[]): Light {
  const { cardOf, rowsOf } = cardsOf(lanes);
  const mine = new Set([anchor, ...(rowsOf.get(anchor) ?? [])]);
  const through = paths.filter((p) => spots(p).some((id) => mine.has(id)));
  const anchors = new Set<string>([anchor]);
  if (through.length > 0 && through.length <= FEW_PATHS) for (const p of through) for (const id of spots(p)) anchors.add(id);
  const on = new Set<string>();
  const bundles = bundlesIn(wires);
  // A card is joined by the lines that stand for many, a row by its own.
  const isCard = rowsOf.has(anchor);
  for (const w of wires) {
    if (isCard ? w.within : bundles.has(w.id)) continue;
    const { from, to } = endsOf(w, cardOf);
    const starts = from.some((id) => mine.has(id));
    if (!starts && !to.some((id) => mine.has(id))) continue;
    on.add(w.id);
    // A line to a card stands for some of its rows. Those are what it's joined to, not the rest of the card.
    const [card, ...rows] = starts ? to : from;
    for (const id of rows.length ? rows : [card!]) anchors.add(id);
    for (const id of starts ? from : to) if (mine.has(id)) anchors.add(id);
  }
  for (const id of light(anchors, lanes, isCard ? wires.filter((w) => !w.within) : wires).wires) on.add(id);
  return { anchors, wires: on };
}
