// Checks a map that came as a file: made by hand, damaged, or by a newer version. The site and the commands use the same.
import { CONFIDENCE_LEVELS, COVERAGE_STATUSES, EVIDENCE_STATES, FINDING_CATEGORIES, NODE_KINDS, RELATIONS, STUDIO_SCHEMA_VERSION, type InstallerAct, type StudioEdge, type StudioNode, type StudioProject } from './index.js';

/** `why`: whether another file has to be picked, or this one made again. */
export class ProjectFileError extends Error { constructor(message: string, readonly why: 'other-file' | 'remake' = 'remake') { super(message); } }

type Loose = Record<string, unknown>;
const object = (v: unknown): v is Loose => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string';
const orNull = (check: (v: unknown) => boolean) => (v: unknown) => v === null || check(v);
const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every(text);
const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const listOf = (check: (v: Loose) => boolean) => (v: unknown) => Array.isArray(v) && v.every((x) => object(x) && check(x));
const words = orNull(text);

/** What machine code borrows: names, by the library they're from. */
const borrowed = (v: unknown) => object(v) && Object.values(v).every(texts);
const failure = (v: unknown) => v === undefined || v === null || (object(v) && text(v['message']) && text(v['code']));

/**
 * The fields of each kind that the map does something with. Anything else is only shown as it is, so a wrong value
 * there can't break the page.
 */
const SHAPES: Record<StudioNode['kind'], Record<string, (v: unknown) => boolean>> = {
  package: { name: text, version: words, path: text, main: words },
  file: { path: text, bytes: orNull(number), analysisIssue: failure, print: words, borrows: orNull(borrowed) },
  'source-file': { path: text, originalName: text, sourceMapPath: text, lines: orNull(number), print: words },
  'source-map': { path: words },
  module: { path: text, exportNames: texts },
  'external-module': { specifier: text },
  'bundle-chunk': { path: text, bundler: text, moduleCount: number },
  process: { role: text, path: text, declaredPath: words, mechanism: text, runs: orNull((r) => object(r) && texts(r['on']) && texts(r['except']) && text(r['when'])) },
  window: { sourcePath: text, preloadPath: words, webPreferences: listOf((w) => text(w['name'])) },
  'bridge-api': { apiKey: words, members: texts, unknownMemberCount: number, readMembers: orNull(texts) },
  'ipc-channel': { channel: words, channelExpression: words, usages: listOf((u) => text(u['side']) && text(u['operation'])) },
  'ipc-handler': { side: text, operation: text, channel: words, channelExpression: words, handlerKind: text },
  'native-addon': { path: text, bytes: orNull(number), requestedMembers: orNull(texts), print: words, borrows: orNull(borrowed) },
  endpoint: { value: text, mechanism: text, assessment: (v) => v === undefined || v === null || (object(v) && text(v['verdict']) && text(v['basis'])) },
  storage: { name: words, mechanism: text, storageKind: text, tables: orNull(texts) },
  worker: { expression: words, resolvedPath: words },
  'link-scheme': { scheme: text, schemeExpression: words, roles: orNull(texts) },
  assembly: { name: text, version: words, moduleName: words, entryPoint: words, framework: words, references: listOf((r) => text(r['name'])), resources: listOf((r) => text(r['name'])) },
  'managed-type': { fullName: text, namespace: text, name: text, fields: texts },
  'managed-method': { declaringType: text, name: text, ilSize: orNull(number) },
  'native-import': { library: text, entryPoint: text, managedName: words, callingConvention: words },
  'external-member': { name: text, declaringType: words, parameterTypes: texts, returnType: words },
  'native-function': { address: text, name: text, package: words, texts: orNull(texts) },
  'android-component': { componentType: text, className: text, intentActions: texts, authorities: words, permission: words, opens: orNull(texts), aliases: orNull(listOf((a) => texts(a['intentActions']) && texts(a['opens']) && words(a['permission'] ?? null))) },
  'android-permission': { name: text, maxSdkVersion: orNull(number) },
  'browser-permission': { name: text },
  'analysis-gap': { path: text, operation: text, failure },
};

const point = (v: unknown) => object(v) && number(v['line']) && number(v['column']);
const original = (v: unknown) => v === undefined || (object(v) && text(v['file']) && text(v['map']) && point(v['start']) && point(v['end']));
const location = (v: unknown) => v === null || (object(v) && text(v['file']) && (v['kind'] !== 'source-range' || (point(v['start']) && point(v['end']) && original(v['original']))));
/** The page has a word and a look for each of these, and none for anything else. */
const one = (known: readonly unknown[]) => (v: unknown) => known.includes(v);
const evidence = (v: unknown) => object(v) && one(EVIDENCE_STATES)(v['state']) && one(CONFIDENCE_LEVELS)(v['confidence']) && text(v['extractor']) && location(v['location'] ?? null) && texts(v['limitations']);
const origin = (v: unknown) => object(v) && text(v['source']);

const goodNode = (n: unknown): n is StudioNode => object(n) && text(n['id']) && n['id'] !== '' && text(n['label']) && (NODE_KINDS as readonly unknown[]).includes(n['kind']) &&
  Array.isArray(n['evidence']) && n['evidence'].every(evidence) && origin(n['origin']) &&
  Object.entries(SHAPES[n['kind'] as StudioNode['kind']]).every(([field, check]) => check(n[field] === undefined ? null : n[field]) || check(n[field]));
/** A link's details are all text, except a count and the list of functions on the way. */
const step = listOf((s) => words(s['name'] ?? null) && text(s['file']) && number(s['line']));
const details = (v: unknown) => object(v) && Object.entries(v).every(([k, x]) => x === null || (k === 'via' ? step(x) : k === 'callSites' ? number(x) : text(x)));

const goodEdge = (e: unknown): e is StudioEdge => object(e) && text(e['id']) && text(e['source']) && text(e['target']) && (RELATIONS as readonly unknown[]).includes(e['relation']) && evidence(e['evidence']) && origin(e['origin']) && details(e['details']);

const goodFiles = listOf((f) => text(f['path']) && number(f['bytes']) && (f['files'] === undefined || number(f['files'])));
const goodExcerpts = listOf((e) => text(e['file']) && number(e['line']) && number(e['column']) && text(e['text']) && (e['map'] === undefined || text(e['map'])));

const ACTS: Record<InstallerAct['act'], (a: Loose) => boolean> = {
  registry: (a) => text(a['key']) && text(a['name']) && text(a['value']), runs: (a) => text(a['command']) && text(a['when']), script: (a) => text(a['name']) && text(a['text']) && text(a['when']),
  service: (a) => text(a['name']) && text(a['command']), shortcut: (a) => text(a['at']) && text(a['to']), variable: (a) => text(a['name']) && text(a['value']), file: (a) => text(a['path']), registers: (a) => text(a['what']) && text(a['name']),
};
const goodInstaller = (v: unknown) => object(v) && text(v['file']) && words(v['rights'] ?? null) && orNull(number)(v['more'] ?? null) && listOf((a) => text(a['act']) && Object.hasOwn(ACTS, a['act']) && ACTS[a['act'] as InstallerAct['act']](a))(v['acts']);

const REMAKE = 'This map file is damaged or incomplete. Make it again with the analyze command.';

function parseJson(source: string): unknown {
  try { return JSON.parse(source); } catch { throw new ProjectFileError('This isn’t a map file: it isn’t valid JSON.', 'other-file'); }
}

/**
 * Checks everything that's relied on. A file made by hand or by a newer version can hold parts that can't be drawn: those
 * are left out and counted, so one bad part doesn't lose the whole map.
 */
export const parseStudioProject = (source: string): StudioProject => checkProject(parseJson(source));

/** The same object without the fields that aren't what they should be. All of them are extras. */
const without = (from: Loose, checks: Record<string, (v: unknown) => boolean>): Loose => {
  const bad = Object.entries(checks).filter(([field, check]) => from[field] !== undefined && !check(from[field])).map(([field]) => field);
  return bad.length ? Object.fromEntries(Object.entries(from).filter(([field]) => !bad.includes(field))) : from;
};

/** What an extension of a code editor says of itself. */
const goodEditor = (v: unknown): boolean => object(v) && text(v['engine']) && words(v['lost'] ?? null) && texts(v['starts']) && texts(v['settings']) && texts(v['needs']) && texts(v['pack']) && words(v['uninstall'] ?? null) && words(v['untrusted'] ?? null)
  && listOf((c) => text(c['id']) && text(c['title']))(v['commands']) && listOf((b) => text(b['kind']) && texts(b['names']))(v['brings']);

/** What a package for npm says of itself. */
const goodNpm = (v: unknown): boolean => object(v) && listOf((i) => text(i['when']) && text(i['command']) && words(i['as'] ?? null) && texts(i['files']) && [i['loads'], i['unread']].every((x) => x === undefined || texts(x)))(v['installs']) && words(v['installedAs'] ?? null) && (v['elsewhere'] === undefined || listOf((e) => text(e['name']) && text(e['from']))(v['elsewhere'])) && [v['commands'], v['entries']].every(listOf((c) => text(c['name']) && text(c['file']) && (c['others'] === undefined || texts(c['others'])))) && texts(v['needs']) && texts(v['optional']) && texts(v['peers']);

export function checkProject(given: unknown): StudioProject {
  if (!object(given)) throw new ProjectFileError('This isn’t a map file.', 'other-file');
  // The app's code and the lists of its files are extras: without them the map is still whole.
  const raw = without(given, { excerpts: goodExcerpts, contents: goodFiles, around: goodFiles, installer: goodInstaller, extension: (v) => object(v) && number(v['manifest']) && texts(v['callers']) && words(v['policy'] ?? null) && words(v['updates'] ?? null), editor: goodEditor, npm: goodNpm, unlisted: (v) => object(v) && orNull(number)(v['hushed'] ?? null) });
  if (object(raw['target'])) raw['target'] = without(raw['target'], { runsOn: (v) => object(v) && text(v['electron']) && text(v['chromium']) && words(v['path'] ?? null), madeWith: words, needs: texts, offers: texts });
  if (object(raw['analysis'])) raw['analysis'] = without(raw['analysis'], { shortened: texts });
  if ('project_managed_application_graph' in raw || 'binary_overview' in raw || 'inspect_android_package' in raw)
    throw new ProjectFileError('This is a piece of REA’s output, not a map yet. Run this project’s own analyze command on the app: it writes a .studio.json file that can be opened.');
  if (raw['schemaVersion'] !== STUDIO_SCHEMA_VERSION) {
    if (raw['schemaVersion'] === undefined) throw new ProjectFileError('This is some other JSON file, not a map.', 'other-file');
    throw new ProjectFileError(`This map file has version ${String(raw['schemaVersion'])}, and this site reads version ${STUDIO_SCHEMA_VERSION}. Make it again with the matching version of the tool.`);
  }
  const { target, analysis: a, nodes, edges, findings, ipcSummary } = raw;
  if (!Array.isArray(nodes) || !Array.isArray(edges) || !Array.isArray(findings) || !text(raw['id']) || !object(ipcSummary)) throw new ProjectFileError(REMAKE);
  const about = object(target) ? target['about'] : undefined;
  if (!object(target) || !text(target['name']) || !words(target['version'] ?? null) || !(about === undefined || (object(about) && Object.values(about).every(text))) || !['electron', 'javascript', 'dotnet', 'web', 'native', 'android', 'extension', 'editor-extension', 'npm-package'].includes(String(target['appKind']))) throw new ProjectFileError(REMAKE);
  if (!object(a) || !object(a['coverage']) || !(COVERAGE_STATUSES as readonly unknown[]).includes(a['coverage']['status']) || !object(a['engine']) || !text(a['engine']['package']) || !text(a['engine']['version']) ||
      !listOf((l) => text(l['name']) && number(l['value']) && text(l['unit']))(a['coverage']['limits']) || !texts(a['limitations']) || !texts(a['omitted']) || !object(a['statistics']) || !number(a['filesWithAnalysisIssues'])) throw new ProjectFileError(REMAKE);

  const keptNodes = nodes.filter(goodNode);
  const ids = new Set(keptNodes.map((n) => n.id));
  const keptEdges = edges.filter(goodEdge).filter((e) => ids.has(e.source) && ids.has(e.target));
  const keptFindings = findings.filter((f): f is StudioProject['findings'][number] => object(f) && (FINDING_CATEGORIES as readonly unknown[]).includes(f['category']) &&
    ['found', 'not-found', 'confirmed-absent'].includes(String(f['status'])) && number(f['count']) && number(f['unresolvedCount']) && texts(f['notes']) && text(f['coverage']));
  const lost = nodes.length - keptNodes.length;
  if (nodes.length > 0 && keptNodes.length === 0) throw new ProjectFileError(REMAKE);
  if (lost === 0 && keptEdges.length === edges.length && keptFindings.length === findings.length) return raw as unknown as StudioProject;
  const project = raw as unknown as StudioProject;
  return {
    ...project, nodes: keptNodes, edges: keptEdges, findings: keptFindings,
    analysis: { ...project.analysis, limitations: [`${lost.toLocaleString('en-US')} parts and ${(edges.length - keptEdges.length).toLocaleString('en-US')} links in this file couldn’t be read by this site and were left out. The file may be damaged, or made by a newer version.`, ...project.analysis.limitations] },
  };
}

