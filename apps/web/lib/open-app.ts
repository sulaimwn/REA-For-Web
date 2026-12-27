// What happens to an app or a map between the moment it's picked and the moment it's drawn. All of it in this browser.
import { buildAnatomy, prepareAnatomy, prepareFor, prepareInstalling, readableName, titleOf } from '@rea-studio/anatomy';
import { compareMaps, compareVersions } from '@rea-studio/anatomy/compare';
import type { StudioProject } from '@rea-studio/schema';
import { enginesIn } from '@rea-studio/rea-adapter/app-finder';
import { withInstaller } from '@rea-studio/rea-adapter/installer';
import { fileInside, findInDroppedFolder, findInPackage, partsTogether, type Choice, type Found, type Several, type Surroundings } from './app-in-folder';
import { nameOf, type InHand } from './dropped';
import type { Body } from './folder-entry';
import { identifyUpload, isReadableHere, openUp, type Identified } from './identify-upload';
import { ProjectFileError, readProjectFile } from './open-project';
import { readHere, ReadHereError, warmUp, whyNot, type Around, type Stuck } from './read-here';
import { Locked, openPackage, warmUp as warmUpUnpacking, type Package } from './unpack';
import { inOrder, type Release } from './versions';

export { ProjectFileError } from './open-project';
export { ReadHereError, whyNot } from './read-here';
export { inOrder } from './versions';

/** One version of an app: its map, with the app that this was made from where that's at hand. */
export interface Version {
  project: StudioProject;
  app: File | null;
  /** What it's called on the visitor's disk, and when it was last changed there. They tell versions apart that don't say which they are. */
  called: string | null;
  changed: number | null;
}
export const releaseOf = ({ project: { target }, called, changed }: Pick<Version, 'project' | 'called' | 'changed'>): Release => ({ name: target.name, version: target.version, called, changed });

/** Several apps came as one, and only the visitor knows which is meant. */
export class WhichOne extends Error { constructor(message: string, readonly options: { label: string; take: () => Promise<InHand> }[]) { super(message); } }

export interface Opened extends Pick<Version, 'project' | 'called' | 'changed'> {
  title: string;
  note: string;
  /** The app this browser made the map from, for REA to read next. */
  app: Found | null;
  /** A finished map without its app: what it says of itself can't be checked. */
  hearsay: boolean;
  /** Another version of it that came along. */
  other?: Version;
}
/** An app that was looked at. `stuck`: it was read too, and why there's no map of it. */
export interface Picked {
  app: Found;
  /** What it's called on the visitor's disk: the file that's read, and what was picked, which can be a folder with it, or an installer. */
  name: string;
  called: string;
  changed: number;
  what: Identified;
  deeper: boolean;
  stuck?: Stuck;
  /** Several apps came as one: to pick one of them. */
  which?: Choice[];
}
/** Whether its map can be made right away, without a word from whoever picked it. */
export const isPlain = ({ what, deeper }: Picked) => !deeper && what.verdict === 'ok' && isReadableHere(what);
export const canMap = ({ what, stuck }: Picked) => !stuck && isReadableHere(what);

/** `onSeen`: how many files and folders of a big folder were looked at so far. `onUnpack`: how much of an installer is unpacked. */
type How = { signal: AbortSignal; onShare: (share: number) => void; onSeen?: (n: number) => void; onUnpack?: (share: number) => void };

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
  await prepareFor(project);
  return { project, title: titleOf(project), note, app: null, hearsay: !app, called: map.name, changed: app?.lastModified ?? null };
}

/** What may have an app in it, by what it looks like from the outside. Any program for Windows can be an installer. */
const MAY_HOLD = /^(?:installer|installer-name|windows-program|updater|dotnet|zip|zip-damaged|ipa|msix|archive|deb|rpm|snap|pkg|msi|dmg|appimage|unknown)$/u;
const KINDS: Record<Package['kind'], string> = { installer: 'installer', package: 'package', archive: 'archive', image: 'disk image' };

/** An app out of the installer or archive that it came in. `why`: there's none, or none that can be got at. Null when the file is something else. */
async function unwrap(file: File, { signal, onSeen, onUnpack }: Pick<How, 'signal' | 'onSeen' | 'onUnpack'>): Promise<{ inside: Found | Several } | { why: Identified } | null> {
  const seen = await identifyUpload(file, { maxBytes: Infinity });
  if (!MAY_HOLD.test(seen.id)) return null;
  const stop = (title: string, message: string): { why: Identified } => ({ why: { verdict: 'stop', id: 'no-app', title, message, ...(seen.help ? { help: seen.help } : {}) } });
  let what: Package | null;
  try { what = await openPackage(file, file.name.replace(/\.[^.]*$/u, '') || file.name, { signal, onShare: onUnpack }); } catch (e) {
    if (e instanceof Locked) return stop('This can’t be unpacked here', e.message);
    throw e;
  }
  // A program that isn't there to install anything has a map of its own.
  if (!what) return null;
  const inside = await findInPackage(what, { signal, onSeen });
  const from = { file: file.name, about: what.about, installing: what.installing };
  if (inside) return { inside: 'apps' in inside ? { ...inside, apps: inside.apps.map(({ label, take }) => ({ label, take: async () => ({ ...await take(), from }) })) } : { ...inside, from } };
  // Some programs keep an archive with their pictures or their pages behind them. They're the app themselves.
  if (/^(?:windows-program|dotnet|updater)$/u.test(seen.id)) return null;
  return what.kind === 'installer' ? stop('There’s no app in this installer', 'It probably fetches the app from the internet while it installs it. Install it, then drop the folder that the app ends up in.') : stop(`There’s no app in this ${KINDS[what.kind]}`, 'Drop an app’s installer here, or the folder it’s installed in, or its own file.');
}

/** What was picked, looked at from the outside: which app it is, or why it isn't one. */
export async function look(given: InHand, how: Pick<How, 'signal' | 'onSeen' | 'onUnpack'>): Promise<Picked> {
  const { signal, onSeen } = how;
  const { folder, found, deeper = false } = given;
  const whole = partsTogether(given.files);
  const files = whole ? [whole] : given.files;
  if (!folder && !found && files.length > 1) throw new ProjectFileError('One app at a time, please. Pick a single file, or drop the app’s whole folder.');
  const wrapped = folder || found || whole ? null : await unwrap(files[0]!, how);
  const outside = folder?.name ?? files[0]?.name ?? '';
  if (wrapped && 'why' in wrapped) return { app: { file: files[0]!, missing: [] }, name: outside, called: outside, changed: files[0]!.lastModified, deeper, what: wrapped.why };
  const inside = folder ? await findInDroppedFolder(folder, { signal, onSeen, unpack: (file) => openPackage(file, file.name, { signal }) }) : wrapped?.inside ?? null;
  if (folder && !inside) throw new ProjectFileError(`No program was found in ${folder.name}. Pick the app’s own file instead.`);
  if (inside && 'apps' in inside) return {
    app: { file: new File([], outside), missing: [] }, name: outside, called: outside, changed: 0, deeper, which: inside.apps.map((one) => ({ ...one, label: readableName(one.label) })),
    what: { verdict: 'fixable', id: 'several', title: `${inside.apps.length.toLocaleString('en-US')} ${{ android: 'Android apps', extension: 'extensions', package: 'packages', desktop: 'apps' }[inside.of]} are in ${/^extensions$/iu.test(outside) ? 'this folder' : outside}`, message: inside.of === 'extension' || inside.of === 'package' ? 'Each name opens its map.' : 'Which one shall it be?' },
  };
  const first: Found = found ?? (inside ? { prepared: true, ...inside } : { file: files[0]!, missing: [] });
  // How big it may be depends on where it's read, so that's asked when it's sent.
  const { found: what, file, taken }: Awaited<ReturnType<typeof openUp>> = first.isExtension ? { found: { verdict: 'ok', id: 'asar', title: 'Extension', message: '' }, file: first.file, taken: false } : await openUp(first.file, { unpackedAsarSupported: true, maxBytes: Infinity, signal });
  // Programs for Linux and the Mac have no ending. The server wants one, and people don't.
  const isRenamed = file.name.startsWith(`${first.file.name}.`);
  const name = isRenamed ? first.file.name : file.name;
  return { app: { ...first, file, ...(taken ? { prepared: true } : {}) }, name, called: first.from?.file ?? folder?.name ?? name, changed: first.file.lastModified, what, deeper };
}

/** How long the exact release of Electron may take once everything else is read. */
const GRACE_MS = 800;
/** What the reader looks at in the folder an app is installed in: native add-ons, and the programs that may hold Electron. In any other folder nothing says whose those are. */
async function surroundings({ rest, isInstalled, isPacked }: Surroundings, isRead: Promise<void>): Promise<Around> {
  const { files, hushed, isCut } = await rest();
  // One that can't be opened, or not be unpacked, is only listed.
  const opened = async (some: Iterable<readonly [string, Body]>) => (await Promise.all([...some].map(async ([path, body]) => ({ path, file: await body.file().catch(() => null) })))).flatMap(({ path, file }) => (file ? [{ path, file }] : []));
  const list = [...files].map(([path, body]) => ({ path, bytes: body.size }));
  if (!isInstalled) return { list, hushed, isCut, addons: [], engines: [], info: null };
  const programs = enginesIn(files).slice(0, isPacked ? 1 : undefined);
  // Nobody waits for 200 MB to be unpacked only to learn which Electron that is. A small file next to it says nearly as much.
  const blob = isPacked && programs[0] ? [...files].find(([path]) => /(?:^|\/)(?:snapshot_blob|v8_context_snapshot[\w.]*)\.bin$/iu.test(path)) : undefined;
  const all = opened(programs.map(({ path, file }) => [path, file] as const));
  const [addons, engines, info, snapshot] = await Promise.all([
    opened([...files].filter(([path]) => /\.node$/iu.test(path))),
    blob ? Promise.race([all, isRead.then(() => new Promise<[]>((ok) => { setTimeout(ok, GRACE_MS, []); }))]) : all,
    files.get('Contents/Info.plist')?.file().catch(() => null), blob && opened([blob]),
  ]);
  return { list, hushed, isCut, addons, engines, info: info ?? null, snapshot: snapshot?.[0] ? { path: programs[0]!.path, file: snapshot[0].file } : null };
}

const WHAT: Partial<Record<StudioProject['target']['appKind'], string>> = { extension: 'the extension', 'editor-extension': 'the extension', 'npm-package': 'the package' };
/** Its map, made here. */
export async function mapOf({ app, name, called, changed }: Picked, how: How): Promise<Opened> {
  let isRead = () => {};
  const around = app.around ? surroundings(app.around, new Promise((ok) => { isRead = ok; })) : null;
  const beside = await app.beside?.list();
  const made = await readHere({ app: app.file, name, folder: app.packed !== undefined, isPackage: app.isPackage, installedAs: app.installedAs, ...(beside ? { beside, hushed: app.beside!.hushed } : {}), around }, { ...how, onShare: (share) => { if (share >= 1) isRead(); how.onShare(share); } });
  const { from } = app;
  const project = from ? withInstaller(made, from) : made;
  await prepareFor(project);
  const [lost, unread] = [app.missing.length, app.unread?.length ?? 0];
  const notes = [lost ? `It lists ${lost === 1 ? 'a file that wasn’t' : `${lost.toLocaleString('en-US')} files that weren’t`} in the folder` : '', unread ? `${unread === 1 ? 'One file or folder in it' : `${unread.toLocaleString('en-US')} files and folders in it`} couldn’t be opened, so ${unread === 1 ? 'that one is' : 'those are'} missing here` : ''];
  return { project, title: titleOf(project), app, hearsay: false, called, changed, note: [from ? `Your browser took ${WHAT[project.target.appKind] ?? 'the app'} out of ${from.file} and read it, without uploading it` : `Your browser read ${WHAT[project.target.appKind] ?? 'the app'} by itself, without uploading it`, ...notes].filter(Boolean).join('. ') };
}

export { letGo } from './read-here';
/** What stands out in the code of one extension or package among many: its map's checks, in short. The map itself isn't kept. */
export async function seenInCode({ take }: Choice, signal: AbortSignal): Promise<{ id: string; short?: string | undefined; fact?: string | undefined }[]> {
  const { file, beside, isPackage, installedAs } = await take();
  const project = await readHere({ app: file, folder: true, isPackage, installedAs, ...(beside ? { beside: await beside.list() } : {}) }, { signal, isOneOfMany: true });
  await prepareFor(project);
  return buildAnatomy(project).checks.map(({ id, short, fact }) => ({ id, short, fact }));
}

/** An app or a map, without a question on the way. Errors are written for whoever picked it. */
export async function openOne(given: InHand, how: How): Promise<Opened> {
  if (given.other) throw new ProjectFileError('Only one other version at a time can be held against this one. Drop one of the two.');
  const made = await openMap(given, how);
  if (made) return made;
  const picked = await look(given, how);
  const { what, which } = picked;
  if (which) throw new WhichOne(`${what.title}. ${what.message}`, which.map(({ label, take }) => ({ label, take: async () => ({ folder: null, files: [], found: await take() }) })));
  const stop = ({ title, message }: { title: string; message: string }) => new ProjectFileError(`${picked.name}: ${title}. ${message}`);
  if (!canMap(picked)) throw stop(what);
  try { return await mapOf(picked, how); } catch (e) {
    const stuck = e instanceof ReadHereError ? whyNot(e.problem) : null;
    throw stuck ? stop(stuck) : e;
  }
}

/** The map of one file inside an app, such as a native add-on or a program that comes along. It goes by the name it was picked by: three programs of one maker can call themselves the same. */
export async function openInside(app: Found, path: string, how: How): Promise<Opened> {
  const file = await fileInside(app, path, how.signal);
  const name = path.split('/').at(-1)!;
  if (!file) throw new ProjectFileError(`${name} isn’t in the file that was picked. The app keeps it next to that one: drop it on this site by itself.`);
  // Its advice for a picked file is to look for the app next to it. Here that's the map that is open.
  if ((await openUp(file, { maxBytes: Infinity, signal: how.signal })).found.id === 'electron-exe') throw new ProjectFileError(`${name} is Electron itself: a whole browser, the same in every app that’s made with it. The app’s own code is the map you have open.`);
  return { ...await openOne({ folder: null, files: [], found: { file, missing: [], prepared: true } }, how), title: name, called: name };
}

/** Two apps, two maps, or one of each. Null when what was picked is something else. */
async function bothOf({ folder, files, found, other }: InHand): Promise<{ two: [InHand, InHand]; map: boolean } | null> {
  if (other) return { two: [{ folder, files, ...(found ? { found } : {}) }, other], map: false };
  if (folder || found || files.length !== 2 || partsTogether(files)) return null;
  const [first, second] = await Promise.all(files.map(isMap));
  return { two: files.map((f) => ({ folder: null, files: [f] })) as [InHand, InHand], map: first !== second };
}

/** What needs no look from the outside: a finished map, or two versions of an app. Null when it's one app. */
export async function openAtOnce(given: InHand, how: How): Promise<Opened | null> {
  const both = await bothOf(given);
  if (!both) return openMap(given, how);
  // A map with the app it was made from. When the two are of different versions, that's what there is to see.
  let wrong: ReadHereError | null = null;
  if (both.map && given.files.some((f) => /\.asar$/iu.test(f.name))) {
    try { return await openMap(given, how); } catch (e) { if (e instanceof ReadHereError && e.problem === 'other-app') wrong = e; else throw e; }
  }
  const half = (from: number): How => ({ ...how, onShare: (share) => how.onShare(from + share / 2) });
  how.onShare(0);
  const [a, b] = [await openOne(both.two[0], half(0)), await openOne(both.two[1], half(0.5))];
  // The very same app can come in two installers that aren't the same.
  if (a.project.target.sha256 === b.project.target.sha256 && compareMaps(a.project, b.project).isSame) return a.app ? a : b;
  // Another app altogether, or the same version made anew: a slip of the hand, and no update.
  if (wrong && (a.project.target.name !== b.project.target.name || compareVersions(a.project.target.version, b.project.target.version) === 0)) throw wrong;
  // Two that say nothing of which came first are taken in the order they came in.
  const [now, before] = inOrder(releaseOf(a), releaseOf(b)).order > 0 ? [a, b] : [b, a];
  return { ...now, other: { project: before.project, app: before.app?.file ?? null, called: before.called, changed: before.changed } };
}

/** Everything that reading and drawing an app may need, fetched ahead. After this it works without a connection. */
export async function getReady(): Promise<void> {
  await Promise.all([warmUp(), warmUpUnpacking(), prepareInstalling(), import('@rea-studio/anatomy/compare'), import('./read-lines').then((m) => m.warmUp()), ...(['electron', 'dotnet', 'native', 'android', 'extension', 'editor-extension', 'npm-package'] as const).map((kind) => prepareAnatomy(kind))]);
}

export { nameOf };
