// What the reading thread does with one app. Apart from the thread itself, so that tests can run it.
import { withCode } from '@rea-studio/rea-adapter/code';
import { asarFiles, firstLook } from '@rea-studio/rea-adapter/first-look';
import { fingerprint } from './fingerprint.ts';
import type { Job, News } from './read-here.ts';

export async function readApp({ app, project, folder, room }: Job, onShare: (share: number) => void): Promise<News> {
  const how = { room, onRead: (done: number, of: number) => onShare(of ? done / of : 1) };
  try {
    const sha256 = await fingerprint(app);
    // In any other version of the app, line 17 is a different line.
    if (project && project.target.sha256 !== sha256) return { problem: 'other-app' };
    const files = await asarFiles(async (at, bytes) => (at + bytes > app.size ? null : new Uint8Array(await app.slice(at, at + bytes).arrayBuffer())));
    const made = project ? await withCode(project, files, how) : await firstLook(files, { name: app.name, sha256, format: folder ? 'directory' : 'asar' }, how);
    return made ? { project: made } : { problem: 'no-code' };
  } catch {
    return { problem: 'unreadable' };
  }
}
