// A demo's map in small: enough to draw its page, thumbnail and link preview before the full project loads.
// Made at build time by scripts/build-demo-projects.mjs.
import type { Anatomy, Card, Lane, Path, PathStep, Snippet, Wire } from '@rea-studio/anatomy';

export interface PreviewCard extends Card {
  /** Rows left out of the preview. */
  more: number;
}
/** A path with each step's line of code, for the landing page, which never loads the project. */
export interface PreviewPath extends Omit<Path, 'steps'> { steps: (Omit<PathStep, 'range'> & { code?: Snippet })[] }
export interface Preview extends Pick<Anatomy, 'appKind' | 'wires' | 'summary'> {
  /** Only the app on the landing page has them. */
  paths: PreviewPath[];
  title: string;
  version: string | null;
  lanes: (Omit<Lane, 'cards'> & { cards: PreviewCard[] })[];
}

export interface ThumbBox { x: number; y: number; w: number; h: number; quiet: boolean; gap: boolean; rows: number }
export interface Thumb { w: number; h: number; boxes: ThumbBox[]; lines: { d: string; message: boolean }[] }

/** Where a card's thumbnail box and lines go, from the same lanes the map draws. */
export function thumbOf(lanes: Preview['lanes'], wires: readonly Wire[], w = 320, h = 190): Thumb {
  const pad = 14;
  const gutter = 16;
  const cw = (w - pad * 2 - gutter * (lanes.length - 1)) / lanes.length;
  const tall = (c: PreviewCard) => (c.quiet ? 7 : 9 + 3.6 * Math.min(8, c.rows.length + (c.more ? 1 : 0)));
  const natural = Math.max(...lanes.map((l) => l.cards.reduce((n, c) => n + tall(c) + 5, 0)), 1) - 5;
  // Small maps are drawn larger, up to a point, and big ones are squeezed to fit.
  const scale = Math.min(1.7, (h - pad * 2) / natural);
  const boxes: ThumbBox[] = [];
  const at = new Map<string, ThumbBox & { row: Map<string, number> }>();
  const cardOf = new Map<string, string>();
  lanes.forEach((lane, i) => {
    let y = pad;
    for (const c of lane.cards) {
      const box = { x: pad + i * (cw + gutter), y, w: cw, h: tall(c) * scale, quiet: c.quiet, gap: c.family === 'gap', rows: c.quiet ? 0 : Math.min(8, c.rows.length) };
      boxes.push(box);
      at.set(c.id, { ...box, row: new Map(c.rows.map((r, n) => [r.id, y + (11 + 3.6 * Math.min(n, 7)) * scale])) });
      for (const r of c.rows) cardOf.set(r.id, c.id);
      y += box.h + 5 * scale;
    }
  });
  const spot = (anchor: string) => {
    const id = anchor.replace(/^more:/u, '');
    const card = at.get(id) ?? at.get(cardOf.get(id) ?? '');
    return card ? { card, y: card.row.get(id) ?? card.y + 4.5 * scale } : null;
  };
  const n = (v: number) => Math.round(v * 10) / 10;
  const lines = wires.flatMap((wire) => {
    const a = spot(wire.from);
    const b = spot(wire.to);
    if (!a || !b || a.card.x === b.card.x) return [];
    const forward = b.card.x > a.card.x;
    const x1 = forward ? a.card.x + a.card.w : a.card.x;
    const x2 = forward ? b.card.x : b.card.x + b.card.w;
    const reach = (x2 - x1) * 0.5;
    return [{ d: `M${n(x1)} ${n(a.y)}C${n(x1 + reach)} ${n(a.y)} ${n(x2 - reach)} ${n(b.y)} ${n(x2)} ${n(b.y)}`, message: wire.kind === 'message' }];
  }).slice(0, 60);
  return { w, h, boxes: boxes.map((b) => ({ ...b, x: n(b.x), y: n(b.y), w: n(b.w), h: n(b.h) })), lines };
}
