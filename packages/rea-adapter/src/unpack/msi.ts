// Windows Installer packages (.msi). Tables say which files there are, where they go, what starts them, and what else happens.
// The files themselves are in cabinets, and mostly these are in the package as well.
import { damaged, exactly, MOST, safePath, Unreadable, type Archive, type Kept, type Source } from './archive.js';
import { nameOf, nothingYet, openCab } from './cab.js';
import { actsIn } from './msi-acts.js';
import { longName, Places } from './msi-places.js';
import { openTables } from './msi-tables.js';

/** A package with more of these is made up. */
const MOST_CABINETS = 1_000, MOST_SHORTCUTS = 1_000;
/** The most of a script that's looked at. */
const MOST_TEXT = 200_000;

/** `inner`: the same file in its cabinet. Null when that isn't there. */
interface MsiFile extends Kept { readonly inner: { cab: Pick<Archive, 'read' | 'isSolid'>; file: Kept } | null }

/** Null when it isn't one. `beside`: a file that lies next to it, for packages whose cabinets aren't inside. */
export async function openMsi(source: Source, beside: (name: string) => Source | null | Promise<Source | null> = () => null): Promise<Archive | null> {
  const tables = await openTables(source);
  if (!tables) return null;
  const { rows, streams } = tables;
  const places = await Places.in(rows);

  const cabinets = new Map<string, Map<string, MsiFile['inner']>>();
  const last = nothingYet();
  let listed = 0;
  /** What's in a cabinet. The names of those that are inside begin with a "#". */
  const inCabinet = async (name: string): Promise<Map<string, MsiFile['inner']>> => {
    const known = cabinets.get(name);
    if (known) return known;
    const place = name.startsWith('#') ? streams.get(name.slice(1))?.() : name ? await beside(name) : null;
    const cab = place ? await openCab(place, last) : null;
    const files = new Map(cab?.files.map((file) => [file.path, { cab, file }]));
    cabinets.set(name, files);
    if ((listed += files.size) > MOST.files || cabinets.size > MOST_CABINETS) throw damaged();
    return files;
  };
  // Files are numbered, and each cabinet has those up to some number. There can be another one from before an update, with
  // older files that have the same names.
  const media = (await rows('Media', 'LastSequence', 'Cabinet')).map(([number, cabinet]) => ({ last: Number(number), cabinet: cabinet! })).sort((a, b) => a.last - b.last);
  const files = new Map<string, MsiFile>();
  let m = 0;
  for (const [key, component, name, size, number] of (await rows('File', 'File', 'Component_', 'FileName', 'FileSize', 'Sequence')).sort((a, b) => Number(a[4]) - Number(b[4]))) {
    while (m < media.length && media[m]!.last < Number(number)) m++;
    const place = `${places.folderOf(component!)}/${longName(name!)}`;
    // Windows has no paths that are nearly as long.
    if (place.length > 1_000) throw damaged();
    const path = safePath(place);
    if (!path) continue;
    places.files.set(key!, path);
    // In a cabinet, files go by their keys.
    const inner = (await inCabinet(media[m]?.cabinet ?? '')).get(key!) ?? null;
    if (!files.has(path)) files.set(path, { path, size: inner ? inner.file.size : Math.max(0, Number(size)), changed: inner?.file.changed ?? 0, inner });
  }
  if (files.size > 0 && ![...files.values()].some((f) => f.inner)) throw new Unreadable('unknown');
  // One without files can be there just to start another setup program, which it keeps among the data for its own use.
  if (files.size === 0) for (const [type, name] of await rows('CustomAction', 'Type', 'Source')) {
    const path = safePath(/\.exe$/iu.test(name!) ? name! : `${name}.exe`);
    if ((Number(type) & 63) !== 2 || !path || files.has(path)) continue;
    const data = streams.get(`Binary.${name}`)?.();
    if (data) files.set(path, { path, size: data.size, changed: 0, inner: { cab: { isSolid: false, read: () => exactly(data, 0, data.size) }, file: { path, size: data.size, changed: 0 } } });
  }

  const said = new Map((await rows('Property', 'Property', 'Value')).map(([name, value]) => [name!, value!]));
  const about = { name: said.get('ProductName'), version: said.get('ProductVersion'), maker: said.get('Manufacturer') };
  const known = new Map([...files.keys()].map((path) => [path.toLowerCase(), path]));
  const shortcuts = (await rows('Shortcut', 'Name', 'Component_', 'Target')).slice(0, MOST_SHORTCUTS).map(([name, component, target]) => ({ name: longName(name!).replace(/\.lnk$/iu, ''), path: known.get(places.goalOf(target!, component!).toLowerCase()) ?? '' }));
  /** The main one goes by the name of the product, or nearly. */
  const distance = ({ name }: { name: string }) => (name === about.name ? 0 : about.name?.includes(name) || name.includes(about.name ?? name) ? 1 : 2);
  const starts = shortcuts.filter(({ path }) => /\.exe$/iu.test(path)).sort((a, b) => distance(a) - distance(b)).map(({ path }) => path);
  // For everybody who uses the computer, which only the administrator may do.
  const isForAll = said.get('ALLUSERS') === '1';
  const scriptIn = async (name: string): Promise<string> => { const data = streams.get(`Binary.${name}`)?.(); return data ? nameOf(await data.read(0, MOST_TEXT)) : ''; };
  return {
    files: [...files.values()], isSolid: [...files.values()].some((f) => f.inner?.cab.isSolid), starts: [...new Set(starts)], about,
    installing: { rights: isForAll ? 'administrator' : null, acts: await actsIn(rows, places, isForAll, scriptIn) },
    async read(file, onShare) {
      const { inner } = file as MsiFile;
      if (!inner) throw new Unreadable('unknown');
      return inner.cab.read(inner.file, onShare);
    },
  };
}
