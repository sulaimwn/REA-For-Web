// "What changed?", answered from the comparison that's open, without a model.
import { capital, count } from '@rea-studio/anatomy';
import { changeWords, doubtsAbout, tellChanges, type Comparison, type Item, type Release } from '@rea-studio/anatomy/compare';
import { all, code, link, words } from './markdown.js';

const MOST = { sections: 8, items: 5 };
const named = (r: Release, other: Release) => words(r.version && r.version !== other.version ? r.version : [r.name, r.version].filter(Boolean).join(' '));

/** `open`: which of the two the open map is of. `has`: whether it has this part, so that a name can lead to it. */
export function changesAnswer(c: Comparison, open: 'before' | 'after', has: (id: string) => boolean): string {
  const name = (x: Item, side: 'before' | 'after') => { const id = side === open ? x.ids.find(has) : undefined; return id ? link(x.label, id) : x.code ? code(x.label) : words(x.label); };
  const some = (items: readonly Item[], side: 'before' | 'after', say: (x: Item) => string = (x) => name(x, side)) => `${all(items.slice(0, MOST.items).map(say))}${items.length > MOST.items ? `, and ${count(items.length - MOST.items, 'more', 'more')}` : ''}`;
  const lines = c.sections.slice(0, MOST.sections).map((s) => {
    const parts = [
      s.added.length && `${s.added.length.toLocaleString('en-US')} new: ${some(s.added, 'after')}`,
      s.gone.length && `${s.gone.length.toLocaleString('en-US')} gone: ${some(s.gone, 'before')}`,
      s.changed.length && `${s.changed.length.toLocaleString('en-US')} changed: ${some(s.changed, 'after', (x) => `${name(x, 'after')} (${words(changeWords(x as (typeof s.changed)[number]))})`)}`,
    ].filter((x): x is string => typeof x === 'string');
    return `- **${words(s.title)}.** ${capital(parts.join('. '))}`;
  });
  const left = c.sections.length - lines.length;
  return [
    [`From ${named(c.before, c.after)} to ${named(c.after, c.before)}.`, ...tellChanges(c).map(words)].join(' '), lines.join('\n'),
    ...doubtsAbout(c).map(words), `This comes from holding the two versions side by side.${left > 0 ? ` ${capital(count(left, 'more kind'))} of difference ${left === 1 ? 'is' : 'are'} listed under What changed, with everything else.` : ' All of it is listed under What changed.'}`,
  ].filter(Boolean).join('\n\n');
}

/** Where there's nothing to hold it against. */
export const NOTHING_TO_COMPARE = 'That takes another version of the app, older or newer. Open **What changed** and pick one: you’ll see what one of them has and the other doesn’t. If you have no other version yet, save this map now and bring it back after the next update.';
