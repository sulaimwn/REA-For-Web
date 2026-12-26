// Cuts a finished map down to what its page shows, for use as an example on the site.
//
//   node scripts/trim-map.mjs <app.studio.json> <out.json>
//
// Everything about the app's own code stays, word for word. What goes: the pieces inside bundles (the bundle itself
// stays), imports whose names couldn't be read, source files of packages, and links between any of those. Caveats that
// REA repeats on thousands of records are kept once per record kind.
import { readFileSync, writeFileSync } from 'node:fs';

const [from, to] = process.argv.slice(2);
if (!from || !to) throw new Error('Usage: node scripts/trim-map.mjs <app.studio.json> <out.json>');
const p = JSON.parse(readFileSync(from, 'utf8'));
const inPackage = (path) => /(?:^|\/)node_modules\//u.test(path);
/** Folders with a package.json of their own are other people's work, under licenses of their own: their code stays out. */
const others = p.nodes.flatMap((n) => (n.kind === 'package' && n.path.endsWith('/package.json') ? [n.path.slice(0, -'package.json'.length)] : []));
const isOwn = (path) => !inPackage(path) && !others.some((dir) => path.startsWith(dir));

const chunks = new Map();
for (const n of p.nodes) if (n.kind === 'bundle-chunk') { const known = chunks.get(n.path); if (!known || n.moduleCount > known.moduleCount) chunks.set(n.path, n); }
const files = new Set(p.nodes.flatMap((n) => (n.kind === 'file' ? [n.path] : [])));
const stays = (n) => {
  switch (n.kind) {
    // The most telling chunk says which tool packed the file, and from how many pieces.
    case 'bundle-chunk': return chunks.get(n.path) === n && files.has(n.path);
    case 'module': return !(n.bundler && files.has(n.path));
    case 'external-module': return n.specifier !== '' && !/^\d+$|^chunk:/u.test(n.specifier);
    case 'source-file': return !inPackage(n.path) && !/^(?:webpack|external)\b|\(webpack\)/u.test(n.path);
    default: return true;
  }
};
const nodes = p.nodes.filter(stays);
const kept = new Set(nodes.map((n) => n.id));
// A dropped piece of a bundle speaks for the bundle, so its links move there.
const fileId = new Map(p.nodes.flatMap((n) => (n.kind === 'file' ? [[n.path, n.id]] : [])));
const byId = new Map(p.nodes.map((n) => [n.id, n]));
const home = (id) => (kept.has(id) ? id : (byId.get(id)?.kind === 'module' || byId.get(id)?.kind === 'bundle-chunk') ? fileId.get(byId.get(id).path) : undefined);
const edges = new Map();
for (const e of p.edges) {
  const [source, target] = [home(e.source), home(e.target)];
  if (!source || !target || source === target) continue;
  const key = `${source} ${e.relation} ${target} ${e.details.member ?? ''} ${e.details.importedName ?? ''} ${e.details.mechanism ?? ''} ${e.details.pairingBasis ?? ''} ${e.details.side ?? ''} ${e.details.operation ?? ''}`;
  if (!edges.has(key)) edges.set(key, { ...e, source, target });
}
// A record's caveats are long and nearly always the same ones. One of each stays on the records that show code.
const slim = (e) => ({ ...e, limitations: e.limitations.slice(0, 1).map((l) => (l.length > 160 ? `${l.slice(0, 157)}…` : l)) });
const out = {
  ...p,
  nodes: nodes.map((n) => ({ ...n, evidence: n.evidence.slice(0, 4).map(slim) })),
  // Nothing refers to a link by its id, and 64 random digits each are most of what the file weighs once it's packed.
  edges: [...edges.values()].map((e, i) => ({ ...e, id: `e${i}`, evidence: slim(e.evidence) })),
  excerpts: p.excerpts?.filter((x) => isOwn(x.file) && isOwn(x.map ?? '')),
  // As in the trimmed REA outputs next to it.
  _fixture_trim: { graph: { nodes_original: p.nodes.length, nodes_kept: nodes.length } },
};
writeFileSync(to, `${JSON.stringify(out)}\n`);
console.log(`${p.nodes.length} → ${out.nodes.length} parts, ${p.edges.length} → ${out.edges.length} links, ${(JSON.stringify(out).length / 1e6).toFixed(1)} MB`);
