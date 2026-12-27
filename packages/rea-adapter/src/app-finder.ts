// Finds the app in a folder, by where Electron apps keep their code, and lists what else belongs to it. The folder can be
// one that's dropped on the page, or one on this computer: a `Disk` says how to look into it.

export interface Entry { readonly name: string; readonly isFile: boolean; readonly isDirectory: boolean }
export interface Opened { readonly size: number; readonly lastModified: number }
export interface Disk<E extends Entry, F extends Opened> {
  /** What's in a folder. It fails for one that can't be opened. */
  list(folder: E): Promise<E[]>;
  open(file: E): Promise<F>;
  text(file: F): Promise<string>;
  /** The package.json in an archive, or nothing. */
  manifest(archive: F): Promise<string>;
}
export interface How { signal?: AbortSignal | undefined; /** How many files and folders were seen so far. */ onSeen?: ((n: number) => void) | undefined }

/** The folder that an app is installed in, with Electron in it. `release`: the one inside that has this version, where several can lie side by side below the program. */
export interface Home<E> { folder: E; release: E | null }
export interface AppHere<E> {
  /** What it's called, and which version it says it is, or the folder it's in says. Empty when neither does. */
  name: string;
  version: string;
  changed: number;
  /** An archive, or a folder with a package.json. */
  code: E;
  isArchive: boolean;
  /** The code is in another archive next to app.asar, which only starts it. */
  isStarted?: true;
  /** Where the code lies. */
  dir: E;
  /** Null when it lies somewhere by itself, such as among downloads. Then nothing around it is known to be its own. */
  home: Home<E> | null;
}

/** Files that every Electron app has next to its program. */
const ELECTRONS = /^(?:icudtl\.dat|resources\.pak|chrome_100_percent\.pak|v8_context_snapshot[\w.]*\.bin|snapshot_blob\.bin)$/iu;
/** Folders that no app is in. */
const OTHERS = /^(?:locales|node_modules|\.git|.*\.unpacked)$/iu;
/** The app's own code, which is read by itself: in its folder, and in one that's called resources itself. */
const OWN_CODE = /(?:^|\/)resources\/app(?:-(?:x64|arm64))?(?:\.asar(?:\.unpacked)?)?$/iu;
const CODE_HERE = /^app(?:-(?:x64|arm64))?(?:\.asar(?:\.unpacked)?)?$/iu;
/** Names that a map somebody passes on had better not hold: keys, passwords and settings that may have them. */
export const isPrivateName = (name: string): boolean => /^\.|secret|credential|passw(?:or)?d|passphrase|(?:^|[^a-z])pwd(?:[^a-z]|$)|token(?!i[sz])|service[-_ ]?account|private[-_ ]?key|api[-_ ]?keys?|id_(?:rsa|dsa|ecdsa|ed25519)|\.(?:env|pem|key|p12|pfx|jks|keystore|kdbx|ppk|tfstate(?:\.backup)?)$/iu.test(name);
/** Programs that come with another one: they install, update or remove it, or report when it falls over. */
export const isHelper = (name: string): boolean => /^(?:unins\w*|\w*uninstall\w*|setup\w*|install\w*|update\w*|\w*updater|\w*crash\w*|\w*helper|squirrel|elevate|createdump|7z\w*|vc_?redist.*|dxsetup)\.exe$/iu.test(name);
const isProgramName = (name: string): boolean => /\.(?:node|exe|dll|dylib|so(?:\.[\d.]+)?)$/iu.test(name);
/** Big enough to have a whole browser in it. */
const isBig = (f: Opened): boolean => f.size > 40_000_000;
/** On Windows it ends in .exe, and elsewhere in nothing. */
const mayStart = (name: string): boolean => /\.exe$/iu.test(name) || !name.includes('.');

/** An app.asar up to this size may only start what's in a much bigger archive. */
const STARTER = 2_000_000;

const newestFirst = (a: Entry, b: Entry) => b.name.localeCompare(a.name, 'en', { numeric: true });
const numbers = (text: string): number[] => /\d+(?:\.\d+)*/u.exec(text)?.[0].split('.').map(Number) ?? [];
const compare = (a: readonly number[], b: readonly number[]): number => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (d) return d; } return 0; };
/** Above 0 when the first is the newer one. */
export const byVersion = (a: Pick<AppHere<unknown>, 'version' | 'changed'>, b: Pick<AppHere<unknown>, 'version' | 'changed'>): number => compare(numbers(a.version), numbers(b.version)) || a.changed - b.changed;

function saidIn(manifest: string): { name: string; version: string } {
  try {
    const { name, productName, version } = JSON.parse(manifest) as Record<string, unknown>;
    return { name: typeof productName === 'string' && productName ? productName : typeof name === 'string' ? name : '', version: typeof version === 'string' ? version : '' };
  } catch { return { name: '', version: '' }; }
}

/** Looks into folders, many at a time. One that can't be opened is as good as empty, apart from the first. */
function lister<E extends Entry, F extends Opened>(disk: Disk<E, F>, { signal, onSeen }: How) {
  let seen = 0;
  return async (folders: readonly E[]): Promise<E[][]> => {
    const all: E[][] = [];
    for (let i = 0; i < folders.length; i += 24) {
      signal?.throwIfAborted();
      const some = await Promise.all(folders.slice(i, i + 24).map((f) => disk.list(f).catch(() => [])));
      all.push(...some);
      onSeen?.(seen += some.reduce((n, entries) => n + entries.length, 0));
    }
    return all;
  };
}

/** The apps on the first level of a folder that has any: app.asar, or resources/app. Of a program for one processor or another, one of the two. */
export async function appsIn<E extends Entry, F extends Opened>(disk: Disk<E, F>, root: E, how: How = {}, depth = 5): Promise<AppHere<E>[]> {
  const list = lister(disk, how);
  let level: { dir: E; path: string; up: E[] }[] = [{ dir: root, path: '', up: [] }];
  for (let at = 0; at <= depth && level.length; at++) {
    const next: typeof level = [];
    const apps: AppHere<E>[] = [];
    const inside = await list(level.map((l) => l.dir));
    for (const [i, { dir, path, up }] of level.entries()) {
      const entries = [...inside[i]!].sort(newestFirst);
      const file = (name: RegExp) => entries.find((e) => e.isFile && name.test(e.name));
      const add = async (code: E, isArchive: boolean, manifest: string, changed: number, isStarted = false) => {
        const said = saidIn(manifest);
        // Many keep every release in a folder that's named after it.
        apps.push({ ...said, version: numbers(said.version).length ? said.version : /\d+(?:\.\d+)+(?!.*\d\.\d)/u.exec(path)?.[0] ?? '', changed, code, isArchive, ...(isStarted ? { isStarted: true as const } : {}), dir, home: await homeOf(disk, list, dir, up) });
      };
      const archive = file(/^app\.asar$/iu);
      if (archive) {
        const opened = await disk.open(archive).catch(() => null);
        if (!opened) continue;
        // Universal Mac apps: a tiny app.asar that only picks app-x64.asar or app-arm64.asar.
        const split = opened.size < 64 * 1024 ? file(/^app-(?:x64|arm64)\.asar$/iu) : undefined;
        const [code, body] = split ? [split, await disk.open(split).catch(() => null)] : [archive, opened];
        if (!body) continue;
        const manifest = await disk.manifest(body).catch(() => '');
        const started = split || opened.size > STARTER ? null : await startedBy(disk, entries, opened.size);
        await add(started ?? code, true, manifest, body.lastModified, started !== null);
        continue;
      }
      const folder = /^resources$/iu.test(dir.name) ? entries.find((e) => e.isDirectory && /^app$/iu.test(e.name)) : undefined;
      const manifest = folder && (await list([folder]))[0]!.find((e) => e.isFile && e.name === 'package.json');
      if (folder && manifest) {
        const opened = await disk.open(manifest).catch(() => null);
        await add(folder, false, opened ? await disk.text(opened).catch(() => '') : '', opened?.lastModified ?? 0);
        continue;
      }
      next.push(...entries.filter((e) => e.isDirectory && !OTHERS.test(e.name)).map((e) => ({ dir: e, path: `${path}/${e.name}`, up: [...up, dir] })));
    }
    if (apps.length) return apps;
    level = next;
  }
  return [];
}

/** The archive with the app itself, for an app.asar that's only there to start and update it. Obsidian's is like that. */
async function startedBy<E extends Entry, F extends Opened>(disk: Disk<E, F>, entries: readonly E[], size: number): Promise<E | null> {
  const others = await Promise.all(entries.filter((e) => e.isFile && /^(?!app\b|default_app\b).*\.asar$/iu.test(e.name)).slice(0, 4).map(async (entry) => ({ entry, body: await disk.open(entry).catch(() => null) })));
  const biggest = others.flatMap(({ entry, body }) => (body && body.size > size * 4 && body.size > 500_000 ? [{ entry, body }] : [])).sort((a, b) => b.body.size - a.body.size)[0];
  return biggest && saidIn(await disk.manifest(biggest.body).catch(() => '')).name ? biggest.entry : null;
}

/** Every app by its name, with its releases together, the newest first. */
export function releasesOf<E>(apps: readonly AppHere<E>[]): AppHere<E>[][] {
  const by = new Map<string, AppHere<E>[]>();
  for (const app of apps) { const name = app.name.trim().toLowerCase(); const known = by.get(name); if (known) known.push(app); else by.set(name, [app]); }
  return [...by.values()].map((all) => all.map((app, i) => ({ app, i })).sort((a, b) => byVersion(b.app, a.app) || a.i - b.i).map(({ app }) => app)).sort((a, b) => a[0]!.name.localeCompare(b[0]!.name));
}

async function homeOf<E extends Entry, F extends Opened>(disk: Disk<E, F>, list: (folders: readonly E[]) => Promise<E[][]>, dir: E, up: readonly E[]): Promise<Home<E> | null> {
  const folder = up.at(-1);
  if (!/^resources$/iu.test(dir.name)) return null;
  // Only that folder was given: a copy of it, as the guide for Linux has it. All of it is the app's.
  if (!folder) return { folder: dir, release: null };
  const above = up.at(-2);
  if (/^contents$/iu.test(folder.name)) return above && /\.app$/iu.test(above.name) ? { folder: above, release: null } : null;
  const [here] = await list([folder]);
  if (!here!.some((e) => e.isFile && ELECTRONS.test(e.name))) return null;
  const hasEngine = async (entries: readonly E[]) => (await Promise.all(entries.filter((e) => e.isFile && mayStart(e.name)).slice(0, 40).map((e) => disk.open(e).then(isBig, () => false)))).some(Boolean);
  // VS Code keeps its program above, and every release of the rest in a folder of its own.
  if (above && !await hasEngine(here!) && await hasEngine((await list([above]))[0]!)) return { folder: above, release: folder };
  return { folder, release: null };
}

/** What lies around an app's code. */
export interface Rest<F> {
  /** By their place in the folder. */
  files: Map<string, F>;
  /** How many were left out because of their names. */
  hushed: number;
  /** There are more than a list holds. */
  isCut: boolean;
}
const MOST = { files: 10_000, folders: 4_000, deep: 16 };

/**
 * Everything in an app's folder but its own code. `skip`: more that's its code. `only`: in a folder that isn't just the
 * app's, what's anybody's business. Of the rest there, not even the names are looked at.
 */
export async function restOf<E extends Entry, F extends Opened>(disk: Disk<E, F>, { folder, release }: Home<E>, { skip = () => false, only, ...how }: How & { skip?: (path: string, entry: E) => boolean; only?: (name: string) => boolean } = {}): Promise<Rest<F>> {
  const list = lister(disk, how);
  const rest: Rest<F> = { files: new Map(), hushed: 0, isCut: false };
  let folders: { dir: E; at: string; isPrivate: boolean }[] = [{ dir: folder, at: '', isPrivate: false }];
  let looked = 0;
  const isCode = (path: string) => OWN_CODE.test(path) || (CODE_HERE.test(path) && /^resources$/iu.test(folder.name));
  for (let deep = 0; deep < MOST.deep && folders.length && !rest.isCut; deep++) {
    const next: typeof folders = [];
    const inside = await list(folders.map((f) => f.dir));
    looked += folders.length;
    for (const [i, { at, isPrivate }] of folders.entries()) {
      const wanted: E[] = [];
      for (const e of inside[i]!) {
        const path = `${at}${e.name}`;
        if (isCode(path) || skip(path, e)) continue;
        if (e.isDirectory) {
          if (e.name === '.git') continue;
          // Another release next to this one has the same files once more.
          if (release && at === '' && e.name !== release.name && (await list([e]))[0]!.some((x) => x.isFile && ELECTRONS.test(x.name))) continue;
          next.push({ dir: e, at: `${path}/`, isPrivate: isPrivate || isPrivateName(e.name) });
        } else if (e.isFile && (!only || only(e.name))) {
          if ((isPrivate || isPrivateName(e.name)) && !isProgramName(e.name)) rest.hushed++;
          else wanted.push(e);
        }
      }
      const room = MOST.files - rest.files.size;
      if (wanted.length > room) rest.isCut = true;
      for (let k = 0; k < Math.min(wanted.length, room); k += 200) {
        how.signal?.throwIfAborted();
        const some = wanted.slice(k, Math.min(k + 200, room));
        for (const [n, f] of (await Promise.all(some.map((e) => disk.open(e).catch(() => null)))).entries()) if (f) rest.files.set(`${at}${some[n]!.name}`, f);
      }
    }
    if (looked + next.length > MOST.folders) { if (next.length) rest.isCut = true; next.length = Math.max(0, MOST.folders - looked); }
    folders = next;
  }
  return rest;
}

/** The programs in an app's folder that may hold Electron, the biggest first. Only its own text says which one does. */
export function enginesIn<F extends Opened>(files: ReadonlyMap<string, F>): { path: string; file: F }[] {
  return [...files].map(([path, file]) => ({ path, file })).filter(({ path, file }) => isBig(file) && ((!path.includes('/') && mayStart(path)) || /(?:^|\/)([^/]+)\.framework\/(?:Versions\/[^/]+\/)?\1$/u.test(path)))
    .sort((a, b) => b.file.size - a.file.size).slice(0, 4);
}
