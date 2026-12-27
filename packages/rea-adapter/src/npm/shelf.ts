// Which file of a package Node.js takes when it's asked for one. That's worth getting right to the letter: with a harmless
// `setup.js` next to a file that's only called `setup`, `node setup` runs the other one.
import { pathIn } from '../js/app.js';

export class Shelf {
  /** `mains`: what the package.json in a folder says that the folder is. The package's own is under an empty name. `scripts`: files that are read as JavaScript. More can come later. */
  constructor(private readonly paths: ReadonlySet<string>, readonly scripts: Set<string>, private readonly mains: ReadonlyMap<string, string>) {}

  /** `from`: the file that asks. */
  find(from: string, written: string): { path: string; isScript: boolean } | null {
    const base = pathIn(from, written);
    const path = base === null ? null : this.at(base) ?? this.in(base);
    return path === null ? null : { path, isScript: this.scripts.has(path) };
  }
  /** A script, or nothing. */
  script(from: string, written: string): string | null { const it = this.find(from, written); return it?.isScript ? it.path : null; }

  /** The file of exactly this name comes first, whatever it ends in. The last two aren't Node.js's, but bundlers look for them. */
  private at(base: string): string | null { return base === '' ? null : [base, ...['.js', '.json', '.node', '.cjs', '.mjs'].map((end) => base + end)].find((p) => this.paths.has(p)) ?? null; }
  private in(base: string): string | null {
    const inside = base === '' ? '' : `${base}/`;
    const main = this.mains.get(base);
    const named = main === undefined ? null : pathIn(`${inside}x`, main);
    return (named === null || named === base ? null : this.at(named) ?? this.at(`${named}/index`)) ?? this.at(`${inside}index`);
  }
}
