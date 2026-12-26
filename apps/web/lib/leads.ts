// The map's lines in words: "leads to notes:save". They stand in for the lines where none are drawn, on phones, and
// for people who can't see them.
import { list, plainText } from '@rea-studio/anatomy';
import type { Card, Lane, Wire } from '@rea-studio/anatomy';
import type { PreviewCard } from './preview';

type Lanes = readonly (Omit<Lane, 'cards'> & { cards: (Card | PreviewCard)[] })[];

/** `Two screens` says how many are on a card, and nothing about one of them. */
const COUNTED = /^(?:[\d,]+|One|Two|Three|Four|Five|Six|Seven|Eight|Nine) /u;
/** What a place is joined to on the map: for each lane, the rows and cards at the other end of its lines. */
export interface Joined { lane: string; places: { id: string; ids: string[]; label: string; code: boolean; /** The card it's on, for a row whose name says little by itself. */ on: string | null; certainty: Wire['certainty'] }[] }
export function joinedTo(anchor: string, lanes: Lanes, wires: readonly Wire[]): { to: Joined[]; from: Joined[] } {
  const cardOf = new Map<string, string>();
  for (const c of lanes.flatMap((l) => l.cards)) for (const r of c.rows) cardOf.set(r.id, c.id);
  const mine = new Set([anchor, ...[...cardOf].filter(([, card]) => card === anchor).map(([row]) => row)]);
  // Lines that stand for others say less than those do.
  const bundles = new Set(wires.flatMap((w) => (w.within ? [w.within] : [])));
  const out = { to: new Map<string, Wire['certainty']>(), from: new Map<string, Wire['certainty']>() };
  /** An end that's a card stands for some of its rows, and those are what's meant. */
  const ends = (w: Wire, end: string) => { const rows = w.through.filter((id) => cardOf.get(id) === end); return rows.length ? rows : [end]; };
  for (const w of wires) {
    if (bundles.has(w.id)) continue;
    const [from, to] = [ends(w, w.from), ends(w, w.to)];
    const add = (side: 'to' | 'from', ids: string[]) => { for (const id of ids) if (!mine.has(id) && out[side].get(id) !== 'observed') out[side].set(id, w.certainty); };
    const [starts, stops] = [from.some((id) => mine.has(id)) || mine.has(w.from), to.some((id) => mine.has(id)) || mine.has(w.to)];
    if (starts) add('to', to);
    if (stops) add(w.both ? 'to' : 'from', from);
    if (starts && w.both) add('from', to);
  }
  const told = (side: ReadonlyMap<string, Wire['certainty']>): Joined[] => lanes.flatMap((lane) => {
    const places = lane.cards.flatMap((c) => [
      ...(side.has(c.id) ? [{ id: c.id, ids: c.ids, label: c.title, code: c.code, on: null, certainty: side.get(c.id)! }] : []),
      ...c.rows.flatMap((r) => (side.has(r.id) ? [{ id: r.id, ids: r.ids, label: r.alone ?? r.label, code: r.code && !r.alone, on: COUNTED.test(c.title) ? null : c.title, certainty: side.get(r.id)! }] : [])),
    ]);
    return places.length ? [{ lane: lane.title, places }] : [];
  });
  return { to: told(out.to), from: told(out.from) };
}

/** Card or row id → what it leads to, for every place a line starts. */
export function leadsOf(lanes: Lanes, wires: readonly Wire[]): Map<string, string> {
  const cards = new Map<string, Card | PreviewCard>();
  const names = new Map<string, string>();
  const labels = new Map<string, string>();
  for (const c of lanes.flatMap((l) => l.cards)) {
    cards.set(c.id, c);
    names.set(c.id, c.title);
    for (const r of c.rows) { names.set(r.id, r.alone ?? r.label); labels.set(r.id, r.label); }
  }
  /** A line that ends at a card stands for some of its rows, and those say more than the card's title does. */
  const ending = (w: Wire, end: string) => {
    const rows = cards.get(end)?.rows.filter((r) => w.through.includes(r.id)) ?? [];
    return (rows.length ? rows.map((r) => r.id) : [end]).map((id) => names.get(id)).filter((n) => n !== undefined);
  };
  const out = new Map<string, { sure: Set<string>; guess: Set<string> }>();
  const add = (from: string, all: string[], guess: boolean) => {
    // Messages without a name go by the file they're in. That they lead back to it says nothing more.
    const to = all.filter((name) => name !== labels.get(from));
    if (!to.length) return;
    const known = out.get(from) ?? { sure: new Set(), guess: new Set() };
    for (const name of to) known[guess ? 'guess' : 'sure'].add(name);
    out.set(from, known);
  };
  for (const w of wires) {
    add(w.from, ending(w, w.to), w.certainty === 'heuristic');
    if (w.both) add(w.to, ending(w, w.from), w.certainty === 'heuristic');
  }
  // The camera, the microphone and where someone is come before anything else.
  const personal = new Set(lanes.flatMap((l) => l.cards).filter((c) => c.id === 'uses:personal').flatMap((c) => c.rows.map((r) => r.alone ?? r.label)));
  const some = (n: Set<string>) => plainText(list([...n].sort((a, b) => Number(personal.has(b)) - Number(personal.has(a))), 3));
  return new Map([...out].map(([id, { sure, guess }]) => [id, [sure.size ? `leads to ${some(sure)}` : '', guess.size ? `${sure.size ? 'and probably' : 'probably leads'} to ${some(guess)}, by this site’s guess` : ''].filter(Boolean).join(', ')]));
}
