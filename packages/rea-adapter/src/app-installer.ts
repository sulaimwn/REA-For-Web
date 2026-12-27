// Node only: takes an app out of the installer, package or archive that it came in, into an empty folder, where it's read
// like one that's installed. Nothing in there is run or installed.
import { mkdir, open } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileSource } from './app-files.js';
import { isAppCode, mainProgram, openPackage, outermost, Unreadable, type Kept, type Unpacked } from './unpack/index.js';

export interface TakenOut {
  /** Where the app's folder is, or its program when it's one without Electron. */
  path: string;
  isProgram: boolean;
  about: Unpacked['about'];
  installing: Unpacked['installing'];
}

/** Big enough to have a whole browser in it. Which one that is, its own text says. */
const isEngine = ({ path, size }: Kept): boolean => (size ?? 0) > 40_000_000 && (/^[^/]*$|(?:^|\/)[^/.]+$|\.exe$/iu.test(path) || /(?:^|\/)([^/]+)\.framework\/(?:Versions\/[^/]+\/)?\1$/u.test(path));
/** What's read of an app: its code, its native modules, and what says who it is. */
const isRead = (f: Kept): boolean => /\.(?:asar|node)$|(?:^|\/)(?:package\.json|Info\.plist)$|\.asar\.unpacked\/|(?:^|\/)resources\/app\//iu.test(f.path) || isEngine(f);

/** Names that no system minds: a colon would start a hidden file on Windows, and `aux` is a device there. */
const onDisk = (path: string): string => path.split('/').map((s) => s.replace(/[<>:"|?*\u0000-\u001f]/gu, '_').replace(/[. ]+$/u, '_').replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/iu, '_$1').slice(0, 200)).join('/');

/** `into`: an empty folder. Null when the file is an app itself, or nothing that this knows. */
export async function takeOut(file: string, into: string): Promise<TakenOut | null> {
  const handle = await open(file, 'r');
  const { size, mtime } = await handle.stat().finally(() => handle.close());
  const source = fileSource(file, size);
  const name = file.split(/[\\/]/u).at(-1)!;
  const found = await openPackage(source, name);
  if (!found) return null;
  const { archive, root, about, installing } = found;
  const files = archive.files.filter((f) => f.path.startsWith(root));
  const hasCode = files.some((f) => isAppCode(f.path));
  // A project that somebody packed has its package.json at the top, or in the one folder at the top. So has a browser's extension its manifest.
  const isProject = !hasCode && files.some((f) => /^(?:[^/]+\/)?(?:package|manifest)\.json$/u.test(f.path.slice(root.length)));
  const main = hasCode || isProject ? null : await mainProgram(found, name);
  if (!hasCode && !isProject && !main) return { path: into, isProgram: false, about, installing };
  // A small file can hold far more than there's room for on a disk, all of it under thousands of names.
  let left = Math.max(1_000_000_000, size * 100);
  for (const f of files) {
    const at = join(into, ...onDisk(f.path.slice(root.length)).split('/'));
    // Of two names that this system takes for one, the first stays. The same goes for one that's too long, or below a file.
    const out = await mkdir(dirname(at), { recursive: true }).then(() => open(at, 'wx')).catch(() => null);
    if (!out) continue;
    try {
      if (f === main || isProject || (hasCode && isRead(f))) {
        const place = await archive.place?.(f);
        const from = place ? outermost(place.source, place.at) : null;
        if ((left -= place?.bytes ?? f.size ?? 0) < 0) throw new Unreadable('too-big');
        const bytes = from && place ? await from.source.read(from.at, place.bytes) : await archive.read(f);
        if (!place && f.size === null) left -= bytes.length;
        await out.writeFile(bytes);
      } else if (f.size) await out.truncate(f.size).catch(() => { /* No disk has room for what it says. */ }); // The rest is only listed: a name and how big it is will do.
      await out.utimes(mtime, f.changed ? new Date(f.changed) : mtime);
    } finally { await out.close(); }
  }
  if (main) return { path: join(into, ...onDisk(main.path.slice(root.length)).split('/')), isProgram: true, about, installing };
  return { path: into, isProgram: false, about, installing };
}
