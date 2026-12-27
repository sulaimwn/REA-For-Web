// Node only: finds the app in a folder on this computer, by the same rules as for a folder that's dropped on the site.
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';
import { appsIn, enginesIn, releasesOf, restOf, type Disk, type Entry, type Home, type Opened } from './app-finder.js';
import { fileSource, openListed } from './app-files.js';
import { readEditorManifest, type EditorManifest } from './editor/manifest.js';
import { readManifest, type Manifest } from './extension/manifest.js';
import { installedManifest, readNpmManifest, type NpmManifest } from './npm/manifest.js';
import type { Around } from './around.js';

interface OnDisk extends Entry { readonly path: string }
interface OpenFile extends Opened { readonly path: string }
export interface FoundApp {
  /** The archive with the app's code, the folder with it, or a program. */
  path: string;
  /** The folder it's installed in, with Electron and whatever else it brought along. Null for one that lies somewhere by itself. */
  home: Home<OnDisk> | null;
  /** It's an extension of a browser or of a code editor, or a package for npm. `isSure`: a package that lies where npm puts them. */
  isExtension?: true;
  isSure?: true;
  /** The name that npm put a package under. */
  installedAs?: string;
}
/** Several apps are in the folder, and only whoever asked knows which one is meant. */
export class SeveralApps extends Error { override name = 'SeveralApps'; constructor(readonly apps: readonly string[]) { super(`Several apps are in there: ${apps.join(', ')}. Give the folder of one of them.`); } }

const disk: Disk<OnDisk, OpenFile> = {
  list: async (dir) => (await readdir(dir.path, { withFileTypes: true })).map((e) => ({ name: e.name, isFile: e.isFile(), isDirectory: e.isDirectory(), path: join(dir.path, e.name) })),
  open: async ({ path }) => { const { size, mtimeMs } = await stat(path); return { size, lastModified: mtimeMs, path }; },
  text: ({ path }) => readFile(path, 'utf8'),
  manifest: async ({ path }) => { const files = await openListed(path); try { return await files.read('package.json') ?? ''; } finally { await files.close(); } },
};
const at = (path: string): OnDisk => ({ name: basename(path), isFile: false, isDirectory: true, path });

export type Told = Manifest | EditorManifest | NpmManifest;
/** npm puts packages into folders of this name, those of one owner into one more, and what it sends around into `package`. */
const putAs = (dir: string): string | undefined => /(?:^|[\\/])node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/@][^\\/]*)$/u.exec(dir)?.[1]!.replace('\\', '/');
/** What an extension of a browser or an editor, or a package for npm, says of itself. Null for any other folder. */
async function extensionIn(dir: string, isSure = putAs(dir) !== undefined): Promise<Told | null> {
  const text = (path: string) => readFile(join(dir, path), 'utf8').catch(() => null);
  if (isSure) { const own = await text('package.json'); if (own !== null) return readNpmManifest(own, await namesIn(dir), true); }
  const written = await text('manifest.json');
  const found = written === null ? null : await readManifest(written, text);
  const project = found ? null : await text('package.json');
  const forEditor = found ?? (project !== null && project.includes('"vscode"') ? await readEditorManifest(project, text) : null);
  return forEditor ?? (project === null ? null : readNpmManifest(project, await namesIn(dir)));
}
const namesIn = async (dir: string) => new Set((await disk.list(at(dir))).map((e) => e.name));
/**
 * All the packages of a project, by the folders that npm put them in. What one says of itself doesn't matter for that:
 * any of them can claim another one's name. npm puts some into the folder of another one, and pnpm all into one of its own.
 */
async function packagesIn(root: string): Promise<Awaited<ReturnType<typeof extensionsIn>>> {
  const folders = async (dir: string) => (await disk.list(at(dir)).catch(() => [])).filter((e) => e.isDirectory);
  const found = new Map<string, Awaited<ReturnType<typeof extensionsIn>>[number]>();
  const waiting = [root];
  for (const folder of waiting) for (const e of await folders(folder)) {
    if (e.name === '.pnpm') { for (const inner of await folders(e.path)) waiting.push(join(inner.path, 'node_modules')); continue; }
    // The links that pnpm puts next to it are no folders, so nothing comes up twice.
    if (e.name.startsWith('.')) continue;
    for (const dir of e.name.startsWith('@') ? await folders(e.path) : [e]) {
      const name = putAs(dir.path)!;
      const written = await readFile(join(dir.path, 'package.json'), 'utf8').catch(() => null);
      if (written !== null) found.set(dir.path, { name, path: dir.path, at: relative(root, dir.path).split(sep).join('/'), manifest: installedManifest(written, await namesIn(dir.path), name) });
      if ((await folders(dir.path)).some((x) => x.name === 'node_modules')) waiting.push(join(dir.path, 'node_modules'));
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}
/** An editor keeps each version of each one in a folder of its own: `publisher.name-1.2.3`. */
const IN_AN_EDITOR = /^[\w-]+\.[\w.-]+-\d+\.\d+/u;
async function editorExtensionsIn(root: string): Promise<Awaited<ReturnType<typeof extensionsIn>>> {
  const all = await disk.list(at(root));
  const theirs = /^\.[\w-]+$/u.test(basename(root)) ? all.find((e) => e.isDirectory && e.name === 'extensions') : undefined;
  if (theirs) return editorExtensionsIn(theirs.path);
  if (!/^extensions$/iu.test(basename(root)) && !all.some((e) => (e.isFile && e.name === 'extensions.json') || (e.isDirectory && IN_AN_EDITOR.test(e.name)))) return [];
  const newest = new Map<string, Awaited<ReturnType<typeof extensionsIn>>[number]>();
  for (const dir of all.filter((e) => e.isDirectory && !e.name.startsWith('.')).sort((a, b) => b.name.localeCompare(a.name, 'en', { numeric: true }))) {
    const manifest = await extensionIn(dir.path);
    if (manifest && 'engine' in manifest && !newest.has(manifest.id)) newest.set(manifest.id, { name: manifest.name, path: dir.path, at: dir.name, manifest });
  }
  return [...newest.values()].sort((a, b) => a.name.localeCompare(b.name));
}
/** Browsers keep each extension in a folder with 32 letters for a name, and each version of it in one inside. */
const IN_A_BROWSER = /^[a-p]{32}$/u;
/** All of them in there, each in its newest version, or all the packages that npm put there. `at`: its place in the folder. */
export async function extensionsIn(folder: string): Promise<{ name: string; path: string; at: string; manifest: Told }[]> {
  const root = await realpath(folder);
  if (basename(root) === 'node_modules') return packagesIn(root);
  const inEditor = await editorExtensionsIn(root);
  if (inEditor.length) return inEditor;
  const inside = (await disk.list(at(root))).filter((e) => e.isDirectory);
  const all = IN_A_BROWSER.test(basename(root)) ? [at(root)] : inside.filter((e) => IN_A_BROWSER.test(e.name));
  return (await Promise.all(all.map(async (dir) => {
    for (const v of (await disk.list(dir)).filter((e) => e.isDirectory).sort((a, b) => b.name.localeCompare(a.name, 'en', { numeric: true }))) { const manifest = await extensionIn(v.path); if (manifest) return [{ name: manifest.name ?? dir.name, path: v.path, at: relative(root, v.path).split(sep).join('/'), manifest }]; }
    return [];
  }))).flat();
}

/** Null when there's none. Of several releases of one app it's the newest. */
export async function findAppIn(folder: string, /** It came out of npm's own archive. */ isPublished = false): Promise<FoundApp | null> {
  const root = await realpath(folder);
  // What came out of npm's archive is in a folder called `package`, if it's still in one.
  const name = putAs(root);
  const said = await extensionIn(root, name !== undefined || isPublished);
  if (said) return { path: root, home: null, isExtension: true, ...(name !== undefined || isPublished ? { isSure: true as const } : {}), ...(name === undefined ? {} : { installedAs: name }) };
  // Out of its package it's in a folder of its own.
  const inner = join(root, 'extension');
  if ((await disk.list(at(root))).some((e) => e.isFile && e.name === 'extension.vsixmanifest') && await extensionIn(inner)) return { path: inner, home: null, isExtension: true };
  const extensions = await extensionsIn(root);
  if (extensions.length > 1) throw new SeveralApps(extensions.map((e) => `${e.name} (${e.at})`));
  if (extensions[0]) return { path: extensions[0].path, home: null, isExtension: true, ...('installs' in extensions[0].manifest ? { isSure: true as const, installedAs: extensions[0].name } : {}) };
  if ((await disk.list(at(root))).some((e) => e.isFile && e.name === 'package.json')) return { path: root, home: null };
  const apps = releasesOf(await appsIn(disk, at(root)));
  if (apps.length > 1) throw new SeveralApps(apps.map(([newest]) => `${newest!.name || basename(newest!.dir.path)} (${relative(root, newest!.home?.folder.path ?? newest!.dir.path).split(sep).join('/') || '.'})`));
  const app = apps[0]?.[0];
  if (!app) return null;
  // Discord's own archive only shows its start-up screen. The rest comes along as a module.
  const isStarter = app.isArchive && app.name === 'discord' && (await scriptsIn(app.code.path)) <= 5;
  return { path: (isStarter ? await deepest(app.home?.folder.path ?? root, /^core\.asar$/iu, 5) : null) ?? app.code.path, home: app.home };
}
async function scriptsIn(archive: string): Promise<number> {
  const files = await openListed(archive);
  try { return files.list().filter((f) => /\.[cm]?js$/iu.test(f.path)).length; } finally { await files.close(); }
}
async function deepest(dir: string, name: RegExp, depth: number): Promise<string | null> {
  const entries = (await disk.list(at(dir)).catch(() => [])).sort((a, b) => b.name.localeCompare(a.name, 'en', { numeric: true }));
  const here = entries.find((e) => e.isFile && name.test(e.name));
  if (here) return here.path;
  for (const e of depth > 0 ? entries : []) if (e.isDirectory && !/^(?:locales|node_modules)$/iu.test(e.name)) { const found = await deepest(e.path, name, depth - 1); if (found) return found; }
  return null;
}

/** Everything in the folder that an app is installed in but its own code. Null when it lies somewhere by itself. */
export async function aroundApp({ path, home }: FoundApp): Promise<Around | null> {
  if (!home) return null;
  const { files, hushed, isCut } = await restOf(disk, home, { skip: (_, e) => e.path === path });
  const source = (f: OpenFile) => fileSource(f.path, f.size);
  const info = files.get('Contents/Info.plist');
  return {
    list: [...files].map(([name, f]) => ({ path: name, bytes: f.size })), hushed, isCut,
    addons: [...files].filter(([name]) => /\.node$/iu.test(name)).map(([name, f]) => ({ path: name, source: source(f) })),
    engines: enginesIn(files).map(({ path: name, file }) => ({ path: name, source: source(file) })), info: info ? source(info) : null,
  };
}
