// A map of a package for npm, from its own files. It's JavaScript like any other, so it's read the way an app is
// (first-look.ts). This adds what only these have: what's run when somebody installs one, what other code can load of it
// and call, and the commands it adds. Nothing is run.
//
// People decide by this whether a package may run its scripts on their computer. So whatever is part of that and couldn't
// be read is listed as such: a map that says nothing about it would be taken for a map that found nothing.
import { EDITOR_FINDING_CATEGORIES, type Evidence, type NpmInfo, type Origin, type StudioEdge, type StudioNode, type StudioProject } from '@rea-studio/schema';
import { loadedFrom, type Loaded } from '../editor/loaded.js';
import type { ListedFiles } from '../excerpts.js';
import { firstLook } from '../first-look.js';
import type { Reading } from '../js/app.js';
import { DOWNLOADS_AND_RUNS, onComputer, type OnComputer } from '../js/computer.js';
import { Doing } from '../js/doing.js';
import { keepIf, type Code, type Finder, type Range } from '../js/finder.js';
import type { Js, JsFile } from '../js/scope.js';
import { called } from '../js/sinks.js';
import { FIRST_LOOK } from '../reader.js';
import { commandsInGyp, partsOf, type Parts } from './command.js';
import { readNpmManifest, type NpmManifest } from './manifest.js';
import { Shelf } from './shelf.js';

/** What makes a script worth reading: what gets at the computer or at a server, and then whatever ties the others together. */
const TELLS = [/\b(?:child_process|process\.env|eval|Function|fetch|WebSocket)\b|\bhttps?\b|\b_0x[0-9a-f]{4}/gu, /\b(?:require|import|exports?)\b/u] as const;
const MOST = { calls: 300, found: 2_000, followed: 600, unread: 40, gyp: 20, script: 5_000_000 };
/** Whatever builds with a binding.gyp runs the commands in it. */
const USES_GYP = /^(?:node-gyp|node-gyp-build.*|node-pre-gyp|prebuild-install|prebuildify|prebuild|cmake-js)$/u;
/** Modules of Node.js that get at nothing outside of the program. */
const HARMLESS = /^(?:node:)?(?:path|url|util|assert|events|querystring|punycode|string_decoder|buffer|timers|console|tty|perf_hooks|stream|zlib|os|constants|async_hooks)(?:\/\w+)?$/u;
/** Ways to get at something outside that no import shows, or that only running it would tell. */
const RESTLESS = /\brequire\s*\(\s*(?!["'][^"']*["']\s*\))|\bimport\s*\(\s*(?!["'][^"']*["']\s*\))|\b(?:eval|fetch|WebSocket|EventSource|XMLHttpRequest|sendBeacon|createRequire|getBuiltinModule|mainModule|dlopen|binding|_load|_compile|constructor|Reflect|WebAssembly)\b|\bFunction\s*\(|\b_0x[0-9a-f]{3}|\bprocess\s*\[|\bglobal(?:This)?\s*\[/u;

interface Package {
  name: string; sha256: string; format: 'directory' | 'vsix';
  /** Files of it that can't be read here, only listed. */
  beside?: readonly { path: string; bytes: number }[] | undefined;
  /** It was where only packages are: in npm's own archive, or among those that npm installed. */
  isSure?: boolean | undefined;
  /** The name that npm put it under. */
  installedAs?: string | undefined;
}
interface Install { when: NpmInfo['installs'][number]['when']; command: string; shown: string; isNpms: boolean; parts: Parts; /** Scripts that run then, those in the command and what they load. */ loads: string[] }
interface Starts { installs: Install[]; entries: { name: string; files: string[] }[]; commands: { name: string; file: string }[] }

const origin = (basis: string): Origin => ({ source: 'studio-heuristic', heuristic: FIRST_LOOK, basis });
const seenAt = (at: Range, how: Pick<Evidence, 'state' | 'confidence' | 'authority'> = { state: 'inferred', confidence: 'high', authority: 'studio-heuristic' }): Evidence => ({ ...how, extractor: FIRST_LOOK, location: { kind: 'source-range', ...at }, limitations: how.state === 'observed' ? [] : ['Read from the code. It doesn’t show that this runs.'] });

/** Null when it isn't one. An app made with Electron has a package.json that looks the same, and gets its own kind of map. */
export async function npmLook(files: ListedFiles, app: Package, how: Reading = {}): Promise<StudioProject | null> {
  const written = await files.read('package.json');
  const own = files.list().map((f) => f.path).filter((p) => !/(?:^|\/)node_modules\//u.test(p));
  const paths = new Set([...own, ...(app.beside ?? []).map((f) => f.path)]);
  const manifest = written === null ? null : readNpmManifest(written, paths, app.isSure);
  if (!manifest || written === null) return null;
  const pack = await new Packed(files, own, paths, manifest).open();
  const { shelf, more, all } = pack;
  const entries = manifest.entries.flatMap(({ name, files: named }) => { const found = [...new Set(named.flatMap((f) => shelf.script('package.json', f) ?? []))]; return found.length ? [{ name, files: found }] : []; });
  const commands = manifest.commands.flatMap(({ name, file }) => { const to = shelf.script('package.json', file); return to ? [{ name, file: to }] : []; });
  const installs: Install[] = [];
  for (const i of manifest.installs) installs.push(await pack.install(i));

  const starts = [...new Set([...installs.flatMap((i) => i.loads), ...entries.flatMap((e) => e.files), ...commands.map((c) => c.file)])];
  let loaded: Loaded | null = null;
  let onIt: OnComputer[] = [];
  let isApp = false;
  let calm = new Set<Install>();
  const project = await firstLook(all, app, {
    ...how, tells: TELLS, scripts: more, starts: new Set(starts), find: (from, path) => shelf.script(from, path), isWatched: true,
    onFound: (finder) => {
      // A project that nobody said is for others can be an app made with Electron.
      isApp = !app.isSure && !installs.length && (finder.windows.length > 0 || finder.bridges.length > 0 || finder.found.some((f) => f.sink.what === 'message' && !f.sink.by));
      if (isApp) return;
      loaded = loadedFrom(starts, shelf.scripts, finder, (from, path) => shelf.script(from, path));
      if (loaded) keepOnly(finder, loaded.files);
      onIt = onComputer(finder);
      const running = new Running(finder, shelf);
      calm = running.installs(installs);
      running.rest(entries, commands);
      finder.events.push(...running.events);
    },
    adds: (made) => (isApp ? made : withPackage(made, app.installedAs && app.installedAs !== manifest.name ? { ...manifest, as: app.installedAs } : manifest, written, { installs, entries, commands }, onIt, loaded, calm)),
  });
  return project && (isApp ? project : { ...project, findings: project.findings.filter((f) => f.category !== 'ipc' && (EDITOR_FINDING_CATEGORIES as readonly string[]).includes(f.category)) });
}

/** The files of a package, as Node.js finds them, with the code that's only written in its package.json next to them. */
class Packed {
  /** Read as scripts though their names don't say so. */
  readonly more = new Set<string>();
  shelf!: Shelf;
  private readonly inline = new Map<string, string>();
  /** All of its files, and the code that's in install commands. */
  readonly all: ListedFiles;
  constructor(private readonly files: ListedFiles, private readonly own: readonly string[], private readonly paths: ReadonlySet<string>, private readonly m: NpmManifest) {
    this.all = {
      list: () => [...files.list(), ...[...this.inline].map(([path, code]) => ({ path, bytes: code.length, beside: false }))],
      read: async (path) => this.inline.get(path) ?? files.read(path),
    };
  }

  async open(): Promise<this> {
    // A folder can have a package.json that says which file it is.
    const mains = new Map<string, string>(this.m.main === null ? [] : [['', this.m.main]]);
    for (const path of this.own.filter((p) => p.endsWith('/package.json')).slice(0, 300)) { try { const { main } = JSON.parse(await this.files.read(path) ?? '') as { main?: unknown }; if (typeof main === 'string') mains.set(path.slice(0, -'/package.json'.length), main); } catch { /* it says nothing */ } }
    this.shelf = new Shelf(this.paths, new Set(this.own.filter((p) => /\.[cm]?js$/iu.test(p))), mains);
    // Commands are often files without an ending. The first line says what they are.
    for (const { file } of this.m.commands) { const it = this.shelf.find('package.json', file); if (it && !it.isScript && /^#!.*\bnode\b/u.test((await this.files.read(it.path) ?? '').slice(0, 200))) this.take(it.path); }
    return this;
  }
  private take(path: string): void { this.more.add(path); this.shelf.scripts.add(path); }
  /** Node.js reads a file as JavaScript whatever it ends in, unless that's one of three. */
  private async isScript(path: string): Promise<boolean> {
    if (this.shelf.scripts.has(path) || this.inline.has(path)) return true;
    if (/\.(?:json|node|wasm)$/iu.test(path)) return false;
    const text = await this.files.read(path);
    if (text === null || text.length > MOST.script || text.slice(0, 2_000).includes('\0')) return false;
    this.take(path);
    return true;
  }
  private write(name: string, code: string): string { this.inline.set(name, code); this.take(name); return name; }

  /** What one of the install scripts comes down to: its files with all that they load, programs, and what couldn't be read. */
  async install({ when, command, runs, isNpms }: NpmManifest['installs'][number]): Promise<Install> {
    const around = { find: (folder: string, path: string) => this.shelf.find(`${folder}x`, path), scripts: this.m.scripts };
    const parts = partsOf(command, around);
    // What stands in a binding.gyp to be run is run by whatever builds with it.
    if (isNpms || parts.programs.some((p) => USES_GYP.test(p))) for (const path of [...this.paths].filter((p) => /\.gypi?$/iu.test(p)).slice(0, MOST.gyp)) {
      const text = await this.files.read(path);
      if (text === null) { parts.unread.push(path); continue; }
      for (const line of commandsInGyp(text)) { const of = partsOf(line, around); for (const key of ['files', 'code', 'programs', 'unread'] as const) for (const x of of[key]) if (!parts[key].includes(x)) parts[key].push(x); }
    }
    const first = parts.code.map((code, i) => this.write(`package.json (${when}${i ? ` ${i + 1}` : ''}).js`, code));
    const loads: string[] = [];
    const unread = new Set(parts.unread);
    const waiting = [...parts.files, ...first];
    for (const path of waiting) {
      if (loads.includes(path) || unread.has(path)) continue;
      if (loads.length >= MOST.followed) { unread.add('more files than this map follows'); break; }
      if (!await this.isScript(path)) { if (!/\.json$/iu.test(path)) unread.add(path); continue; }
      loads.push(path);
      const code = await this.all.read(path);
      if (code === null || code.length > MOST.script) { unread.add(path); continue; }
      for (const written of namedIn(code)) { const it = this.shelf.find(path, written); if (it) waiting.push(it.path); }
    }
    return { when, command, shown: runs.length <= 200 ? runs : command, isNpms, parts: { ...parts, files: [...parts.files.filter((p) => loads.includes(p)), ...first], unread: [...unread].slice(0, MOST.unread) }, loads };
  }
}
/** The files next to it that a script asks for by name. */
function namedIn(code: string): string[] {
  const found = new Set<string>();
  for (const m of code.matchAll(/\b(?:require|import)\s*\(\s*(["'`])(\.{1,2}\/?[^"'`$\n]{0,300})\1|\b(?:from|import)\s*(["'])(\.{1,2}\/[^"'\n]{1,300})\3/gu)) found.add((m[2] ?? m[4])!);
  return [...found].slice(0, 2_000);
}

/** Without what was found in scripts that nothing loads. */
function keepOnly(finder: Finder, files: ReadonlySet<string>): void {
  const lists: { at: Range }[][] = [finder.found, finder.unnamed, finder.used, finder.loads, finder.named, finder.windows, finder.pages, finder.bridges, finder.bridgeCalls];
  for (const list of lists) keepIf(list, (x) => files.has(x.at.file));
  keepIf(finder.files, (f) => files.has(f.path));
}

/** What runs, and when: by being installed, loaded, started as a command, or called. */
class Running {
  readonly events: Finder['events'] = [];
  private readonly read: Map<string, JsFile>;
  private readonly doing: Doing;
  constructor(private readonly finder: Finder, private readonly shelf: Shelf) {
    this.read = new Map(finder.files.map((f) => [f.path, f]));
    this.doing = new Doing(finder.values);
  }
  private readonly resolve = (from: JsFile, specifier: string): JsFile | null => { const path = this.shelf.script(from.path, specifier); return path === null ? null : this.read.get(path) ?? null; };

  /** Gives back those of which every bit was read, with nothing in it that gets at anything outside. */
  installs(all: readonly Install[]): Set<Install> {
    const calm = new Set<Install>();
    for (const i of all) {
      for (const file of i.parts.files) { const with_ = this.file(i.when, file, false); for (const f of with_) if (!i.loads.includes(f.path)) i.loads.push(f.path); }
      const code = i.loads.map((p) => this.read.get(p));
      if (!i.parts.unread.length && !i.parts.programs.length && code.every((f) => f !== undefined && !RESTLESS.test(f.code) && f.loads.every((l) => /^\.{1,2}(?:\/|$)/u.test(l.specifier) || HARMLESS.test(l.specifier)))) calm.add(i);
    }
    return calm;
  }
  rest(entries: Starts['entries'], commands: Starts['commands']): void {
    for (const { name, file } of commands) this.file(`run:${name}`, file, false);
    const main = entries.find((e) => e.name === '.') ?? entries[0];
    // It can come in several forms, and each of them runs its own code.
    for (const file of main?.files ?? []) this.file('load', file, true);
    const first = main && this.read.get(main.files[0]!);
    if (!first) return;
    // What it gives to whoever loads it.
    const given = this.finder.values.exportsOf(first);
    const calls = [...(given.t === 'function' ? [['', given] as const] : []), ...this.finder.values.entriesOf(given)?.all ?? []];
    for (const [name, value] of calls.slice(0, MOST.calls)) if (value?.t === 'function' && (name === '' || /^[\w$]{1,80}$/u.test(name))) {
      const at = value.file.place(value.node.start);
      this.events.push({ name: `call:${name}`, at: { file: value.file.path, start: at, end: at }, handler: { node: value.node, file: value.file } });
    }
  }
  /** One file from its top, with all that's loaded and started along with it. */
  private file(name: string, path: string, isAsked: boolean): JsFile[] {
    const first = this.read.get(path);
    if (!first) return [];
    const all = new Set(this.doing.loadedWith(first, this.resolve, isAsked));
    if (!isAsked) for (const f of all) for (const started of this.startedBy(f)) for (const more of this.doing.loadedWith(started, this.resolve)) all.add(more);
    const [, ...also] = [...all].map((f): Code => ({ node: f.top, file: f }));
    const start = { line: 1, column: 0 };
    this.events.push({ name, at: { file: path, start, end: start }, handler: { node: first.top, file: first, ...(isAsked ? { isAsked: true as const } : {}), ...(also.length ? { also } : {}) } });
    return [...all];
  }
  /** Scripts of its own that a file starts apart from itself: `fork('./server.js')`, `spawn(process.execPath, [join(__dirname, 'x.js')])`. */
  private startedBy(file: JsFile): JsFile[] {
    const found: JsFile[] = [];
    if (!/\b(?:child_process|Worker|execa|cross-spawn)\b/u.test(file.code)) return found;
    for (const { node, scope } of file.calls) {
      const value = this.finder.values.of(called(node as Js).callee, scope, file);
      if (!(value?.t === 'outside' && /^(?:child_process|worker_threads|execa|cross-spawn)$/u.test(value.module)) && !(value?.t === 'page' && value.path.join('.') === 'Worker')) continue;
      for (const [, name] of file.code.slice(node.start, Math.min(node.end, node.start + 2_000)).matchAll(/["'`]\/?((?:[\w@.-]+\/)*[\w@.-]+(?:\.[cm]?js)?)["'`]/gu)) { const to = this.resolve(file, `./${name!}`); if (to) found.push(to); }
    }
    return found;
  }
}

function withPackage(project: StudioProject, m: NpmManifest, written: string, { installs, entries, commands }: Starts, onIt: readonly OnComputer[], loaded: Loaded | null, calm: ReadonlySet<Install>): StudioProject {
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
  const computer = () => {
    const known = [...nodes.values()].find((n) => n.kind === 'external-module' && n.specifier === 'computer');
    return known?.id ?? add({ id: 'external-module:computer', kind: 'external-module', label: 'the computer', specifier: 'computer', resolution: 'external', evidence: [], origin: origin('The code does something that any program could do.') });
  };
  for (const i of installs) {
    const { when, command, shown, isNpms, parts, loads } = i;
    const said = isNpms ? inManifest('name', m.name) : inManifest(when, command);
    const basis = isNpms ? 'It has a binding.gyp and says nothing else, so npm compiles it.' : 'package.json has this command for npm to run.';
    const ids = parts.files.map((file) => `event:${when}@${file}`).filter((id) => nodes.has(id));
    for (const id of ids) { const n = nodes.get(id)!; nodes.set(id, { ...n, label: shown, evidence: [said], origin: origin(basis) }); }
    if (!ids.length) ids.push(add({ id: `event:${when}@package.json`, kind: 'external-member', label: shown, name: when, declaringType: null, parameterTypes: [], returnType: null, feature: 'events', evidence: [said], origin: origin(basis) }));
    for (const file of parts.files) link(files.get(file), 'references', ids[0]!, said, basis);
    for (const name of parts.programs) link(ids[0], 'calls', add({ id: `program:${name}`, kind: 'external-module', label: name, specifier: `program:${name}`, resolution: 'external', evidence: [said], origin: origin(`package.json has npm run “${name}”.`) }), said, basis, { member: 'npm' });
    // Whatever these files have in them about keys is part of what runs then.
    for (const { member, of, at } of onIt) if (loads.includes(at.file) && (member === 'secret place' || member === 'scrambled' || member === 'download and run')) { const what = of === null ? member : `${member}(${of})`; link(ids[0], 'calls', computer(), seenAt(at), 'A file that runs then has this in it.', { member: what }, what); }
    for (const line of [command, shown, ...Object.values(m.scripts).filter((s) => shown.includes(s))]) { const it = DOWNLOADS_AND_RUNS.exec(line); if (it) { link(ids[0], 'calls', computer(), said, 'package.json has this in it.', { member: 'download and run' }, 'download and run'); break; } }
  }
  for (const [key, all] of [['bin', commands.map(({ name }) => [`run:${name}`, name])], ['main', [['load', m.name]]]] as const) for (const [event, name] of all) for (const [id, n] of nodes) if (n.kind === 'external-member' && n.name === event) nodes.set(id, { ...n, label: name!, evidence: [inManifest(key === 'bin' ? name! : written.includes('"exports"') ? 'exports' : key, '')], origin: origin('package.json names the file.') });
  for (const [id, n] of nodes) if (n.kind === 'external-member' && n.name.startsWith('call:')) nodes.set(id, { ...n, label: `${n.name.slice('call:'.length) || m.name}()`, origin: origin('Code that loads the package gets this function.') });

  for (const { member, of, at } of onIt.slice(0, MOST.found)) { const what = of === null ? member : `${member}(${of})`; link(files.get(at.file), 'calls', computer(), seenAt(at), 'The code has this in it.', { member: what }, what); }

  const npm: NpmInfo = {
    installs: installs.map((i) => {
      const loads = i.loads.filter((f) => !i.parts.files.includes(f));
      return { when: i.when, command: i.shown, ...(i.shown === i.command ? {} : { as: i.command }), files: i.parts.files, ...(loads.length ? { loads } : {}), ...(i.parts.unread.length ? { unread: i.parts.unread } : {}), ...(calm.has(i) ? { isCalm: true as const } : {}), ...(i.isNpms ? { isNpms: true as const } : {}) };
    }),
    commands, entries: entries.map(({ name, files: [file, ...others] }) => ({ name, file: file!, ...(others.length ? { others } : {}) })),
    needs: m.needs, optional: m.optional, peers: m.peers, ...(m.elsewhere.length ? { elsewhere: m.elsewhere } : {}), ...(m.as ? { installedAs: m.as } : {}),
  };
  const about = { ...project.target.about, productName: m.name, ...(m.description ? { description: m.description } : {}), ...(m.author ? { author: m.author } : {}), ...(m.license ? { license: m.license } : {}) };
  return { ...project, target: { ...project.target, name: m.name, version: m.version || null, appKind: 'npm-package', about, ...(m.node ? { madeWith: `Node.js ${m.node}` } : {}) }, npm, nodes: [...nodes.values()], edges: [...edges.values()] };
}

/** Where `"key": "value"` is written. A key can be there twice, and only one of them has this value. */
function placeIn(json: string, key: string, value: string): [Range['start'], Range['end']] {
  const quoted = JSON.stringify(key);
  let at = -1;
  for (let i = json.indexOf(quoted), n = 0; i >= 0 && n < 200; i = json.indexOf(quoted, i + 1), n++) { if (at < 0) at = i; if (value === '' || json.slice(i, i + quoted.length + 20 + value.length * 2).includes(JSON.stringify(value).slice(1, -1).slice(0, 60))) { at = i; break; } }
  const place = (i: number) => { const before = json.slice(0, i); const line = before.split('\n').length; return { line, column: i - (before.lastIndexOf('\n') + 1) }; };
  if (at < 0) return [{ line: 1, column: 0 }, { line: 1, column: 0 }];
  const end = json.indexOf('\n', at);
  return [place(at), place(end < 0 ? json.length : Math.max(at, end - (/[,\r]/u.exec(json[end - 1] ?? '') ? 1 : 0)))];
}
