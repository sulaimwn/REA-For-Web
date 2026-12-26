// After `next build`: does any page load much more JavaScript than it should?
// usage: node apps/web/scripts/check-budget.mjs
import { existsSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

// KB of gzipped JavaScript a page loads before anyone touches it. React and Next alone are 134.
// Each limit is about 13 above what a build measured on 2026-12-26 (148, 156, 202, 195 and 201). That leaves room to
// grow, but not for the big things that should only load when they're used: Claude's client (48), the names of Windows
// functions (26) and the drawing of each kind of app (up to 17). Keep the room under that, or one gets in unnoticed.
const LIMITS = { '/': 161, '/upload': 169, '/open': 215, '/explore/[slug]': 208, '/jobs/[id]': 214 };

const web = new URL('../', import.meta.url);
const stats = new URL('.next/diagnostics/route-bundle-stats.json', web);
if (!existsSync(stats)) {
  console.error('No .next/diagnostics/route-bundle-stats.json to check. Run npm run build -w @rea-studio/web first. If you did, this version of Next no longer writes that file.');
  process.exit(1);
}
/** Page to the script files it starts with, as `next build` saw it. */
const pages = new Map(JSON.parse(readFileSync(stats, 'utf8')).map((p) => [p.route, p.firstLoadChunkPaths]));
let bad = 0;
for (const [page, limit] of Object.entries(LIMITS)) {
  const files = pages.get(page);
  const kb = files?.reduce((sum, file) => sum + gzipSync(readFileSync(new URL(file.replaceAll('\\', '/'), web))).length / 1024, 0);
  // A page that was renamed or removed would otherwise go unchecked without anyone noticing.
  const problem = kb === undefined ? 'not in this build' : kb > limit ? `${(kb - limit).toFixed(1)} KB too much` : null;
  if (problem) bad++;
  console.log(`${problem ? 'FAIL' : ' ok '} ${page.padEnd(16)} ${kb === undefined ? '' : `${kb.toFixed(1)} of ${limit} KB`}${problem ? `: ${problem}` : ''}`);
}
process.exitCode = bad ? 1 : 0;
