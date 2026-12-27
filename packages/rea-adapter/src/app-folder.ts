// Node only: finds the app in a folder on this computer, by the same rules as for a folder that's dropped on the site.
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';
import { appsIn, enginesIn, releasesOf, restOf, type Disk, type Entry, type Home, type Opened } from './app-finder.js';
import { fileSource, openListed } from './app-files.js';
import { readManifest, type Manifest } from './extension/manifest.js';
import type { Around } from './around.js';

interface OnDisk extends Entry { readonly path: string }
interface OpenFile extends Opened { readonly path: string }
export interface FoundApp {
  /** The archive with the app's code, the folder with it, or a program. */
  path: string;
  /** The folder it's installed in, with Electron and whatever else it brought along. Null for one that lies somewhere by itself. */
  home: Home<OnDisk> | null;
  /** It's an extension of a browser. */
  isExtension?: true;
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

/** What a browser extension says of itself. Null for any other folder. */
async function extensionIn(dir: string): Promise<Manifest | null> {
  const text = (path: string) => readFile(join(dir, path), 'utf8').catch(() => null);
  const written = await text('manifest.json');
  return written === null ? null : readManifest(written, text);
}
/** Browsers keep each extension in a folder with 32 letters for a name, and each version of it in one inside. */
const IN_A_BROWSER = /^[a-p]{32}$/u;
/** All of them in there, each in its newest version. `at`: its place in the folder. */
export async function extensionsIn(folder: string): Promise<{ name: string; path: string; at: string; manifest: Manifest }[]> {
  const root = await realpath(folder);
  const inside = (await disk.list(at(root))).filter((e) => e.isDirectory);
  const all = IN_A_BROWSER.test(basename(root)) ? [at(root)] : inside.filter((e) => IN_A_BROWSER.test(e.name));
  return (await Promise.all(all.map(async (dir) => {
    for (const v of (await disk.list(dir)).filter((e) => e.isDirectory).sort((a, b) => b.name.localeCompare(a.name, 'en', { numeric: true }))) { const manifest = await extensionIn(v.path); if (manifest) return [{ name: manifest.name ?? dir.name, path: v.path, at: relative(root, v.path).split(sep).join('/'), manifest }]; }
    return [];
  }))).flat();
}

/** Null when there's none. Of several releases of one app it's the newest. */
export async function findAppIn(folder: string): Promise<FoundApp | null> {
  const root = await realpath(folder);
  if (await extensionIn(root)) return { path: root, home: null, isExtension: true };
  const extensions = await extensionsIn(root);
  if (extensions.length > 1) throw new SeveralApps(extensions.map((e) => `${e.name} (${e.at})`));
  if (extensions[0]) return { path: extensions[0].path, home: null, isExtension: true };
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
