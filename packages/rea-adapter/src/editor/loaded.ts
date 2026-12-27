// Which of an extension's scripts run at all. What was left in it, such as the script that packed it or its tests, says
// nothing about what it does: the editor starts one file, and everything else has to be loaded by that.
import { resolveIn } from '../js/app.js';
import type { Finder, Range } from '../js/finder.js';

/** A script's name in the code: `'./server.js'`, `'out/server'`, or one that's put together or started right there: `join(__dirname, 'server')`. Any other word may only happen to be the same: `'test'`. */
const NAMED = /["'`](?:[^"'`\n]{0,200}[\\/])?([\w@.-]+?)\.[cm]?js["'`]|["'`][^"'`\n\s]{0,200}[\\/]([\w@.-]+?)["'`]|\b(?:join|resolve|fork|Worker|asAbsolutePath)\([^()\n]{0,200}["'`]([\w@.-]+)["'`]\s*[),]/gu;
/** It's in a comment, as far as its line tells. */
const isSaid = (code: string, at: number): boolean => /^\s*(?:\/\/|\*|\/\*)|\s\/\/\s/u.test(code.slice(code.lastIndexOf('\n', at - 1) + 1, at).slice(-400));

export interface Loaded {
  files: ReadonlySet<string>;
  /** Scripts that are named and not imported: a server that's started, or what runs in a page of the extension's. */
  named: { from: string; to: string; at: Range }[];
}
/** `entries`: what's started from outside. Null when none of those could be read, and then nothing can be told. */
export function loadedFrom(entries: readonly string[], scripts: ReadonlySet<string>, finder: Finder, find = (from: string, written: string) => resolveIn(scripts, from, written)): Loaded | null {
  const read = new Map(finder.files.map((f) => [f.path, f]));
  if (!entries.some((e) => read.has(e))) return null;
  const imports = new Map<string, string[]>();
  for (const f of finder.files) imports.set(f.path, f.loads.flatMap(({ specifier }) => { const to = /^\.{0,2}\//u.test(specifier) ? find(f.path, specifier) : null; return to ? [to] : []; }));
  const byName = new Map<string, string[]>();
  for (const path of scripts) { const name = path.split('/').at(-1)!.replace(/\.[cm]?js$/iu, ''); const known = byName.get(name); if (known) known.push(path); else byName.set(name, [path]); }
  const files = new Set(entries);
  const named: Loaded['named'] = [];
  for (const path of files) {
    for (const to of imports.get(path) ?? []) files.add(to);
    const f = read.get(path);
    if (f) for (const m of f.code.matchAll(NAMED)) {
      const name = (m[1] ?? m[2] ?? m[3])!.replace(/\.[cm]?js$/u, '');
      const same = byName.get(name);
      if (!same || isSaid(f.code, m.index)) continue;
      byName.delete(name);
      for (const to of same) if (!files.has(to)) { files.add(to); named.push({ from: path, to, at: { file: path, start: f.place(m.index), end: f.place(m.index + m[0].length) } }); }
    }
  }
  return { files, named };
}
