// Installers made with NSIS, like those of most Electron and Tauri apps. Behind a small program there's a script of what to
// do, and behind that all the files. Only the script says what they're called and where they go: see nsis-script.ts.
import type { InstallerAct } from '@rea-studio/schema';
import { damaged, exactly, inMemory, MOST, safePath, Unreadable, viewOf, within, type Archive, type Kept, type Source } from './archive.js';
import { crc32 } from './crc.js';
import { APP, follow, type Course } from './nsis-script.js';
import { isLzma, unpackNsis } from './nsis-stream.js';
import { programIn } from './program.js';

type OnShare = (share: number) => void;
/** `at`: where it is among the files, with its length in front. `step`: which step of the script puts it there. */
interface NsisFile extends Kept { readonly at: number; readonly step: number }
type Size = Pick<Kept, 'size' | 'packed'>;

/** Before the script come 28 bytes: some flags, the number DEADBEEF, this name, how long the script is, and how long everything is. */
const HEAD = 28;
const MARK = [0xef, 0xbe, 0xad, 0xde, ...new TextEncoder().encode('NullsoftInst')];
/** The highest bit of a length says that what follows is packed. */
const PACKED = 2 ** 31;

/** An installer up to this size is read as a whole to check it. In bigger ones the app is mostly in an archive that has checksums of its own. */
const CHECKED = 100_000_000;

/** Where those are: behind the program, at a multiple of 512 bytes. In a few there's a little of something else in between. */
async function headIn(source: Source): Promise<number | null> {
  const program = await programIn(source);
  if (!program?.after) return null;
  const from = Math.ceil(program.after.at / 512) * 512;
  const bytes = await source.read(from, 65_536);
  for (let at = 0; at < bytes.length; at += 512) if (MARK.every((b, i) => bytes[at + 4 + i] === b)) return from + at;
  return null;
}

/** The script, and the files behind it. Either it and each of them are packed by themselves, or all of it is one stream. */
async function partsOf(source: Source, from: number, onShare?: OnShare): Promise<{ script: Uint8Array; data: Source; isSolid: boolean }> {
  const head = await exactly(source, from, HEAD + 8);
  const [flags, size, all, length] = [0, 20, 24, HEAD].map((at) => viewOf(head).getUint32(at, true)) as [number, number, number, number];
  const hasSum = (flags & 4) === 0;
  const end = from + all - (hasSum ? 4 : 0);
  if (size > MOST.list || from + all > source.size) throw damaged();
  /** The checksum is of all that comes before it, but for the first 512 bytes. Those change when somebody signs it. */
  const isRight = async (sum: number) => sum === viewOf(await exactly(source, end, 4)).getUint32(0, true);
  if (!isLzma(head, HEAD) && (length === size || (length >= PACKED && length - PACKED < size))) {
    const packed = await exactly(source, from + HEAD + 4, length % PACKED);
    const script = length < PACKED ? packed : unpackNsis(packed);
    if (script.length !== size || (hasSum && end <= CHECKED && !await isRight(crc32(await exactly(source, 512, end - 512))))) throw damaged();
    const at = from + HEAD + 4 + packed.length;
    return { script, data: within(source, at, end - at), isSolid: false };
  }
  if (all > MOST.unpacked) throw new Unreadable('too-big');
  const packed = await exactly(source, from + HEAD, end - from - HEAD);
  if (hasSum && !await isRight(crc32(packed, crc32(await exactly(source, 512, from + HEAD - 512))))) throw damaged();
  const unpacked = unpackNsis(packed, onShare);
  if (unpacked.length < 4 + size) throw damaged();
  return { script: unpacked.subarray(4, 4 + size), data: inMemory(unpacked.subarray(4 + size)), isSolid: true };
}

const lengthAt = async (data: Source, at: number): Promise<number> => viewOf(await exactly(data, at, 4)).getUint32(0, true);
/** How big each file is that isn't packed, and how much room the others take, by where they are. */
async function sizesIn(data: Source, places: number[], isSolid: boolean): Promise<Map<number, Size>> {
  // Each one ends where the next one begins. Whether it's packed only shows there, and there can be thousands. So that's looked up for the hundred biggest.
  const rooms = places.map((at, i) => (places[i + 1] ?? data.size) - at - 4);
  const least = isSolid ? -1 : [...rooms].sort((a, b) => b - a)[100] ?? -1;
  const sizes = new Map<number, Size>();
  for (const [i, at] of places.entries()) {
    const room = rooms[i]!;
    if (room < 0) throw damaged();
    const length = room > least ? await lengthAt(data, at) : PACKED + room;
    sizes.set(at, length < PACKED ? { size: length } : { size: null, packed: length - PACKED });
  }
  return sizes;
}

/** Tells for a path in the script where that is in the archive, and whether it's in the app's own folder. */
function placesFor({ puts, programs }: Course): (path: string) => { place: string | null; isApps: boolean } {
  // Some scripts have a variable of their own for that folder. Nothing goes to $INSTDIR then.
  const own = puts.some((p) => p.path.startsWith(APP)) ? undefined : [...programs[0], ...puts.map((p) => p.path)].map((path) => /^\$(?:R?\d|_\d+_)\//u.exec(path)?.[0]).find(Boolean);
  return (path) => { const folder = [APP, own].find((f) => f && path.startsWith(f)); return { place: safePath(path.slice(folder?.length ?? 0)), isApps: folder !== undefined }; };
}

/** What it writes into Windows' list of what's installed. */
const listed = (acts: InstallerAct[], name: string): string | undefined => acts.flatMap((a) => (a.act === 'registry' && a.name === name && /\\Uninstall\\/iu.test(a.key) ? [a.value] : []))[0];
/** What it says of the app. Where a variable is left, only running it tells. */
function aboutOf({ name: whole, acts }: Course): NonNullable<Archive['about']> {
  const [name, version, maker] = [whole, listed(acts, 'DisplayVersion'), listed(acts, 'Publisher')].map((text) => (text?.includes('$') ? undefined : text));
  return { name: (version && name?.endsWith(` ${version}`) && name.slice(0, -version.length).trim()) || name, version, maker };
}

/** Whatever is wrong with the file, only an `Unreadable` gets out. */
async function sure<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (e) { throw e instanceof Unreadable ? e : damaged(); }
}

/** Null when it isn't one. What goes to the app's own folder is at the top, and the rest under the name of its folder: `$TEMP/setup.exe`. */
export async function openNsis(source: Source, onShare?: OnShare): Promise<Archive | null> {
  const from = await headIn(source);
  return from === null ? null : sure(() => open(source, from, onShare));
}

async function open(source: Source, from: number, onShare?: OnShare): Promise<Archive> {
  const { script, data, isSolid } = await partsOf(source, from, onShare);
  const course = follow(script);
  const { puts, programs, acts } = course;
  const sizes = await sizesIn(data, [...new Set(puts.map((p) => p.at))].sort((a, b) => a - b), isSolid);
  const placeOf = placesFor(course);
  // Of two files for one place, the second stays there. That's not so when it's only for where there's none, or for another case than the first. To Windows, big and small letters are the same.
  const files = new Map<string, NsisFile>();
  for (const { path, at, changed, step, jump, isSpare } of puts) {
    const { place } = placeOf(path);
    const old = place && files.get(place.toLowerCase());
    if (!place || (old && (isSpare || jump > old.step))) continue;
    files.set(place.toLowerCase(), { path: place, changed, at, step, ...sizes.get(at)! });
  }

  /** Those that are here, the one that's named most often first. When the app is in an archive in here, none of them is yet. */
  const startsOf = (some: string[]): string[] => {
    const times = new Map<string, number>();
    for (const program of some) {
      const { place, isApps } = placeOf(program);
      const path = place && (files.get(place.toLowerCase())?.path ?? (isApps ? place : null));
      if (path && !/unins/iu.test(path.slice(path.lastIndexOf('/') + 1))) times.set(path, (times.get(path) ?? 0) + 1);
    }
    const all = [...times.keys()].sort((a, b) => times.get(b)! - times.get(a)!);
    const here = all.filter((path) => files.has(path.toLowerCase()));
    return here.length ? here : all;
  };
  return {
    files: [...files.values()], isSolid, about: aboutOf(course),
    starts: programs.map(startsOf).find((some) => some.length) ?? [],
    // The same act is often there once for each case. Whose rights it needs isn't in the script.
    installing: { rights: null, acts: [...new Map(acts.map((a) => [JSON.stringify(a), a])).values()] },
    read: (file, onShare) => sure(async () => {
      const { at } = file as NsisFile;
      const length = await lengthAt(data, at);
      const bytes = await exactly(data, at + 4, length % PACKED);
      return length < PACKED ? bytes : unpackNsis(bytes, onShare);
    }),
    place: (file) => sure(async () => {
      const { at } = file as NsisFile;
      const bytes = await lengthAt(data, at);
      return bytes < PACKED && at + 4 + bytes <= data.size ? { source: data, at: at + 4, bytes } : null;
    }),
  };
}
