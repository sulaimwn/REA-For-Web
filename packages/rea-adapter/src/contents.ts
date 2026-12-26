// Everything that was shipped, for the list of files. Most of it is no part of the map: pictures, fonts, other people's
// packages. Folders with very many such files are one entry that says how many.
import type { StudioProject } from '@rea-studio/schema';

type Shipped = NonNullable<StudioProject['contents']>[number];
const MOST = { listed: 4_000, together: 60, path: 300 };

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
const packageOf = (path: string) => /^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+\//u.exec(path)?.[0] ?? folderOf(path);
const topOf = (path: string) => path.slice(0, path.indexOf('/') + 1);

/** `isPart`: files that are on the map keep an entry of their own, wherever they are. */
export function contentsOf(files: Iterable<{ path: string; bytes: number }>, isPart: (path: string) => boolean = () => false): Shipped[] {
  const parts: Shipped[] = [];
  const others: Shipped[] = [];
  for (const { path, bytes } of files) (isPart(path) ? parts : others).push({ path: path.slice(0, MOST.path), bytes });
  const together = (by: (path: string) => string, most: number): Shipped[] => {
    const groups = new Map<string, Shipped[]>();
    for (const f of others) { const at = by(f.path); const known = groups.get(at); if (known) known.push(f); else groups.set(at, [f]); }
    return [...groups].flatMap(([path, all]) => (path && all.length > most ? [{ path, bytes: all.reduce((n, f) => n + f.bytes, 0), files: all.length }] : all));
  };
  // As few as possible share an entry, and more of them until the list is short enough.
  let out: Shipped[] = [];
  for (const [by, most] of [[folderOf, MOST.together], [folderOf, 1], [packageOf, 1], [topOf, 1]] as const) { out = together(by, most); if (out.length <= MOST.listed) break; }
  return [...parts, ...out.slice(0, MOST.listed)];
}
