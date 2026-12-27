// What the reading thread does with one app. Apart from the thread itself, so that tests can run it.
import { fingerprint } from './fingerprint.ts';
import type { Job, News } from './read-here.ts';

const isArchive = (head: Uint8Array) => head[0] === 4 && head[1] === 0 && head[2] === 0 && head[3] === 0;

/** Everything that reading may need, loaded ahead. */
export const loadReaders = () => Promise.all([import('@rea-studio/rea-adapter/look').then((m) => m.loadAll()), import('@rea-studio/rea-adapter/first-look'), import('@rea-studio/rea-adapter/code'), import('@rea-studio/rea-adapter/extension'), import('@rea-studio/rea-adapter/npm'), import('@rea-studio/rea-adapter/editor')]);

export async function readApp({ app, name = app.name, project, folder, isPackage, installedAs, beside, hushed = 0, around: later = null, room }: Job, onShare: (share: number) => void): Promise<News> {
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
      if (!made) return { problem: await whyUnread(source) };
      const around = await later;
      if (!around?.list.length) return { project: made };
      const { contentsOf, unlistedIn } = await import('@rea-studio/rea-adapter/code');
      return { project: { ...made, around: contentsOf(around.list), ...unlistedIn(around.hushed, around.isCut) } };
    }
    const { asarFiles, firstLook } = await import('@rea-studio/rea-adapter/first-look');
    const files = await asarFiles(async (at, bytes) => (at + bytes > app.size ? null : read(at, bytes)));
    // Where npm puts packages there's nothing else, whatever one of them has in it.
    if (!project && isPackage) {
      const { npmLook } = await import('@rea-studio/rea-adapter/npm');
      const made = await npmLook(files, { ...about, format: 'directory', beside, isSure: true, installedAs }, how);
      if (made) return { project: made };
    }
    // An extension of a browser comes the same way as an app in a folder. Its manifest is what tells.
    if (!project && folder && files.list().some((f) => f.path === 'manifest.json')) {
      const { extensionLook } = await import('@rea-studio/rea-adapter/extension');
      const made = await extensionLook(files, { ...about, format: 'directory', beside }, how);
      if (made) return { project: made };
    }
    // So does one of a code editor, whose package.json names the editor, and a package for npm, whose package.json says what it's for.
    if (!project && folder && files.list().some((f) => f.path === 'package.json')) {
      const { editorLook } = await import('@rea-studio/rea-adapter/editor');
      const { npmLook } = await import('@rea-studio/rea-adapter/npm');
      const made = await editorLook(files, { ...about, format: 'directory', beside }, how) ?? await npmLook(files, { ...about, format: 'directory', beside }, how);
      if (made) return { project: made };
    }
    const made = project ? await (await import('@rea-studio/rea-adapter/code')).withCode(project, files, how) : await firstLook(files, { ...about, format: folder ? 'directory' : 'asar', beside }, how);
    if (!made) return { problem: 'no-code' };
    // Whoever is still getting at the rest knows by this that everything else is done.
    onShare(1);
    const around = await later;
    const { withMachineCode } = await import('@rea-studio/rea-adapter/code');
    const source = (file: File) => ({ size: file.size, read: async (at: number, bytes: number) => new Uint8Array(await file.slice(at, at + bytes).arrayBuffer()) });
    return { project: project ? made : await withMachineCode(made, files, around ? { list: around.list, addons: around.addons.map(({ path, file }) => ({ path, source: source(file) })), engines: around.engines.map(({ path, file }) => ({ path, source: source(file) })), snapshot: around.snapshot ? { path: around.snapshot.path, source: source(around.snapshot.file) } : null, info: around.info && source(around.info), hushed: around.hushed, isCut: around.isCut } : null, hushed).catch(() => made) };
  } catch {
    return { problem: 'damaged' };
  }
}
