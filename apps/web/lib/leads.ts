// The map's lines in words: "leads to notes:save". They stand in for the lines where none are drawn, on phones, and
// for people who can't see them.
import { list, plainText } from '@rea-studio/anatomy';
import type { Card, Lane, Wire } from '@rea-studio/anatomy';
import type { PreviewCard } from './preview';

type Lanes = readonly (Omit<Lane, 'cards'> & { cards: (Card | PreviewCard)[] })[];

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
  const some = (n: Set<string>) => plainText(list([...n], 3));
  return new Map([...out].map(([id, { sure, guess }]) => [id, [sure.size ? `leads to ${some(sure)}` : '', guess.size ? `${sure.size ? 'and probably' : 'probably leads'} to ${some(guess)}, by this site’s guess` : ''].filter(Boolean).join(', ')]));
}
