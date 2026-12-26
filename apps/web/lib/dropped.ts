// Files and folders that land on a page, and what one page hands on to the next.
import type { Found } from './identify-upload';

/** What was dropped: one folder, which a Mac app is too, or files. */
export interface Dropped { folder: FileSystemDirectoryEntry | null; files: File[] }

/** Ask during the event: the browser forgets after it. */
export function dropped({ dataTransfer }: { dataTransfer: DataTransfer | null }): Dropped {
  const entry = dataTransfer?.items.length === 1 ? dataTransfer.items[0]?.webkitGetAsEntry?.() : null;
  return { folder: entry?.isDirectory ? (entry as FileSystemDirectoryEntry) : null, files: [...(dataTransfer?.files ?? [])] };
}

export interface InHand extends Dropped {
  /** The app's own file, when the page before has found it already. */
  found?: Found;
  /** Its first map is made, and now REA is to read it. */
  deeper?: boolean;
}

// In this tab's memory only: going from page to page keeps it, and loading a page again drops it.
let inHand: InHand | null = null;
export const handOn = (what: InHand) => { inHand = what; };
export const takeOver = (): InHand | null => { const mine = inHand; inHand = null; return mine; };
