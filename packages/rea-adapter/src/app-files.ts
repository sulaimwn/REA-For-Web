// Node only: the files of an app on this computer, for the upload worker, the CLI and the examples' build.
import { lstat, open, realpath, type FileHandle } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { StudioProject } from '@rea-studio/schema';
import { asarFiles, MAX_FILE_BYTES, withExcerpts, type AppFiles } from './excerpts.js';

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

/** Opens an app the way REA was given it: a folder, or an `.asar` archive. */
export async function openApp(path: string): Promise<OpenApp> {
  if (!(await lstat(path)).isDirectory()) {
    const handle = await open(path, 'r');
    try {
      const { size } = await handle.stat();
      const files = await asarFiles(async (at, bytes) => (at + bytes > size ? null : bytesOf(handle, at, bytes)));
      return { ...files, close: () => handle.close() };
    } catch (error) {
      await handle.close();
      throw error;
    }
  }
  const root = await realpath(path);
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

/** The project with the code of the app at `path`. A map is whole without it, so trouble reading the app only leaves it out. */
export async function withAppCode(project: StudioProject, path: string): Promise<StudioProject> {
  try {
    const files = await openApp(path);
    try { return await withExcerpts(project, files); } finally { await files.close(); }
  } catch {
    return project;
  }
}
