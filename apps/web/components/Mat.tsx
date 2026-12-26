'use client';

// The map: an app's parts set out in lanes on a cutting mat, joined by wires.
//
// It's ordinary HTML at its natural size, so the text is always readable, the page scrolls as usual, find
// works, and a screen reader gets lists in reading order. Only the wires are drawn, in an SVG behind the
// labels, measured from where the labels really are.
import type { Card, Lane, Path, Row, Wire } from '@rea-studio/anatomy';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { PreviewCard } from '../lib/preview';
import { cardsOf, hopsOf, light, lightFrom, lightPath, type Light } from '../lib/trace';
import { Name } from './Name';
import { Shape } from './Shape';

/** Rows shown before "N more". One over is shown rather than hidden behind a button. */
const SHOWN = 7;
/** Past this many, wires are drawn finer so they don't fuse into a block. */
const MANY_WIRES = 24;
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
  /** Cards and rows an answer cites; wins over both. */
  cited?: string[] | null;
  /** Leave out for a map that's only for looking at. */
  onPick?: (ids: string[], anchor: string) => void;
}

/** Cards from packages and the like start folded, unless there's next to nothing in them. */
export const isFolded = (card: Card | PreviewCard) => card.quiet && card.rows.length + ('more' in card ? card.more : 0) > 2;

interface Drawn { wire: Wire; d: string; x1: number; y1: number; x2: number; y2: number; mx: number; my: number; back: boolean }
const n1 = (n: number) => n.toFixed(1);

export function Mat({ name, lanes, wires, paths = [], picked = null, following = null, cited = null, onPick }: MatProps) {
  const [hover, setHover] = useState<string | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [drawn, setDrawn] = useState<Drawn[]>([]);
  const [tops, setTops] = useState<ReadonlyMap<string, { x: number; y: number }>>(new Map());
  const box = useRef<HTMLDivElement>(null);

  // What's lit because the reader chose it. Hovering only hints: it never fades or moves anything.
  const chosen = useMemo<Light | null>(() => (cited?.length ? light(cited, lanes, wires)
    : following ? lightPath(following, lanes, wires)
      : picked ? lightFrom(picked, lanes, wires, paths) : null), [cited, following, picked, lanes, wires, paths]);
  const lit = useMemo(() => chosen ?? (hover ? lightFrom(hover, lanes, wires, paths) : null), [chosen, hover, lanes, wires, paths]);
  const hops = useMemo(() => (following && !cited?.length ? hopsOf(following, lanes, wires) : []), [following, cited, lanes, wires]);
  const { cardOf } = useMemo(() => cardsOf(lanes), [lanes]);
  const keep = chosen?.anchors;
  const visibleRows = useCallback((card: Card): Row[] => {
    if (open.has(card.id)) return card.rows;
    // Whatever is lit has to be on screen, however far down its card it is.
    const wanted = (r: Row) => r.id === picked || (keep?.has(r.id) ?? false);
    if (isFolded(card)) return card.rows.filter(wanted).slice(0, SHOWN);
    if (card.rows.length <= SHOWN + 1) return card.rows;
    const first = card.rows.slice(0, SHOWN);
    return [...first, ...card.rows.slice(SHOWN).filter(wanted).slice(0, 5)];
  }, [open, keep, picked]);

  const measure = useCallback(() => {
    const root = box.current;
    if (!root) return;
    const origin = root.getBoundingClientRect();
    if (origin.width === 0) return;
    const rects = new Map<string, DOMRect>();
    for (const el of root.querySelectorAll<HTMLElement>('[data-anchor]')) rects.set(el.dataset['anchor']!, el.getBoundingClientRect());
    const rectOf = (id: string) => rects.get(id) ?? rects.get(`more:${cardOf.get(id) ?? ''}`) ?? rects.get(cardOf.get(id) ?? '');
    const mid = (r: DOMRect) => Math.min(r.top + r.height / 2, r.top + 21) - origin.top;
    const next: Drawn[] = [];
    for (const wire of wires) {
      const a = rectOf(wire.from);
      const b = rectOf(wire.to);
      if (!a || !b) continue;
      const forward = b.left >= a.right - 1;
      const back = b.right <= a.left + 1;
      const x1 = (back ? a.left : a.right) - origin.left;
      const x2 = (forward ? b.left : b.right) - origin.left;
      const y1 = mid(a);
      const y2 = mid(b);
      const reach = forward || back ? Math.max(20, Math.abs(x2 - x1) * 0.48) : 26 + Math.min(22, Math.abs(y2 - y1) / 9);
      const c1 = back ? x1 - reach : x1 + reach;
      const c2 = forward ? x2 - reach : x2 + reach;
      next.push({ wire, d: `M${n1(x1)} ${n1(y1)}C${n1(c1)} ${n1(y1)} ${n1(c2)} ${n1(y2)} ${n1(x2)} ${n1(y2)}`, x1, y1, x2, y2, mx: (x1 + 3 * c1 + 3 * c2 + x2) / 8, my: (y1 + y2) / 2, back: !forward });
    }
    setDrawn(next);
    setTops(new Map([...rects].map(([id, r]) => [id, { x: r.left - origin.left, y: mid(r) }])));
  }, [wires, cardOf]);

  useIsomorphicLayoutEffect(() => measure(), [measure, visibleRows]);
  useEffect(() => {
    const root = box.current;
    if (!root) return;
    const watch = new ResizeObserver(() => measure());
    watch.observe(root);
    void document.fonts?.ready.then(measure);
    return () => watch.disconnect();
  }, [measure]);

  const names = useMemo(() => new Map(lanes.flatMap((l) => l.cards.flatMap((c) => [[c.id, c.title] as const, ...c.rows.map((r) => [r.id, r.alone ?? r.label] as const)]))), [lanes]);
  const leads = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const w of wires) {
      const to = names.get(w.to);
      if (to) out.set(w.from, [...new Set([...(out.get(w.from) ?? []), to])]);
    }
    return out;
  }, [wires, names]);
  const toggle = (id: string) => setOpen((now) => {
    const next = new Set(now);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const isLit = (id: string) => lit?.anchors.has(id) ?? false;
  const cardLit = (card: Card) => isLit(card.id) || card.rows.some((r) => isLit(r.id));
  const state = (id: string) => `${isLit(id) ? ' is-lit' : ''}${id === picked && !following && !cited?.length ? ' is-picked' : ''}`;
  const point = (id: string) => ({ onPointerEnter: (e: PointerEvent) => { if (e.pointerType === 'mouse') setHover(id); }, onPointerLeave: () => setHover(null) });
  const stepAt = new Map(hops.flatMap((h) => (h.at ? [[h.at, h.n] as const] : [])));

  // Each step's number sits on the wire it runs along, or beside the place it arrives at when nothing is drawn.
  const byWire = new Map(drawn.map((w) => [w.wire.id, w]));
  const numbers = hops.map((h) => {
    const w = h.wire ? byWire.get(h.wire) : undefined;
    const beside = h.at ? tops.get(h.at) : undefined;
    const sharing = hops.filter((o) => o.wire !== null && o.wire === h.wire);
    return { ...h, drawn: w, x: w ? w.mx + (sharing.indexOf(h) - (sharing.length - 1) / 2) * 23 : beside ? beside.x : null, y: w ? w.my : beside?.y ?? 0 };
  });

  // Lanes with nothing in them give their room to the others.
  const columns = lanes.map((l) => (l.cards.length ? 'minmax(0, 1fr)' : 'minmax(118px, 0.62fr)')).join(' ');
  return (
    <section className={`mat${chosen ? ' is-tracing' : lit ? ' is-hinting' : ''}${hops.length ? ' is-following' : ''}${cited?.length ? ' is-citing' : ''}${wires.length > MANY_WIRES ? ' mat--busy' : ''}`} aria-label={name} style={{ '--lanes': lanes.length } as CSSProperties}>
      <div className="mat__scroll">
        <div className="mat__lanes" ref={box} style={{ gridTemplateColumns: columns }}>
          <svg className="mat__wires" aria-hidden="true">
            {drawn.map(({ wire, d, x1, y1, x2, y2, back }) => {
              const on = lit?.wires.has(wire.id) ? ' is-lit' : '';
              return (
                <g key={wire.id}>
                  <path className={`wire wire--${wire.kind} wire--${wire.certainty}${on}`} d={d} />
                  <circle className={`wire-end wire-end--${wire.kind}${on}`} cx={x1} cy={y1} r="2.8" />
                  <path className={`wire-end wire-end--${wire.kind}${on}`} d={`M${x2} ${y2}l${back ? 7 : -7} -3.8v7.6z`} />
                </g>
              );
            })}
          </svg>
          {lanes.map((lane) => (
            <div className="lane" key={lane.id}>
              <h3 className="lane__title">{lane.title}</h3>
              <p className="lane__hint">{lane.hint}</p>
              <div className="lane__cards">
                {lane.cards.length === 0 && lane.empty && <p className="lane__none">{lane.empty}</p>}
                {lane.cards.map((card) => {
                  const rows = visibleRows(card);
                  const cut = 'more' in card ? card.more : 0;
                  const hidden = card.rows.length - rows.length + cut;
                  const head = (
                    <>
                      <span className="label__title">
                        <Shape family={card.family} />
                        <span className={card.code ? 'code' : undefined}>{card.code ? <Name>{card.title}</Name> : card.title}</span>
                      </span>
                      {card.note && <span className="label__note">{card.note}</span>}
                      {card.gap && <span className="label__gap">{card.gap}</span>}
                    </>
                  );
                  const more = hidden > 0 ? (rows.length ? `${hidden.toLocaleString('en-US')} more` : `Show ${hidden.toLocaleString('en-US')}`) : 'Show fewer';
                  return (
                    <div key={card.id} className={`label${card.family === 'gap' ? ' label--gap' : ''}${cardLit(card) ? ' is-lit' : ''}`}>
                      {onPick && card.ids.length > 0 ? (
                        <button type="button" className={`label__head${state(card.id)}`} data-anchor={card.id} aria-pressed={card.id === picked} onClick={() => onPick(card.ids, card.id)} {...point(card.id)}>
                          {head}
                        </button>
                      ) : (
                        <div className={`label__head${state(card.id)}`} data-anchor={card.id}>{head}</div>
                      )}
                      {rows.map((row) => <Pin key={row.id} row={row} className={state(row.id)} leads={leads.get(row.id)} step={stepAt.get(row.id)} picked={row.id === picked} onPick={onPick && row.ids.length ? () => onPick(row.ids, row.id) : undefined} hover={point(row.id)} />)}
                      {(hidden > 0 || open.has(card.id)) && (cut > 0 || !onPick
                        ? <div className="pin pin--more" data-anchor={`more:${card.id}`}>{more}</div>
                        : <button type="button" className="pin pin--more" data-anchor={`more:${card.id}`} aria-expanded={open.has(card.id)} onClick={() => toggle(card.id)}>{more}</button>)}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          {following && numbers.map((s) => (s.x === null ? null : (
            <span key={`${following.id}:${s.n}`} className={`hop${s.drawn ? '' : ' hop--beside'}`} aria-hidden="true" style={{ left: s.x, top: s.y, animationDelay: `${(s.n - 1) * 0.55}s` }}>{s.n}</span>
          )))}
          {following && numbers.map((s) => (s.drawn && (
            <span key={`${following.id}:m${s.n}`} className="mover" aria-hidden="true" style={{ offsetPath: `path("${s.drawn.d}")`, animationDelay: `${(s.n - 1) * 0.55}s`, animationDirection: s.forward ? 'normal' : 'reverse' }} />
          )))}
        </div>
      </div>
    </section>
  );
}

const WAYS: Record<string, string> = { 'to app': 'M1 4.5h14M11.5 1 15 4.5 11.5 8', 'to page': 'M17 4.5H3M6.5 1 3 4.5 6.5 8', 'both ways': 'M3 4.5h12M6 1 2.5 4.5 6 8M12 1l3.5 3.5L12 8' };

interface PinProps { row: Row; className: string; leads: string[] | undefined; step: number | undefined; picked: boolean; onPick: (() => void) | undefined; hover: object }

function Pin({ row, className, leads, step, picked, onPick, hover }: PinProps) {
  const way = row.detail ? WAYS[row.detail] : undefined;
  const body = (
    <>
      {step !== undefined && <span className="pin__step" aria-hidden="true">{step}</span>}
      <span className={`pin__name${row.code ? ' code' : ''}`}>{row.code ? <Name>{row.label}</Name> : row.label}</span>
      {way ? (
        <svg className="pin__way" viewBox="0 0 18 9" fill="none" stroke="currentColor" strokeWidth="1.5" role="img" aria-label={row.detail!}><path d={way} /></svg>
      ) : row.detail && <span className={`pin__detail${row.code && /[./:\\]/u.test(row.detail) ? ' code' : ''}`}>{row.detail}</span>}
      {leads && <span className="pin__leads">{` leads to ${leads.slice(0, 3).join(', ')}${leads.length > 3 ? ` and ${leads.length - 3} more` : ''}`}</span>}
    </>
  );
  const cls = `pin${way ? ' pin--way' : ''}${row.unresolved ? ' pin--unread' : ''}${className}`;
  return onPick
    ? <button type="button" className={cls} data-anchor={row.id} title={row.label} aria-pressed={picked} onClick={onPick} {...hover}>{body}</button>
    : <div className={cls} data-anchor={row.id} title={row.label}>{body}</div>;
}
