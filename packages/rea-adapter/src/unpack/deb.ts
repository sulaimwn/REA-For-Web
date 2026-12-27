// Debian packages: an `ar` archive with two tars in it. One says what the package is, the other has its files.
import type { InstallerAct } from '@rea-studio/schema';
import { damaged, exactly, Unreadable, viewOf, within, type Archive, type Source } from './archive.js';
import { openTar, textIn, type Linked, type Links, type Placed } from './tar.js';

type OnShare = (share: number) => void;
/** A package for Linux. */
export interface LinuxPackage extends Archive {
  readonly about: NonNullable<Archive['about']> & { /** What it is, in a few words. */ readonly summary?: string | undefined };
  readonly starts: readonly string[];
}
/** The scripts of a package, and when each one runs. */
const SCRIPTS = { preinst: 'installing', postinst: 'installing', prerm: 'removing', postrm: 'removing' } as const;

/** Null when it isn't one. */
export async function openDeb(source: Source, onShare?: OnShare): Promise<LinuxPackage | null> {
  if (textIn(await source.read(0, 8)) !== '!<arch>\n') return null;
  const parts = new Map<string, Source>();
  // There are three, and sometimes a signature.
  for (let at = 8, n = 0; n < 20 && at + 60 <= source.size; n++) {
    const head = textIn(await source.read(at, 60));
    const size = Number(head.slice(48, 58));
    if (head.slice(58) !== '`\n' || !Number.isSafeInteger(size) || size < 0) throw damaged();
    parts.set(head.slice(0, 16).replace(/\/? *$/u, ''), within(source, at + 60, size));
    // Each begins at an even place.
    at += 60 + size + (size % 2);
  }
  // Libraries for programmers are such archives as well.
  if (!parts.has('debian-binary')) return null;
  const part = async (name: string, onShare?: OnShare): Promise<Linked> => {
    const found = [...parts].find(([path]) => path === name || path.startsWith(`${name}.`));
    if (!found) throw damaged();
    const tar = await openTar(found[1], '', onShare);
    if (!tar) throw new Unreadable('unknown');
    return tar;
  };
  const control = new Files(await part('control.tar'));
  const text = await control.text('control');
  const said = (field: string) => new RegExp(`^${field}:[ \\t]*(.*)$`, 'mu').exec(text)?.[1]?.trim() || undefined;
  const about = { name: said('Package'), version: said('Version'), maker: withoutAddress(said('Maintainer')), summary: said('Description') };
  const acts: InstallerAct[] = [];
  for (const [name, when] of Object.entries(SCRIPTS)) { const text = await control.text(name); if (text) acts.push({ act: 'script', name, text, when }); }
  const archive = await part('data.tar', onShare);
  const menu = await menuIn(archive, about.name);
  return { ...archive, about: { ...about, name: menu.title ?? about.name }, starts: menu.starts, installing: { rights: 'administrator', acts: [...acts, ...menu.acts] } };
}

/** `Nobody <nobody@example.com>` is Nobody. */
export const withoutAddress = (maker: string | undefined): string | undefined => maker?.split('<')[0]!.trim() || undefined;

/** What a menu entry of a Linux app registers it for. */
const desktopActs = (text: string): InstallerAct[] => (/^MimeType=(.*)$/mu.exec(text)?.[1] ?? '').split(';').flatMap((type): InstallerAct[] => { const scheme = /^x-scheme-handler\/([\w.+-]+)$/u.exec(type.trim())?.[1]; return scheme ? [{ act: 'registers', what: 'link', name: scheme }] : []; });
/** What a package puts into the menu: the programs that this starts, its own first, what it registers them for, and what the first is called there. `name`: the package's own. */
export async function menuIn(archive: Linked, name = ''): Promise<{ starts: string[]; acts: InstallerAct[]; title: string | undefined }> {
  const files = new Files(archive);
  const [starts, acts]: [{ path: string; rank: number; title: string | undefined }[], InstallerAct[]] = [[], []];
  for (const { path } of archive.files.filter((f) => /^usr\/(?:local\/)?share\/applications\/.+\.desktop$/u.test(f.path)).slice(0, 50)) {
    // The first part is about the app. Those after it are about single things that it can do.
    const text = (await files.text(path)).split(/^\[(?!Desktop Entry\])/mu)[0]!;
    acts.push(...desktopActs(text));
    const program = await files.startedBy(/^Exec\s*=(.+)$/mu.exec(text)?.[1] ?? '');
    if (program) starts.push({ path: program, rank: /^(?:NoDisplay|Hidden)\s*=\s*true/mu.test(text) ? 2 : path.endsWith(`/${name}.desktop`) ? 0 : 1, title: /^Name\s*=(.+)$/mu.exec(text)?.[1]?.trim() });
  }
  starts.sort((a, b) => a.rank - b.rank);
  return { starts: [...new Set(starts.map((s) => s.path))], acts, title: starts[0]?.title };
}

/** The most of a script or of settings that's looked at. */
const MOST_TEXT = 200_000;
/** How many steps of paths are followed for one package. */
const MOST_STEPS = 100_000;

/** The files of a package by their place, also where links lead there. */
class Files {
  private readonly by: ReadonlyMap<string, Placed>;
  private readonly links: Links;
  private steps = 0;
  constructor(archive: Linked) { this.by = new Map(archive.files.map((f) => [f.path, f])); this.links = archive.links; }

  /** Empty for one that isn't there. Of a very long one it's only the beginning. */
  async text(path: string): Promise<string> { return textIn(await this.front(path, MOST_TEXT)); }
  private async isProgram(path: string): Promise<boolean> { const front = await this.front(path, 4); return front.length === 4 && viewOf(front).getUint32(0) === 0x7f454c46; }
  private async front(path: string, bytes: number): Promise<Uint8Array> { const { source, at = null, size = 0 } = this.by.get(path) ?? {}; return source && at !== null ? exactly(source, at, Math.min(size, bytes)) : new Uint8Array(0); }

  /** The program that a command starts. */
  async startedBy(command: string): Promise<string | null> {
    const words = wordsIn(command);
    // Something like `env` may come before the program, but options and what's to be opened come after it.
    const options = words.findIndex((word) => /^[-%]/u.test(word));
    const [path] = this.places(words.slice(0, options < 0 ? 10 : Math.min(options, 10)), ['usr/bin/', 'usr/local/bin/', 'bin/', 'usr/games/']);
    if (path === undefined) return null;
    const script = await this.text(path);
    if (!script.startsWith('#!')) return path;
    // A script gets things ready for the program and starts that at its end. It often lies right there: `exec "$HERE/chrome"`.
    const inside = wordsIn(script.replace(/^[ \t]*#.*$/gmu, '')).filter((word) => word.includes('/')).map((word) => word.replace(/^[^/]*[$)`][^/]*\//u, ''));
    for (const other of this.places(inside.slice(-1_000), [path.slice(0, path.lastIndexOf('/') + 1)]).reverse()) if (await this.isProgram(other)) return other;
    return path;
  }
  /** Where these words lead, those of them that lead anywhere. `folders`: where to look for what doesn't say. */
  private places(words: readonly string[], folders: readonly string[]): string[] {
    return words.flatMap((word) => (word.startsWith('/') ? [''] : folders).map((folder) => this.follow(folder + word)).find((path) => path !== null && this.by.has(path)) ?? []);
  }
  /** Where a path leads once every link in it is followed. Null when that goes round in circles, and when too much was followed already. */
  private follow(path: string): string | null {
    const [left, done]: [string[], string[]] = [path.split('/'), []];
    for (let steps = 0; left.length; steps++) {
      // Each step takes one of them away, so with that many it won't come to an end.
      if (steps + left.length > 200 || ++this.steps > MOST_STEPS) return null;
      const step = left.shift()!;
      if (step === '' || step === '.') continue;
      if (step === '..') { done.pop(); continue; }
      done.push(step);
      const to = this.links.get(done.join('/'));
      if (to === undefined) continue;
      // It counts from the top, or from where the link is.
      if (to.startsWith('/')) done.length = 0; else done.pop();
      left.unshift(...to.slice(0, 4096).split('/'));
    }
    return done.join('/');
  }
}
/** The words of a command. What's in quotes stays together. */
const wordsIn = (command: string): string[] => Array.from(command.matchAll(/"((?:[^"\\\n]|\\.)*)"?|'([^'\n]*)'?|[^\s"';()]+/gu), ([word, double, single]) => double?.replace(/\\(.)/gu, '$1') ?? single ?? word);
