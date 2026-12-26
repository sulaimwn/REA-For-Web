// What the reading thread does with one app. Apart from the thread itself, so that tests can run it.
import { fingerprint } from './fingerprint.ts';
import type { Job, News } from './read-here.ts';

const isArchive = (head: Uint8Array) => head[0] === 4 && head[1] === 0 && head[2] === 0 && head[3] === 0;

/** Everything that reading may need, loaded ahead. */
export const loadReaders = () => Promise.all([import('@rea-studio/rea-adapter/look').then((m) => m.loadAll()), import('@rea-studio/rea-adapter/first-look'), import('@rea-studio/rea-adapter/code')]);

export async function readApp({ app, name = app.name, project, folder, beside, room }: Job, onShare: (share: number) => void): Promise<News> {
  const how = { room, onRead: (done: number, of: number) => onShare(of ? done / of : 1) };
  try {
    const sha256 = await fingerprint(app);
    // In any other version of the app, line 17 is a different line.
    if (project && project.target.sha256 !== sha256) return { problem: 'other-app' };
    const read = async (at: number, bytes: number) => new Uint8Array(await app.slice(at, at + bytes).arrayBuffer());
    const about = { name, sha256 };
    if (!project && !isArchive(await read(0, 4))) {
      const { lookAtApp, whyUnread } = await import('@rea-studio/rea-adapter/look');
      const source = { size: app.size, read };
      const made = await lookAtApp(source, about);
      return made ? { project: made } : { problem: await whyUnread(source) };
    }
    const { asarFiles, firstLook } = await import('@rea-studio/rea-adapter/first-look');
    const files = await asarFiles(async (at, bytes) => (at + bytes > app.size ? null : read(at, bytes)));
    const made = project ? await (await import('@rea-studio/rea-adapter/code')).withCode(project, files, how) : await firstLook(files, { ...about, format: folder ? 'directory' : 'asar', beside }, how);
    return made ? { project: made } : { problem: 'no-code' };
  } catch {
    return { problem: 'damaged' };
  }
}
