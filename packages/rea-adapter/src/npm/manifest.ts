// What a package for npm says about itself in its package.json: what's run when somebody installs it, which commands it
// adds, and what other code gets when it asks for it.
import { resolveIn } from '../js/app.js';

export type InstallStep = 'preinstall' | 'install' | 'postinstall';
export interface Install {
  when: InstallStep;
  /** As package.json has it. */
  command: string;
  /** The same with the scripts of its own that it runs written out: `npm run build` is what `build` says. */
  runs: string;
  /** npm does this by itself for a package that has something to compile and says nothing about it. */
  isNpms: boolean;
}
export interface NpmManifest {
  name: string;
  version: string;
  description: string | null;
  author: string | null;
  license: string | null;
  homepage: string | null;
  /** The versions of Node.js that it's for. */
  node: string | null;
  installs: Install[];
  commands: { name: string; file: string }[];
  /** What it can be asked for: `.` is the package itself, `./promises` a part of it. `files`: what that gives, the one for Node.js first. */
  entries: { name: string; files: string[] }[];
  /** Other packages: those that are installed with it, those it can do without, and those that whoever uses it has to have. */
  needs: string[];
  optional: string[];
  peers: string[];
}

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => v !== null && typeof v === 'object' && !Array.isArray(v);
const object = (v: unknown): Loose => (isObject(v) ? v : {});
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const of = (all: Loose, key: string): unknown => (Object.hasOwn(all, key) ? all[key] : undefined);
/** Lists in there can be as long as somebody likes. */
const MOST = { commands: 300, entries: 300, needs: 2_000, line: 4_000 };
const NAME = /^(?:@[\w.~-]{1,100}\/)?[\w.~-]{1,200}$/u;
/** What only something for others has. `npm init` writes the rest into every project. */
const FOR_OTHERS = ['exports', 'bin', 'files', 'module', 'types', 'typings', 'publishConfig', 'repository', 'peerDependencies', 'browser', 'dist', '_id'];
/** Words for the same file in several forms. Node.js takes the first that it knows. */
const FORMS = ['node', 'import', 'module', 'require', 'default'];

/** The files named for one thing that can be asked for, the one for Node.js first. */
function filesIn(v: unknown, depth = 0): string[] {
  if (typeof v === 'string') return [v];
  if (depth > 6) return [];
  if (Array.isArray(v)) return v.slice(0, 20).flatMap((x) => filesIn(x, depth + 1));
  const all = object(v);
  const keys = Object.keys(all).slice(0, 40).filter((k) => !/^types(?:$|@)/u.test(k));
  return [...FORMS.filter((k) => keys.includes(k)), ...keys.filter((k) => !FORMS.includes(k))].flatMap((k) => filesIn(all[k], depth + 1));
}
function entriesIn(m: Loose, paths: ReadonlySet<string>): { name: string; files: string[] }[] {
  const said = m['exports'];
  if (said === undefined || said === null) {
    const files = [text(m['main']) ?? 'index.js', text(m['module']), text(m['browser'])].filter((x) => x !== null);
    return [{ name: '.', files }];
  }
  const parts = isObject(said) && Object.keys(said).some((k) => k.startsWith('.')) ? Object.entries(said) : [['.', said] as const];
  const out: { name: string; files: string[] }[] = [];
  for (const [name, v] of parts.slice(0, MOST.entries)) {
    const files = [...new Set(filesIn(v))];
    const open = files.find((f) => f.includes('*'));
    if (open === undefined) { if (files.length) out.push({ name, files }); continue; }
    // `"./features/*": "./dist/features/*.js"` stands for everything in there.
    const [before, after] = [open.replace(/^\.\//u, '').split('*')[0]!, open.split('*').at(-1)!];
    for (const p of paths) if (out.length < MOST.entries && p.startsWith(before) && p.endsWith(after) && p.length > before.length + after.length) out.push({ name: name.replace('*', p.slice(before.length, p.length - after.length)), files: [p] });
  }
  return out;
}
/** `npm run build && node x.js`, with what `build` says in its place. */
function writtenOut(command: string, scripts: Loose, depth = 0): string {
  if (depth > 4 || !/\b(?:npm|pnpm|yarn|bun)\b/u.test(command)) return command;
  return command.replace(/\b(?:npm|pnpm|yarn|bun)\s+(?:run(?:-script)?\s+)?(?:-{1,2}\w[\w-]*\s+)*([\w:.-]+)/gu, (whole, name: string) => { const said = text(of(scripts, name)); return said === null || !/\brun\b/u.test(whole) && /^(?:install|ci|test|start|exec|add)$/u.test(name) ? whole : writtenOut(said.slice(0, MOST.line), scripts, depth + 1); }).slice(0, MOST.line);
}

/**
 * Null when it's the package.json of something else: a project that nobody else installs, an app made with Electron, or an
 * extension of a code editor. `paths`: the files in it. `isSure`: it was where only packages are, so nothing has to be guessed.
 */
export function readNpmManifest(json: string, paths: ReadonlySet<string>, isSure = false): NpmManifest | null {
  let m: Loose;
  try { m = object(JSON.parse(json.replace(/^\ufeff/u, ''))); } catch { return null; }
  const [name, version] = [text(m['name']), text(m['version'])];
  if (name === null || version === null || !NAME.test(name) || object(m['engines'])['vscode'] !== undefined) return null;
  const isProject = /^true$/u.test(String(m['private'])) || ['dependencies', 'devDependencies'].some((k) => object(m[k])['electron'] !== undefined) || !FOR_OTHERS.some((k) => m[k] !== undefined);
  if (isProject && !isSure) return null;
  const scripts = object(m['scripts']);
  const installs = (['preinstall', 'install', 'postinstall'] as const).flatMap((when): Install[] => { const command = text(of(scripts, when))?.slice(0, MOST.line); return command ? [{ when, command, runs: writtenOut(command, scripts), isNpms: false }] : []; });
  if (paths.has('binding.gyp') && m['gypfile'] !== false && !installs.some((i) => i.when !== 'postinstall')) installs.unshift({ when: 'install', command: 'node-gyp rebuild', runs: 'node-gyp rebuild', isNpms: true });
  const bin = typeof m['bin'] === 'string' ? { [name.split('/').at(-1)!]: m['bin'] } : object(m['bin']);
  const names = (key: string) => Object.keys(object(m[key])).filter((n) => NAME.test(n)).slice(0, MOST.needs);
  const license = text(m['license']) ?? text(object(m['license'])['type']);
  return {
    name, version, description: text(m['description']), author: text(object(m['author'])['name']) ?? text(m['author'])?.replace(/\s*[<(].*$/su, '') ?? null, license, node: text(object(m['engines'])['node']),
    homepage: text(m['homepage']) ?? text(object(m['repository'])['url']) ?? text(m['repository']), installs,
    commands: Object.entries(bin).slice(0, MOST.commands).flatMap(([n, file]) => (typeof file === 'string' && /^[\w@./-]{1,120}$/u.test(n) ? [{ name: n, file }] : [])),
    entries: entriesIn(m, paths), needs: names('dependencies').filter((n) => !Object.hasOwn(object(m['optionalDependencies']), n)), optional: names('optionalDependencies'), peers: names('peerDependencies'),
  };
}

/** The scripts of the package that a command line runs: `node ./install`, `node -e "require('./setup')"`. */
export function scriptsIn(command: string, scripts: ReadonlySet<string>): string[] {
  const words = [...command.matchAll(/(?:[^\s"'`();|&=,]+)/gu)].map(([w]) => w);
  return [...new Set(words.flatMap((w) => { const to = /^-/u.test(w) || w.length > 300 ? null : /[\\/.]/u.test(w) || scripts.has(`${w}.js`) ? resolveIn(scripts, 'package.json', w.replaceAll('\\', '/')) : null; return to === null ? [] : [to]; }))];
}
