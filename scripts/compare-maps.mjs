// Holds two finished maps of one app against each other, for an example on the site.
//
//   node scripts/compare-maps.mjs <older.studio.json> <newer.studio.json> <out.json> [--shown <map.studio.json>] [--lines <older app> <newer app> <lines.json>] [--note <text>]
//
// Both maps have to come from the same reader, or the differences are the readers'. `--shown` is the map that the
// example's page draws, when that's another one of the newer version: what changed then leads to its parts. `--lines` also
// writes the changed lines of the app's original files, so only for apps whose license allows it. `--note` is said on the
// page above everything else.
import { readFileSync, writeFileSync } from 'node:fs';
import { prepareFor } from '@rea-studio/anatomy';
import { changesText, compareMaps } from '@rea-studio/anatomy/compare';
import { changesIn } from '@rea-studio/anatomy/laid';
import { openApp } from '@rea-studio/rea-adapter/app-files';
import { sourcesIn } from '@rea-studio/rea-adapter/code';

const args = process.argv.slice(2);
const option = (name, n) => { const i = args.indexOf(name); return i === -1 ? null : args.splice(i, n + 1).slice(1); };
const [shown, lines, note] = [option('--shown', 1), option('--lines', 3), option('--note', 1)];
const [older, newer, out] = args;
if (!out) throw new Error('Usage: node scripts/compare-maps.mjs <older.studio.json> <newer.studio.json> <out.json> [--shown <map>] [--lines <older app> <newer app> <out>]');
const load = (file) => JSON.parse(readFileSync(file, 'utf8'));
const [before, after] = [load(older), load(newer)];
await Promise.all([prepareFor(before), prepareFor(after)]);
const comparison = { ...compareMaps(before, after, shown ? load(shown[0]) : undefined), ...(note ? { note: note[0] } : {}) };

if (lines) {
  /** The texts of one version, by file, with those in its source maps. */
  const textsOf = async (path) => {
    const files = await openApp(path);
    const maps = new Map();
    return async (at) => {
      if (!at) return '';
      if (at.map === undefined) return files.read(at.file);
      if (!maps.has(at.map)) maps.set(at.map, new Map((await sourcesIn(at.map, files)).map(({ file, text }) => [file, text])));
      return maps.get(at.map).get(at.file) ?? null;
    };
  };
  const [old, now] = [await textsOf(lines[0]), await textsOf(lines[1])];
  const edits = {};
  for (const { added, gone, changed } of comparison.sections) {
    for (const [from, to] of [...added.map((x) => [null, x.text]), ...gone.map((x) => [x.text, null]), ...changed.map((x) => [x.wasText, x.text])]) {
      // What was shipped as it is may be somebody else's.
      if (from === undefined || to === undefined || (to ?? from).map === undefined) continue;
      const [a, b] = [await old(from), await now(to)];
      const edited = a !== null && b !== null && changesIn((to ?? from).file, a, b);
      if (edited) edits[(to ?? from).file] = edited;
    }
  }
  // A button for lines that weren't kept would lead nowhere.
  for (const { added, gone, changed } of comparison.sections) for (const x of [...added, ...gone, ...changed]) if (x.text && !edits[x.text.file]) { delete x.text; delete x.wasText; }
  writeFileSync(lines[2], `${JSON.stringify(edits)}\n`);
}
// The older map isn't on the page, so nothing can lead to its parts.
for (const { gone, changed } of comparison.sections) { for (const x of gone) x.ids = []; for (const x of changed) x.was = []; }
writeFileSync(out, `${JSON.stringify(comparison)}\n`);
console.log(changesText(comparison));
