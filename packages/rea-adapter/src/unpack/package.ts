// Opens whatever an app comes in, as far in as the app's own files. An installer can hold a ZIP, that a package, and only
// that the app. Which kind of file it is, its bytes say: people rename things.
import type { Installer, InstallerAct } from '@rea-studio/schema';
import { isHelper } from '../app-finder.js';
import { damaged, inMemory, MOST, mostIn, safePath, Unreadable, viewOf, within, type Archive, type Kept, type Source } from './archive.js';
import { openAdvanced } from './advanced.js';
import { openBurn } from './burn.js';
import { openCab } from './cab.js';
import { openDeb } from './deb.js';
import { openDmg } from './dmg.js';
import { openInno } from './inno.js';
import { openMsi } from './msi.js';
import { openNsis } from './nsis.js';
import { openPkg } from './pkg.js';
import { programIn, type Part } from './program.js';
import { openRpm } from './rpm.js';
import { openSevenZip, SEVEN_ZIP } from './seven.js';
import { openAppImage, openSquashfs } from './squashfs.js';
import { openTar } from './tar.js';
import { tagsIn, wordsIn } from './xml.js';
import { openZip } from './zip.js';

/** What was picked, for whoever has to be told: a program that installs, a package for a system's own tools, an archive, or a disk image. */
export type Kind = 'installer' | 'package' | 'archive' | 'image';
export interface Unpacked {
  kind: Kind;
  archive: Archive;
  /** The folder in it that holds the app, ending in a slash. What's outside of it is wrapping. */
  root: string;
  starts: readonly string[];
  about: NonNullable<Archive['about']>;
  /** What installing it does. Null for what isn't installed, such as a ZIP. */
  installing: Omit<Installer, 'file'> | null;
}
type OnShare = (share: number) => void;
type Layer = Pick<Unpacked, 'kind' | 'archive'> & { root?: string };

const isAt = (bytes: Uint8Array, mark: string | readonly number[], at = 0): boolean => (typeof mark === 'string' ? Array.from(mark, (c) => c.charCodeAt(0)) : mark).every((b, i) => bytes[at + i] === b);

/** How many folders there are, to put all of these where they belong. */
function foldersFor(files: readonly Kept[]): number {
  let [count, last] = [0, ''];
  for (const path of files.map((f) => f.path).sort()) {
    let same = 0;
    while (same < last.length && path[same] === last[same]) same++;
    for (let at = path.indexOf('/', same); at >= 0; at = path.indexOf('/', at + 1)) count++;
    last = path;
  }
  return count;
}
/** One layer of what an app is wrapped in. Null when it's none that's known. */
async function openLayer(source: Source, name: string, onShare?: OnShare): Promise<Layer | null> {
  const layer = await layerIn(source, name, onShare);
  // Some formats have room for sizes that no number here can hold. Whoever adds such sizes up, or makes room for one, would do something odd.
  if (layer?.archive.files.some((f) => f.size !== null && (!Number.isSafeInteger(f.size) || f.size < 0))) throw damaged();
  // Somebody can write folders in folders in folders into a small file, until there's no room for all of them. Only long paths can have that many.
  if (layer && layer.archive.files.reduce((n, f) => n + f.path.length, 0) > MOST.files * 2 && foldersFor(layer.archive.files) > MOST.files) throw new Unreadable('too-big');
  const { place } = layer?.archive ?? {};
  if (!layer || !place) return layer;
  // Whoever takes a file from where it lies gets what's there, and doesn't notice when that's less than it should be.
  return { ...layer, archive: { ...layer.archive, async place(file) { const at = await place.call(layer.archive, file); if (at && (at.at < 0 || at.at + at.bytes > at.source.size)) throw damaged(); return at; } } };
}
async function layerIn(source: Source, name: string, onShare?: OnShare): Promise<Layer | null> {
  const head = await source.read(0, 512);
  const as = (kind: Kind, archive: Archive | null): Layer | null => archive && { kind, archive };
  if (isAt(head, 'MZ')) return installerIn(source, onShare);
  // A browser's own packages have a signature in front of the ZIP.
  if (isAt(head, 'PK') || isAt(head, 'Cr24')) return fromZip(await openZip(source));
  if (isAt(head, SEVEN_ZIP)) return as('archive', await openSevenZip(source));
  if (isAt(head, 'MSCF')) return as('archive', await openCab(source));
  if (isAt(head, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return as('installer', await openMsi(source));
  if (isAt(head, '!<arch>\n')) return as('package', await openDeb(source, onShare));
  if (isAt(head, [0xed, 0xab, 0xee, 0xdb])) return as('package', await openRpm(source, onShare));
  if (isAt(head, 'xar!')) return as('package', await openPkg(source, onShare));
  if (isAt(head, '\x7fELF')) return as('package', await openAppImage(source));
  if (isAt(head, 'hsqs')) return as('package', await openSquashfs(source));
  // A disk image says what it is at its very end.
  if ((source.size >= 512 && isAt(await source.read(source.size - 512, 4), 'koly')) || isAt(head, 'encrcdsa') || isAt(head, 'cdsaencr')) return as('image', await openDmg(source));
  return as('archive', await openTar(source, name, onShare));
}

/** What a program for Windows installs, if that's what it's there for. */
async function installerIn(source: Source, onShare?: OnShare): Promise<Layer | null> {
  const program = await programIn(source);
  if (!program) return null;
  // These say themselves whose rights they need. Their own program starts with anybody's, and asks later.
  const known = (program.sections.some((s) => s.name === '.wixburn') ? await openBurn(source) : null) ?? await openInno(source, onShare) ?? await openAdvanced(source);
  if (known) return { kind: 'installer', archive: { ...known, installing: known.installing ?? { rights: null, acts: [] } } };
  /** Its manifest says whose rights it needs. */
  const as = async (archive: Archive, root = ''): Promise<Layer> => ({ kind: 'installer', root, archive: { ...archive, installing: { acts: archive.installing?.acts ?? [], rights: archive.installing?.rights ?? await program.rights() } } });
  const nsis = program.after && await openNsis(source, onShare);
  if (nsis) return as(nsis);
  // Others have an archive behind them or among their resources, such as those of Discord, GitHub Desktop and Docker. A small
  // one in a big program is something that the program uses itself.
  const parts = [...(program.after ? [await pastSettings(source, program.after)] : []), ...await program.carried()].filter((p) => p.bytes * 2 > source.size);
  for (const part of parts.slice(0, 3)) {
    const inner = within(source, part.at, part.bytes);
    const head = await inner.read(0, 8);
    if (!isAt(head, 'PK') && !isAt(head, SEVEN_ZIP) && !isAt(head, 'MSCF') && !isAt(head, [0xd0, 0xcf, 0x11, 0xe0])) continue;
    const layer = await openLayer(inner, '', onShare);
    // With nothing to start in there, it's what the program works with, such as the pictures of a game. Then that's the app.
    if (layer && (layer.kind !== 'archive' || layer.archive.files.some((f) => isAppCode(f.path) || WRAPPED.test(f.path)))) return as(layer.archive, layer.root);
  }
  return null;
}
/** 7-Zip's own installers have a few lines on what to do in front of the archive. */
async function pastSettings(source: Source, part: Part): Promise<Part> {
  const head = await source.read(part.at, Math.min(part.bytes, 65_536));
  if (!isAt(head, ';!@Install@!')) return part;
  for (let i = 0; i + 6 <= head.length; i++) if (isAt(head, SEVEN_ZIP, i)) return { at: part.at + i, bytes: part.bytes - i };
  return part;
}

type About = Unpacked['about'];
/** What the one doesn't say, the other may. */
const together = (a: About = {}, b: About = {}): About => ({ name: a.name ?? b.name, version: a.version ?? b.version, maker: a.maker ?? b.maker });
const textOf = async (archive: Archive, path: string): Promise<string> => { const file = archive.files.find((f) => f.path === path); return file && (file.size ?? 0) < 1_000_000 ? new TextDecoder().decode(await archive.read(file)) : ''; };
/** The same archive with the names that its files have once they're installed: these packages write a space as %20. */
function renamed(archive: Archive, more: Partial<Archive> = {}): Archive {
  const by = new Map(archive.files.map((f) => [safePath(decoded(f.path)) ?? f.path, f]));
  const real = new Map<Kept, Kept>([...by].map(([path, f]) => [{ ...f, path }, f]));
  const { place } = archive;
  return { ...more, files: [...real.keys()], isSolid: archive.isSolid, read: (f, onShare) => archive.read(real.get(f)!, onShare), ...(place ? { place: (f) => place.call(archive, real.get(f)!) } : {}) };
}
/** Files that do something by where they lie: the system starts them, trusts them, or gets software by them. */
const TELLING = /(?:^|\/)(?:etc\/(?:apt|yum\.repos\.d|cron|xdg\/autostart|systemd|init\.d|udev|sudoers|polkit-1|profile\.d|ld\.so)|(?:usr\/)?lib\/(?:systemd|udev|modules)\/|usr\/share\/(?:polkit-1|dbus-1)\/|Library\/(?:Launch(?:Agents|Daemons)|Extensions|SystemExtensions|PrivilegedHelperTools)\/)|\.(?:sys|kext)$|native-messaging-hosts\//iu;
const MOST_ACTS = 2_000;
/** What all the layers do, one after the other, and what their files do by being there. */
function installingOf(layers: readonly Archive[]): Unpacked['installing'] {
  const known = layers.flatMap((a) => (a.installing ? [a] : []));
  if (!known.length) return null;
  const acts: InstallerAct[] = known.flatMap((a) => [...a.installing!.acts, ...a.files.filter((f) => TELLING.test(f.path)).map((f): InstallerAct => ({ act: 'file', path: f.path }))]);
  const kept = acts.slice(0, MOST_ACTS).map((a) => (a.act === 'script' && a.text.length > 20_000 ? { ...a, text: `${a.text.slice(0, 20_000)}\n…` } : a));
  return { rights: known.map((a) => a.installing!.rights).find((r) => r !== null) ?? null, acts: kept, ...(acts.length > kept.length ? { more: acts.length - kept.length } : {}) };
}

const decoded = (path: string): string => { try { return decodeURIComponent(path); } catch { return path; } };

/** Packages for Windows' own store and for Squirrel are ZIPs that say so. */
async function fromZip(zip: Archive | null): Promise<Layer | null> {
  if (!zip) return null;
  const has = (path: string) => zip.files.some((f) => f.path === path);
  // Android apps and Java programs are ZIPs too, and whoever reads those opens them.
  if (has('AndroidManifest.xml') || has('BundleConfig.pb') || has('META-INF/MANIFEST.MF') || zip.files.some((f) => /^[^/]+\.apk$/iu.test(f.path))) return null;
  // An iPhone app has its program right in its folder, under the same name.
  const phone = zip.files.map((f) => /^Payload\/([^/]+)\.app\//u.exec(f.path)?.[1]).find((name) => name !== undefined);
  if (phone !== undefined) return { kind: 'package', root: `Payload/${phone}.app/`, archive: { ...zip, starts: [`Payload/${phone}.app/${phone}`], about: { name: phone } } };
  if (!has('[Content_Types].xml')) return { kind: has('manifest.json') ? 'package' : 'archive', archive: zip };
  const spec = zip.files.find((f) => /^[^/]+\.nuspec$/iu.test(f.path));
  const xml = await textOf(zip, has('AppxManifest.xml') ? 'AppxManifest.xml' : spec?.path ?? '').catch(() => '');
  const said = (tag: string) => wordsIn(xml, tag)[0];
  if (has('AppxManifest.xml')) {
    const all = (tag: string, key: string) => tagsIn(xml, tag).flatMap((t) => t[key] || []);
    const services = tagsIn(xml, 'Extension').filter((t) => t['Category'] === 'windows.service');
    const acts: InstallerAct[] = [
      ...all('Protocol', 'Name').map((name): InstallerAct => ({ act: 'registers', what: 'link', name })),
      ...wordsIn(xml, 'FileType').map((name): InstallerAct => ({ act: 'registers', what: 'file-type', name })),
      ...tagsIn(xml, 'StartupTask').filter((t) => t['Enabled'] === 'true').map((t): InstallerAct => ({ act: 'registers', what: 'start-up', name: t['TaskId'] ?? '' })),
      // The first of these is in the first of those, and so on.
      ...tagsIn(xml, 'Service').map((t, i): InstallerAct => ({ act: 'service', name: t['Name'] ?? '', command: services[i]?.['Executable'] ?? '', isAutomatic: /^auto$/iu.test(t['StartupType'] ?? '') })),
    ];
    const [[identity], name] = [tagsIn(xml, 'Identity'), said('DisplayName')];
    return { kind: 'package', archive: renamed(zip, { starts: all('Application', 'Executable').map((path) => path.replaceAll('\\', '/')), installing: { rights: null, acts }, about: { name: name && !name.startsWith('ms-resource:') ? name : identity?.['Name'], version: identity?.['Version'] } }) };
  }
  // The app is under the name of a version of .NET, whether it has to do with that or not.
  const folders = new Map<string, number>();
  for (const f of zip.files) { const at = /^lib\/[^/]+\//u.exec(f.path)?.[0]; if (at) folders.set(at, (folders.get(at) ?? 0) + (f.size ?? 0)); }
  return { kind: 'package', root: [...folders].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '', archive: renamed(zip, { about: { name: said('title') ?? said('id'), version: said('version') } }) };
}

const roomOf = (f: Kept): number => f.size ?? f.packed ?? 0;
/** Where an Electron app has its code. */
export const isAppCode = (path: string): boolean => /(?:^|\/)app(?:-(?:x64|arm64))?\.asar$|(?:^|\/)resources\/app\/package\.json$/iu.test(path);
const WRAPPED = /\.(?:7z|zip|nupkg|msix|appx|msixbundle|appxbundle|msi|cab|exe|dmg|deb|rpm|pkg|appimage|snap|tar|tgz|txz|(?:tar\.)?(?:gz|xz|bz2|zst|lzma))$/iu;
/** The processor that most computers have comes first, wherever there's one of each. */
const processor = (path: string): number => (/arm64|aarch64/iu.test(path) ? 1 : /(?:^|[^a-z\d])(?:x64|x86_64|amd64|win64|64)(?:[^a-z\d]|$)/iu.test(path) ? 0 : /(?:^|[^a-z\d])(?:ia32|x86|win32|i[36]86|32)(?:[^a-z\d]|$)/iu.test(path) ? 2 : 0.5);

/** What the package of an extension for a code editor always has at its top. */
const VSIX = 'extension.vsixmanifest';
/** What the app itself is wrapped in once more, if it is: most of what's in there, and no part that Windows or .NET wants. */
function wrappedIn({ files }: Archive): Kept | null {
  if (files.some((f) => isAppCode(f.path) || f.path === VSIX)) return null;
  const nameOf = (f: Kept) => f.path.split('/').at(-1)!;
  const inner = files.filter((f) => WRAPPED.test(f.path) && !/-delta\.nupkg$/iu.test(f.path) && !/^(?:update\.exe$|vc_?redist|vcruntime|dotnet|windowsdesktop|webview2|microsoftedge|directx|dxwebsetup|oalinst|physx)/iu.test(nameOf(f)));
  const all = files.reduce((n, f) => n + roomOf(f), 0);
  // A program can be the app itself, unless it's the only one or calls itself a setup. A package for Windows Installer can't, but it can be for something that the app needs.
  const isOnly = files.filter((f) => /\.(?:exe|msi)$/iu.test(f.path)).length === 1;
  const hasProgram = files.some((f) => isExe(f.path) && !isHelper(nameOf(f)));
  const most = inner.filter((f) => isOnly || !(isExe(f.path) || (hasProgram && /\.msi$/iu.test(f.path))) || /setup|install/iu.test(nameOf(f)));
  if (most.reduce((n, f) => n + roomOf(f), 0) * 2 < all) return null;
  return most.sort((a, b) => (roomOf(a) * 4 < roomOf(b) ? 1 : roomOf(b) * 4 < roomOf(a) ? -1 : processor(a.path) - processor(b.path) || roomOf(b) - roomOf(a)))[0] ?? null;
}

/**
 * Null when it's nothing that holds other files, or nothing this knows. It fails with `Unreadable` for what it knows and
 * can't read. `onShare`: how far it is with one step. There can be several.
 */
export async function openPackage(source: Source, name = '', onShare?: OnShare): Promise<Unpacked | null> {
  const first = await openLayer(source, name, onShare);
  if (!first) return null;
  if (first.kind === 'archive') asNpmDoes(first.archive, name);
  let found: Unpacked = { kind: first.kind, archive: first.archive, root: first.root ?? '', starts: first.archive.starts ?? [], about: first.archive.about ?? {}, installing: null };
  const [layers, passed]: [Archive[], Unpacked[]] = [[first.archive], []];
  // What's unpacked on the way in stays in memory. So all of it together has to fit where one file would.
  let left = mostIn(source.size);
  for (let deep = 0; deep < 5; deep++) {
    const inner = wrappedIn(found.archive);
    if (!inner) break;
    try {
      const place = await found.archive.place?.(inner);
      if (!place && roomOf(inner) > left) throw new Unreadable('too-big');
      const from = place ? within(place.source, place.at, place.bytes) : inMemory(await found.archive.read(inner, onShare));
      if (!place) left -= from.size;
      const layer = await openLayer(from, inner.path.split('/').at(-1)!, onShare);
      if (!layer) break;
      layers.push(layer.archive);
      passed.push(found);
      found = { ...found, archive: layer.archive, root: layer.root ?? '', starts: layer.archive.starts?.length ? layer.archive.starts : found.starts, about: together(found.about, layer.archive.about) };
    } catch (e) {
      // What's around it is still something to look at, unless this is all there is.
      if (!(e instanceof Unreadable) || found.archive.files.length === 1) throw e;
      break;
    }
  }
  // An app can have its pictures or its data in an archive that's bigger than all the rest. Then it isn't in there, but beside it.
  if (passed.length && !await holdsApp(found, name)) for (const [i, around] of [...passed.entries()].reverse()) if (await holdsApp(around, name)) { found = around; layers.length = i + 1; break; }
  return { ...found, installing: installingOf(layers) };
}
/** npm puts everything into a folder of this name. */
const IN_NPMS = 'package/';
/**
 * npm throws away the first folder of each path, whatever that's called, and of two files with one name the later one stays.
 * Whoever reads such an archive in another way can be shown a harmless file in the place of the one that npm unpacks.
 */
function asNpmDoes({ files }: Archive, name: string): void {
  const inFolder = files.filter((f) => f.path.indexOf('/') > 0);
  if (!files.some((f) => f.path === `${IN_NPMS}package.json`) && !(/\.tgz$/iu.test(name) && inFolder.some((f) => /^[^/]+\/package\.json$/u.test(f.path)))) return;
  const last = new Map(inFolder.map((f) => [f.path.slice(f.path.indexOf('/') + 1), f]));
  const stays = new Set(last.values());
  const list = files as Kept[];
  let n = 0;
  for (const f of list) if (stays.has(f)) { (f as { path: string }).path = IN_NPMS + f.path.slice(f.path.indexOf('/') + 1); list[n++] = f; }
  list.length = n;
}
/** It's the package of an extension for a browser or a code editor, or one for npm that has code. Whatever programs are in it only came along. */
export async function isExtension({ archive, root }: Pick<Unpacked, 'archive' | 'root'>): Promise<boolean> {
  if (archive.files.some((f) => f.path === VSIX)) return true;
  if (archive.files.some((f) => f.path === `${IN_NPMS}package.json`) && archive.files.some((f) => f.path.startsWith(IN_NPMS) && /\.[cm]?js$/iu.test(f.path))) return true;
  const manifest = archive.files.find((f) => f.path === `${root}manifest.json`);
  if (!manifest || roomOf(manifest) > 1_000_000) return false;
  const text = await archive.read(manifest).then((b) => new TextDecoder().decode(b), () => '');
  return /"manifest_version"\s*:/u.test(text);
}
/** A project that somebody packed has its package.json at the top, or in the one folder at the top. */
export const isProject = ({ archive, root }: Pick<Unpacked, 'archive' | 'root'>): boolean => !archive.files.some((f) => isAppCode(f.path)) && archive.files.some((f) => f.path.startsWith(root) && /^(?:[^/]+\/)?(?:package|manifest)\.json$/u.test(f.path.slice(root.length)));
/** Whether there's an app in it: Electron's code, a project that somebody packed, or a program. */
const holdsApp = async (found: Unpacked, name: string): Promise<boolean> => found.archive.files.some((f) => isAppCode(f.path) || /^(?:[^/]+\/)?package\.json$/u.test(f.path)) || await mainProgram(found, name) !== null;

const isExe = (path: string): boolean => /\.exe$/iu.test(path);
/** What an installer only has for as long as it runs. */
const isPassing = (path: string): boolean => /^(?:\$TEMP|\{tmp\})\//iu.test(path);
const plain = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/** The program that's the app, in a package without Electron in it: the one that its shortcuts start, or that has its name, or the biggest. `name`: what the package's file is called. */
export async function mainProgram({ archive, root, starts, about }: Pick<Unpacked, 'archive' | 'root' | 'starts' | 'about'>, name = ''): Promise<Kept | null> {
  const by = new Map(archive.files.map((f) => [f.path, f]));
  // The shortcut knows best, also when the app is an uninstaller by trade.
  const named = starts.map((path) => by.get(path)).find((f) => f?.path.startsWith(root) && !/^unins/iu.test(f.path.split('/').at(-1)!));
  if (named) return named;
  const files = archive.files.filter((f) => f.path.startsWith(root) && !f.path.startsWith('$PLUGINSDIR/') && roomOf(f) > 0).sort((a, b) => roomOf(b) - roomOf(a));
  const nameOf = (f: Kept) => f.path.split('/').at(-1)!;
  // On a Mac the program goes by the name of the app, and has a folder for itself.
  const mac = files.filter((f) => /\.app\/Contents\/MacOS\/[^/]+$/u.test(f.path) && f.path.split('.app/').length === 2);
  if (mac.length) return mac.find((f) => f.path.split('/').at(-4) === `${nameOf(f)}.app`) ?? mac[0]!;
  const programs = files.filter((f) => isExe(f.path) && !isHelper(nameOf(f))).sort((a, b) => Number(isPassing(a.path)) - Number(isPassing(b.path)));
  const called = [about.name ?? '', name].map(plain);
  const own = programs.map((f) => ({ f, stem: plain(nameOf(f).slice(0, -4)) })).filter(({ stem }) => stem.length > 2 && called.some((c) => c.startsWith(stem))).sort((a, b) => b.stem.length - a.stem.length)[0];
  if (own ?? programs[0]) return own?.f ?? programs[0]!;
  // Nothing in the name of a Linux program says that it's one. To find out, no more than 1 GB is unpacked.
  let left = 1_000_000_000;
  for (const f of files.filter((x) => /^[^.]+$|\.(?:bin|x86_64|elf)$/iu.test(nameOf(x))).slice(0, 8)) {
    if (roomOf(f) > left) continue;
    const place = await archive.place?.(f).catch(() => null);
    const head = await (place ? place.source.read(place.at, Math.min(place.bytes, 64)) : archive.read(f)).catch(() => null);
    if (!place) left -= head?.length ?? roomOf(f);
    if (head && head.length > 20 && isAt(head, '\x7fELF') && [2, 3].includes(viewOf(head).getUint16(16, head[5] === 1))) return f;
  }
  return null;
}
