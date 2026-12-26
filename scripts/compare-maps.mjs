// Holds two finished maps of one app against each other, for an example on the site.
//
//   node scripts/compare-maps.mjs <older.studio.json> <newer.studio.json> <out.json> [shown.studio.json]
//
// Both have to come from the same reader, or the differences are the readers'. `shown` is the map that the example's
// page draws, when that's another one of the newer version: what changed then leads to its parts.
import { readFileSync, writeFileSync } from 'node:fs';
import { prepareAnatomy } from '@rea-studio/anatomy';
import { changesText, compareMaps } from '@rea-studio/anatomy/compare';

const [older, newer, out, shown] = process.argv.slice(2);
if (!out) throw new Error('Usage: node scripts/compare-maps.mjs <older.studio.json> <newer.studio.json> <out.json> [shown.studio.json]');
const load = (file) => JSON.parse(readFileSync(file, 'utf8'));
const [before, after] = [load(older), load(newer)];
await Promise.all([prepareAnatomy(before.target.appKind), prepareAnatomy(after.target.appKind)]);
const comparison = compareMaps(before, after, shown && load(shown));
// The older map isn't on the page, so nothing can lead to its parts.
for (const { gone, changed } of comparison.sections) { for (const x of gone) x.ids = []; for (const x of changed) x.was = []; }
writeFileSync(out, `${JSON.stringify(comparison)}\n`);
console.log(changesText(comparison));
