// Reads a StudioProject JSON file chosen by the user. Runs in the browser only; the file is never uploaded.
import { CONFIDENCE_LEVELS, COVERAGE_STATUSES, EVIDENCE_STATES, FINDING_CATEGORIES, NODE_KINDS, RELATIONS, STUDIO_SCHEMA_VERSION, type StudioEdge, type StudioNode, type StudioProject } from '@rea-studio/schema';

/** Larger than any analysis we've measured (GitHub Desktop's project is 4.5 MB). */
export const MAX_PROJECT_BYTES = 512 * 1024 * 1024;

export class ProjectFileError extends Error {}

type Loose = Record<string, unknown>;
const object = (v: unknown): v is Loose => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string';
const orNull = (check: (v: unknown) => boolean) => (v: unknown) => v === null || check(v);
const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every(text);
const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const listOf = (check: (v: Loose) => boolean) => (v: unknown) => Array.isArray(v) && v.every((x) => object(x) && check(x));
const words = orNull(text);

const failure = (v: unknown) => v === undefined || v === null || (object(v) && text(v['message']) && text(v['code']));

/**
 * The fields of each kind that the map does something with. Anything else is only shown as it is, so a wrong value
 * there can't break the page.
 */
const SHAPES: Record<StudioNode['kind'], Record<string, (v: unknown) => boolean>> = {
  package: { name: text, version: words, path: text, main: words },
  file: { path: text, bytes: orNull(number), analysisIssue: failure },
  'source-file': { path: text, originalName: text, sourceMapPath: text },
  'source-map': { path: words },
  module: { path: text, exportNames: texts },
  'external-module': { specifier: text },
  'bundle-chunk': { path: text, bundler: text, moduleCount: number },
  process: { role: text, path: text, declaredPath: words, mechanism: text },
  window: { sourcePath: text, preloadPath: words, webPreferences: listOf((w) => text(w['name'])) },
  'bridge-api': { apiKey: words, members: texts, unknownMemberCount: number, readMembers: orNull(texts) },
  'ipc-channel': { channel: words, channelExpression: words, usages: listOf((u) => text(u['side']) && text(u['operation'])) },
  'ipc-handler': { side: text, operation: text, channel: words, channelExpression: words, handlerKind: text },
  'native-addon': { path: text, bytes: orNull(number), requestedMembers: orNull(texts) },
  endpoint: { value: text, mechanism: text, assessment: (v) => v === undefined || v === null || (object(v) && text(v['verdict']) && text(v['basis'])) },
  storage: { name: words, mechanism: text, storageKind: text },
  worker: { expression: words, resolvedPath: words },
  'link-scheme': { scheme: text, schemeExpression: words, roles: orNull(texts) },
  assembly: { name: text, version: words, moduleName: words, entryPoint: words, references: listOf((r) => text(r['name'])), resources: listOf((r) => text(r['name'])) },
  'managed-type': { fullName: text, namespace: text, name: text, fields: texts },
  'managed-method': { declaringType: text, name: text, ilSize: orNull(number) },
  'native-import': { library: text, entryPoint: text, managedName: words, callingConvention: words },
  'external-member': { name: text, declaringType: words, parameterTypes: texts, returnType: words },
  'native-function': { address: text, name: text },
  'android-component': { componentType: text, className: text, intentActions: texts, authorities: words, permission: words, opens: orNull(texts) },
  'android-permission': { name: text, maxSdkVersion: orNull(number) },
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

const goodExcerpts = listOf((e) => text(e['file']) && number(e['line']) && number(e['column']) && text(e['text']) && (e['map'] === undefined || text(e['map'])));

const REMAKE = 'This map file is damaged or incomplete. Make it again with the analyze command.';

function parseJson(source: string): unknown {
  try {
    return JSON.parse(source);
  } catch {
    throw new ProjectFileError('This isn’t a map file: it isn’t valid JSON. Pick the file that one of the commands below wrote.');
  }
}

/**
 * Checks everything the site relies on. A file made by hand or by a newer version can hold parts this site can't
 * draw: those are left out and counted, so one bad part doesn't lose the whole map.
 */
export const parseStudioProject = (source: string): StudioProject => checkProject(parseJson(source));

function checkProject(given: unknown): StudioProject {
  // The app's code is an extra: without it, or with a list this site can't use, the map is still whole.
  const raw = object(given) && given['excerpts'] !== undefined && !goodExcerpts(given['excerpts']) ? { ...given, excerpts: undefined } : given;
  if (!object(raw)) throw new ProjectFileError('This isn’t a map file. Pick the file that one of the commands below wrote.');
  if ('project_managed_application_graph' in raw || 'binary_overview' in raw || 'inspect_android_package' in raw)
    throw new ProjectFileError('This is a piece of REA’s output, not a map yet. Run this project’s own command below on the app: it writes a .studio.json file you can open here.');
  if (raw['schemaVersion'] !== STUDIO_SCHEMA_VERSION) {
    throw new ProjectFileError(raw['schemaVersion'] === undefined ? 'This is some other JSON file, not a map. Pick the file that one of the commands below wrote.'
      : `This map file has version ${String(raw['schemaVersion'])}, and this site reads version ${STUDIO_SCHEMA_VERSION}. Make it again with the matching version of the tool.`);
  }
  const { target, analysis: a, nodes, edges, findings, ipcSummary } = raw;
  if (!Array.isArray(nodes) || !Array.isArray(edges) || !Array.isArray(findings) || !text(raw['id']) || !object(ipcSummary)) throw new ProjectFileError(REMAKE);
  const about = object(target) ? target['about'] : undefined;
  if (!object(target) || !text(target['name']) || !(about === undefined || (object(about) && Object.values(about).every(text))) || !['electron', 'javascript', 'dotnet', 'web', 'native', 'android'].includes(String(target['appKind']))) throw new ProjectFileError(REMAKE);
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

/**
 * A map with the code of the app it was made from. The app is read here in the browser and goes nowhere. It has to be
 * the very same file: in any other version, line 17 is a different line.
 */
export async function addCode(project: StudioProject, app: File): Promise<StudioProject> {
  const [{ fingerprint }, { asarFiles, withCode }] = await Promise.all([import('./fingerprint.ts'), import('@rea-studio/rea-adapter/code')]);
  if (await fingerprint(app) !== project.target.sha256) throw new ProjectFileError(`This map wasn’t made from this ${app.name}. An app that updates itself can change between the two: make the map again, then open both.`);
  return withCode(project, await asarFiles(async (at, bytes) => (at + bytes > app.size ? null : new Uint8Array(await app.slice(at, at + bytes).arrayBuffer()))));
}

/** A finished map, or the file REA's own command wrote, which becomes one here. */
export async function readProjectFile(file: File): Promise<StudioProject> {
  if (file.size > MAX_PROJECT_BYTES) throw new ProjectFileError('This file is too large to open in the browser.');
  const raw = parseJson(await file.text());
  if (object(raw) && raw['schemaVersion'] !== undefined) return checkProject(raw);
  // Only files from REA itself need the code that reads its output.
  const { isReaFile, projectFromReaFile } = await import('@rea-studio/rea-adapter/rea-file');
  if (!isReaFile(raw)) return checkProject(raw);
  try {
    return checkProject(projectFromReaFile(raw));
  } catch (e) {
    if (e instanceof ProjectFileError) throw e;
    // The adapter's own errors are written for people. Any other means a damaged file.
    throw new ProjectFileError(`REA wrote this file, but there’s no map to make from it. ${e instanceof Error && e.name === 'ReaOutputError' ? e.message : 'It may be damaged.'}`);
  }
}
