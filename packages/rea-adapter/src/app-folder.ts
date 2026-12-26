// Node only: finds the app in a folder on this computer, by the rules that the site has for a folder that's dropped on it
// (apps/web/lib/identify-upload.ts). One app installed twice is the newest of the two.
import { readdir, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { fileSource, openListed } from './app-files.js';
import type { Around } from './around.js';

export interface FoundApp {
  /** The archive with the app's code, the folder with it, or a program. */
  path: string;
  /** The folder it's installed in, with Electron and whatever else it brought along. Null for one that lies somewhere by itself. */
  home: string | null;
}

const DEEP = 5;
const LISTED = 10_000;
/** Folders that no app is in. */
const OTHERS = /^(?:locales|node_modules|\.git|.*\.unpacked)$/iu;
/** Files that every Electron app has next to its program. Only among these is the rest of a folder the app's as well. */
const ELECTRONS = /^(?:icudtl\.dat|resources\.pak|chrome_100_percent\.pak|v8_context_snapshot[\w.]*\.bin|snapshot_blob\.bin)$/iu;
/** Names that a map somebody passes on had better not hold. */
const HUSHED = /^\.|secret|credential|passw(?:or)?d|token|service[-_ ]?account|private[-_ ]?key|api[-_ ]?keys?|id_rsa/iu;

const entriesOf = async (dir: string) => (await readdir(dir, { withFileTypes: true }).catch(() => [])).sort((a, b) => b.name.localeCompare(a.name, 'en', { numeric: true }));
const numbers = (text: string) => /\d+(?:\.\d+)+/u.exec(text)?.[0].split('.').map(Number) ?? [];
const compare = (a: readonly number[], b: readonly number[]) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (d) return d; } return 0; };
/** The folder that `resources` is in, or the whole of a Mac app. */
const homeOf = (dir: string) => { const up = dirname(dir); return !/^resources$/iu.test(basename(dir)) ? dir : /^contents$/iu.test(basename(up)) ? dirname(up) : up; };

async function packageOf(path: string): Promise<{ name?: unknown; version?: unknown; scripts: number }> {
  const files = await openListed(path);
  try {
    const scripts = files.list().filter((f) => /\.[cm]?js$/iu.test(f.path)).length;
    try { return { ...(JSON.parse(await files.read('package.json') ?? '{}') as object), scripts }; } catch { return { scripts }; }
  } finally { await files.close(); }
}

/** Null when there's none. */
export async function findAppIn(folder: string): Promise<FoundApp | null> {
  const root = await realpath(folder);
  if ((await entriesOf(root)).some((e) => e.isFile() && e.name === 'package.json')) return { path: root, home: null };
  for (let level = [root], depth = 0; depth <= DEEP && level.length; depth++) {
    const next: string[] = [];
    const found: (FoundApp & { version: number[]; changed: number })[] = [];
    for (const dir of level) {
      const entries = await entriesOf(dir);
      const file = (name: RegExp) => entries.find((e) => e.isFile() && name.test(e.name))?.name;
      let app: string | null = null;
      const archive = file(/^app\.asar$/iu);
      if (archive) {
        // A universal Mac app: a tiny app.asar that only picks one of the two others.
        const split = file(/^app-(?:x64|arm64)\.asar$/iu);
        app = join(dir, split && (await stat(join(dir, archive))).size < 64 * 1024 ? split : archive);
      } else if (/^resources$/iu.test(basename(dir)) && entries.some((e) => e.isDirectory() && /^app$/iu.test(e.name)) && (await entriesOf(join(dir, 'app'))).some((e) => e.name === 'package.json')) app = join(dir, 'app');
      if (app) {
        const said = await packageOf(app).catch(() => null);
        const version = numbers(String(said?.version ?? ''));
        found.push({ path: app, home: homeOf(dir), version: version.length ? version : numbers(dir.slice(root.length)), changed: (await stat(app)).mtimeMs });
      } else next.push(...entries.filter((e) => e.isDirectory() && !OTHERS.test(e.name)).map((e) => join(dir, e.name)));
    }
    const newest = found.sort((a, b) => compare(b.version, a.version) || b.changed - a.changed)[0];
    if (newest) {
      // Discord's own archive only shows its start-up screen. The rest comes along as a module.
      const said = await packageOf(newest.path).catch(() => null);
      const core = said?.name === 'discord' && said.scripts <= 5 ? await deepest(newest.home!, /^core\.asar$/iu, DEEP) : null;
      return { path: core ?? newest.path, home: newest.home };
    }
    level = next;
  }
  return null;
}
async function deepest(dir: string, name: RegExp, depth: number): Promise<string | null> {
  const entries = await entriesOf(dir);
  const here = entries.find((e) => e.isFile() && name.test(e.name));
  if (here) return join(dir, here.name);
  for (const e of depth > 0 ? entries : []) if (e.isDirectory() && !OTHERS.test(e.name)) { const found = await deepest(join(dir, e.name), name, depth - 1); if (found) return found; }
  return null;
}

/** Everything in the folder that an app is installed in but its own code. Null when that's no app's folder. */
export async function aroundApp({ path, home }: FoundApp): Promise<Around | null> {
  if (!home || !((await entriesOf(home)).some((e) => ELECTRONS.test(e.name)) || (await entriesOf(join(home, 'Contents'))).some((e) => e.name === 'Info.plist'))) return null;
  const list: { path: string; bytes: number }[] = [];
  const ownCode = /(?:^|\/)resources\/app(?:-(?:x64|arm64))?(?:\.asar(?:\.unpacked)?)?$/iu;
  const walk = async (dir: string, at: string, depth: number): Promise<void> => {
    for (const e of await entriesOf(dir)) {
      if (HUSHED.test(e.name) || ownCode.test(`${at}${e.name}`) || join(dir, e.name) === path || list.length >= LISTED) continue;
      if (e.isDirectory()) { if (depth < 16) await walk(join(dir, e.name), `${at}${e.name}/`, depth + 1); } else if (e.isFile()) list.push({ path: `${at}${e.name}`, bytes: (await stat(join(dir, e.name))).size });
    }
  };
  await walk(home, '', 0);
  const source = (f: { path: string; bytes: number }) => fileSource(join(home, f.path), f.bytes);
  const engine = list.filter((f) => f.bytes > 40_000_000 && (!f.path.includes('/') || /\.framework\//u.test(f.path)) && !/\.(?:dll|pak|bin|dat|so)$/iu.test(f.path)).sort((a, b) => b.bytes - a.bytes)[0];
  const info = list.find((f) => f.path === 'Contents/Info.plist');
  return { list, addons: list.filter((f) => /\.node$/iu.test(f.path)).map((f) => ({ path: f.path, source: source(f) })), engine: engine ? source(engine) : null, info: info ? source(info) : null };
}
