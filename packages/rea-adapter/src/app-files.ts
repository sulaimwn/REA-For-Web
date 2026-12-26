// Node only: the files of an app on this computer, for the upload worker, the CLI and the examples' build.
import { lstat, open, readdir, realpath, type FileHandle } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { StudioProject } from '@rea-studio/schema';
import type { FoundApp } from './app-folder.js';
import { asarFiles, MAX_FILE_BYTES, withExcerpts, type AppFiles, type Listed, type ListedFiles } from './excerpts.js';
import type { Source } from './look/zip.js';

export type OpenApp = AppFiles & { close(): Promise<void> };

async function bytesOf(handle: FileHandle, at: number, bytes: number): Promise<Uint8Array | null> {
  const data = Buffer.allocUnsafe(bytes);
  for (let done = 0; done < bytes;) {
    const { bytesRead } = await handle.read(data, done, bytes - done, at + done);
    if (bytesRead === 0) return null;
    done += bytesRead;
  }
  return data;
}

/** A file on this computer as bytes. It's only open while something is read from it. */
export const fileSource = (path: string, size: number): Source => ({
  size,
  read: async (at, bytes) => {
    const handle = await open(path, 'r');
    try { return await bytesOf(handle, at, Math.max(0, Math.min(bytes, size - at))) ?? new Uint8Array(0); } finally { await handle.close(); }
  },
});

/** With the names of all its files. */
export type ListedApp = ListedFiles & { close(): Promise<void> };

async function openArchive(path: string): Promise<ListedApp> {
  const handle = await open(path, 'r');
  try {
    const { size } = await handle.stat();
    const files = await asarFiles(async (at, bytes) => (at + bytes > size ? null : bytesOf(handle, at, bytes)));
    // What a packer left out of the archive lies in a folder next to it.
    const root = await realpath(`${path}.unpacked`).catch(() => null);
    if (!root) return { ...files, close: () => handle.close() };
    const beside = openFolder(root);
    const outside = new Map(files.list().flatMap((f) => (f.beside ? [[f.path, f.bytes] as const] : [])));
    return {
      list: () => files.list().map((f) => ({ ...f, beside: false })),
      read: (file) => (outside.has(file) ? beside.read(file) : files.read(file)),
      source: (file) => (outside.has(file) && !file.split('/').includes('..') ? fileSource(join(root, file), outside.get(file)!) : files.source!(file)),
      close: () => handle.close(),
    };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

function openFolder(root: string): OpenApp {
  return {
    async read(file) {
      try {
        // Where the path really leads: neither `..` nor a link may take it out of the app.
        const real = await realpath(resolve(root, `.${sep}${file}`));
        const inside = relative(root, real);
        if (inside === '' || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) return null;
        const handle = await open(real, 'r');
        try {
          const stats = await handle.stat();
          const bytes = stats.isFile() && stats.size <= MAX_FILE_BYTES ? await bytesOf(handle, 0, stats.size) : null;
          return bytes && new TextDecoder().decode(bytes);
        } finally {
          await handle.close();
        }
      } catch {
        return null;
      }
    },
    async close() {},
  };
}

/** A link to a folder is a folder too: `current` often leads to the newest release. */
const isFolder = async (path: string) => (await lstat(await realpath(path))).isDirectory();
/** Opens an app the way REA was given it: a folder, or an `.asar` archive. */
export async function openApp(path: string): Promise<OpenApp> {
  return (await isFolder(path)) ? openFolder(await realpath(path)) : openArchive(path);
}

/** The same, for whoever has to know what's in it. Links in a folder aren't followed. */
export async function openListed(path: string): Promise<ListedApp> {
  if (!(await isFolder(path))) return openArchive(path);
  const root = await realpath(path);
  const found: Listed[] = [];
  const walk = async (dir: string, at: string): Promise<void> => {
    for (const e of (await readdir(dir, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (e.isDirectory() && e.name !== '.git') await walk(join(dir, e.name), `${at}${e.name}/`);
      else if (e.isFile()) found.push({ path: `${at}${e.name}`, bytes: (await lstat(join(dir, e.name))).size, beside: false });
    }
  };
  await walk(root, '');
  const sizes = new Map(found.map((f) => [f.path, f.bytes]));
  return { ...openFolder(root), list: () => found, source: (file) => { const size = sizes.get(file); return size === undefined ? null : fileSource(join(root, file), size); } };
}

/** For the thread that reads an app's code. The biggest apps on hand take a third of either. */
const THREAD = { memoryMb: 1_536, ms: 180_000 };
/** Characters of code for each MB of that. The tree of a file takes about 60 bytes a character, and other things need room too. */
const PER_MB = 11_000;

/**
 * The project with the code of the app at `path`. `home`: the folder it's installed in, as `findAppIn` found it. A map is whole without it, so trouble reading the app only leaves it
 * out. Uploads are hostile: a file made to use up all memory or time ends the thread that reads it, and nothing else.
 */
export async function withAppCode(project: StudioProject, path: string, limits: Partial<typeof THREAD> = {}, home: FoundApp['home'] = null): Promise<StudioProject> {
  const { memoryMb, ms } = { ...THREAD, ...limits };
  const read = await new Promise<StudioProject | null>((done) => {
    const thread = new Worker(new URL('./code-thread.js', import.meta.url), { workerData: { project, path, room: memoryMb * PER_MB, home }, resourceLimits: { maxOldGenerationSizeMb: memoryMb } });
    const timer = setTimeout(() => { void thread.terminate(); }, ms);
    thread.once('message', done);
    thread.once('error', () => done(null));
    thread.once('exit', () => { clearTimeout(timer); done(null); });
  });
  return read ?? justLines(project, path);
}

/** The lines behind what REA found, without this site's own reading of the code. */
async function justLines(project: StudioProject, path: string): Promise<StudioProject> {
  try {
    const files = await openApp(path);
    try { return await withExcerpts(project, files); } finally { await files.close(); }
  } catch {
    return project;
  }
}
