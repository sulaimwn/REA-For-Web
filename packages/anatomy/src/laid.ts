// What changed in a packed script: both builds laid out, and held against each other by everything but the names that the
// packer made up. By itself in a file, because only a thread that reads whole apps needs it.
import { editsBetween, editsIn, isPacked, type Edited, type How } from './lines.js';
import { unfoldAll } from './unfold.js';

/** Laying out a million characters takes about half a second. */
const MOST = 6_000_000;

/** What changed in a file, however it's written. Null for one that's packed and can't be laid out: it's too big, or no script. */
export function changesIn(file: string, before: string, after: string, how: Pick<How, 'wide'> = {}): Edited | null {
  if (!isPacked(before) && !isPacked(after)) return editsBetween(before, after, how);
  return /\.[cm]?[jt]sx?$/iu.test(file) ? editsInPacked(before, after, how) : null;
}

/** Null for a file that's too big to be laid out. */
export function editsInPacked(before: string, after: string, how: Pick<How, 'wide'> = {}): Edited | null {
  if (before.length + after.length > 2 * MOST) return null;
  const [old, now] = [unfoldAll(before), unfoldAll(after)];
  return { ...editsIn(old.map((l) => l.text), now.map((l) => l.text), { ...how, keys: [old.map((l) => l.key), now.map((l) => l.key)], moved: true }), laid: true };
}
