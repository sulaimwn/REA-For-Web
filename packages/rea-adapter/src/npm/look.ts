// A map of a package for npm, from its own files. It's JavaScript like any other, so it's read the way an app is
// (first-look.ts). This adds what only these have: what's run when somebody installs one, what other code can load of it
// and call, and the commands it adds. Nothing is run.
import { EDITOR_FINDING_CATEGORIES, type Evidence, type NpmInfo, type Origin, type StudioEdge, type StudioNode, type StudioProject } from '@rea-studio/schema';
import { loadedFrom, type Loaded } from '../editor/loaded.js';
import type { ListedFiles } from '../excerpts.js';
import { firstLook } from '../first-look.js';
import { resolveIn, type Reading } from '../js/app.js';
import { DOWNLOADS_AND_RUNS, onComputer, type OnComputer } from '../js/computer.js';
import { Doing } from '../js/doing.js';
import { programsIn, type Code, type Finder, type Range } from '../js/finder.js';
import type { JsFile } from '../js/scope.js';
import { FIRST_LOOK } from '../reader.js';
import { readNpmManifest, scriptsIn, type NpmManifest } from './manifest.js';

/** What makes a script worth reading: what gets at the computer or at a server, and then whatever ties the others together. */
const TELLS = [/\b(?:child_process|process\.env|eval|Function|fetch|WebSocket)\b|\bhttps?\b|\b_0x[0-9a-f]{4}/gu, /\b(?:require|import|exports?)\b/u] as const;
const MOST = { calls: 300, found: 2_000 };
/** What only starts something else that's in the command as well, or is npm's own. */
const ONLY_RUNS = /^(?:node|npm|pnpm|yarn|bun|cross-env|env|is-ci|exit)$/iu;

interface Package { name: string; sha256: string; format: 'directory' | 'vsix'; /** Files of it that can't be read here, only listed. */ beside?: readonly { path: string; bytes: number }[] | undefined; /** It was where only packages are: in npm's own archive, or among those that npm installed. */ isSure?: boolean | undefined }

const origin = (basis: string): Origin => ({ source: 'studio-heuristic', heuristic: FIRST_LOOK, basis });
const seenAt = (at: Range, how: Pick<Evidence, 'state' | 'confidence' | 'authority'> = { state: 'inferred', confidence: 'high', authority: 'studio-heuristic' }): Evidence => ({ ...how, extractor: FIRST_LOOK, location: { kind: 'source-range', ...at }, limitations: how.state === 'observed' ? [] : ['Read from the code. It doesn’t show that this runs.'] });

/** Null when it isn't one. An app made with Electron has a package.json that looks the same, and gets its own kind of map. */
export async function npmLook(files: ListedFiles, app: Package, how: Reading = {}): Promise<StudioProject | null> {
  const written = await files.read('package.json');
  const own = files.list().map((f) => f.path).filter((p) => !/(?:^|\/)node_modules\//u.test(p));
  const paths = new Set(own);
  const manifest = written === null ? null : readNpmManifest(written, new Set([...own, ...(app.beside ?? []).map((f) => f.path)]), app.isSure);
  if (!manifest || written === null) return null;
  // Commands are often files without an ending. The first line says what they are.
  const bare = new Set<string>();
  for (const { file } of manifest.commands) { const path = file.replace(/^\.\//u, ''); if (paths.has(path) && !/\.[^/]+$/u.test(path) && /^#!.*\bnode\b/u.test((await files.read(path) ?? '').slice(0, 200))) bare.add(path); }
  const scripts = new Set(own.filter((p) => /\.[cm]?js$/iu.test(p) || bare.has(p)));
  const find = (file: string) => { const path = file.replace(/^\.\//u, ''); return bare.has(path) ? path : resolveIn(scripts, 'package.json', file); };
  const entries = manifest.entries.flatMap(({ name, files: all }) => { const found = [...new Set(all.flatMap((f) => find(f) ?? []))]; return found.length ? [{ name, files: found }] : []; });
  const commands = manifest.commands.flatMap(({ name, file }) => { const to = find(file); return to ? [{ name, file: to }] : []; });
  const installs = manifest.installs.map((i) => ({ ...i, files: scriptsIn(i.runs, scripts) }));

  const starts = [...new Set([...installs.flatMap((i) => i.files), ...entries.flatMap((e) => e.files), ...commands.map((c) => c.file)])];
  let loaded: Loaded | null = null;
  let [onIt, isApp]: [OnComputer[], boolean] = [[], false];
  const project = await firstLook(files, app, {
    ...how, tells: TELLS, scripts: bare, starts: new Set(starts),
    onFound: (finder) => {
      isApp = finder.windows.length > 0 || finder.bridges.length > 0 || finder.found.some((f) => f.sink.what === 'message');
      if (isApp) return;
      loaded = loadedFrom(starts, scripts, finder);
      if (loaded) keepOnly(finder, loaded.files);
      onIt = onComputer(finder);
      finder.events.push(...whenRun(finder, scripts, installs, entries, commands));
    },
    adds: (made) => (isApp ? made : withPackage(made, manifest, written, { installs, entries, commands }, onIt, loaded)),
  });
  return project && (isApp ? project : { ...project, findings: project.findings.filter((f) => f.category !== 'ipc' && (EDITOR_FINDING_CATEGORIES as readonly string[]).includes(f.category)) });
}

interface Starts { installs: (NpmManifest['installs'][number] & { files: string[] })[]; entries: { name: string; files: string[] }[]; commands: { name: string; file: string }[] }

/** Without what was found in scripts that nothing loads. */
export function keepOnly(finder: Finder, files: ReadonlySet<string>): void {
  const lists: { at: Range }[][] = [finder.found, finder.unnamed, finder.used, finder.loads, finder.named, finder.windows, finder.pages, finder.bridges, finder.bridgeCalls];
  for (const list of lists) list.splice(0, list.length, ...list.filter((x) => files.has(x.at.file)));
  finder.files.splice(0, finder.files.length, ...finder.files.filter((f) => files.has(f.path)));
}

/** What runs, and when: by being installed, loaded, started as a command, or called. */
function whenRun(finder: Finder, scripts: ReadonlySet<string>, installs: Starts['installs'], entries: Starts['entries'], commands: Starts['commands']): Finder['events'] {
  const read = new Map(finder.files.map((f) => [f.path, f]));
  const doing = new Doing(finder.values);
  const resolve = (from: JsFile, specifier: string) => { const path = resolveIn(scripts, from.path, specifier); return path === null ? null : read.get(path) ?? null; };
  const events: Finder['events'] = [];
  const add = (name: string, file: string) => {
    const first = read.get(file);
    if (!first) return;
    const [, ...also] = doing.loadedWith(first, resolve).map((f): Code => ({ node: f.top, file: f }));
    const start = { line: 1, column: 0 };
    events.push({ name, at: { file, start, end: start }, handler: { node: first.top, file: first, ...(also.length ? { also } : {}) } });
  };
  for (const { when, files } of installs) for (const file of files) add(when, file);
  for (const { name, file } of commands) add(`run:${name}`, file);
  const main = entries.find((e) => e.name === '.') ?? entries[0];
  const first = main && read.get(main.files[0]!);
  if (!first) return events;
  add('load', first.path);
  // What it gives to whoever loads it.
  const given = finder.values.exportsOf(first);
  const calls = [...(given.t === 'function' ? [['', given] as const] : []), ...finder.values.entriesOf(given)?.all ?? []];
  for (const [name, value] of calls.slice(0, MOST.calls)) if (value?.t === 'function' && (name === '' || /^[\w$]{1,80}$/u.test(name))) {
    const at = value.file.place(value.node.start);
    events.push({ name: `call:${name}`, at: { file: value.file.path, start: at, end: at }, handler: { node: value.node, file: value.file } });
  }
  return events;
}

function withPackage(project: StudioProject, m: NpmManifest, written: string, { installs, entries, commands }: Starts, onIt: readonly OnComputer[], loaded: Loaded | null): StudioProject {
  const nodes = new Map(project.nodes.map((n) => [n.id, n]));
  const edges = new Map(project.edges.map((e) => [e.id, e]));
  const files = new Map(project.nodes.flatMap((n) => (n.kind === 'file' && n.path ? [[n.path, n.id] as const] : [])));
  const add = (n: StudioNode): string => { if (!nodes.has(n.id)) nodes.set(n.id, n); return n.id; };
  const link = (source: string | undefined, relation: StudioEdge['relation'], target: string, evidence: Evidence, basis: string, details: StudioEdge['details'] = {}, tell = '') => {
    const id = `${FIRST_LOOK}:${source}:${relation}:${target}:${tell}`;
    if (source && !edges.has(id)) edges.set(id, { id, source, target, relation, evidence, origin: origin(basis), details });
  };
  // It has no main process. What it starts from depends on who asks.
  for (const [id, n] of nodes) if (n.kind === 'process' && n.role === 'main') nodes.delete(id);
  for (const { from, to, at } of loaded?.named ?? []) { const target = files.get(to); if (target) link(files.get(from), 'references', target, seenAt(at), 'The code names this file.'); }

  // What's in package.json is certain: npm does what it says there.
  const inManifest = (key: string, value: string): Evidence => {
    const [start, end] = placeIn(written, key, value);
    return seenAt({ file: 'package.json', start, end }, { state: 'observed', confidence: 'exact', authority: 'artifact-bytes' });
  };
  for (const { when, command, runs, isNpms, files: own } of installs) {
    const said = isNpms ? inManifest('name', m.name) : inManifest(when, command);
    const label = shown({ command, runs });
    const basis = isNpms ? 'It has a binding.gyp and says nothing else, so npm compiles it.' : 'package.json has this command for npm to run.';
    const ids = own.map((file) => `event:${when}@${file}`).filter((id) => nodes.has(id));
    for (const id of ids) { const n = nodes.get(id)!; nodes.set(id, { ...n, label, evidence: [said], origin: origin(basis) }); }
    if (!ids.length) ids.push(add({ id: `event:${when}@package.json`, kind: 'external-member', label, name: when, declaringType: null, parameterTypes: [], returnType: null, feature: 'events', evidence: [said], origin: origin(basis) }));
    for (const file of own) link(files.get(file), 'references', ids[0]!, said, basis);
    for (const name of programsIn(runs, 'exec')) if (!ONLY_RUNS.test(name)) link(ids[0], 'calls', add({ id: `program:${name}`, kind: 'external-module', label: name, specifier: `program:${name}`, resolution: 'external', evidence: [said], origin: origin(`package.json has npm run “${name}”.`) }), said, basis, { member: 'npm' });
  }
  for (const [key, all] of [['bin', commands.map(({ name }) => [`run:${name}`, name])], ['main', [['load', m.name]]]] as const) for (const [event, name] of all) for (const [id, n] of nodes) if (n.kind === 'external-member' && n.name === event) nodes.set(id, { ...n, label: name!, evidence: [inManifest(key === 'bin' ? name! : written.includes('"exports"') ? 'exports' : key, '')], origin: origin('package.json names the file.') });

  for (const [id, n] of nodes) if (n.kind === 'external-member' && n.name.startsWith('call:')) nodes.set(id, { ...n, label: `${n.name.slice('call:'.length) || m.name}()`, origin: origin('Code that loads the package gets this function.') });

  const computer = () => add({ id: 'external-module:computer', kind: 'external-module', label: 'the computer', specifier: 'computer', resolution: 'external', evidence: [], origin: origin('The code does something that any program could do.') });
  for (const { member, of, at } of onIt.slice(0, MOST.found)) { const what = of === null ? member : `${member}(${of})`; link(files.get(at.file), 'calls', computer(), seenAt(at), 'The code has this in it.', { member: what }, what); }
  for (const { when, runs } of installs) { const line = DOWNLOADS_AND_RUNS.exec(runs); if (line) link(files.get('package.json'), 'calls', computer(), inManifest(when, line[0]), 'package.json has this in it.', { member: 'download and run' }, `${when} download and run`); }

  const npm: NpmInfo = {
    installs: installs.map((i) => ({ when: i.when, command: shown(i), ...(shown(i) === i.command ? {} : { as: i.command }), files: i.files, ...(i.isNpms ? { isNpms: true as const } : {}) })), commands, entries: entries.map(({ name, files: all }) => ({ name, file: all[0]! })),
    needs: m.needs, optional: m.optional, peers: m.peers,
  };
  const about = { ...project.target.about, productName: m.name, ...(m.description ? { description: m.description } : {}), ...(m.author ? { author: m.author } : {}), ...(m.license ? { license: m.license } : {}) };
  return { ...project, target: { ...project.target, name: m.name, version: m.version, appKind: 'npm-package', about, ...(m.node ? { madeWith: `Node.js ${m.node}` } : {}) }, npm, nodes: [...nodes.values()], edges: [...edges.values()] };
}

/** `npm run setup` says little. What's behind it says more, unless that's a long story. */
const shown = ({ command, runs }: { command: string; runs: string }): string => (runs.length <= 200 ? runs : command);
/** Where `"key": "value"` is written. A key can be there twice, and only one of them has this value. */
function placeIn(json: string, key: string, value: string): [Range['start'], Range['end']] {
  const quoted = JSON.stringify(key);
  let at = -1;
  for (let i = json.indexOf(quoted); i >= 0; i = json.indexOf(quoted, i + 1)) { if (at < 0) at = i; if (value === '' || json.slice(i, i + quoted.length + 20 + value.length * 2).includes(JSON.stringify(value).slice(1, -1).slice(0, 200))) { at = i; break; } }
  const place = (i: number) => { const before = json.slice(0, i); const line = before.split('\n').length; return { line, column: i - (before.lastIndexOf('\n') + 1) }; };
  if (at < 0) return [{ line: 1, column: 0 }, { line: 1, column: 0 }];
  const end = json.indexOf('\n', at);
  return [place(at), place(end < 0 ? json.length : Math.max(at, end - (/[,\r]/u.exec(json[end - 1] ?? '') ? 1 : 0)))];
}
