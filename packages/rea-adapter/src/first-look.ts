// A map of an Electron app from its own files alone, in seconds and right in the browser. REA reads deeper and knows more
// kinds of apps, but takes minutes and needs a server or a command line. This lists what's in the app and finds where it
// starts, and leaves the rest to this site's own reading of the code. Nothing is run.
import { STUDIO_SCHEMA_VERSION, type Evidence, type FileNode, type IpcSummary, type Origin, type StudioEdge, type StudioNode, type StudioProject } from '@rea-studio/schema';
import { withAbout } from './about.js';
import { javascriptAppKind } from './app-kind.js';
import { withCodeReading } from './code-reading.js';
import { contentsOf } from './contents.js';
import { withExcerpts, type ListedFiles } from './excerpts.js';
import { buildFindings } from './findings.js';
import { pathIn, resolveIn, textsOf, type Reading } from './js/app.js';
import { Originals } from './originals.js';
import { printOf } from './print.js';
import { FIRST_LOOK, READER } from './reader.js';

export { asarFiles, type ListedFiles } from './excerpts.js';

/** `files`: those of the app's own that get a place on the map. `pages`: those read for their scripts. The rest are bytes. */
const MOST = { files: 4_000, pages: 100, packages: 2_000, sources: 6_000, page: 2_000_000, packageJson: 1_000_000, maps: 120_000_000 };

const inPackage = (path: string) => /(?:^|\/)node_modules\//u.test(path);
const kindByName = (path: string): FileNode['fileKind'] => (/(?:^|\/)package\.json$/iu.test(path) ? 'package-json' : /\.[cm]?js$/iu.test(path) ? 'javascript' : /\.html?$/iu.test(path) ? 'html' : /\.json$/iu.test(path) ? 'json' : 'other');
const origin = (basis: string): Origin => ({ source: 'studio-heuristic', heuristic: FIRST_LOOK, basis });
const seenIn = (file: string): Evidence => ({ state: 'observed', confidence: 'exact', authority: 'artifact-bytes', extractor: FIRST_LOOK, location: { kind: 'artifact-path', file }, limitations: [] });
const parse = (text: string | null): Record<string, unknown> => { try { const v: unknown = JSON.parse(text ?? ''); return v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : {}; } catch { return {}; } };
const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
/** The scripts a page asks for by name. */
const SCRIPT = /<script\b[^>]{0,2000}?\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>"']+))/giu;
/** The code has a package of its own, and this one only says how files next to it are written: `{ "type": "module" }`. */
const INSIDE = 'It’s in the app.';

/** A native add-on, by its name and size alone. */
export const addonIn = (f: { path: string; bytes: number }): StudioNode => ({ id: `addon:${f.path}`, kind: 'native-addon', label: f.path, path: f.path, bytes: f.bytes, evidence: [seenIn(f.path)], origin: origin(INSIDE) });

/** For kinds of apps that have more to them. `adds`: puts that on the map once everything else is there. They're worth one without code, too. */
export interface Special extends Reading { adds?: (project: StudioProject) => StudioProject }
/** Null when there's no code of the app's own in it. */
export async function firstLook(given: ListedFiles, app: { name: string; sha256: string; format: 'asar' | 'directory' | 'vsix'; /** Files of the app that can't be read here, only listed. */ beside?: readonly { path: string; bytes: number }[] | undefined }, how: Special = {}): Promise<StudioProject | null> {
  const kindOf = (path: string): FileNode['fileKind'] => (how.scripts?.has(path) ? 'javascript' : kindByName(path));
  // Whatever is read of the app's own scripts and pages leaves a mark, so that two versions can be told apart file by file.
  const prints = new Map<string, string>();
  const files: ListedFiles = { ...given, read: async (path) => { const text = await given.read(path); if (text !== null && !prints.has(path) && /^(?:javascript|html)$/u.test(kindOf(path)) && !inPackage(path)) prints.set(path, printOf(text).print); return text; } };
  const all = files.list();
  const own = all.filter((f) => !inPackage(f.path));
  if (!how.adds && !own.some((f) => kindOf(f.path) === 'javascript')) return null;
  const nodes: StudioNode[] = [{ id: 'app', kind: 'file', label: app.name, path: '', fileKind: 'other', bytes: null, parseStatus: null, analysisIssue: null, evidence: [], origin: origin('The app itself.') }];
  const edges: StudioEdge[] = [];
  const link = (source: string, relation: StudioEdge['relation'], target: string, file: string, basis: string) => { edges.push({ id: `${FIRST_LOOK}:${source}:${relation}:${target}`, source, target, relation, evidence: seenIn(file), origin: origin(basis), details: {} }); };

  // Code first: with more files than there's room for, that's what the map is about.
  const rank = { javascript: 0, html: 0, 'package-json': 0, json: 1, other: 2 };
  const depth = (path: string) => path.split('/').length;
  const shown = own.filter((f) => !/\.(?:map|node)$/iu.test(f.path)).sort((a, b) => rank[kindOf(a.path)] - rank[kindOf(b.path)] || depth(a.path) - depth(b.path) || (a.path < b.path ? -1 : 1));
  const listed = shown.slice(0, MOST.files);
  for (const f of listed) {
    nodes.push({ id: `file:${f.path}`, kind: 'file', label: f.path, path: f.path, fileKind: kindOf(f.path), bytes: f.bytes, parseStatus: null, analysisIssue: null, evidence: [seenIn(f.path)], origin: origin(INSIDE) });
    link('app', 'contains', `file:${f.path}`, f.path, INSIDE);
  }
  for (const f of all) if (/\.node$/iu.test(f.path)) nodes.push(addonIn(f));
  const paths = new Set(listed.map((f) => f.path));
  const maps = own.filter((f) => /\.[cm]?js\.map$/iu.test(f.path));
  for (const f of maps) {
    nodes.push({ id: `map:${f.path}`, kind: 'source-map', label: f.path, path: f.path, available: true, evidence: [seenIn(f.path)], origin: origin(INSIDE) });
    if (paths.has(f.path.slice(0, -4))) link(`file:${f.path.slice(0, -4)}`, 'maps_to', `map:${f.path}`, f.path, 'Their names say that they belong together.');
  }

  const root = parse(await files.read('package.json'));
  const shipped = all.filter((f) => kindOf(f.path) === 'package-json' && f.bytes <= MOST.packageJson && (!inPackage(f.path) || /(?:^|\/)node_modules\/(?:@[^/]+\/)?[^/]+\/package\.json$/u.test(f.path))).sort((a, b) => depth(a.path) - depth(b.path) || (a.path < b.path ? -1 : 1)).map((f) => f.path);
  for await (const [path, code] of textsOf(files, shipped.slice(0, MOST.packages))) {
    const f = { path };
    const isApp = path === 'package.json';
    const p = isApp ? root : parse(code);
    const name = text(p['name']) ?? (isApp ? app.name : null);
    // One without a name only says how the files next to it are written: `{ "type": "module" }`.
    if (name) nodes.push({ id: `package:${f.path}`, kind: 'package', label: name, name, version: text(p['version']), path: f.path, main: text(p['main']), evidence: [seenIn(f.path)], origin: origin('Its package.json says so.') });
  }

  // Where it starts: the file that package.json names, and every page with a script.
  const scripts = new Set(listed.flatMap((f) => (kindOf(f.path) === 'javascript' ? [f.path] : [])));
  const named = text(root['main']) ?? 'index.js';
  const main = resolveIn(scripts, 'package.json', named);
  if (main) nodes.push({ id: `main:${main}`, kind: 'process', label: main, role: 'main', path: main, declaredPath: named, mechanism: 'package.json:main', evidence: [seenIn('package.json')], origin: origin('package.json names it as the file to start.') });
  for (const f of listed.filter((x) => kindOf(x.path) === 'html' && x.bytes <= MOST.page).slice(0, MOST.pages)) {
    const page = await files.read(f.path) ?? '';
    if (!/<script\b/iu.test(page)) continue;
    nodes.push({ id: `page:${f.path}`, kind: 'process', label: f.path, role: 'renderer', path: f.path, declaredPath: f.path, mechanism: 'html-script-entrypoint', evidence: [seenIn(f.path)], origin: origin('It’s a page with a script.') });
    const asked = [...page.matchAll(SCRIPT)].flatMap((m) => { const src = (m[1] ?? m[2] ?? m[3])!; const path = /^(?:[\w+.-]+:|\/\/)/u.test(src) ? null : pathIn(f.path, src); return path !== null && scripts.has(path) ? [path] : []; });
    for (const path of new Set(asked)) link(`page:${f.path}`, 'loads', `file:${path}`, f.path, 'The page has a script tag for it.');
  }

  const onMap = new Set(nodes.flatMap((n) => ('path' in n && n.path ? [n.path] : [])));
  const bare: StudioProject = {
    schemaVersion: STUDIO_SCHEMA_VERSION, id: app.sha256,
    target: { name: text(root['name']) ?? app.name, version: text(root['version']), sha256: app.sha256, format: app.format, appKind: javascriptAppKind(app.format, nodes) },
    analysis: {
      engine: READER, reaEvidenceId: '', coverage: { status: 'complete', truncated: shown.length > listed.length, limits: [] },
      limitations: ['REA had no part in this map. This site read the app’s own code by itself, and left out the packages it ships with.'],
      statistics: { relevantFiles: own.length, parsedJavascriptFiles: 0, parseFailures: 0, findings: 0 }, filesWithAnalysisIssues: 0, omitted: [],
    },
    findings: [], ipcSummary: summaryOf([]), nodes, edges, contents: contentsOf([...all, ...app.beside ?? []], (path) => onMap.has(path)),
  };
  const originals = new Originals(bare, files);
  // Trouble with one script may not cost the rest: without what the code says, the files, packages and pages are still a map.
  const about = await withAbout(bare, files);
  const read = await withCodeReading(about, files, originals, how).catch((): StudioProject => ({ ...about,
    // Nobody may take what isn't on the map for something that isn't in the code.
    nodes: about.nodes.map((n) => (n.kind === 'file' && n.fileKind === 'javascript' ? { ...n, analysisIssue: { code: 'unread', category: 'resource_constraint', message: 'This site could not read this file.', retryable: false } } : n)),
    analysis: { ...about.analysis, coverage: { ...about.analysis.coverage, status: 'partial', truncated: true }, limitations: [...about.analysis.limitations, 'The app’s code could not be read. This map shows only its files, packages and pages.'] } }));
  const { cut, ...more } = await sources(originals, maps);
  const shortened = [...read.analysis.shortened ?? [], ...(shipped.length > MOST.packages ? ['packages' as const] : []), ...(shown.length > listed.length ? ['files' as const] : []), ...(cut ? ['sources' as const] : [])];
  const made = { ...read, analysis: { ...read.analysis, ...(shortened.length ? { shortened } : {}) }, nodes: [...read.nodes.map((n) => { const print = n.kind === 'file' ? prints.get(n.path) : undefined; return print === undefined ? n : { ...n, print }; }), ...more.nodes], edges: [...read.edges, ...more.edges] };
  const whole = how.adds?.(made) ?? made;
  const ipcSummary = summaryOf(whole.nodes);
  return withExcerpts({ ...whole, ipcSummary, findings: buildFindings(whole.nodes, whole.edges, ipcSummary, whole.analysis.coverage.status) }, files, {}, originals);
}

/** What the app was made from, as far as its source maps say. */
async function sources(originals: Originals, maps: { path: string; bytes: number }[]): Promise<Pick<StudioProject, 'nodes' | 'edges'> & { cut: boolean }> {
  const nodes: StudioNode[] = [];
  const edges: StudioEdge[] = [];
  let [left, cut] = [MOST.maps, false];
  for (const map of maps) {
    if (map.bytes > left || nodes.length >= MOST.sources) { cut = true; continue; }
    left -= map.bytes;
    const seen = new Set<string>();
    for (const { file, name, text } of await originals.sourcesOf(map.path)) {
      if (seen.has(file)) continue;
      seen.add(file);
      if (nodes.length >= MOST.sources) { cut = true; break; }
      const id = `source:${map.path}:${file}`;
      nodes.push({ id, kind: 'source-file', label: file, path: file, originalName: name, sourceMapPath: map.path, contentAvailable: text !== null, ...(text === null ? {} : printOf(text)), evidence: [seenIn(map.path)], origin: origin('The source map names it.') });
      edges.push({ id: `${FIRST_LOOK}:${id}`, source: `map:${map.path}`, target: id, relation: 'contains', evidence: seenIn(map.path), origin: origin('The source map names it.'), details: {} });
    }
  }
  return { nodes, edges, cut };
}

/** The messages in numbers, the way REA counts them. */
function summaryOf(nodes: readonly StudioNode[]): IpcSummary {
  const channels = nodes.flatMap((n) => (n.kind === 'ipc-channel' ? [n] : []));
  const handlers = nodes.flatMap((n) => (n.kind === 'ipc-handler' ? [n] : []));
  const answered = new Set(handlers.filter((h) => h.side === 'main').map((h) => h.channel));
  const sent = channels.filter((c) => c.usages.some((u) => u.side === 'renderer' && u.operation !== 'on' && u.variant !== 'send-to-host'));
  const paired = sent.filter((c) => answered.has(c.channel)).length;
  return {
    operations: channels.reduce((sum, c) => sum + c.usages.length, 0), literalChannels: channels.length, dynamicChannelOperations: 0, rendererTransmissions: sent.length, rendererListeners: handlers.filter((h) => h.side === 'renderer').length,
    mainHandlers: handlers.filter((h) => h.side === 'main').length, pairedRendererTransmissions: paired, ambiguousRendererTransmissions: 0, unpairedLiteralRendererTransmissions: sent.length - paired,
  };
}
