// The app's own JavaScript, as far as its map needs it: which files to read, and how they import each other.
import type { AppFiles } from '../excerpts.js';
import { Finder } from './finder.js';
import { children, readFile, type JsFile } from './scope.js';
import type { Modules } from './values.js';

/** Reading takes about a third of a second and 60 MB for every million characters. */
export const LIMITS = { file: 8_000_000, total: 16_000_000, files: 600, looked: 200_000_000 };
/** What a file has to mention to be worth reading: first the messages between page and app, then the rest. */
const TELLS = [/\b(?:ipcRenderer|ipcMain|webContents|exposeInMainWorld|exposeInIsolatedWorld|BrowserWindow)\b/u, /\b(?:localStorage|electron|electron-store|WebSocket|EventSource|fetch)\b|\bhttps?:\/\//u];
const EXPOSES = /\bexposeIn(?:MainWorld|IsolatedWorld)\(\s*(?:\d+\s*,\s*)?["'`]([\w$]+)["'`]/gu;
const IS_SCRIPT = /\.[cm]?js$/iu;

/** Where a relative import leads, the way Node.js and bundlers look for it. */
export function resolveIn(paths: ReadonlySet<string>, from: string, specifier: string): string | null {
  const parts = specifier.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const part of specifier.split(/[?#]/u)[0]!.split('/')) {
    if (part === '..') { if (!parts.length) return null; parts.pop(); } else if (part !== '.' && part !== '') parts.push(part);
  }
  const base = parts.join('/');
  return [base, ...['.js', '.cjs', '.mjs', '/index.js', '/index.cjs', '/index.mjs'].map((end) => base + end)].find((p) => paths.has(p) && IS_SCRIPT.test(p)) ?? null;
}

const importsOf = (file: JsFile): string[] => {
  const found = new Set<string>();
  for (const { node } of file.calls) {
    const [first] = node['arguments'];
    if (node.type === 'CallExpression' && node['callee'].type === 'Identifier' && node['callee'].name === 'require' && first?.type === 'Literal' && typeof first.value === 'string') found.add(first.value);
  }
  // `import` and `export … from` only stand at the top of a file.
  for (const n of children(file.inside.keys().next().value!)) if (/^(?:Import|ExportNamed|ExportAll)Declaration$/u.test(n.type) && typeof n['source']?.value === 'string') found.add(n['source'].value);
  return [...found].filter((s) => /^\.{0,2}\//u.test(s));
};

/** Lets a browser draw and answer in between: one file can take a second. */
const pause = () => new Promise<void>((go) => { setTimeout(go); });

/**
 * Reads the files that say something about the app's surroundings, what they import, and scripts that call one of the
 * page's own bridges. `paths`: the app's own scripts, likeliest first. `bridges`: the names pages find under `window`.
 */
export async function readApp(files: AppFiles, paths: readonly string[], bridges: readonly string[] = []): Promise<Finder | null> {
  const all = new Set(paths);
  const read = new Map<string, JsFile | null>();
  let total = 0;
  let looked = 0;
  const textOf = async (path: string): Promise<string | null> => {
    if (looked > LIMITS.looked) return null;
    const text = await files.read(path);
    looked += text?.length ?? 0;
    return text;
  };
  const load = async (path: string, text: string): Promise<JsFile | null> => {
    if (read.has(path)) return read.get(path)!;
    if (text.length > LIMITS.file || total + text.length > LIMITS.total || read.size >= LIMITS.files) return null;
    total += text.length;
    const file = readFile(path, text);
    read.set(path, file);
    await pause();
    return file;
  };
  const found: { path: string; text: string; rank: number }[] = [];
  const keys = new Set(bridges);
  let kept = 0;
  const look = async (path: string, ranked: (text: string) => number): Promise<boolean> => {
    const text = await textOf(path);
    if (text === null || text.length > LIMITS.file) return true;
    for (const [, key] of text.matchAll(EXPOSES)) keys.add(key!);
    const rank = ranked(text);
    // Texts are only kept while there's a chance that they're read.
    if (rank === -1 || (rank > 0 && kept > LIMITS.total * 2)) return false;
    kept += text.length;
    found.push({ path, text, rank });
    return true;
  };
  const silent: string[] = [];
  for (const path of paths) if (IS_SCRIPT.test(path) && !(await look(path, (text) => TELLS.findIndex((t) => t.test(text))))) silent.push(path);
  // A bridge's own name in a script says that a page may be calling it.
  const names = [...keys].filter((b) => /^[\w$]{2,}$/u.test(b)).map((b) => b.replaceAll('$', '\\$'));
  if (names.length) {
    const calls = new RegExp(`(?<![\\w$])(?:${names.join('|')})(?![\\w$])`, 'u');
    for (const f of found) if (calls.test(f.text)) f.rank = 0;
    for (const path of silent) await look(path, (text) => (calls.test(text) ? 0 : -1));
  }
  // Small files first: they're cheap, and a huge one that doesn't fit takes nothing from them.
  for (const { path, text } of found.sort((a, b) => a.rank - b.rank || a.text.length - b.text.length)) await load(path, text);
  found.length = 0;
  if (![...read.values()].some((f) => f !== null)) return null;
  // The functions and names they import, one step after another.
  for (let next = [...read.values()], step = 0; next.length && step < 4; step++) {
    const more: (JsFile | null)[] = [];
    for (const file of next) for (const specifier of file ? importsOf(file) : []) {
      const path = resolveIn(all, file!.path, specifier);
      if (path === null || read.has(path)) continue;
      const text = await textOf(path);
      if (text !== null) more.push(await load(path, text));
    }
    next = more;
  }
  const modules: Modules = { resolve: (from, specifier) => { const path = resolveIn(all, from.path, specifier); return path === null ? null : read.get(path) ?? null; } };
  return new Finder([...read.values()].filter((f) => f !== null), modules, keys).run();
}
