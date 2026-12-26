// The app's own JavaScript, as far as its map needs it: which files to read, and how they import each other.
import type { AppFiles } from '../excerpts.js';
import { Finder, type NamedAddress } from './finder.js';
import { placesIn, readFile, type JsFile } from './scope.js';
import type { Modules } from './values.js';

/** Reading takes about a third of a second and 60 MB for every million characters, and `room` is how many there are. `looked`: characters of files that are only looked through. */
export const LIMITS = { room: 14_000_000, files: 8_000, looked: 200_000_000, addresses: 400, addressesOfOne: 20 };
/** What a file has to mention to be worth reading: first the messages between page and app, then the rest, and modules that others share. */
const TELLS = [/\b(?:ipcRenderer|ipcMain|webContents|exposeInMainWorld|exposeInIsolatedWorld|BrowserWindow)\b|\.ipc\.(?:handle|on)\(/u, /\b(?:localStorage|electron|electron-store|WebSocket|EventSource|fetch)\b|\bhttps?:\/\/|\bexports\.modules\s*=|\bwebpackChunk/u];
const EXPOSES = /\bexposeIn(?:MainWorld|IsolatedWorld)\(\s*(?:\d+\s*,\s*)?["'`]([\w$]+)["'`]/gu;
const IS_SCRIPT = /\.[cm]?js$/iu;

/** A path as it's written in a file, from the app's own folder. Null when it leaves the app. */
export function pathIn(from: string, written: string): string | null {
  const parts = written.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const part of written.split(/[?#]/u)[0]!.split('/')) {
    if (part === '..') { if (!parts.length) return null; parts.pop(); } else if (part !== '.' && part !== '') parts.push(part);
  }
  return parts.join('/');
}
/** Where a relative import leads, the way Node.js and bundlers look for it. */
export function resolveIn(paths: ReadonlySet<string>, from: string, specifier: string): string | null {
  const base = pathIn(from, specifier);
  return base === null ? null : [base, ...['.js', '.cjs', '.mjs', '/index.js', '/index.cjs', '/index.mjs'].map((end) => base + end)].find((p) => paths.has(p) && IS_SCRIPT.test(p)) ?? null;
}

const isRelative = (specifier: string) => /^\.{0,2}\//u.test(specifier);

/** Lets a browser draw and answer in between: one file can take a second. After thousands of small ones, a pause each would take longer than they do. */
const pauses = () => { let last = performance.now(); return async () => { if (performance.now() - last < 40) return; await new Promise<void>((go) => { setTimeout(go); }); last = performance.now(); }; };

/** An address between quotes, up to where something is filled in: `https://api.example.com/users/${id}`. */
const WRITTEN = /["'`]((?:https?|wss?):\/\/(?:[\w-]+\.)+[a-z][\w-]*[a-z\d](?::\d+)?(?:[/?#][^\s"'`\\<>{}|^]*)?)(\$\{|["'`])/giu;
/** The addresses that a script holds as texts, each once, and not too many of one server: some hold a list of a thousand pictures. */
function* writtenIn(path: string, text: string, seen: Map<string, number>, known: Set<string>): Generator<NamedAddress> {
  let place: ReturnType<typeof placesIn> | null = null;
  for (const m of text.matchAll(WRITTEN)) {
    if (known.size >= LIMITS.addresses) return;
    const isOpen = m[2] !== m[0][0];
    // What's asked for can be a key, and says nothing about whom the app talks to.
    const value = `${m[1]!.replace(/\$$/u, '').replace(/[?#].*$/su, '')}${isOpen ? '…' : ''}`;
    const server = /^\w+:\/\/([^/]+)/u.exec(value)?.[1]?.toLowerCase();
    if (!server || value.length > 300 || known.has(value) || (seen.get(server) ?? 0) >= LIMITS.addressesOfOne) continue;
    known.add(value); seen.set(server, (seen.get(server) ?? 0) + 1);
    place ??= placesIn(text);
    yield { value, at: { file: path, start: place(m.index), end: place(m.index + m[1]!.length + 2) } };
  }
}

/** `room`: how many characters of code there's memory for. `onRead`: called as it goes on, with the characters read and those to read. */
export interface Reading { room?: number | undefined; onRead?: ((done: number, of: number) => void) | undefined }

/**
 * Reads the files that say something about the app's surroundings, what they import, and scripts that call one of the
 * page's own bridges. `paths`: the app's own scripts. `bridges`: the names pages find under `window`. `starts`: files the
 * app starts from, which are read first.
 */
export async function readApp(files: AppFiles, paths: readonly string[], { bridges = [], starts = new Set(), room = LIMITS.room, onRead }: { bridges?: readonly string[]; starts?: ReadonlySet<string> } & Reading = {}): Promise<Finder> {
  // One file may take most of it: that's often the main process.
  const longest = room * 0.75;
  const all = new Set(paths);
  const read = new Map<string, JsFile | null>();
  const [skipped, odd] = [new Set<string>(), new Set<string>()];
  const pause = pauses();
  let total = 0;
  const load = async (path: string): Promise<JsFile | null> => {
    if (read.has(path)) return null;
    if (read.size >= LIMITS.files) { skipped.add(path); return null; }
    const text = await files.read(path);
    if (text === null || text.length > longest || total + text.length > room) { skipped.add(path); return null; }
    total += text.length;
    const file = readFile(path, text);
    if (!file) odd.add(path);
    read.set(path, file);
    await pause();
    return file;
  };
  // Every file is looked through first, and read again when its turn comes: only then is it known which ones matter most.
  const found: { path: string; size: number; rank: number }[] = [];
  const keys = new Set(bridges);
  const quiet: string[] = [];
  const named: NamedAddress[] = [];
  const [servers, addresses] = [new Map<string, number>(), new Set<string>()];
  let looked = 0;
  for (const path of [...paths].sort((a, b) => Number(starts.has(b)) - Number(starts.has(a)))) {
    if (looked > LIMITS.looked) { if (IS_SCRIPT.test(path)) skipped.add(path); continue; }
    const text = IS_SCRIPT.test(path) ? await files.read(path) : null;
    looked += text?.length ?? 0;
    if (text !== null) for (const a of writtenIn(path, text, servers, addresses)) named.push(a);
    await pause();
    if (text === null || text.length > longest) { if (text !== null || starts.has(path)) skipped.add(path); continue; }
    for (const [, name] of text.matchAll(EXPOSES)) keys.add(name!);
    const rank = starts.has(path) ? 0 : TELLS[0]!.test(text) ? 1 : TELLS[1]!.test(text) ? 3 : null;
    if (rank !== 0 && rank !== 1) quiet.push(path);
    if (rank !== null) found.push({ path, size: text.length, rank });
  }
  // A bridge's own name in a script says that a page may be calling it.
  const names = [...keys].filter((b) => /^[\w$]{2,}$/u.test(b)).map((b) => b.replaceAll('$', '\\$'));
  if (names.length) {
    // `window.api`, `api.save`, `{ api } = window`. A word that only happens to be the same says nothing.
    const key = `(?:${names.join('|')})(?![\\w$])`;
    const calls = new RegExp(`(?:window|globalThis|self)\\??\\.${key}|(?<![\\w$.])${key}\\s*\\??\\.|\\b${key}[^;]{0,80}\\}\\s*=\\s*(?:window|globalThis)\\b`, 'u');
    for (const path of quiet) {
      const text = await files.read(path);
      if (text === null || !calls.test(text)) continue;
      const known = found.find((f) => f.path === path);
      if (known) known.rank = 2; else found.push({ path, size: text.length, rank: 2 });
    }
  }
  // Small files first: they're cheap, and a huge one that doesn't fit takes nothing from them.
  const wanted = Math.min(room, found.reduce((sum, f) => sum + f.size, 0));
  for (const { path } of found.sort((a, b) => a.rank - b.rank || a.size - b.size)) { onRead?.(Math.min(total, wanted), wanted); await load(path); }
  onRead?.(wanted, wanted);
  // The functions and names they import, one step after another.
  for (let next = [...read.values()], step = 0; next.length && step < 4; step++) {
    const more: (JsFile | null)[] = [];
    for (const file of next) for (const { specifier } of file?.loads ?? []) {
      const path = isRelative(specifier) ? resolveIn(all, file!.path, specifier) : null;
      if (path !== null) more.push(await load(path));
    }
    next = more;
  }
  const texts = [...read.values()].filter((f) => f !== null);
  const folder = (f: JsFile) => f.path.slice(0, f.path.lastIndexOf('/') + 1);
  const modules: Modules = {
    resolve: (from, specifier) => { const path = resolveIn(all, from.path, specifier); return path === null ? null : read.get(path) ?? null; },
    siblings: (of) => texts.filter((f) => f !== of && folder(f) === folder(of)),
  };
  const finder = new Finder(texts, modules, keys).run();
  finder.skipped = [...skipped].filter((p) => !read.get(p));
  finder.odd = [...odd];
  finder.named = named;
  return finder;
}
