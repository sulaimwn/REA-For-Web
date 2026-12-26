// What happens to an app or a map between the moment it's picked and the moment it's drawn. All of it in this browser.
import { compareVersions, prepareAnatomy, titleOf } from '@rea-studio/anatomy';
import type { StudioProject } from '@rea-studio/schema';
import { nameOf, type InHand } from './dropped';
import { findInDroppedFolder, isReadableHere, openUp, type Found, type Identified } from './identify-upload';
import { ProjectFileError, readProjectFile } from './open-project';
import { readHere, ReadHereError, warmUp, whyNot, type Stuck } from './read-here';

export { ProjectFileError } from './open-project';
export { ReadHereError, whyNot } from './read-here';

export interface Opened {
  project: StudioProject;
  title: string;
  note: string;
  /** The app this browser made the map from, for REA to read next. */
  app: Found | null;
  /** A finished map without its app: what it says of itself can't be checked. */
  hearsay: boolean;
  /** Another version of it that came along. */
  other?: StudioProject;
}
/** An app that was looked at. `stuck`: it was read too, and why there's no map of it. */
export interface Picked { app: Found; /** What it's called on the visitor's disk. */ name: string; what: Identified; deeper: boolean; stuck?: Stuck }
/** Whether its map can be made right away, without a word from whoever picked it. */
export const isPlain = ({ what, deeper }: Picked) => !deeper && what.verdict === 'ok' && isReadableHere(what);
export const canMap = ({ what, stuck }: Picked) => !stuck && isReadableHere(what);

type How = { signal: AbortSignal; onShare: (share: number) => void };

/** Maps are JSON. Programs for Linux and Mac have no ending to know them by, so what's inside decides. */
const isMap = async (f: File) => (await f.slice(0, 64).text()).trimStart().startsWith('{');

/** A finished map among what was picked, with the app it was made from if that's there too. Null when there's none. */
export async function openMap({ folder, files, found }: InHand, how: How): Promise<Opened | null> {
  const maps = folder || found ? [] : await Promise.all(files.map(isMap));
  const map = files.find((_, i) => maps[i]);
  if (!map) return null;
  const read = await readProjectFile(map);
  const app = files.find((f) => /\.asar$/iu.test(f.name));
  const opened = 'Opened from a file on this computer, without uploading it';
  // The code in a map file is whatever its maker put there. The app itself always says it better.
  const [project, note] = app ? [await readHere({ app, project: read }, how), opened]
    : [read, read.excerpts?.length ? `${opened}. The lines of code are the ones in the map file. Open the app’s own app.asar with it to see them from there` : opened];
  await prepareAnatomy(project.target.appKind);
  return { project, title: titleOf(project), note, app: null, hearsay: !app };
}

/** What was picked, looked at from the outside: which app it is, or why it isn't one. */
export async function look(given: InHand, signal: AbortSignal): Promise<Picked> {
  const { folder, files, found, deeper = false } = given;
  if (!folder && !found && files.length > 1) throw new ProjectFileError('One app at a time, please. Pick a single file, or drop the app’s whole folder.');
  const inside = folder ? await findInDroppedFolder(folder) : null;
  if (folder && !inside) throw new ProjectFileError(`No program was found in ${folder.name}. Pick the app’s own file instead.`);
  if (Array.isArray(inside)) return {
    app: { file: inside[0]!, missing: [] }, name: folder!.name, deeper,
    what: { verdict: 'fixable', id: 'several', title: `${inside.length} Android apps are in ${folder!.name}`, message: 'Which one shall it be?', fixes: inside.map((f) => ({ label: f.name, run: async () => f })) },
  };
  const first: Found = found ?? (inside ? { prepared: true, ...inside } : { file: files[0]!, missing: [] });
  // How big it may be depends on where it's read, so that's asked when it's sent.
  const { found: what, file, taken } = await openUp(first.file, { unpackedAsarSupported: true, maxBytes: Infinity, signal });
  // Programs for Linux and the Mac have no ending. The server wants one, and people don't.
  const isRenamed = file.name.startsWith(`${first.file.name}.`);
  return { app: { ...first, file, ...(taken ? { prepared: true } : {}) }, name: isRenamed ? first.file.name : file.name, what, deeper };
}

/** Its map, made here. */
export async function mapOf({ app, name }: Picked, how: How): Promise<Opened> {
  const project = await readHere({ app: app.file, name, folder: app.packed !== undefined }, how);
  await prepareAnatomy(project.target.appKind);
  const lost = app.missing.length;
  return { project, title: titleOf(project), app, hearsay: false, note: `Your browser read the app by itself, without uploading it${lost ? `. It lists ${lost === 1 ? 'a file that wasn’t' : `${lost.toLocaleString('en-US')} files that weren’t`} in the folder` : ''}` };
}

/** Another app or map, for holding against the one that's open. Errors are written for whoever picked it. */
export async function projectFrom(given: InHand, how: How): Promise<StudioProject> {
  const made = await openMap(given, how);
  if (made) return made.project;
  const picked = await look(given, how.signal);
  if (!canMap(picked)) throw new Error(`${picked.what.title}. ${picked.what.message}`);
  try { return (await mapOf(picked, how)).project; } catch (e) {
    const stuck = e instanceof ReadHereError ? whyNot(e.problem) : null;
    throw stuck ? new Error(`${stuck.title}. ${stuck.message}`) : e;
  }
}

/** Two versions at once: the newer one's map, and the other to hold against it. */
export async function openPair([first, second]: readonly [File, File], how: How): Promise<Opened & { other: StudioProject }> {
  const [a, b] = [await projectFrom({ folder: null, files: [first] }, how), await projectFrom({ folder: null, files: [second] }, how)];
  const [project, other] = compareVersions(a.target.version, b.target.version) >= 0 ? [a, b] : [b, a];
  return { project, other, title: titleOf(project), app: null, hearsay: false, note: 'Your browser read both versions by itself, without uploading them' };
}

/** Everything that reading and drawing an app may need, fetched ahead. After this it works without a connection. */
export async function getReady(): Promise<void> {
  await Promise.all([warmUp(), ...(['electron', 'dotnet', 'native', 'android'] as const).map((kind) => prepareAnatomy(kind))]);
}

export { nameOf };
