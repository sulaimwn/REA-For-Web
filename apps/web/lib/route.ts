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

/** Lines through one gap lie side by side, in the order they'd like to have. */
function spread(passes: Pass[]) {
  if (passes.length < 2) return;
  passes.sort((a, b) => a.want - b.want);
  const { top, bottom } = passes[0]!;
  const step = Math.min(APART, Math.max(0, bottom - top - 2 * CLEAR) / (passes.length - 1));
  // Between two cards they fill the gap from its middle. Where there's plenty of room, they only move if they touch.
  if (bottom - top < 30) return passes.forEach((p, i) => { p.y = (top + bottom) / 2 + (i - (passes.length - 1) / 2) * step; });
  let least = top + CLEAR;
  for (const p of passes) { p.y = Math.max(p.y, least); least = p.y + step; }
  let most = bottom - CLEAR;
  for (const p of passes.reverse()) { p.y = Math.min(p.y, most); most = p.y - step; }
}

export function route(lines: readonly Line[], lanes: readonly LaneBox[]): Map<string, Drawn> {
  const plans = lines.map(({ id, from, to }) => {
    const back = to.lane < from.lane;
    // Within one lane a line bows out to the side, away from the edge of the map.
    if (to.lane === from.lane) {
      const left = from.lane > 0 && from.lane === lanes.length - 1;
      const [x1, x2] = left ? [from.left, to.left] : [from.right, to.right];
      const bow = (26 + Math.min(22, Math.abs(to.y - from.y) / 9)) * (left ? -1 : 1);
      return { id, back: !left, curves: [{ xa: x1, ya: from.y, ca: x1 + bow, cb: x2 + bow, yb: to.y, xb: x2 }], skipped: [] as number[] };
    }
    const x1 = back ? from.left : from.right;
    const x2 = back ? to.right : to.left;
    const reach = Math.max(20, Math.abs(x2 - x1) * 0.48) * (back ? -1 : 1);
    const plain: Curve = { xa: x1, ya: from.y, ca: x1 + reach, cb: x2 - reach, yb: to.y, xb: x2 };
    const between = Array.from({ length: Math.abs(to.lane - from.lane) - 1 }, (_, i) => from.lane + (back ? -1 : 1) * (i + 1));
    return { id, back, curves: [plain], skipped: between.some((k) => hits(plain, lanes[k]!)) ? between : [] };
  });

  // Every line finds its gaps first; only then is it known how many share one.
  const passes: Pass[] = [];
  plans.forEach((plan, line) => {
    const { xa, ya, xb, yb } = plan.curves[0]!;
    let from = { x: xa, y: ya };
    for (const lane of plan.skipped) {
      const box = lanes[lane]!;
      const x = (box.left + box.right) / 2;
      const found = gapFor(box, from.y + ((yb - from.y) * (x - from.x)) / (xb - from.x));
      passes.push({ line, lane, ...found });
      from = { x, y: found.y };
    }
  });
  const shared = new Map<string, Pass[]>();
  for (const p of passes) shared.set(`${p.lane}:${p.gap}`, [...(shared.get(`${p.lane}:${p.gap}`) ?? []), p]);
  for (const group of shared.values()) spread(group);

  return new Map(plans.map((plan, line) => {
    const [whole] = plan.curves as [Curve];
    const sign = plan.back ? -1 : 1;
    const curves: Curve[] = [];
    let here = { x: whole.xa, y: whole.ya };
    const reachTo = (x: number, y: number) => {
      const pull = Math.max(8, Math.abs(x - here.x) * 0.55) * sign;
      curves.push({ xa: here.x, ya: here.y, ca: here.x + pull, cb: x - pull, yb: y, xb: x });
      here = { x, y };
    };
    for (const lane of plan.skipped) {
      const { y } = passes.find((p) => p.line === line && p.lane === lane)!;
      const box = lanes[lane]!;
      const [enter, leave] = plan.back ? [box.right + LEAD, box.left - LEAD] : [box.left - LEAD, box.right + LEAD];
      reachTo(enter, y);
      here = { x: leave, y };
    }
    if (plan.skipped.length) reachTo(whole.xb, whole.yb);
    else curves.push(whole);
    const d = curves.map((c, i) => `${i ? `L${n1(c.xa)} ${n1(c.ya)}` : `M${n1(c.xa)} ${n1(c.ya)}`}C${n1(c.ca)} ${n1(c.ya)} ${n1(c.cb)} ${n1(c.yb)} ${n1(c.xb)} ${n1(c.yb)}`).join('');
    const first = curves[0]!;
    return [plan.id, { d, x1: whole.xa, y1: whole.ya, x2: whole.xb, y2: whole.yb, mx: at(first.xa, first.ca, first.cb, first.xb, 0.5), my: (first.ya + first.yb) / 2, back: plan.back }] as const;
  }));
}
