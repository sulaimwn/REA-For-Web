// Files and folders that land on a page, and what one page hands on to the next.
import type { Found } from './app-in-folder';
import { boxed, folderEntry, treeOf, type Body } from './folder-entry.ts';

/** What was dropped: one folder, which a Mac app is too, or files. */
export interface Dropped {
  folder: FileSystemDirectoryEntry | null;
  files: File[];
  /** A second one, dropped along with it: another version of the app. */
  other?: Dropped;
}

/** Ask during the event: the browser forgets after it. */
export function dropped({ dataTransfer }: { dataTransfer: DataTransfer | null }): Dropped {
  const items = [...(dataTransfer?.items ?? [])];
  const folders = items.map((item) => { const entry = item.webkitGetAsEntry?.(); return entry?.isDirectory ? (entry as FileSystemDirectoryEntry) : null; });
  const one = (i: number): Dropped => { const file = folders[i] ? null : items[i]!.getAsFile(); return { folder: folders[i]!, files: file ? [file] : [] }; };
  if (items.length === 1 && folders[0]) return one(0);
  // Two files can be an app and its map. A folder is always an app of its own.
  if (items.length === 2 && folders.some(Boolean)) return { ...one(0), other: one(1) };
  return { folder: null, files: [...(dataTransfer?.files ?? [])] };
}

export interface InHand extends Dropped {
  /** The app's own file, when the page before has found it already. */
  found?: Found;
  /** Its first map is made, and now REA is to read it. */
  deeper?: boolean;
}
export const nameOf = ({ folder, files, found, other }: InHand): string => [folder?.name ?? found?.file.name ?? files.map((f) => f.name).join(' + '), ...(other ? [nameOf(other)] : [])].join(' + ');

// In this tab's memory only: going from page to page keeps it. After a release of the site the next page loads whole,
// and what was in memory is gone. A note in the tab's own storage says that there was something.
let inHand: InHand | null = null;
const NOTE = 'rea-in-hand';
const note = (name: string | null): string | null => {
  try {
    const before = sessionStorage.getItem(NOTE);
    if (name === null) sessionStorage.removeItem(NOTE); else sessionStorage.setItem(NOTE, name);
    return before;
  } catch { return null; }
};
export const handOn = (what: InHand) => { inHand = what; note(nameOf(what)); };
/** `lost`: the name of what got lost on the way. */
export const takeOver = (): InHand | { lost: string } | null => {
  const mine = inHand;
  inHand = null;
  const lost = note(null);
  return mine ?? (lost === null ? null : { lost });
};

/** A folder picked with a button, in the shape a dropped one has, so both are searched the same way. Null when nothing is in it. */
export function pickedFolder(files: Iterable<File>): FileSystemDirectoryEntry | null {
  let top: string | null = null;
  const inside: [path: string, body: Body][] = [];
  for (const file of files) {
    const cut = file.webkitRelativePath.indexOf('/');
    if (cut < 0) continue;
    top ??= file.webkitRelativePath.slice(0, cut);
    inside.push([file.webkitRelativePath.slice(cut + 1), boxed(file)]);
  }
  return top === null ? null : folderEntry(top, treeOf(inside));
}
