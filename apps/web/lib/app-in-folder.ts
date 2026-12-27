// The app in a folder that was dropped or picked: which one it is, its code in one file, and what else belongs to it.
// Files are pointed to and not read, apart from the few that say what's what. Nothing is sent.
import { appsIn, isHelper, isPrivateName, releasesOf, restOf, type AppHere, type Disk, type Home, type How, type Rest } from '@rea-studio/rea-adapter/app-finder';
import { readEditorManifest, type EditorManifest } from '@rea-studio/rea-adapter/editor';
import { installedManifest, type NpmManifest } from '@rea-studio/rea-adapter/npm';
import { readManifest, type Manifest } from '@rea-studio/rea-adapter/extension';
import type { CameIn } from '@rea-studio/rea-adapter/installer';
import { bodyOf, openFile, type Body } from './folder-entry.ts';
import { extract, identifyUpload, MAX_DIRECTORY, MIB, read, rename, stem, text, utf8, zipEntries, type AsarEntry } from './identify-upload.ts';
import { isProgram } from './programs.ts';
import type { Package } from './unpack.ts';

const listFolder = (dir: FileSystemEntry) => new Promise<FileSystemEntry[]>((resolve, reject) => {
  const reader = (dir as FileSystemDirectoryEntry).createReader(), all: FileSystemEntry[] = [];
  const next = () => reader.readEntries((batch) => { if (batch.length) { all.push(...batch); next(); } else resolve(all); }, reject);
  next();
});
const disk: Disk<FileSystemEntry, Body> = { list: listFolder, open: bodyOf, text: async (b) => (await b.file()).text(), manifest: async (b) => asarText(await b.file(), 'package.json') };

/** What a folder, or a file that was picked, came down to. */
export interface Found {
  file: File;
  /** Files the app lists but the folder doesn't have. They're left out, so tell the visitor. */
  missing: string[];
  /** Files and folders that couldn't be opened: some paths are too long for the browser, and some nobody may read. */
  unread?: string[];
  /** For an app folder that was packed here: the files that went in, and the ones that stay on the visitor's disk. */
  packed?: Packed;
  /** A file of the folder that stayed out, and what those are. Nothing about them leaves this computer. `hushed`: how many aren't even named. */
  beside?: { take: (path: string) => Promise<File | null>; list: () => Promise<{ path: string; bytes: number }[]>; hushed: number };
  /** The rest of the folder that a desktop app is installed in, outside its own code. */
  around?: Surroundings;
  /** It's an extension of a browser or an editor. That can be nothing but a few colors, or a link to a website, and still ask for a lot. */
  isExtension?: true;
  /** It's a package for npm, and was where only those are. */
  isPackage?: true;
  /** The name that npm put that under. */
  installedAs?: string;
  /** The folder with the packages that npm installed for it, when it's a project of somebody's own. */
  packages?: FileSystemDirectoryEntry;
  /** The release before this one, when both lay in the folder. */
  older?: { version: string; take: () => Promise<Found> };
  /** It came out of a folder, so a visitor who has to pick it again won't know where it is, or that it isn't on their disk. */
  prepared?: boolean;
  /** The installer or archive that it was taken out of, and what that says of the app and does with a computer. */
  from?: CameIn;
}
export interface Packed { sent: string[]; kept: string[] }
/** Files in a folder, by their place in it. They're only listed once somebody wants to know. */
export interface Surroundings {
  rest: () => Promise<Rest<Body>>;
  /** The folder is the app's own. In any other, only the programs in it are listed, and nothing says that they belong to it. */
  isInstalled: boolean;
  /** Getting at a big file in there takes seconds, because it has to be unpacked. */
  isPacked?: boolean;
  take: (path: string) => Promise<File | null>;
}
/** `isPacked`: the folder is an archive, and its files aren't on the disk. `unpack`: what a file holds that is an archive itself. */
type Search = How & { isPacked?: boolean; /** It's what npm sends around for a package. */ isPublished?: boolean; unpack?: (file: File) => Promise<Pick<Package, 'folder' | 'rest'> | null> };
/** `manifest`: what an extension of a browser or an editor, or a package for npm, says of itself, before its code is read. */
export interface Choice { label: string; take: () => Promise<Found>; manifest?: Manifest | EditorManifest | NpmManifest }
/** Several apps are in the folder, and only the visitor knows which one is meant. */
export interface Several { of: 'android' | 'desktop' | 'extension' | 'package'; apps: Choice[] }

/** A file out of the archive that an Electron app's code is in. Null when it's not there, or kept outside. */
async function asarFileAt(archive: File, path: string): Promise<File | null> {
  try {
    const head = await read(archive, 0, 16);
    const [headerSize, jsonSize] = [head.getUint32(4, true), head.getUint32(12, true)];
    if (head.getUint32(0, true) !== 4 || headerSize > MAX_DIRECTORY || jsonSize > headerSize) return null;
    let entry: AsarEntry | undefined = JSON.parse(utf8(await read(archive, 16, jsonSize), 0, jsonSize)) as AsarEntry;
    for (const step of path.split('/')) entry = entry?.files && Object.hasOwn(entry.files, step) ? entry.files[step] : undefined;
    if (!entry || entry.unpacked || typeof entry.size !== 'number' || typeof entry.offset !== 'string') return null;
    const from = 8 + headerSize + Number(entry.offset);
    return from + entry.size <= archive.size ? rename(archive.slice(from, from + entry.size), path.split('/').at(-1)!) : null;
  } catch { return null; }
}
async function asarText(archive: File, name: string): Promise<string> {
  const file = await asarFileAt(archive, name);
  return file && file.size <= MIB ? file.text() : '';
}

/** A file out of an Android app, or out of the part of it that has it. */
async function zipFileAt(file: File, path: string, signal: AbortSignal | undefined, isPart = false): Promise<File | null> {
  const entries = await zipEntries(file) ?? [];
  const found = entries.find((e) => e.name === path) ?? entries.find((e) => e.name.endsWith(`/${path}`));
  if (found) return extract(file, found, path.split('/').at(-1)!, signal);
  for (const part of isPart ? [] : entries.filter((e) => /\.apk$/iu.test(e.name))) {
    // The list of files says which part it's in. The map knows it by its place in the app.
    const isNamed = path.startsWith(`${part.name}/`);
    if (!isNamed && path.includes('.apk/')) continue;
    const inner = await zipFileAt(await extract(file, part, part.name, signal), isNamed ? path.slice(part.name.length + 1) : path, signal, true);
    if (inner) return inner;
  }
  return null;
}

/** One file of an app, to be looked at by itself. Null when it isn't in what was picked. `../` leads to what's around its code. */
export async function fileInside({ file, beside, around }: Found, path: string, signal?: AbortSignal): Promise<File | null> {
  if (path.startsWith('../')) return await around?.take(path.slice(3)) ?? null;
  const start = text(await read(file, 0, 4), 0, 4);
  if (start.startsWith('PK')) return zipFileAt(file, path, signal);
  return await asarFileAt(file, path) ?? await beside?.take(path) ?? null;
}

const ANDROID = /\.(?:apk|apks|xapk|apkm|aab)$/iu;
const SPLIT = /^(?:split_|config[._]).*\.apk$/iu;
/** At the end of whatever is put together here, for the newest of its files. */
const latest = (files: readonly File[]) => files.reduce((n, f) => Math.max(n, f.lastModified), 0);

/**
 * The parts of one Android app, as they're copied off a phone, in one file: base.apk, split_config.arm64_v8a.apk and so on.
 * Null when these aren't that. Nothing is copied: the file points to where the parts are.
 */
export function partsTogether(files: readonly File[]): File | null {
  const others = files.filter((f) => !SPLIT.test(f.name));
  const bytes = files.reduce((n, f) => n + f.size, 0);
  if (files.length < 2 || others.length !== 1 || !files.every((f) => /\.apk$/iu.test(f.name)) || bytes > 0xf0000000) return null;
  const [out, list]: [BlobPart[], BlobPart[]] = [[], []];
  let [at, listed] = [0, 0];
  for (const f of files) {
    const name = new TextEncoder().encode(f.name);
    const [local, entry] = [new DataView(new ArrayBuffer(30 + name.length)), new DataView(new ArrayBuffer(46 + name.length))];
    // What both headers say of a file: how it's stored, how big it is, and how long its name is.
    const say = (v: DataView<ArrayBuffer>, mark: number, from: number) => { v.setUint32(0, mark); v.setUint16(from, 20, true); v.setUint16(from + 2, 0x800, true); v.setUint32(from + 14, f.size, true); v.setUint32(from + 18, f.size, true); v.setUint16(from + 22, name.length, true); };
    say(local, 0x504b0304, 4);
    say(entry, 0x504b0102, 6);
    entry.setUint32(42, at, true);
    new Uint8Array(local.buffer, 30).set(name);
    new Uint8Array(entry.buffer, 46).set(name);
    out.push(local.buffer, f);
    list.push(entry.buffer);
    at += local.byteLength + f.size;
    listed += entry.byteLength;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x504b0506);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, listed, true);
  end.setUint32(16, at, true);
  return new File([...out, ...list, end.buffer], `${stem(others[0]!.name)}.apks`, { type: 'application/octet-stream', lastModified: latest(files) });
}

/** The manifest of a browser extension, when that's what a folder holds. */
async function extensionIn(dir: FileSystemDirectoryEntry, entries: readonly FileSystemEntry[]): Promise<Manifest | null> {
  const file = entries.find((e) => e.isFile && e.name === 'manifest.json');
  const body = file && await openFile(file).catch(() => null);
  if (!body || body.size > MIB) return null;
  const read = (path: string) => new Promise<string | null>((ok) => { dir.getFile(path, {}, (e) => { openFile(e).then((f) => f.text()).then(ok, () => ok(null)); }, () => ok(null)); });
  return readManifest(await body.text(), read).catch(() => null);
}
const textIn = (dir: FileSystemDirectoryEntry) => (path: string) => new Promise<string | null>((ok) => { dir.getFile(path, {}, (e) => { openFile(e).then((f) => (f.size > MIB * 4 ? null : f.text())).then(ok, () => ok(null)); }, () => ok(null)); });
/** The same for an extension of VS Code, or of an editor like it. */
async function editorExtensionIn(dir: FileSystemDirectoryEntry): Promise<EditorManifest | null> {
  const read = textIn(dir);
  const written = await read('package.json');
  return written !== null && /"vscode"/u.test(written) ? readEditorManifest(written, read).catch(() => null) : null;
}
/** Those that an editor has: `publisher.name-1.2.3`, each in a folder of its own, next to a list of them. */
const IN_AN_EDITOR = /^[\w-]+\.[\w.-]+-\d+\.\d+/u;
async function editorExtensionsIn(root: FileSystemDirectoryEntry, how: Search): Promise<Found | Several | null> {
  const folders = (await listFolder(root)).filter((e) => e.isDirectory && !e.name.startsWith('.')) as FileSystemDirectoryEntry[];
  const by = new Map<string, { dir: FileSystemDirectoryEntry; m: EditorManifest }[]>();
  for (let i = 0; i < Math.min(folders.length, 1_000); i += 24) {
    how.signal?.throwIfAborted();
    for (const { dir, m } of await Promise.all(folders.slice(i, i + 24).map(async (dir) => ({ dir, m: await editorExtensionIn(dir) })))) if (m) { const known = by.get(m.id); if (known) known.push({ dir, m }); else by.set(m.id, [{ dir, m }]); }
  }
  const all = [...by.values()].map((v) => v.sort((a, b) => (b.m.version ?? '').localeCompare(a.m.version ?? '', 'en', { numeric: true }))).sort((a, b) => a[0]!.m.name.localeCompare(b[0]!.m.name));
  const take = async ([newest, before]: (typeof all)[number]): Promise<Found> => ({
    ...await packFolder(newest!.dir, `${newest!.m.name}.asar`, how, 'extension'),
    ...(before && before.m.version !== newest!.m.version ? { older: { version: before.m.version ?? '', take: () => take([before]) } } : {}),
  });
  return all.length < 2 ? all[0] ? take(all[0]) : null : { of: 'extension', apps: all.map((v) => ({ label: `${v[0]!.m.name} ${v[0]!.m.version ?? ''}`.trim(), take: () => take(v), manifest: v[0]!.m })) };
}
/**
 * All the packages of a project, by the folders that npm put them in. What one says of itself doesn't matter for that: any of
 * them can claim another one's name. npm puts some into the folder of another one, those of one owner into a folder with
 * that name, and pnpm all of them into one of its own.
 */
async function packagesIn(root: FileSystemDirectoryEntry, how: Search): Promise<Found | Several | null> {
  const folders = async (dir: FileSystemEntry) => (await listFolder(dir).catch(() => [])).filter((e) => e.isDirectory) as FileSystemDirectoryEntry[];
  type Dir = { dir: FileSystemDirectoryEntry; name: string };
  const found: (Dir & { m: NpmManifest })[] = [];
  /** `only`: in one of pnpm's folders there's one package, next to links to those that it needs. */
  const waiting: { folder: FileSystemDirectoryEntry; only?: string }[] = [{ folder: root }];
  const isPnpms = (await folders(root)).some((e) => e.name === '.pnpm');
  for (const { folder, only } of waiting) {
    const dirs = (await Promise.all((await folders(folder)).map(async (e): Promise<Dir[]> => {
      if (e.name === '.pnpm') { for (const kept of await folders(e)) { const name = /^(@[^+]+\+)?[^@]+/u.exec(kept.name)?.[0].replace('+', '/'); for (const x of await folders(kept)) if (x.name === 'node_modules' && name) waiting.push({ folder: x, only: name }); } return []; }
      return e.name.startsWith('.') ? [] : e.name.startsWith('@') ? (await folders(e)).map((dir) => ({ dir, name: `${e.name}/${dir.name}` })) : [{ dir: e, name: e.name }];
    }))).flat().filter(({ name }) => (only === undefined ? !(isPnpms && folder === root) : name === only));
    for (let i = 0; i < dirs.length && found.length < MOST_PACKAGES; i += 24) {
      how.signal?.throwIfAborted();
      for (const { dir, name, m, inner } of await Promise.all(dirs.slice(i, i + 24).map(async ({ dir, name }) => {
        const inside = await listFolder(dir).catch(() => []);
        const written = inside.some((e) => e.isFile && e.name === 'package.json') ? await textIn(dir)('package.json') : null;
        return { dir, name, m: written === null ? null : installedManifest(written, new Set(inside.map((e) => e.name)), name), inner: inside.find((e) => e.isDirectory && e.name === 'node_modules') };
      }))) {
        if (m) found.push({ dir, name, m });
        if (inner) waiting.push({ folder: inner as FileSystemDirectoryEntry });
      }
      how.onSeen?.(found.length);
    }
  }
  const all = found.sort((a, b) => a.name.localeCompare(b.name));
  const take = async ({ dir, name }: (typeof all)[number]): Promise<Found> => ({ ...await packFolder(dir, `${dir.name}.asar`, how, 'installed'), installedAs: name });
  return all.length < 2 ? all[0] ? take(all[0]) : null : { of: 'package', apps: all.map((one) => ({ label: `${one.name} ${one.m.version}`.trim(), take: () => take(one), manifest: one.m })) };
}
const MOST_PACKAGES = 20_000;
/** Browsers keep each extension in a folder with 32 letters for a name, and each version of it in one inside. */
const IN_A_BROWSER = /^[a-p]{32}$/u;
/** The extensions in a folder of a browser's: all of them, or one with its versions. */
async function extensionsIn(root: FileSystemDirectoryEntry, how: Search): Promise<Found | Several | null> {
  const folders = async (dir: FileSystemEntry) => (await listFolder(dir).catch(() => [])).filter((e) => e.isDirectory) as FileSystemDirectoryEntry[];
  const inside = await folders(root);
  const all = inside.filter((e) => IN_A_BROWSER.test(e.name));
  const found = (await Promise.all((all.length ? all : [root]).slice(0, 500).map(async (dir) => {
    const versions = (await Promise.all((dir === root ? inside : await folders(dir)).slice(0, 12).map(async (v) => { const m = await extensionIn(v, await listFolder(v).catch(() => [])); return m ? { dir: v, name: m.name ?? dir.name, version: m.version ?? '', manifest: m } : null; }))).filter((v) => v !== null);
    return versions.sort((a, b) => b.dir.name.localeCompare(a.dir.name, 'en', { numeric: true }));
  }))).filter((v) => v.length);
  const take = async ([newest, before]: (typeof found)[number]): Promise<Found> => ({
    ...await packFolder(newest!.dir, `${newest!.name}.asar`, how, 'extension'),
    ...(before && before.version !== newest!.version ? { older: { version: before.version, take: () => take([before]) } } : {}),
  });
  if (found.length < 2) return found[0] ? take(found[0]) : null;
  return { of: 'extension', apps: found.sort((a, b) => a[0]!.name.localeCompare(b[0]!.name)).map((v) => ({ label: `${v[0]!.name} ${v[0]!.version}`.trim(), take: () => take(v), manifest: v[0]!.manifest })) };
}
/** Firefox keeps each of its extensions in one file, and those of an editor can be downloaded as one. */
async function packedExtensionsIn(files: readonly FileSystemEntry[], how: Search): Promise<Found | Several | null> {
  const found: Choice[] = [];
  for (let i = 0; i < Math.min(files.length, 500); i += 4) {
    how.signal?.throwIfAborted();
    found.push(...(await Promise.all(files.slice(i, i + 4).map(async (e): Promise<Choice[]> => {
      const inside = await openFile(e).then(how.unpack!).catch(() => null);
      const root = inside && await insideVsix(inside.folder, await listFolder(inside.folder));
      const m = root && (await extensionIn(root, await listFolder(root)) ?? await editorExtensionIn(root));
      inside?.rest();
      const name = m?.name ?? stem(e.name);
      return m ? [{ label: `${name} ${m.version ?? ''}`.trim(), take: () => packFolder(root!, `${name}.asar`, how, 'extension'), manifest: /\.xpi$/iu.test(e.name) ? { ...m, isForFirefox: true } as Manifest : m }] : [];
    }))).flat());
  }
  return found.length > 1 ? { of: 'extension', apps: found.sort((a, b) => a.label.localeCompare(b.label)) } : found[0]?.take() ?? null;
}

/** An editor's extension comes in a package that has it in a folder of its own. */
async function insideVsix(root: FileSystemDirectoryEntry, top: readonly FileSystemEntry[]): Promise<FileSystemDirectoryEntry> {
  const inner = top.some((e) => e.isFile && e.name === 'extension.vsixmanifest') ? top.find((e) => e.isDirectory && e.name === 'extension') : undefined;
  return (inner as FileSystemDirectoryEntry | undefined) ?? root;
}

/**
 * For a dropped folder (a macOS .app is a folder too): the file worth reading, or null.
 * 0. An extension of a browser or a code editor, or the folder where one of those keeps them, or all the packages of a project.
 * 1. An app that ships as a plain folder, when that's the one that was dropped, packed into an .asar.
 * 2. Android apps, such as in Downloads. Several are named, to pick one of.
 * 3. app.asar or resources/app, a few levels down. Of several releases side by side, the one that says it's the newest,
 *    and of several apps, whichever the visitor picks. Files kept in app.asar.unpacked are put back into the archive.
 * 4. A native macOS app: the program in Contents/MacOS.
 * 5. Any other Windows or Linux program: the one that goes by the folder's name, or else the biggest.
 */
export async function findInDroppedFolder(root: FileSystemDirectoryEntry, how: Search = {}): Promise<Found | Several | null> {
  const top = await listFolder(root).catch(() => { throw new Error(`Your browser couldn’t look into ${root.name}. If you dropped it, try the button that picks a folder instead.`); });
  const extension = await extensionIn(root, top);
  if (extension) return packFolder(root, `${extension.name ?? root.name}.asar`, how, 'extension');
  if (root.name === 'node_modules') { const packages = await packagesIn(root, how); if (packages) return packages; }
  if (IN_A_BROWSER.test(root.name) || top.some((e) => e.isDirectory && IN_A_BROWSER.test(e.name))) { const found = await extensionsIn(root, how); if (found) return found; }
  const inside = await insideVsix(root, top);
  const forEditor = await editorExtensionIn(inside);
  if (forEditor) return packFolder(inside, `${forEditor.name}.asar`, how, 'extension');
  if (top.some((e) => e.isFile && e.name === 'package.json')) {
    const packages = how.isPublished ? undefined : top.find((e) => e.isDirectory && e.name === 'node_modules') as FileSystemDirectoryEntry | undefined;
    return { ...await packFolder(root, `${root.name}.asar`, how, how.isPublished ? 'package' : undefined), ...(packages ? { packages } : {}) };
  }
  // `.vscode` has a folder for them. That one has a list, or names that say what they are.
  const theirs = top.find((e) => e.isDirectory && e.name === 'extensions') as FileSystemDirectoryEntry | undefined;
  const kept = theirs && /^\.[\w-]+$/u.test(root.name) ? theirs : top.some((e) => (e.isFile && e.name === 'extensions.json') || (e.isDirectory && IN_AN_EDITOR.test(e.name))) || /^extensions$/iu.test(root.name) ? root : null;
  const extensions = kept && await editorExtensionsIn(kept, how);
  if (extensions) return extensions;
  const packed = top.filter((e) => e.isFile && /\.(?:xpi|crx|vsix)$/iu.test(e.name));
  if (how.unpack && packed.length && packed.length === top.filter((e) => e.isFile && !e.name.startsWith('.')).length) { const found = await packedExtensionsIn(packed, how); if (found) return found; }
  const phone = top.filter((e) => e.isFile && ANDROID.test(e.name)).sort((a, b) => b.name.localeCompare(a.name, 'en', { numeric: true })).slice(0, 40);
  const files = (await Promise.all(phone.map((e) => openFile(e).catch(() => null)))).filter((f) => f !== null);
  if (files.length) {
    const whole = files.length === 1 ? files[0]! : partsTogether(files);
    return whole ? { file: whole, missing: [], prepared: false } : { of: 'android', apps: files.map((file) => ({ label: file.name, take: async () => ({ file, missing: [] }) })) };
  }
  const apps = releasesOf(await appsIn(disk, root, how));
  if (apps.length === 1) return take(apps[0]!, root, how);
  if (apps.length) return { of: 'desktop', apps: apps.map((releases) => ({ label: [releases[0]!.name || 'An app without a name', releases[0]!.version].filter(Boolean).join(' '), take: () => take(releases, root, how) })) };
  if (/\.app$/iu.test(root.name)) {
    const inside = async (dir: FileSystemEntry | undefined, name: string) => (dir ? (await listFolder(dir).catch(() => [])).find((e) => e.isDirectory && e.name === name) : undefined);
    const folder = await inside(await inside(root, 'Contents'), 'MacOS');
    const programs = folder ? (await listFolder(folder).catch(() => [])).filter((e) => e.isFile) : [];
    const program = programs.find((e) => e.name === stem(root.name)) ?? programs[0];
    return program ? { file: await openFile(program), missing: [], around: surroundings({ folder: root, release: null }, true, how) } : null;
  }
  const found = await findProgram(root);
  return found && { ...found, around: surroundings({ folder: root, release: null }, false, how) };
}

const entryAt = (root: FileSystemDirectoryEntry, path: string, isFolder: boolean) => new Promise<FileSystemEntry>((ok, no) => { if (!path) ok(root); else if (isFolder) root.getDirectory(path, {}, ok, no); else root.getFile(path, {}, ok, no); });

/** The same for what an installer or an archive holds. All of that is the app's, and it's known which program it's for. */
export async function findInPackage({ folder, main, isPublished }: Pick<Package, 'folder' | 'main' | 'isPublished'>, given: How = {}): Promise<Found | Several | null> {
  const how: Search = { ...given, isPacked: true, ...(isPublished ? { isPublished } : {}) };
  if (main === null) {
    // Many have everything in one folder, and some that in another one. A Mac app is a folder too, and stays whole.
    let root = folder;
    for (let inside = await listFolder(root); inside.length === 1 && inside[0]!.isDirectory && !/\.app$/iu.test(root.name); inside = await listFolder(root)) root = inside[0] as FileSystemDirectoryEntry;
    return findInDroppedFolder(root, how);
  }
  const dir = main.slice(0, Math.max(0, main.lastIndexOf('/')));
  // Linux keeps the programs of all apps together, so there it's everything in the package.
  const own = /^(.*?\.app)\//iu.exec(main)?.[1] ?? (/^(?:usr(?:\/local)?(?:\/(?:bin|sbin|lib|games))?|s?bin)$/u.test(dir) ? '' : dir);
  const around = surroundings({ folder: await entryAt(folder, own, true), release: null }, true, how);
  const file = await openFile(await entryAt(folder, main, false));
  // .NET's .exe may only start the program. The code is in the .dll beside it.
  const code = (await identifyUpload(file, { maxBytes: Infinity })).id === 'dotnet-apphost' ? await entryAt(folder, `${dir ? `${dir}/` : ''}${stem(file.name)}.dll`, false).catch(() => null) : null;
  return { file: code ? await openFile(code) : file, missing: [], around };
}

/** The app in its newest release here, with what lies around it, and the release before. */
async function take([newest, before]: readonly AppHere<FileSystemEntry>[], root: FileSystemDirectoryEntry, how: Search): Promise<Found> {
  const { code, isArchive, isStarted, dir, home } = newest!;
  let found = isArchive ? await whole(code, dir) : await packFolder(code as FileSystemDirectoryEntry, `${root.name}.asar`, how);
  // Discord's own archive only shows its start-up screen. The rest comes along as a module.
  const isStarter = isArchive && (await identifyUpload(found.file, { unpackedAsarSupported: true, maxBytes: Infinity })).id === 'asar-discord-bootstrap';
  const core = isStarter ? await deepFile(home?.folder ?? root, /^core\.asar$/iu, 5) : null;
  if (core) found = { file: await openFile(core.entry), missing: [] };
  return {
    ...found,
    ...(home ? { around: surroundings(home, true, how, (path) => path === core?.path || (isStarted === true && path.toLowerCase().endsWith(`resources/${code.name.toLowerCase()}`))) } : {}),
    ...(before?.version && before.version !== newest!.version ? { older: { version: before.version, take: () => take([before], root, {}) } } : {}),
  };
}

/** An archive, with the files that were kept next to it put back in. */
async function whole(code: FileSystemEntry, dir: FileSystemEntry): Promise<Found> {
  const archive = await openFile(code);
  const outside = (await listFolder(dir).catch(() => [])).find((e) => e.isDirectory && e.name.toLowerCase() === `${code.name.toLowerCase()}.unpacked`);
  return outside ? mergeUnpacked(archive, outside as FileSystemDirectoryEntry) : { file: archive, missing: [] };
}

function surroundings(home: Home<FileSystemEntry>, isInstalled: boolean, { signal, isPacked = false }: Search, isCode: (path: string) => boolean = () => false): Surroundings {
  let found: Promise<Rest<Body>> | null = null;
  const rest = () => found ??= restOf(disk, home, { signal, skip: isCode, ...(isInstalled ? {} : { only: isProgram }) });
  return { rest, isInstalled, isPacked, take: async (path) => await (await rest()).files.get(path)?.file() ?? null };
}

/** The first file with such a name, the newest folder of each level first. `path`: from the folder that the search began in. */
async function deepFile(dir: FileSystemEntry, name: RegExp, depth: number, at = ''): Promise<{ entry: FileSystemEntry; path: string } | null> {
  const entries = (await listFolder(dir).catch(() => [])).sort((a, b) => b.name.localeCompare(a.name, 'en', { numeric: true }));
  const here = entries.find((e) => e.isFile && name.test(e.name));
  if (here) return { entry: here, path: `${at}${here.name}` };
  for (const e of depth > 0 ? entries : []) { const found = e.isDirectory && !/^(?:locales|node_modules)$/iu.test(e.name) ? await deepFile(e, name, depth - 1, `${at}${e.name}/`) : null; if (found) return found; }
  return null;
}

/** A program for Linux, by its first bytes: nothing in its name says so. */
async function isLinuxProgram(file: File): Promise<boolean> {
  const head = await read(file, 0, 20);
  return head.byteLength === 20 && head.getUint32(0) === 0x7f454c46 && [2, 3].includes(head.getUint16(16, head.getUint8(5) === 1));
}

async function findProgram(root: FileSystemDirectoryEntry): Promise<Found | null> {
  let folders = [root];
  for (let depth = 0; depth < 2 && folders.length; depth++) {
    const inside = await Promise.all(folders.slice(0, 40).map(async (dir) => ({ dir, entries: await listFolder(dir).catch(() => []) })));
    const named = (pattern: RegExp) => Promise.all(inside.flatMap(({ dir, entries }) => entries.filter((e) => e.isFile && pattern.test(e.name) && !isHelper(e.name)).slice(0, 40).map(async (e) => ({ dir, entries, file: await openFile(e).catch(() => null) })))).then((all) => all.flatMap((p) => (p.file ? [{ ...p, file: p.file }] : [])));
    let programs = await named(/\.exe$/iu);
    if (!programs.length) { const plain = await named(/^[^.]+$|\.(?:bin|x86_64|elf)$/iu); const fits = await Promise.all(plain.map((p) => isLinuxProgram(p.file))); programs = plain.filter((_, i) => fits[i]); }
    const plain = (name: string) => stem(name).toLowerCase().replace(/[^a-z0-9]/gu, '');
    const isNamed = (p: (typeof programs)[number]) => Number(plain(p.file.name) === plain(`${root.name}.`) || plain(p.file.name) === plain(`${p.dir.name}.`));
    const best = programs.sort((a, b) => isNamed(b) - isNamed(a) || b.file.size - a.file.size)[0];
    if (best) {
      // .NET's .exe may only start the program. The code is in the .dll beside it.
      const code = best.entries.find((e) => e.isFile && e.name.toLowerCase() === `${stem(best.file.name).toLowerCase()}.dll`);
      const isStarter = code !== undefined && (await identifyUpload(best.file)).id === 'dotnet-apphost';
      return { file: isStarter ? await openFile(code) : best.file, missing: [] };
    }
    folders = inside.flatMap(({ entries }) => entries.filter((e) => e.isDirectory) as FileSystemDirectoryEntry[]);
  }
  return null;
}

/** The archive with this file list in front of these bytes. Offsets in `tree` count from the end of the list. `changed`: when its files last were. */
function asarFile(tree: AsarEntry, body: (Blob | File)[], name: string, changed: number): File {
  const json = new TextEncoder().encode(JSON.stringify(tree));
  const padded = Math.ceil(json.length / 4) * 4;
  const header = new DataView(new ArrayBuffer(16 + padded));
  [4, 8 + padded, 4 + padded, json.length].forEach((value, i) => header.setUint32(i * 4, value, true));
  new Uint8Array(header.buffer, 16).set(json);
  return new File([header.buffer, ...body], name, { type: 'application/octet-stream', lastModified: changed });
}

/**
 * Puts the files from app.asar.unpacked back into the archive, so the analyzer gets the whole app.
 * Files already inside keep their offsets; the others are added after them. An archive that can't be
 * read is returned unchanged (identifyUpload then explains what's wrong).
 */
export async function mergeUnpacked(archive: File, folder: FileSystemDirectoryEntry): Promise<Found> {
  const head = await read(archive, 0, 16);
  const headerSize = head.byteLength === 16 ? head.getUint32(4, true) : 0;
  if (headerSize < 8 || headerSize > MAX_DIRECTORY) return { file: archive, missing: [] };
  let tree: AsarEntry;
  try { tree = JSON.parse(utf8(await read(archive, 16, head.getUint32(12, true)), 0, headerSize)) as AsarEntry; } catch { return { file: archive, missing: [] }; }
  const packed = archive.slice(8 + headerSize);
  const added: File[] = [];
  const missing: string[] = [];
  let offset = packed.size;
  const walk = async (entry: AsarEntry, path: string): Promise<void> => {
    delete entry.unpacked;
    for (const [name, child] of Object.entries(entry.files ?? {})) {
      const at = path ? `${path}/${name}` : name;
      if (child.files) { await walk(child, at); continue; }
      if (!child.unpacked) continue;
      const file = await new Promise<File | null>((resolve) => folder.getFile(at, {}, (e) => (e as FileSystemFileEntry).file(resolve, () => resolve(null)), () => resolve(null)));
      if (!file) { missing.push(at); delete entry.files?.[name]; continue; }
      // No integrity value: signing after packing changes these files, so the recorded hash is often stale.
      (entry.files as Record<string, AsarEntry>)[name] = { size: file.size, offset: String(offset) };
      offset += file.size;
      added.push(file);
    }
  };
  await walk(tree, '');
  return { file: asarFile(tree, [packed, ...added], archive.name, archive.lastModified), missing };
}

/**
 * The files the analyzer reads. Everything else in a folder says nothing about how the app works. Of the .json files
 * that's only what a package says about itself: the others are settings, keys and data.
 */
const READ = /(?:\.(?:[cm]?jsx?|[cm]?tsx?|html?|css|map|node|wasm|asar)|^package\.json)$/iu;
/** What an extension says about itself, and its name in each language. */
const READ_OF_AN_EXTENSION = /^(?:manifest\.json|package\.nls\.json|_locales\/[\w-]+\/messages\.json)$/u;
/** A project folder also holds things nobody means to hand over: `.env`, `.git`, and files whose name says what's in them. `secretary.js`, `reset-password.tsx` and `url-without-credentials.ts` are code like any other. */
const PRIVATE = /^\.|(?:secret|credential|password|passwd|token|service[-_ ]?account|private[-_ ]?key|api[-_ ]?keys?|id_rsa)[^/]*\.(?:map|html?)$|^(?:secrets?|credentials?|passwords?|api[-_ ]?keys?)(?:\.[\w-]+)?\.[cm]?[jt]sx?$|(?:[-_ ]secrets|\.secrets?)\.[cm]?[jt]sx?$/iu;

/**
 * Packs an app folder into the .asar format the analyzer reads. File contents are referenced, not read.
 * Only what the analyzer can use goes in; the rest is named, so a visitor sees what leaves their computer.
 * Sorted by name, so the same folder always gives the same bytes and can reuse an earlier result.
 * `of`: an extension or a package. Everything in those went to everybody who installed it, so none of its code is private.
 * In an `installed` package's folder there can be others that npm put there, and those have maps of their own.
 */
export async function packFolder(root: FileSystemDirectoryEntry, name: string, { signal, onSeen }: How = {}, of?: 'extension' | 'package' | 'installed'): Promise<Found> {
  const isExtension = of !== undefined;
  const packed: Packed = { sent: [], kept: [] };
  const unread: string[] = [];
  /** Those that stay, for the list of what was shipped. */
  const others = new Map<string, FileSystemEntry>();
  let [hushed, seen] = [0, 0];
  const top = await listFolder(root);
  const manifest = top.find((e) => e.isFile && e.name === 'package.json');
  let tools: string[] = [];
  /** Commands are often scripts without an ending, and Node.js runs a file for an install script whatever it ends in. */
  const commands = new Set<string>();
  try {
    const { devDependencies, dependencies, bin, scripts } = JSON.parse(await (await openFile(manifest!)).text()) as Record<string, object | undefined>;
    for (const line of Object.values(scripts ?? {})) if (typeof line === 'string') for (const [word] of line.slice(0, 20_000).matchAll(/[^\s"'`();|&=,]{1,200}/gu)) if (/[\w-]/u.test(word)) commands.add(word.replaceAll('\\', '/').replace(/^\.\//u, ''));
    for (const path of typeof bin === 'string' ? [bin as string] : Object.values(bin ?? {})) if (typeof path === 'string' && !/\.[^/]+$/u.test(path)) commands.add(path.replace(/^\.\//u, ''));
    tools = Object.keys(devDependencies ?? {}).filter((d) => !Object.hasOwn(dependencies ?? {}, d)).map((d) => `node_modules/${d}`);
  } catch { /* no list of tools to leave out */ }
  if (of === 'installed') tools = ['node_modules'];

  // First what's in all of its folders, many at a time: a project has thousands of them.
  type Folder = { entries: FileSystemEntry[]; inside: Map<string, Folder> };
  const whole: Folder = { entries: top, inside: new Map() };
  let level: { folder: Folder; path: string }[] = [{ folder: whole, path: '' }];
  while (level.length) {
    const next: { folder: Folder; path: string; dir: FileSystemEntry }[] = [];
    for (const { folder, path } of level) for (const e of folder.entries) {
      const at = `${path}${e.name}`;
      // Named as a whole: a project's tools and its history are thousands of files.
      if (!e.isDirectory || e.name.startsWith('.') || tools.includes(at)) continue;
      const inner: Folder = { entries: [], inside: new Map() };
      folder.inside.set(e.name, inner);
      next.push({ folder: inner, path: `${at}/`, dir: e });
    }
    for (let i = 0; i < next.length; i += 24) {
      signal?.throwIfAborted();
      await Promise.all(next.slice(i, i + 24).map(async ({ folder, path, dir }) => { try { folder.entries = await listFolder(dir); } catch { unread.push(path); } seen += folder.entries.length; }));
      onSeen?.(seen);
    }
    level = next;
  }
  // Then the files that go in, in their order.
  const wanted: { path: string; entry: FileSystemEntry; put: (file: File) => void }[] = [];
  /** In what npm sends around there's nothing private, and small files without an ending can be scripts. A binding.gyp has commands in it. */
  const isPackages = (entry: FileSystemEntry) => (of === 'package' || of === 'installed') && /^(?!\.)[^.]*$|\.gypi?$/u.test(entry.name);
  const sort = (folder: Folder, path: string): Record<string, AsarEntry> => {
    const files: Record<string, AsarEntry> = {};
    for (const entry of folder.entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const at = `${path}${entry.name}`;
      if (entry.isDirectory) {
        const inner = folder.inside.get(entry.name);
        if (!inner) { packed.kept.push(`${at}/`); continue; }
        const inside = sort(inner, `${at}/`);
        if (Object.keys(inside).length) files[entry.name] = { files: inside };
      } else if (isExtension ? !(READ.test(entry.name) || READ_OF_AN_EXTENSION.test(at) || commands.has(at) || isPackages(entry)) || entry.name.startsWith('.') : !(READ.test(entry.name) || commands.has(at)) || PRIVATE.test(entry.name)) {
        packed.kept.push(at);
        if (isPrivateName(entry.name) && !isProgram(entry.name)) hushed++; else others.set(at, entry);
      } else {
        const place = files[entry.name] = {} as AsarEntry;
        wanted.push({ path: at, entry, put: (file) => { place.size = file.size; place.offset = String(offset); offset += file.size; } });
      }
    }
    return files;
  };
  let offset = 0;
  const tree = { files: sort(whole, '') };
  const contents: File[] = [];
  for (let i = 0; i < wanted.length; i += 200) {
    signal?.throwIfAborted();
    const some = wanted.slice(i, i + 200);
    for (const [k, file] of (await Promise.all(some.map(({ entry }) => openFile(entry).catch(() => null)))).entries()) {
      const { path, put } = some[k]!;
      if (!file) { unread.push(path); continue; }
      put(file);
      contents.push(file);
      packed.sent.push(path);
    }
  }
  const beside = {
    hushed,
    take: async (path: string) => { const entry = others.get(path); return entry ? openFile(entry).catch(() => null) : null; },
    list: async () => {
      const all = [...others].slice(0, 20_000);
      const sizes: { path: string; bytes: number }[] = [];
      for (let i = 0; i < all.length; i += 200) { signal?.throwIfAborted(); sizes.push(...await Promise.all(all.slice(i, i + 200).map(async ([path, entry]) => ({ path, bytes: await bodyOf(entry).then((b) => b.size, () => 0) })))); }
      return sizes;
    },
  };
  return { file: asarFile(without(tree), contents, name, latest(contents)), missing: [], ...(unread.length ? { unread } : {}), packed, beside, ...(isExtension ? { isExtension } : {}), ...(of === 'package' || of === 'installed' ? { isPackage: true as const } : {}) };
}
/** Files that couldn't be opened have no size, and can't be in the archive. */
function without(tree: AsarEntry): AsarEntry {
  for (const [name, entry] of Object.entries(tree.files ?? {})) { if (entry.files) without(entry); else if (entry.size === undefined) delete tree.files![name]; }
  return tree;
}
