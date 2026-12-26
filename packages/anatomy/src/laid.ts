// What changed in a packed script: both builds laid out, and held against each other by everything but the names that the
// packer made up. By itself in a file, because only a thread that reads whole apps needs it.
import { editsIn, type Edited } from './lines.js';
import { unfoldAll } from './unfold.js';

/** Laying out a million characters takes about half a second. */
const MOST = 6_000_000;

/** Null for a file that's too big to be laid out. */
export function editsInPacked(before: string, after: string): Edited | null {
  if (before.length + after.length > 2 * MOST) return null;
  const [old, now] = [unfoldAll(before), unfoldAll(after)];
  return { ...editsIn(old.map((l) => l.text), now.map((l) => l.text), [old.map((l) => l.key), now.map((l) => l.key)], true), laid: true };
}
