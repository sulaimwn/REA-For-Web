// What a package for npm says about itself in its package.json: what's run when somebody installs it, which commands it
// adds, and what other code gets when it asks for it.
export type InstallStep = 'preinstall' | 'install' | 'postinstall';
export interface Install {
  when: InstallStep;
  /** As package.json has it, with each run of blanks as one: a thousand of them would push the rest out of sight. */
  command: string;
  /** What that comes down to when it only runs another script of its own: for `npm run build`, what `build` says. */
  runs: string;
  /** npm does this by itself for a package that has something to compile and says nothing about it. */
  isNpms: boolean;
}
export interface NpmManifest {
  /** The name that npm put it under, where the package calls itself something else. */
  as?: string;
  name: string;
  version: string;
  description: string | null;
  author: string | null;
  license: string | null;
  homepage: string | null;
  /** What it is itself, when that isn't told by `exports`. */
  main: string | null;
  /** Its scripts by name. */
  scripts: Record<string, string>;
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
  /** Those that npm gets from somewhere else than its own registry, with where that is. */
  elsewhere: { name: string; from: string }[];
}

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => v !== null && typeof v === 'object' && !Array.isArray(v);
const object = (v: unknown): Loose => (isObject(v) ? v : {});
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
/** Lists in there can be as long as somebody likes. */
const MOST = { commands: 300, entries: 300, needs: 2_000, scripts: 2_000 };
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
/** `npm run build` alone is what `build` says. */
function behind(command: string, scripts: Readonly<Record<string, string>>): string {
  const seen = new Set<string>();
  for (let line = command; ;) {
    const name = /^(?:npm|pnpm|yarn|bun) (?:-{1,2}[\w-]+ )*(?:run(?:-script)? )?(?:-{1,2}[\w-]+ )*([\w:.-]+)$/u.exec(line)?.[1];
    if (name === undefined || seen.has(name) || !Object.hasOwn(scripts, name) || (/^(?:npm|bun)\b/u.test(line) && !/ run/u.test(line))) return line;
    seen.add(name);
    line = scripts[name]!;
  }
}
/** A git repository, an address, or a file, instead of a version. `npm:other@1` is another package of the registry. */
const ELSEWHERE = /^(?!npm:|workspace:|catalog:)(?:[\w+.-]+:|[\w.-]+\/[\w.-]+(?:#|$)|[\w.-]+@[\w.-]+:)/iu;

/** One in npm's own folder: `folder` is the name that npm put it under, and there's always something to say of it. */
export function installedManifest(json: string, paths: ReadonlySet<string>, folder: string): NpmManifest {
  const m = readNpmManifest(json, paths, true) ?? { ...readNpmManifest('{"name":"x","version":""}', new Set(), true)!, name: folder, version: '', entries: [] };
  return m.name === folder ? m : { ...m, as: folder };
}

/**
 * Null when it's the package.json of something else: a project that nobody else installs, an app made with Electron, or an
 * extension of a code editor. `paths`: the files in it. `isSure`: it was where only packages are, so nothing has to be guessed.
 */
export function readNpmManifest(json: string, paths: ReadonlySet<string>, isSure = false): NpmManifest | null {
  let m: Loose;
  try { m = object(JSON.parse(json.replace(/^\ufeff/u, ''))); } catch { return null; }
  const [name, version] = [text(m['name']), text(m['version'])];
  // Whatever npm installed is a package, whatever it says or doesn't say of itself.
  if (name === null || !NAME.test(name) || (!isSure && (version === null || object(m['engines'])['vscode'] !== undefined))) return null;
  const isProject = /^true$/u.test(String(m['private'])) || ['dependencies', 'devDependencies'].some((k) => object(m[k])['electron'] !== undefined) || !FOR_OTHERS.some((k) => m[k] !== undefined);
  if (isProject && !isSure) return null;
  const scripts = Object.fromEntries(Object.entries(object(m['scripts'])).slice(0, MOST.scripts).flatMap(([k, v]) => { const said = text(v)?.replace(/\s+/gu, ' '); return said ? [[k, said]] : []; }));
  const installs = (['preinstall', 'install', 'postinstall'] as const).flatMap((when): Install[] => { const command = Object.hasOwn(scripts, when) ? scripts[when]! : null; return command ? [{ when, command, runs: behind(command, scripts), isNpms: false }] : []; });
  // npm asks the disk for it, and on Windows and most Macs that doesn't mind capitals.
  if ([...paths].some((p) => p.toLowerCase() === 'binding.gyp') && m['gypfile'] !== false && !installs.some((i) => i.when !== 'postinstall')) installs.unshift({ when: 'install', command: 'node-gyp rebuild', runs: 'node-gyp rebuild', isNpms: true });
  // Instead of a list there can be a folder with all of them.
  const inFolder = m['bin'] === undefined ? text(object(m['directories'])['bin'])?.replace(/^\.\/|\/+$/gu, '') : undefined;
  const bin = typeof m['bin'] === 'string' ? { [name.split('/').at(-1)!]: m['bin'] } : inFolder ? Object.fromEntries([...paths].flatMap((p) => (p.startsWith(`${inFolder}/`) && !p.slice(inFolder.length + 1).includes('/') ? [[p.slice(inFolder.length + 1), p]] : []))) : object(m['bin']);
  const names = (key: string) => Object.keys(object(m[key])).filter((n) => NAME.test(n)).slice(0, MOST.needs);
  const license = text(m['license']) ?? text(object(m['license'])['type']);
  return {
    name, version: version ?? '', description: text(m['description']), author: text(object(m['author'])['name']) ?? text(m['author'])?.split(/[<(]/u)[0]!.trim() ?? null, license, scripts, main: text(m['main']), node: text(object(m['engines'])['node']),
    homepage: text(m['homepage']) ?? text(object(m['repository'])['url']) ?? text(m['repository']), installs,
    commands: Object.entries(bin).slice(0, MOST.commands).flatMap(([n, file]) => (typeof file === 'string' && /^[\w@./-]{1,120}$/u.test(n) ? [{ name: n, file }] : [])),
    entries: entriesIn(m, paths), needs: names('dependencies').filter((n) => !Object.hasOwn(object(m['optionalDependencies']), n)), optional: names('optionalDependencies'), peers: names('peerDependencies'),
    elsewhere: ['dependencies', 'optionalDependencies'].flatMap((key) => Object.entries(object(m[key])).slice(0, MOST.needs).flatMap(([n, v]) => (typeof v === 'string' && NAME.test(n) && ELSEWHERE.test(v.trim()) ? [{ name: n, from: v.trim().slice(0, 300) }] : []))),
  };
}
