// Where the map's lines run. A line between neighbouring lanes is a plain curve. One that skips a lane goes through a
// gap between that lane's cards, because a line that went behind a card would seem to start at its far edge.

/** One end of a line: the box it leaves from or arrives at. */
export interface End { lane: number; left: number; right: number; y: number }
/** A lane as drawn: its sides, where its cards may begin, and its cards from top to bottom. */
export interface LaneBox { left: number; right: number; top: number; cards: { top: number; bottom: number }[] }
export interface Line { id: string; from: End; to: End }
export interface Drawn {
  d: string;
  x1: number; y1: number; x2: number; y2: number;
  /** A place on the line, clear of the cards, for a step's number. */
  mx: number; my: number;
  /** The end points left. */
  back: boolean;
  /** Where its dashes start, for lines that share the way to where they end. */
  phase?: number;
}

interface Curve { xa: number; ya: number; ca: number; cb: number; yb: number; xb: number }
const n1 = (n: number) => n.toFixed(1);
/** Room kept between a line and a card. */
const CLEAR = 3;
/** Room between lines that share a gap. */
const APART = 4;
/** How far outside a lane a line levels out before it crosses. */
const LEAD = 7;

const at = (a: number, ca: number, cb: number, b: number, t: number) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * ca + 3 * (1 - t) * t ** 2 * cb + t ** 3 * b;

/** Whether a curve touches any card of a lane. */
function hits({ xa, ya, ca, cb, yb, xb }: Curve, lane: LaneBox): boolean {
  for (let i = 1; i < 40; i++) {
    const t = i / 40;
    const x = at(xa, ca, cb, xb, t);
    if (x < lane.left - 1 || x > lane.right + 1) continue;
    const y = at(ya, ya, yb, yb, t);
    if (lane.cards.some((c) => y > c.top - CLEAR && y < c.bottom + CLEAR)) return true;
  }
  return false;
}

interface Pass { line: number; lane: number; gap: number; top: number; bottom: number; want: number; y: number }

/** The gap in a lane that's nearest to where the line would like to cross it. */
function gapFor(lane: LaneBox, want: number): Omit<Pass, 'line' | 'lane'> {
  let best: Omit<Pass, 'line' | 'lane'> | null = null;
  const edges = [lane.top, ...lane.cards.flatMap((c) => [c.top, c.bottom]), Number.POSITIVE_INFINITY];
  for (let gap = 0; gap * 2 < edges.length; gap++) {
    const top = edges[gap * 2]!;
    const bottom = edges[gap * 2 + 1]!;
    const middle = (top + bottom) / 2;
    const y = bottom - top < 2 * LEAD ? middle : Math.min(Math.max(want, top + LEAD), bottom - LEAD);
    if (!best || Math.abs(y - want) < Math.abs(best.y - want)) best = { gap, top, bottom, want, y };
  }
  return best!;
}

/** Lines through one gap lie side by side, in the order they'd like to have. Those on their way to one spot lie together. */
function spread(passes: Pass[]) {
  const lots = new Map<number, Pass[]>();
  for (const p of passes) lots.set(Math.round(p.want), [...(lots.get(Math.round(p.want)) ?? []), p]);
  if (lots.size < 2) return;
  const inOrder = [...lots].sort(([a], [b]) => a - b).map(([, lot]) => lot);
  const set = (lot: Pass[], y: number) => { for (const p of lot) p.y = y; };
  const { top, bottom } = passes[0]!;
  const step = Math.min(APART, Math.max(0, bottom - top - 2 * CLEAR) / (inOrder.length - 1));
  // Between two cards they fill the gap from its middle. Where there's plenty of room, they only move if they touch.
  if (bottom - top < 30) return inOrder.forEach((lot, i) => { set(lot, (top + bottom) / 2 + (i - (inOrder.length - 1) / 2) * step); });
  let least = top + CLEAR;
  for (const lot of inOrder) { set(lot, Math.max(lot[0]!.y, least)); least = lot[0]!.y + step; }
  let most = bottom - CLEAR;
  for (const lot of inOrder.reverse()) { set(lot, Math.min(lot[0]!.y, most)); most = lot[0]!.y - step; }
}

/** One stretch of a line, from one lane to the next. */
interface Hop { gap: number; xa: number; ya: number; xb: number; yb: number; /** Where it runs up or down, when it does. */ trunk: number | null; /** It shares the first of its way with others, rather than the last. */ sharesStart: boolean }
/** Steeper than this, a line runs straight up or down between the lanes. As a curve, many of them make a rope. */
const STEEP = 70;
/** How round its corners are, and the room between two that run side by side. */
const CORNER = 9;
const SIDE = 6;

/**
 * Gives steep hops a place to run up or down. Those that start or end at one spot share it, so they look like one line
 * with branches.
 */
function lay(hops: readonly Hop[], lanes: readonly LaneBox[]) {
  const byGap = new Map<number, Hop[]>();
  for (const h of hops) if (Math.abs(h.yb - h.ya) > STEEP) byGap.set(h.gap, [...(byGap.get(h.gap) ?? []), h]);
  for (const [gap, steep] of byGap) {
    const [left, right] = [lanes[gap]!.right, lanes[gap + 1]!.left];
    if (right - left < 4 * CORNER) continue;
    const spot = (x: number, y: number) => `${Math.round(x)}:${Math.round(y)}`;
    const sharing = new Map<string, number>();
    for (const h of steep) for (const s of [spot(h.xa, h.ya), spot(h.xb, h.yb)]) sharing.set(s, (sharing.get(s) ?? 0) + 1);
    const hubs = new Map<string, { hops: Hop[]; x: number; y: number }>();
    for (const h of steep) {
      const [start, end] = [spot(h.xa, h.ya), spot(h.xb, h.yb)];
      const byEnd = sharing.get(end)! > sharing.get(start)!;
      h.sharesStart = !byEnd && sharing.get(start)! > 1;
      const key = byEnd ? end : start;
      const hub = hubs.get(key) ?? { hops: [], x: byEnd ? h.xb : h.xa, y: byEnd ? h.yb : h.ya };
      hub.hops.push(h);
      hubs.set(key, hub);
    }
    // On its way out, a line should cross as few others as it can: of those that leave downwards the highest goes furthest.
    const order = [...hubs.values()].map((hub) => {
      const atLeft = Math.abs(hub.x - left) < Math.abs(hub.x - right);
      const down = hub.hops.reduce((n, h) => n + Math.sign((h.ya + h.yb) / 2 - hub.y), 0) > 0;
      return { hub, atLeft, rank: (atLeft === down ? -1 : 1) * hub.y };
    }).sort((p, q) => Number(q.atLeft) - Number(p.atLeft) || p.rank - q.rank);
    const room = right - left - 2 * (CORNER + 3);
    const step = Math.min(SIDE, order.length > 1 ? room / (order.length - 1) : 0);
    order.forEach(({ hub }, i) => { for (const h of hub.hops) h.trunk = (left + right) / 2 + (i - (order.length - 1) / 2) * step; });
  }
}

/** About how long a hop is. Two that run the same way for a while differ by exactly what the rest of them differs. */
function lengthOf({ xa, ya, xb, yb, trunk }: Hop): number {
  const [across, down] = [Math.abs(xb - xa), Math.abs(yb - ya)];
  return trunk === null ? Math.hypot(across, down) : across + down;
}

/** A hop as a path that goes on from where the last one ended. */
function draw({ xa, ya, xb, yb, trunk }: Hop): string {
  const to = (x: number, y: number) => `${n1(x)} ${n1(y)}`;
  if (trunk === null) {
    const pull = Math.max(8, Math.abs(xb - xa) * 0.55) * Math.sign(xb - xa);
    return `C${to(xa + pull, ya)} ${to(xb - pull, yb)} ${to(xb, yb)}`;
  }
  const [across, along] = [Math.sign(xb - xa) * CORNER, Math.sign(yb - ya) * CORNER];
  // A corner is a quarter of a circle, which a curve comes close enough to.
  const k = 0.45;
  return `L${to(trunk - across, ya)}C${to(trunk - across * k, ya)} ${to(trunk, ya + along * k)} ${to(trunk, ya + along)}`
    + `L${to(trunk, yb - along)}C${to(trunk, yb - along * k)} ${to(trunk + across * k, yb)} ${to(trunk + across, yb)}L${to(xb, yb)}`;
}

export function route(lines: readonly Line[], lanes: readonly LaneBox[]): Map<string, Drawn> {
  const plans = lines.map(({ id, from, to }) => {
    const back = to.lane < from.lane;
    // Within one lane a line bows out to the side, away from the edge of the map.
    if (to.lane === from.lane) {
      const left = from.lane > 0 && from.lane === lanes.length - 1;
      const [x1, x2] = left ? [from.left, to.left] : [from.right, to.right];
      const bow = (26 + Math.min(22, Math.abs(to.y - from.y) / 9)) * (left ? -1 : 1);
      return { id, back: !left, whole: { xa: x1, ya: from.y, ca: x1 + bow, cb: x2 + bow, yb: to.y, xb: x2 }, from: from.lane, skipped: [] as number[], hops: null };
    }
    const x1 = back ? from.left : from.right;
    const x2 = back ? to.right : to.left;
    const reach = Math.max(20, Math.abs(x2 - x1) * 0.48) * (back ? -1 : 1);
    const whole: Curve = { xa: x1, ya: from.y, ca: x1 + reach, cb: x2 - reach, yb: to.y, xb: x2 };
    const between = Array.from({ length: Math.abs(to.lane - from.lane) - 1 }, (_, i) => from.lane + (back ? -1 : 1) * (i + 1));
    // A steep line across an empty lane would cut through everything else.
    const through = between.some((k) => hits(whole, lanes[k]!)) || (between.length > 0 && Math.abs(to.y - from.y) > 2 * STEEP);
    return { id, back, whole, from: from.lane, skipped: through ? between : [], hops: through || !between.length ? ([] as Hop[]) : null };
  });

  // Every line finds its gaps first; only then is it known how many share one.
  const passes: Pass[] = [];
  plans.forEach((plan, line) => {
    const { xa, ya, xb, yb } = plan.whole;
    let from = { x: xa, y: ya };
    for (const lane of plan.skipped) {
      const box = lanes[lane]!;
      const x = (box.left + box.right) / 2;
      // Level with where it's going is best, if there's room.
      const level = gapFor(box, yb);
      const found = level.y === yb ? level : gapFor(box, from.y + ((yb - from.y) * (x - from.x)) / (xb - from.x));
      passes.push({ line, lane, ...found });
      from = { x, y: found.y };
    }
  });
  const shared = new Map<string, Pass[]>();
  for (const p of passes) shared.set(`${p.lane}:${p.gap}`, [...(shared.get(`${p.lane}:${p.gap}`) ?? []), p]);
  for (const group of shared.values()) spread(group);

  plans.forEach((plan, line) => {
    if (!plan.hops) return;
    let here = { x: plan.whole.xa, y: plan.whole.ya, lane: plan.from };
    const reachTo = (x: number, y: number, lane: number) => { plan.hops!.push({ gap: Math.min(here.lane, lane), xa: here.x, ya: here.y, xb: x, yb: y, trunk: null, sharesStart: false }); };
    for (const lane of plan.skipped) {
      const { y } = passes.find((p) => p.line === line && p.lane === lane)!;
      const box = lanes[lane]!;
      const [enter, leave] = plan.back ? [box.right + LEAD, box.left - LEAD] : [box.left - LEAD, box.right + LEAD];
      reachTo(enter, y, lane);
      here = { x: leave, y, lane };
    }
    reachTo(plan.whole.xb, plan.whole.yb, here.lane + (plan.back ? -1 : 1));
  });
  lay(plans.flatMap((p) => p.hops ?? []), lanes);

  const ending = new Map<string, number>();
  for (const { whole } of plans) { const end = `${Math.round(whole.xb)}:${Math.round(whole.yb)}`; ending.set(end, (ending.get(end) ?? 0) + 1); }
  return new Map(plans.map(({ id, back, whole, hops }) => {
    const ends = { x1: whole.xa, y1: whole.ya, x2: whole.xb, y2: whole.yb, back };
    if (!hops || (hops.length === 1 && hops[0]!.trunk === null)) {
      const { xa, ya, ca, cb, yb, xb } = whole;
      return [id, { ...ends, d: `M${n1(xa)} ${n1(ya)}C${n1(ca)} ${n1(ya)} ${n1(cb)} ${n1(yb)} ${n1(xb)} ${n1(yb)}`, mx: at(xa, ca, cb, xb, 0.5), my: (ya + yb) / 2 }] as const;
    }
    const d = hops.map((h, i) => `${i ? 'L' : 'M'}${n1(h.xa)} ${n1(h.ya)}${draw(h)}`).join('');
    const first = hops[0]!;
    const down = first.yb - first.ya;
    // A step's number stays near where its line starts: the middle of a long one can be a screen away.
    const [mx, my] = first.trunk === null ? [(first.xa + first.xb) / 2, (first.ya + first.yb) / 2] : [first.trunk, first.ya + Math.sign(down) * Math.min(Math.abs(down) / 2, 46)];
    // Dashes of lines that end at one spot have to meet there, or together they'd look like one solid line.
    const long = hops.reduce((n, h) => n + lengthOf(h), 0) + hops.slice(1).reduce((n, h, i) => n + Math.abs(h.xa - hops[i]!.xb), 0);
    return [id, { ...ends, d, mx, my, ...(ending.get(`${Math.round(whole.xb)}:${Math.round(whole.yb)}`)! > 1 && !hops[0]!.sharesStart ? { phase: -Math.round(long) } : {}) }] as const;
  }));
}
