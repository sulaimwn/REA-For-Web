// A map of an extension of VS Code, or of an editor like it, from its own files. It's JavaScript like any other, so it's
// read the way an Electron app is (first-look.ts). This adds what only these have: the commands they offer, what they wait
// for, and what they use of the editor. Nothing is run.
import { EDITOR_FINDING_CATEGORIES, type EditorInfo, type Evidence, type Origin, type StudioEdge, type StudioNode, type StudioProject } from '@rea-studio/schema';
import type { ListedFiles } from '../excerpts.js';
import { firstLook } from '../first-look.js';
import { resolveIn, type Reading } from '../js/app.js';
import { Doing } from '../js/doing.js';
import type { Finder, Range } from '../js/finder.js';
import { FIRST_LOOK } from '../reader.js';
import { keptCommands } from './kept.js';
import { loadedFrom, type Loaded } from './loaded.js';
import { readEditorManifest, type EditorManifest } from './manifest.js';
import { Uses } from './uses.js';

/** What makes a script worth reading: what it asks of the editor, and then of anything else. */
const TELLS = [/["'`]vscode["'`]|\bregisterCommand\b|\bchild_process\b/gu, /\b(?:fetch|WebSocket|require|import)\b|\bhttps?:\/\/|\bexport\b/u] as const;
const MOST = { asks: 3_000, keeps: 400 };
/** Commands that only tell the editor which of the extension's menus to show. */
const HOUSEKEEPING = /^setContext$/u;

/** `beside`: files of it that can't be read here, only listed. */
interface Extension { name: string; sha256: string; format: 'vsix' | 'directory'; beside?: readonly { path: string; bytes: number }[] | undefined }

const origin = (basis: string): Origin => ({ source: 'studio-heuristic', heuristic: FIRST_LOOK, basis });
const inManifest: Evidence = { state: 'observed', confidence: 'exact', authority: 'artifact-bytes', extractor: FIRST_LOOK, location: { kind: 'artifact-path', file: 'package.json' }, limitations: [] };
const seenAt = (at: Range): Evidence => ({ state: 'inferred', confidence: 'high', authority: 'studio-heuristic', extractor: FIRST_LOOK, location: { kind: 'source-range', ...at }, limitations: ['Read from the code. It doesn’t show that this runs.'] });

/** Null when it isn't one: its package.json names no editor. */
export async function editorLook(files: ListedFiles, app: Extension, how: Reading = {}): Promise<StudioProject | null> {
  const written = await files.read('package.json');
  const manifest = written === null ? null : await readEditorManifest(written, (path) => files.read(path));
  if (!manifest) return null;
  let uses: Uses | null = null;
  let loaded: Loaded | null = null;
  const scripts = new Set(files.list().map((f) => f.path).filter((p) => /\.[cm]?js$/iu.test(p) && !/(?:^|\/)node_modules\//u.test(p)));
  // On a computer it's `main`. For the editor's version in a browser it's another file, and some have only that.
  const named = manifest.main ?? manifest.browser;
  const entry = named === null ? null : resolveIn(scripts, 'package.json', named);
  const project = await firstLook(files, app, {
    ...how, tells: TELLS,
    onFound: (finder) => {
      loaded = entry === null ? { files: new Set(), named: [] } : loadedFrom([entry], scripts, finder);
      if (loaded) keepOnly(finder, loaded.files);
      uses = new Uses(finder).run();
      finder.events.push(...uses.listens.map(({ event, at, code }) => ({ name: event, at, handler: code })));
      // What it does as soon as the editor starts it, without anybody asking.
      const first = finder.files.find((f) => f.path === entry);
      const starts = first && finder.values.member(finder.values.exportsOf(first), 'activate');
      if (starts?.t === 'function') finder.events.push({ name: 'activate', at: { file: starts.file.path, start: starts.file.place(starts.node.start), end: starts.file.place(starts.node.start) }, handler: { node: starts.node, file: starts.file } });
      // Nothing has to be guessed for a command that's handed over with its function. `() => command.execute()` says nothing, though.
      const doing = new Doing(finder.values);
      const known = new Set(finder.found.flatMap((f) => (f.sink.what === 'message' && f.sink.operation === 'handle' && f.handler && (f.handler.node.end - f.handler.node.start > 200 || doing.of(f.handler, new Map()).length) ? [f.text] : [])));
      const kept = keptCommands(finder.files, finder.values, new Set(manifest.commands.map((c) => c.id).filter((id) => !known.has(id))));
      finder.found.push(...kept.map(({ name, at, code }) => ({ sink: { what: 'message' as const, side: 'main' as const, operation: 'handle' as const, by: 'commands.registerCommand' }, text: name, at, helper: null, bridge: null, member: null, handler: code, isKept: true as const })));
    },
    adds: (made) => withEditor(made, manifest, uses, entry, loaded),
  });
  return project && { ...project, findings: project.findings.filter((f) => (EDITOR_FINDING_CATEGORIES as readonly string[]).includes(f.category)) };
}

/** Without what was found in scripts that nothing loads. */
function keepOnly(finder: Finder, files: ReadonlySet<string>): void {
  const lists: { at: Range }[][] = [finder.found, finder.unnamed, finder.used, finder.loads, finder.named, finder.windows, finder.pages, finder.bridges, finder.bridgeCalls];
  for (const list of lists) list.splice(0, list.length, ...list.filter((x) => files.has(x.at.file)));
  finder.files.splice(0, finder.files.length, ...finder.files.filter((f) => files.has(f.path)));
}

function withEditor(project: StudioProject, m: EditorManifest, uses: Uses | null, entry: string | null, loaded: Loaded | null): StudioProject {
  const nodes = new Map(project.nodes.map((n) => [n.id, n]));
  const edges = new Map(project.edges.map((e) => [e.id, e]));
  const files = new Map(project.nodes.flatMap((n) => (n.kind === 'file' && n.path ? [[n.path, n.id] as const] : [])));
  const add = (n: StudioNode): string => { if (!nodes.has(n.id)) nodes.set(n.id, n); return n.id; };
  const link = (file: string, relation: StudioEdge['relation'], target: string, at: Range, basis: string, details: StudioEdge['details'], tell: string) => {
    const [source, id] = [files.get(file), `${FIRST_LOOK}:${file}:${relation}:${target}:${tell}`];
    if (source && !edges.has(id)) edges.set(id, { id, source, target, relation, evidence: seenAt(at), origin: origin(basis), details });
  };

  // A package of Node.js starts at index.js when it names nothing. The editor runs only what's named.
  for (const [id, n] of nodes) if (n.kind === 'process' && n.role === 'main') nodes.delete(id);
  if (entry !== null) add({ id: `main:${entry}`, kind: 'process', label: entry, role: 'main', path: entry, declaredPath: m.main ?? m.browser ?? entry, mechanism: m.main === null ? 'editor:browser' : 'editor:main', evidence: [inManifest], origin: origin(`package.json names it as the file that the editor ${m.main === null ? 'in a browser ' : ''}starts.`) });
  for (const { from, to, at } of loaded?.named ?? []) { const target = files.get(to); if (target) link(from, 'references', target, at, 'The code names this file.', {}, ''); }

  const channels = new Map(project.nodes.flatMap((n) => (n.kind === 'ipc-channel' && n.channel !== null ? [[n.channel, n.id] as const] : [])));
  for (const { id } of m.commands) if (!channels.has(id)) add({ id: `command:${id}`, kind: 'ipc-channel', label: id, channel: id, channelExpression: null, resolution: 'literal', usages: [], evidence: [inManifest], origin: origin('package.json offers it as a command.') });
  const quiet = new Set([...channels].flatMap(([name, id]) => (HOUSEKEEPING.test(name) ? [id] : [])));
  for (const id of quiet) nodes.delete(id);
  for (const [id, e] of edges) if (quiet.has(e.source) || quiet.has(e.target)) edges.delete(id);

  for (const n of nodes.values()) if (n.kind === 'ipc-channel' || n.kind === 'ipc-handler') nodes.set(n.id, { ...n, isCommand: true });

  const outside = (module: string, at: Range): string => [...nodes.values()].find((n) => n.kind === 'external-module' && n.specifier === module)?.id
    ?? add({ id: `external-module:${module}`, kind: 'external-module', label: module === 'computer' ? 'the computer' : module, specifier: module, resolution: 'external', evidence: [seenAt(at)], origin: origin(module === 'computer' ? 'The code does something that any program could do.' : `The code uses ${module}.`) });
  const counts = new Map<string, number>();
  for (const { on, member, of, at } of uses?.asks ?? []) {
    const n = (counts.get(at.file) ?? 0) + 1;
    counts.set(at.file, n);
    const what = of === null ? member : `${member}(${of})`;
    if (n <= MOST.asks || on === 'computer') link(at.file, 'calls', outside(on === 'editor' ? 'vscode' : 'computer', at), at, on === 'editor' ? `The code uses ${member} of the editor.` : `The code has this in it.`, { member: what }, what);
  }
  for (const { name, as, at } of (uses?.keeps ?? []).slice(0, MOST.keeps)) {
    const mechanism = as === 'secret' ? 'context.secrets' : 'context.globalState';
    const id = add({ id: `kept:${as}:${name}`, kind: 'storage', label: name, storageKind: as === 'secret' ? 'editor-secret' : 'editor-state', name, mechanism, evidence: [seenAt(at)], origin: origin(`The code keeps “${name}” with ${mechanism}.`) });
    link(at.file, 'persists_to', id, at, `The code keeps “${name}” with ${mechanism}.`, { mechanism }, '');
  }

  // Whose account it is, or which view: the calls that a command leads to are the ones that were looked at above.
  const given = new Map((uses?.asks ?? []).flatMap(({ member, of, at }) => (of === null ? [] : [[`${at.file}:${at.start.line}:${at.start.column}`, `${member}(${of})`] as const])));
  for (const [id, e] of edges) {
    const at = e.evidence.location;
    const more = e.relation === 'calls' && at?.kind === 'source-range' ? given.get(`${at.file}:${at.start.line}:${at.start.column}`) : undefined;
    if (more && e.details.member && more.startsWith(`${e.details.member}(`)) edges.set(id, { ...e, details: { ...e.details, member: more } });
  }

  const editor: EditorInfo = { ...(entry === null && (m.main ?? m.browser) !== null ? { lost: (m.main ?? m.browser)! } : {}), engine: m.engine, starts: m.starts, commands: m.commands, brings: m.brings.map((b) => ({ kind: b.kind, names: b.names.slice(0, 200) })), settings: m.settings, needs: m.needs, pack: m.pack, untrusted: m.untrusted, uninstall: m.uninstall };
  const about = { ...project.target.about, productName: m.name, ...(m.description ? { description: m.description } : {}), ...(m.author ? { author: m.author } : {}) };
  return { ...project, target: { ...project.target, name: m.id, version: m.version, appKind: 'editor-extension', about, madeWith: `VS Code ${m.engine}` }, editor, nodes: [...nodes.values()], edges: [...edges.values()] };
}
