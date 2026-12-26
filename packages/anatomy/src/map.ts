// Assembles lanes, cards, rows and wires, and remembers where each node was placed.
import type { Card, Certainty, KindFamily, Lane, Row, Wire, WireKind } from './types.js';
import { strongest } from './project.js';

/** A source linked to at least this many rows of one card gets one line to the card instead. */
const BUNDLE_AT = 3;
/** This many lines between the same two cards are drawn as one. The rows of a folded card can't be seen, so there it's fewer. */
const MANY_BETWEEN = 9;

export class MapBuilder {
  readonly lanes: Lane[] = [];
  readonly places = new Map<string, string>();
  private readonly cardOfRow = new Map<string, string>();
  private readonly anchors = new Set<string>();
  /** Things without a row of their own, by the row that stands for them. */
  private readonly inside = new Map<string, string>();
  private readonly raw = new Map<string, Wire>();

  lane(id: string, title: string, hint: string, empty: string): Lane {
    const lane: Lane = { id, title, hint, empty, cards: [] };
    this.lanes.push(lane);
    return lane;
  }

  card(lane: Lane, card: { id: string; title: string; family: KindFamily } & Partial<Omit<Card, 'rows'>>): Card {
    const full: Card = { note: null, ids: [], code: false, quiet: false, gap: null, rows: [], ...card };
    lane.cards.push(full);
    this.anchors.add(full.id);
    for (const id of full.ids) if (!this.places.has(id)) this.places.set(id, full.id);
    return full;
  }

  row(card: Card, row: { id: string; label: string } & Partial<Row>): Row {
    const full: Row = { detail: null, ids: [], code: true, unresolved: false, ...row };
    card.rows.push(full);
    this.anchors.add(full.id);
    this.cardOfRow.set(full.id, card.id);
    for (const id of full.ids) if (!this.places.has(id)) this.places.set(id, full.id);
    return full;
  }

  /** Where a node is drawn, or null. */
  at(nodeId: string | undefined): string | null {
    return nodeId === undefined ? null : this.places.get(nodeId) ?? null;
  }

  /** Says which row stands for something that has none, such as one of a bridge's 40 clipboard functions. */
  standsFor(row: Row, anchor: string): void { this.inside.set(anchor, row.id); }

  /** An anchor's own id when it's on the map, or that of the row that stands for it. */
  has(anchor: string): string | null {
    return this.anchors.has(anchor) ? anchor : this.inside.get(anchor) ?? null;
  }

  /** Links two placed cards or rows. Ignores ends that aren't on the map, and repeats. */
  wire(from: string | null, to: string | null, kind: WireKind, certainty: Certainty): void {
    if (!from || !to || from === to || !this.anchors.has(from) || !this.anchors.has(to)) return;
    if (this.cardOfRow.get(from) === to || this.cardOfRow.get(to) === from) return;
    const id = `${from}|${to}`;
    const known = this.raw.get(id);
    if (known) known.certainty = strongest([known.certainty, certainty]);
    else this.raw.set(id, { id, from, to, kind, certainty, through: [from, to] });
  }

  /**
   * One script that uses twelve settings would draw twelve nearly identical lines. Lines that share an
   * end and land on the same card become one line to that card; `through` keeps the rows, so picking a
   * row still lights the right line. Fifty messages and the fifty places that answer them would draw a
   * tangle: those lines are kept too, each `within` one from card to card.
   */
  wires(): Wire[] {
    const bundle = (wires: Wire[], end: 'from' | 'to'): Wire[] => {
      const other = end === 'to' ? 'from' : 'to';
      const groups = new Map<string, Wire[]>();
      const kept: Wire[] = [];
      for (const w of wires) {
        const card = this.cardOfRow.get(w[end]);
        if (card === undefined) kept.push(w);
        else {
          const key = `${w[other]}|${card}|${w.kind}`;
          const group = groups.get(key);
          if (group) group.push(w);
          else groups.set(key, [w]);
        }
      }
      for (const group of groups.values()) {
        const first = group[0]!;
        if (group.length < BUNDLE_AT) {
          kept.push(...group);
          continue;
        }
        const card = this.cardOfRow.get(first[end])!;
        const merged: Wire = { ...first, certainty: strongest(group.map((w) => w.certainty)), through: [...new Set([card, ...group.flatMap((w) => w.through)])] };
        merged[end] = card;
        merged.id = `${merged.from}|${merged.to}`;
        kept.push(merged);
      }
      return kept;
    };
    // Drawn on top of each other, two dashed lines would look like one solid one.
    const out = new Map<string, Wire>();
    for (const w of bundle(bundle([...this.raw.values()], 'to'), 'from')) {
      const back = out.get(`${w.to}|${w.from}`);
      // Bundling can also bring two lines to the same two ends.
      const known = out.get(w.id) ?? (back?.kind === w.kind ? back : undefined);
      if (known) Object.assign(known, { certainty: strongest([known.certainty, w.certainty]), through: [...new Set([...known.through, ...w.through])], ...(known === back ? { both: true } : {}) });
      else out.set(w.id, w);
    }
    const between = new Map<string, Wire[]>();
    for (const w of out.values()) {
      const [from, to] = [this.cardOfRow.get(w.from), this.cardOfRow.get(w.to)];
      if (from !== undefined && to !== undefined) { const key = `${from}|${to}`; between.set(key, [...(between.get(key) ?? []), w]); }
    }
    const folded = new Set(this.lanes.flatMap((l) => l.cards.filter((c) => c.quiet).map((c) => c.id)));
    const all = new Map<string, Wire>();
    for (const [id, group] of between) {
      const [from, to] = [this.cardOfRow.get(group[0]!.from)!, this.cardOfRow.get(group[0]!.to)!];
      if (group.length < (folded.has(from) || folded.has(to) ? BUNDLE_AT : MANY_BETWEEN)) continue;
      const known = out.get(id);
      all.set(id, { id, from, to, kind: group[0]!.kind, certainty: strongest([...group, ...(known ? [known] : [])].map((w) => w.certainty)), through: [...new Set([from, to, ...(known?.through ?? []), ...group.flatMap((w) => w.through)])], ...(group.some((w) => w.both) ? { both: true as const } : {}) });
      for (const w of group) w.within = id;
    }
    return [...[...out.values()].filter((w) => !all.has(w.id)), ...all.values()];
  }

  /** Reorders rows so lines between neighbouring lanes cross less: rows follow the order of what they link to. */
  orderRowsBy(card: Card, orderOf: (rowId: string) => number) {
    const at = new Map(card.rows.map((r, i) => [r.id, [orderOf(r.id), i] as const]));
    card.rows.sort((a, b) => at.get(a.id)![0] - at.get(b.id)![0] || at.get(a.id)![1] - at.get(b.id)![1]);
  }

  /** The average position of the rows each anchor links to as things stand now, for `orderRowsBy`. Unlinked rows go last. */
  linkedPositions(direction: 'from' | 'to'): (anchor: string) => number {
    const other = direction === 'from' ? 'to' : 'from';
    const flat = new Map<string, number>();
    let i = 0;
    for (const lane of this.lanes) for (const c of lane.cards) {
      flat.set(c.id, i++);
      for (const r of c.rows) flat.set(r.id, i++);
    }
    const sums = new Map<string, { sum: number; n: number }>();
    for (const w of this.raw.values()) {
      const at = sums.get(w[direction]) ?? { sum: 0, n: 0 };
      at.sum += flat.get(w[other]) ?? 0;
      at.n++;
      sums.set(w[direction], at);
    }
    return (anchor) => { const at = sums.get(anchor); return at ? at.sum / at.n : Number.MAX_SAFE_INTEGER; };
  }
}
