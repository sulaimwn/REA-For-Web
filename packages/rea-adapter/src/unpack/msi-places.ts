// Where the things of a Windows Installer package go. In its tables everything has a key, and texts name folders, files and
// other texts by theirs: "[INSTALLDIR]", "[#notes.exe]", "[ProductName]".
import { damaged, safePath } from './archive.js';
import type { Rows } from './msi-tables.js';

/** Folders that every Windows has. Where they are, only the computer knows that it's installed on. */
const WINDOWS = /^(?:AdminTools|AppData|CommonAppData|CommonFiles(?:64)?|Desktop|Favorites|Fonts|LocalAppData|MyPictures|NetHood|Personal|PrintHood|ProgramFiles(?:64)?|ProgramMenu|Recent|SendTo|StartMenu|Startup|System(?:16|64)?|Temp|Template|Windows)Folder(?![^./])/u;
/** A text that's longer or names more than this is made up. */
const LONGEST = 2_000, MOST_NAMES = 20;

/** Names are there twice when they're longer than MS-DOS allows: "TINYNO~1.EXE|Tiny Notes.exe". */
export const longName = (name: string): string => name.slice(name.indexOf('|') + 1);

export class Places {
  /** Where files go, by their keys. Whoever finds that out puts it here. */
  readonly files = new Map<string, string>();
  private readonly known = new Map<string, string>();
  private constructor(private readonly folders: ReadonlyMap<string, { parent: string; name: string }>, private readonly components: ReadonlyMap<string, { folder: string; file: string }>, private readonly texts: ReadonlyMap<string, string>) {}

  static async in(rows: Rows): Promise<Places> {
    const folders = new Map((await rows('Directory', 'Directory', 'Directory_Parent', 'DefaultDir')).map(([key, parent, name]) => [key!, { parent: parent!, name: longName(name!.split(':')[0]!) }]));
    const components = new Map((await rows('Component', 'Component', 'Directory_', 'KeyPath')).map(([key, folder, file]) => [key!, { folder: folder!, file: file! }]));
    const texts = new Map((await rows('Property', 'Property', 'Value')).map(([name, text]) => [name!, text!]));
    // Some are only set while it's being installed. Those that just take over what another one has don't help.
    for (const [type, name, text] of await rows('CustomAction', 'Type', 'Source', 'Target')) if ((Number(type) & 63) === 51 && !texts.has(name!) && !/^\[\w+\]$/u.test(text!)) texts.set(name!, text!);
    return new Places(folders, components, texts);
  }

  /** The place of a folder: "ProgramFiles64Folder/Tiny Notes". */
  folder(key: string, deep = 0): string {
    const known = this.known.get(key) ?? WINDOWS.exec(key)?.[0];
    if (known !== undefined) return known;
    const { parent, name = '.' } = this.folders.get(key) ?? {};
    // The one that all others are in is wherever somebody wants to have it.
    const outer = parent && parent !== key && deep < 60 ? this.folder(parent, deep + 1) : null;
    const place = outer === null ? '' : name === '.' ? outer : `${outer}/${name}`;
    // Windows has no paths that are nearly as long.
    if (place.length > LONGEST) throw damaged();
    this.known.set(key, place);
    return place;
  }
  /** Where the files of a component go. */
  folderOf(component: string): string { return this.folder(this.components.get(component)?.folder ?? ''); }
  /** The file that a component is known by, if there's one. */
  mainOf(component: string): string { return this.files.get(this.components.get(component)?.file ?? '') ?? ''; }

  /** Where a shortcut leads: to "[#key of a file]", to "[FOLDER]name", or to a feature, which stands for the main file of the shortcut's own component. */
  goalOf(target: string, component: string): string {
    const [, mark, key = '', rest = ''] = /^\[([#!]?)([^\]]+)\](.*)/su.exec(this.filledIn(target)) ?? [];
    return !key ? this.mainOf(component) : mark ? this.files.get(key) ?? '' : safePath(`${this.folder(key)}/${rest}`) ?? '';
  }

  /** A text with everything in it that it only names, and with paths the way that Windows writes them. */
  written(text: string): string {
    return replaced(this.filledIn(text), /\[([#!$]?)([^[\]]+)\]/gu, (all, mark, key) => {
      const path = mark === '$' ? `${this.folderOf(key)}/` : mark ? this.files.get(key) : this.isFolder(key) ? `${this.folder(key)}/` : undefined;
      // WiX has more names for folders. Which one is meant depends on the computer.
      return path !== undefined ? windowsPath(path) : /Folder$/u.test(key) ? `${all}\\` : all;
    });
  }
  /** Only with the other texts that it names. */
  private filledIn(text: string): string {
    text = text.slice(0, LONGEST);
    for (let i = 0; i < 3 && text.includes('[') && text.split('[').length <= MOST_NAMES; i++) text = replaced(text, /\[()(\w[^[\]]*)\]/gu, (all, _, name) => (this.isFolder(name) ? all : this.texts.get(name) ?? all));
    return text;
  }
  private isFolder(key: string): boolean { return this.folders.has(key) || WINDOWS.test(key); }
}

/** Puts something in the place of each name in a text, as far as that doesn't make the text too long. */
function replaced(text: string, names: RegExp, by: (all: string, mark: string, name: string) => string): string {
  let left = LONGEST - text.length;
  return text.replace(names, (all: string, mark: string, name: string) => { if (left < 0) return all; const now = by(all, mark, name); left -= now.length - all.length; return left < 0 ? all : now; });
}

/** "ProgramFiles64Folder/Tiny Notes/notes.exe" is "[ProgramFiles64Folder]\Tiny Notes\notes.exe" there. */
export function windowsPath(path: string): string {
  const plain = path.replace(/^\/+/u, '');
  return (WINDOWS.test(plain) ? plain.replace(/^[^/]+/u, '[$&]') : `[TARGETDIR]/${plain}`).replaceAll('/', '\\');
}
