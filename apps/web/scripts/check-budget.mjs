// After `next build`: does any page load much more JavaScript than it should?
// usage: node apps/web/scripts/check-budget.mjs
import { existsSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

// KB of gzipped JavaScript a page loads before anyone touches it. React and Next alone are 134.
// Each limit is about 20 above what the page should need, estimated on 2026-12-25 while the pages were being rebuilt.
// That leaves room to grow, but not for the big things that should only load when they're used: Claude's client (50)
// and the names of Windows functions (26).
const LIMITS = { '/': 155, '/upload': 175, '/open': 245, '/explore/[slug]': 240, '/jobs/[id]': 245 };

const web = new URL('../', import.meta.url);
const stats = new URL('.next/diagnostics/route-bundle-stats.json', web);
if (!existsSync(stats)) {
  console.error('No build to check. Run npm run build -w @rea-studio/web first.');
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
