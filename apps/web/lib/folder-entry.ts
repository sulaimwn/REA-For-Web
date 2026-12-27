// Folders that aren't on a disk, in the shape that a dropped one has, so that all of them are searched the same way: files
// picked with a button, and whatever is in an installer or an archive.

/** A file, and how big it is without reading it. One in an archive is only unpacked when somebody asks for it. */
export interface Body { readonly size: number; readonly lastModified: number; file(): Promise<File> }
export type Tree = Map<string, Tree | Body>;
type Boxed = FileSystemFileEntry & { body?: Body };

/** A browser looks on the disk for each of these, and waits for that: a folder with 60,000 files would hold up the page for 13 seconds. So they're only asked for once somebody wants to know. */
export const boxed = (file: File): Body => ({ get size() { return file.size; }, get lastModified() { return file.lastModified; }, file: async () => file });
export const openFile = (entry: FileSystemEntry) => new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
export const bodyOf = async (entry: FileSystemEntry): Promise<Body> => (entry as Boxed).body ?? boxed(await openFile(entry));

export function folderEntry(name: string, tree: Tree): FileSystemDirectoryEntry {
  const entry = (n: string, v: Tree | Body): unknown => (v instanceof Map ? folderEntry(n, v) : { name: n, isFile: true, isDirectory: false, body: v, file: (ok: (f: File) => void, no: (e: unknown) => void) => { v.file().then(ok, no); } });
  const find = (path: string) => path.split('/').filter(Boolean).reduce<Tree | Body | undefined>((at, step) => (at instanceof Map ? at.get(step) : undefined), tree);
  const give = (folders: boolean) => (path: string, _options: object, ok: (e: unknown) => void, no: (e: DOMException) => void) => {
    const v = find(path);
    if (v !== undefined && v instanceof Map === folders) ok(entry(path.split('/').at(-1)!, v));
    else no(new DOMException('Not found', 'NotFoundError'));
  };
  return {
    name, isFile: false, isDirectory: true, getFile: give(false), getDirectory: give(true),
    createReader: () => {
      let left = [...tree].map(([n, v]) => entry(n, v));
      return { readEntries: (ok: (e: unknown[]) => void) => { const all = left; left = []; ok(all); } };
    },
  } as unknown as FileSystemDirectoryEntry;
}

/** Folders out of a list of files, by where each one is in there. */
export function treeOf(files: Iterable<readonly [path: string, body: Body]>): Tree {
  const tree: Tree = new Map();
  for (const [path, body] of files) {
    const names = path.split('/');
    let at = tree;
    for (const name of names.slice(0, -1)) {
      const known = at.get(name);
      const next: Tree = known instanceof Map ? known : new Map();
      if (next !== known) at.set(name, next);
      at = next;
    }
    // Where something is both, it's the folder that has to stay: other files are in it.
    if (!(at.get(names.at(-1)!) instanceof Map)) at.set(names.at(-1)!, body);
  }
  return tree;
}
