'use client';

// The map: an app's parts set out in lanes on a cutting mat, joined by wires.
//
// It's ordinary HTML at its natural size, so the text is always readable, the page scrolls as usual, find
// works, and a screen reader gets lists in reading order. Only the wires are drawn, in an SVG behind the
// labels, measured from where the labels really are. In words, every wire is said where it starts (lib/leads.ts).
import type { Card, Lane, Path, Row, Wire } from '@rea-studio/anatomy';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type MouseEvent, type PointerEvent } from 'react';
import { leadsOf } from '../lib/leads';
import type { PreviewCard } from '../lib/preview';
import { route, type Drawn, type End, type LaneBox, type Line } from '../lib/route';
import { cardsOf, drawnWires, hintFrom, hopsOf, light, lightFrom, lightPath, placesOn, type Light } from '../lib/trace';
import { Name } from './Name';
import { useMore } from './Say';
import { Shape } from './Shape';

/** Rows shown before "N more". One over is shown rather than hidden behind a button. */
const SHOWN = 7;
/** Rows added at a time. A program can have thousands in one card. */
const MORE = 200;
/** Past this many, wires are drawn finer so they don't fuse into a block. */
const MANY_WIRES = 60;
/** The numbers of a path's steps are 21 wide. Closer than this, one covers another. */
const APART = 23;
/** The first place along a line, from its middle and then from where the step begins, that's far enough from every number that's there already. */
function freeSpot(d: string, forward: boolean, taken: readonly { x: number; y: number }[], middle: { x: number; y: number }): { x: number; y: number } {
  const isFree = (p: { x: number; y: number }) => taken.every((t) => Math.hypot(t.x - p.x, t.y - p.y) >= APART);
  if (isFree(middle)) return middle;
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  const length = path.getTotalLength();
  for (let at = 24; at < length - 14; at += 6) { const p = path.getPointAtLength(forward ? at : length - at); if (isFree(p)) return { x: p.x, y: p.y }; }
  return middle;
}
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export interface MatProps {
  /** What the map shows, for people who can't see it. */
  name: string;
  lanes: (Omit<Lane, 'cards'> & { cards: (Card | PreviewCard)[] })[];
  wires: Wire[];
  paths?: Path[];
  /** The card or row that's picked. */
  picked?: string | null;
  /** The path being followed; wins over `picked`. */
  following?: Path | null;
  /** Cards and rows marked together, such as what an answer cites; wins over both. */
  cited?: string[] | null;
  /** Leave out for a map that's only for looking at. `keyboard`: pressed with a key rather than a pointer. */
  onPick?: (ids: string[], anchor: string, keyboard: boolean) => void;
}

/** Cards from packages and the like start folded, unless there's next to nothing in them. */
export const isFolded = (card: Card | PreviewCard) => card.quiet && card.rows.length + ('more' in card ? card.more : 0) > 2;

/** What a place on the map answers to in the page. */
export const anchorSelector = (id: string) => `[data-anchor="${CSS.escape(id)}"]`;

export function Mat({ name, lanes, wires, paths = [], picked = null, following = null, cited = null, onPick }: MatProps) {
  const [hover, setHover] = useState<string | null>(null);
  /** How many rows of a card are shown, once someone has asked for more. */
  const [open, setOpen] = useState<ReadonlyMap<string, number>>(new Map());
  const [drawn, setDrawn] = useState<{ wire: Wire; at: Drawn }[]>([]);
  const [tops, setTops] = useState<ReadonlyMap<string, { x: number; y: number }>>(new Map());
  /** The names of the lanes are above the screen, so they're shown at its top. */
  const [isDeep, setIsDeep] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const uid = useId();
  const cameMore = useMore();
  useEffect(() => {
    const first = box.current?.querySelector('.lane__title');
    if (!first || !onPick || !('IntersectionObserver' in window)) return;
    const watch = new IntersectionObserver(([e]) => setIsDeep(!e!.isIntersecting && e!.boundingClientRect.top < 100), { rootMargin: '-60px 0px 0px' });
    watch.observe(first);
    return () => watch.disconnect();
  }, [onPick, lanes]);

  // What's lit because the reader chose it. Hovering only hints: it never fades or moves anything.
  const chosen = useMemo<Light | null>(() => (cited?.length ? light(cited, lanes, wires)
    : following ? lightPath(following, lanes, wires)
      : picked ? lightFrom(picked, lanes, wires, paths) : null), [cited, following, picked, lanes, wires, paths]);
  const lit = useMemo(() => chosen ?? (hover ? hintFrom(hover, lanes, wires, paths) : null), [chosen, hover, lanes, wires, paths]);
  const hops = useMemo(() => (following && !cited?.length ? hopsOf(following, lanes, wires) : []), [following, cited, lanes, wires]);
  const { cardOf } = useMemo(() => cardsOf(lanes), [lanes]);
  /** Rows that are what this is about: on screen however many there are, and however far down their cards. */
  const must = useMemo(() => new Set(cited?.length ? cited : following ? placesOn(following) : picked ? [picked] : []), [cited, following, picked]);
  const keep = chosen?.anchors;
  const shownWires = useMemo(() => drawnWires(wires, chosen), [wires, chosen]);
  const visibleRows = useCallback((card: Card): Row[] => {
    const usual = isFolded(card) ? 0 : card.rows.length <= SHOWN + 1 ? card.rows.length : SHOWN;
    const first = open.get(card.id) ?? usual;
    if (first >= card.rows.length) return card.rows;
    // Of the rows that are only joined to it, a few are enough.
    let few = isFolded(card) ? SHOWN : 5;
    return card.rows.filter((r, i) => i < first || must.has(r.id) || ((keep?.has(r.id) ?? false) && few-- > 0));
  }, [open, keep, must]);

  const measure = useCallback(() => {
    const root = box.current;
    if (!root) return;
    const origin = root.getBoundingClientRect();
    if (origin.width === 0) return;
    const ends = new Map<string, End>();
    const across = (r: DOMRect) => ({ left: r.left - origin.left, right: r.right - origin.left });
    const down = (r: DOMRect) => ({ top: r.top - origin.top, bottom: r.bottom - origin.top });
    const columns = [...root.querySelectorAll<HTMLElement>('.lane')];
    const boxes = columns.map((lane, i): LaneBox => {
      for (const el of lane.querySelectorAll<HTMLElement>('[data-anchor]')) {
        const r = el.getBoundingClientRect();
        ends.set(el.dataset['anchor']!, { lane: i, ...across(r), y: Math.min(r.top + r.height / 2, r.top + 21) - origin.top });
      }
      return {
        ...across(lane.getBoundingClientRect()), top: down(lane.querySelector('.lane__hint')!.getBoundingClientRect()).bottom,
        cards: [...lane.querySelectorAll('.label, .lane__none')].map((c) => down(c.getBoundingClientRect())),
      };
    });
    const endOf = (id: string) => ends.get(id) ?? ends.get(`more:${cardOf.get(id) ?? ''}`) ?? ends.get(cardOf.get(id) ?? '');
    const lines = shownWires.flatMap((w): Line[] => {
      const from = endOf(w.from);
      const to = endOf(w.to);
      return from && to ? [{ id: w.id, from, to }] : [];
    });
    // Stacked lanes have no lines between them.
    const stacked = boxes.length > 1 && boxes[1]!.left < boxes[0]!.right;
    const routes = stacked ? new Map<string, Drawn>() : route(lines, boxes);
    setDrawn(shownWires.flatMap((wire) => { const at = routes.get(wire.id); return at ? [{ wire, at }] : []; }));
    setTops(new Map([...ends].map(([id, e]) => [id, { x: e.left, y: e.y }])));
  }, [shownWires, cardOf]);

  useIsomorphicLayoutEffect(() => measure(), [measure, visibleRows]);
  useEffect(() => {
    const root = box.current;
    if (!root) return;
    const watch = new ResizeObserver(() => measure());
    watch.observe(root);
    void document.fonts?.ready.then(measure);
    return () => watch.disconnect();
  }, [measure]);

  const leads = useMemo(() => leadsOf(lanes, wires), [lanes, wires]);
  const showMore = (card: Card, shown: number) => setOpen((now) => {
    const next = new Map(now);
    if (shown >= card.rows.length) next.delete(card.id);
    else next.set(card.id, Math.max(now.get(card.id) ?? 0, SHOWN) + MORE);
    return next;
  });

  const isLit = (id: string) => lit?.anchors.has(id) ?? false;
  const cardLit = (card: Card) => isLit(card.id) || card.rows.some((r) => isLit(r.id));
  const isPicked = (id: string) => id === picked && !following && !cited?.length;
  const state = (id: string) => `${isLit(id) ? ' is-lit' : ''}${isPicked(id) ? ' is-picked' : ''}`;
  const point = (id: string) => ({
    onPointerEnter: (e: PointerEvent) => { if (e.pointerType === 'mouse') setHover(id); }, onPointerLeave: () => setHover(null),
    // A keyboard gets the same hint.
    onFocus: (e: FocusEvent) => { if (e.currentTarget.matches(':focus-visible')) setHover(id); }, onBlur: () => setHover(null),
  });
  const stepsAt = new Map<string, number[]>();
  for (const h of hops) if (h.at) stepsAt.set(h.at, [...(stepsAt.get(h.at) ?? []), h.n]);

  // Each step's number sits on the wire it runs along, or beside the place it arrives at when nothing is drawn.
  const byWire = new Map(drawn.map((w) => [w.wire.id, w.at]));
  const numbers = useMemo(() => {
    const taken: { x: number; y: number }[] = [];
    return hops.map((h) => {
      const line = h.wire ? byWire.get(h.wire) : undefined;
      const beside = h.at ? tops.get(h.at) : undefined;
      // Beside a row they stand left of its card, in the order they're read.
      const sharing = hops.filter((o) => o.at === h.at && !(o.wire && byWire.has(o.wire)));
      const place = line ? freeSpot(line.d, h.forward, taken, { x: line.mx, y: line.my }) : beside ? { x: beside.x - 13 - (sharing.length - 1 - sharing.indexOf(h)) * APART, y: beside.y } : null;
      if (place) taken.push(place);
      return { ...h, line, x: place?.x ?? null, y: place?.y ?? 0 };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hops, drawn, tops]);

  // Lanes with nothing in them give their room to the others.
  const columns = lanes.map((l) => (l.cards.length ? 'minmax(0, 1fr)' : 'minmax(118px, 0.62fr)')).join(' ');
  return (
    <section className={`mat${chosen ? ' is-tracing' : lit ? ' is-hinting' : ''}${hops.length ? ' is-following' : ''}${cited?.length ? ' is-citing' : ''}${shownWires.length > MANY_WIRES ? ' mat--busy' : ''}`} aria-label={name} style={{ '--lanes': lanes.length } as CSSProperties}>
      <div className="mat__scroll">
        {onPick && <div className={`mat__heads${isDeep ? ' is-on' : ''}`} aria-hidden="true"><div style={{ gridTemplateColumns: columns }}>{lanes.map((l) => <span key={l.id}>{l.title}</span>)}</div></div>}
        <div className="mat__lanes" ref={box} style={{ gridTemplateColumns: columns }}>
          <svg className="mat__wires" aria-hidden="true">
            {drawn.map(({ wire, at: { d, x1, y1, x2, y2, back, phase } }) => {
              const on = lit?.wires.has(wire.id) ? ' is-lit' : '';
              const arrow = (x: number, y: number, left: boolean) => <path className={`wire-end wire-end--${wire.kind}${on}`} d={`M${x} ${y}l${left ? 7 : -7} -3.8v7.6z`} />;
              return (
                <g key={wire.id}>
                  <path className={`wire wire--${wire.kind} wire--${wire.certainty}${on}`} d={d} strokeDashoffset={phase} />
                  {wire.both ? arrow(x1, y1, !back) : <circle className={`wire-end wire-end--${wire.kind}${on}`} cx={x1} cy={y1} r="2.8" />}
                  {arrow(x2, y2, back)}
                </g>
              );
            })}
          </svg>
          {lanes.map((lane, i) => (
            <div className="lane" key={lane.id}>
              <h2 className="lane__title" id={`${uid}-${i}`}>{lane.title}</h2>
              <p className="lane__hint">{lane.hint}</p>
              {lane.cards.length === 0 ? <div className="lane__cards">{lane.empty && <p className="lane__none">{lane.empty}</p>}</div> : (
                <ul className="lane__cards" aria-labelledby={`${uid}-${i}`}>
                  {lane.cards.map((card, n) => {
                    const rows = visibleRows(card);
                    const cut = 'more' in card ? card.more : 0;
                    const hidden = card.rows.length - rows.length + cut;
                    const title = `${uid}-${i}-${n}`;
                    const said = leads.get(card.id);
                    const head = (
                      <>
                        <span className="label__title">
                          {stepsAt.get(card.id)?.map((s) => <span key={s} className="pin__step" aria-hidden="true">{s}</span>)}
                          <Shape family={card.family} />
                          <span id={title} className={card.code ? 'code' : undefined}>{card.code ? <Name>{card.title}</Name> : card.title}</span>
                        </span>
                        {card.note && <span className="label__note">{/\w\.\w/u.test(card.note) ? <Name>{card.note}</Name> : card.note}</span>}
                        {card.gap && <span className="label__gap">{card.gap}</span>}
                        {said && <span className="leads"> {said}</span>}
                      </>
                    );
                    const more = hidden === 0 ? 'Show fewer' : hidden > MORE ? `Show ${MORE} more of ${hidden.toLocaleString('en-US')}` : rows.length ? `${hidden.toLocaleString('en-US')} more` : `Show ${hidden.toLocaleString('en-US')}`;
                    return (
                      <li key={card.id} className={`label${card.family === 'gap' ? ' label--gap' : ''}${cardLit(card) ? ' is-lit' : ''}`}>
                        {onPick && card.ids.length > 0 ? (
                          <button type="button" className={`label__head${state(card.id)}`} data-anchor={card.id} aria-pressed={isPicked(card.id)} onClick={(e) => onPick(card.ids, card.id, e.detail === 0)} {...point(card.id)}>
                            {head}
                          </button>
                        ) : (
                          <div className={`label__head${state(card.id)}`} data-anchor={card.id}>{head}</div>
                        )}
                        {(rows.length > 0 || hidden > 0) && (
                          <ul className="label__rows" aria-labelledby={title}>
                            {rows.map((row) => (
                              <li key={row.id}>
                                <Pin row={row} className={state(row.id)} leads={leads.get(row.id)} steps={stepsAt.get(row.id)} picked={isPicked(row.id)} onPick={onPick && row.ids.length ? (e) => onPick(row.ids, row.id, e.detail === 0) : undefined} hover={point(row.id)} />
                              </li>
                            ))}
                            {(hidden > 0 || open.has(card.id)) && (
                              <li>
                                {cut > 0 || !onPick ? <div className="pin pin--more" data-anchor={`more:${card.id}`}>{more}</div>
                                  : <button type="button" className="pin pin--more" data-anchor={`more:${card.id}`} onClick={(e) => {
                                    const [before, came] = [new Set(rows.map((r) => r.id)), Math.min(MORE, hidden)];
                                    const first = card.rows.find((r) => !before.has(r.id))?.id;
                                    if (first) cameMore(e, `${came.toLocaleString('en-US')} more shown in ${card.title}`, () => box.current?.querySelector(anchorSelector(first)));
                                    showMore(card, rows.length);
                                  }}><span>{more}<span className="sr-only"> in {card.title}</span></span></button>}
                              </li>
                            )}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ))}
          {following && numbers.map((s) => (s.x === null ? null : (
            <span key={`${following.id}:${s.n}`} className={`hop${s.line ? '' : ' hop--beside'}`} aria-hidden="true" style={{ left: s.x, top: s.y, animationDelay: `${(s.n - 1) * 0.55}s` }}>{s.n}</span>
          )))}
          {following && numbers.map((s) => (s.line && (
            <span key={`${following.id}:m${s.n}`} className="mover" aria-hidden="true" style={{ offsetPath: `path("${s.line.d}")`, animationDelay: `${(s.n - 1) * 0.55}s`, animationDirection: s.forward ? 'normal' : 'reverse' }} />
          )))}
        </div>
      </div>
    </section>
  );
}

const WAYS: Record<string, string> = { 'to app': 'M1 4.5h14M11.5 1 15 4.5 11.5 8', 'to page': 'M17 4.5H3M6.5 1 3 4.5 6.5 8', 'both ways': 'M3 4.5h12M6 1 2.5 4.5 6 8M12 1l3.5 3.5L12 8' };
/** A label this long may be cut off, so a mouse can bring up all of it. */
const LONG = 40;

interface PinProps { row: Row; className: string; leads: string | undefined; steps: number[] | undefined; picked: boolean; onPick: ((e: MouseEvent) => void) | undefined; hover: object }

function Pin({ row, className, leads, steps, picked, onPick, hover }: PinProps) {
  const way = row.detail ? WAYS[row.detail] : undefined;
  const body = (
    <>
      {steps?.map((n) => <span key={n} className="pin__step" aria-hidden="true">{n}</span>)}
      <span className={`pin__name${row.code ? ' code' : ''}`}>{row.code ? <Name>{row.label}</Name> : row.label}</span>
      {way ? (
        <svg className="pin__way" viewBox="0 0 18 9" fill="none" stroke="currentColor" strokeWidth="1.5" role="img" aria-label={row.detail!}><path d={way} /></svg>
      ) : row.detail && <span className={`pin__detail${row.code && !row.detail.includes('“') && /[./:\\]/u.test(row.detail) ? ' code' : ''}`}>{row.detail}</span>}
      {leads && <span className="leads"> {leads}</span>}
    </>
  );
  const shared = { className: `pin${way ? ' pin--way' : ''}${row.unresolved ? ' pin--unread' : ''}${className}`, 'data-anchor': row.id, title: row.label.length > LONG ? row.label : undefined };
  return onPick ? <button type="button" {...shared} aria-pressed={picked} onClick={onPick} {...hover}>{body}</button> : <div {...shared}>{body}</div>;
}
