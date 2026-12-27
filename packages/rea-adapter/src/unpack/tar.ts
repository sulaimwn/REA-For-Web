// Tar archives, as they are or packed. Before each file there's a header of 512 bytes, and nothing says what's in all of it.
import { blank, damaged, exactly, inMemory, MOST, mostIn, safePath, Unreadable, type Archive, type Kept, type Source } from './archive.js';
import { unpackerFor, unpackStream } from './stream.js';

const BLOCK = 512;
/** The most that names and notes for one file may take. */
const MOST_NOTES = 1024 * 1024;
/** Each file has a header, and often one or two more for what's said of it. Notes about it are shorter, and there can be some more. */
const MOST_HEADERS = MOST.files * 5, MOST_LINES = MOST.files * 10;

/** A file that lies somewhere as it is. `at`: null for one with holes, which isn't stored in one piece. */
export interface Placed extends Kept { readonly size: number; readonly source: Source; readonly at: number | null; readonly holes?: Holes | undefined }
/** Only what's between the holes of a file is stored, one piece after the other. `list`: where it says where they go, which is in the header (`isOld`) or in front of them. */
interface Holes { readonly list: number; readonly from: number; readonly bytes: number; readonly isOld: boolean }
/** Where each link leads, the way it's written there. Paths as in `files`. */
export type Links = ReadonlyMap<string, string>;
export interface Linked extends Archive { readonly files: readonly Placed[]; readonly links: Links }

export const archiveOf = (files: readonly Placed[], links: Links = new Map()): Linked => ({
  // A Mac puts what it notes about a file next to it, and that's no file of the app.
  files: files.filter((f) => !/(?:^|\/)\._[^/]+$/u.test(f.path)), links, isSolid: false,
  async read(file) {
    const { source, at, size, holes } = file as Placed;
    if (at !== null) return exactly(source, at, size);
    if (!holes) throw new Unreadable('unknown');
    return filled(source, size, holes);
  },
  async place(file) { const { source, at, size } = file as Placed; return at === null ? null : { source, at, bytes: size }; },
});

/** A file with its holes, which are zeros. */
async function filled(source: Source, size: number, { list, from, bytes, isOld }: Holes): Promise<Uint8Array> {
  if (size > mostIn(source.size)) throw new Unreadable('too-big');
  if (isOld && from - list > MOST_NOTES) throw new Unreadable('unknown');
  // Where each piece goes, and how long it is.
  const places: number[] = [];
  let at = 0;
  if (isOld) {
    // Four are in the header, and 21 in each block after it.
    const head = await exactly(source, list, from - list);
    for (let block = 0; block < head.length; block += BLOCK) for (let i = 0; i < (block ? 42 : 8); i++) places.push(whole(numberIn(head, block + (block ? 0 : 386) + i * 12, 12)));
  } else {
    // How many there are, and then all of them. Each number has a line of its own, and the pieces begin with the next block.
    const lines = await exactly(source, list, Math.min(bytes, MOST_NOTES));
    const next = () => { let n = 0; for (; lines[at]! >= 48 && lines[at]! < 58; at++) n = n * 10 + lines[at]! - 48; if (lines[at++] !== 10) throw damaged(); return n; };
    for (let left = next() * 2; left > 0; left--) places.push(next());
    at = Math.ceil(at / BLOCK) * BLOCK;
  }
  const out = blank(size);
  for (let i = 0; i < places.length; i += 2) {
    const [to, length] = [places[i]!, places[i + 1]!];
    if (to + length > size || at + length > bytes) throw damaged();
    out.set(await exactly(source, from + at, length), to);
    at += length;
  }
  return out;
}

/**
 * Null when it's neither a tar nor packed. Something else that's packed is an archive with one file, for whoever says what
 * it's called: `notes.txt.gz` has `notes.txt` in it.
 */
export async function openTar(source: Source, name = '', onShare?: (share: number) => void): Promise<Linked | null> {
  const head = await source.read(0, BLOCK);
  if (isHeader(head)) return list(source);
  if (!unpackerFor(head)) return null;
  if (source.size > MOST.unpacked) throw new Unreadable('too-big');
  const bytes = (await unpackStream(await exactly(source, 0, source.size), onShare))!;
  if (isHeader(bytes) || isEmpty(bytes)) return list(inMemory(bytes));
  const path = safePath(name.replace(/\.(?:gz|gzip|bz2|bzip2|xz|lzma|zstd?|tgz|tbz2?|txz|tlz|tzst)$/iu, ''));
  return path === null ? null : archiveOf([{ path, size: bytes.length, changed: 0, source: inMemory(bytes), at: 0 }]);
}

const [UTF_8, LATIN_1] = [new TextDecoder('utf-8', { fatal: true }), new TextDecoder('latin1')];
/** Letters up to the first zero. Hardly any that aren't in UTF-8 are left. */
export function textIn(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  const text = end < 0 ? bytes : bytes.subarray(0, end);
  try { return UTF_8.decode(text); } catch { return LATIN_1.decode(text); }
}
export const whole = (n: number): number => { if (!Number.isSafeInteger(n) || n < 0) throw damaged(); return n; };
/** From seconds. What no calendar has is made up. */
export const timeOf = (seconds: number): number => (seconds > 0 && seconds < 1e11 ? Math.round(seconds * 1000) : 0);

/** In digits from 0 to 7. One that's too big for that is binary, and its first bit is set. */
function numberIn(head: Uint8Array, at: number, length: number): number {
  const end = at + length;
  let n = 0;
  if (head[at]! >= 128) { for (n = head[at]! & 127; ++at < end;) n = n * 256 + head[at]!; return n; }
  while (at < end && head[at] === 32) at++;
  for (; at < end && head[at]! >= 48 && head[at]! < 56; at++) n = n * 8 + head[at]! - 48;
  return n;
}
/** A header has the sum of its own bytes in it, with spaces where that is. Some old tools took bytes for numbers below zero. */
function isHeader(head: Uint8Array): boolean {
  if (head.length < BLOCK) return false;
  let [sum, signed] = [256, 256];
  for (let i = 0; i < BLOCK; i++) if (i < 148 || i >= 156) { const b = head[i]!; sum += b; signed += b < 128 ? b : b - 256; }
  const said = numberIn(head, 148, 8);
  return said === sum || said === signed;
}

/** Without any files, there's only its end: zeros, up to 20 blocks of them. */
const isEmpty = (bytes: Uint8Array): boolean => bytes.length > 0 && bytes.length <= 20 * BLOCK && bytes.length % BLOCK === 0 && bytes.every((b) => b === 0);

/** Says more about a file than a header has room for: its path, where it leads, its size, and when it was changed. */
type Notes = Map<string, string>;
/** Each note is a line like `30 mtime=1350244992.023960108`, and says first how long it is. Gives how many there are. */
function addNotes(notes: Notes, bytes: Uint8Array): number {
  let count = 0;
  for (let at = 0; at < bytes.length && bytes[at] !== 0; count++) {
    let [p, length] = [at, 0];
    for (; bytes[p]! >= 48 && bytes[p]! < 58; p++) length = length * 10 + bytes[p]! - 48;
    const [equals, end] = [bytes.indexOf(61, p), at + length];
    if (bytes[p] !== 32 || equals < 0 || equals >= end || end > bytes.length) throw damaged();
    const name = textIn(bytes.subarray(p + 1, equals));
    if (/^(?:path|linkpath|size|mtime|GNU\.sparse\.(?:name|major|minor|size|realsize|map|numblocks|offset|numbytes))$/u.test(name)) notes.set(name, textIn(bytes.subarray(equals + 1, end - 1)));
    at = end;
  }
  return count;
}

/** Goes from header to header. The files between them aren't read, unless they're so small that they come along. */
async function list(source: Source): Promise<Linked> {
  const files = new Map<string, Placed>();
  const links = new Map<string, string>();
  let piece = { at: 0, bytes: new Uint8Array(0) as Uint8Array };
  const read = async (at: number, bytes: number): Promise<Uint8Array> => {
    if (at < piece.at || at + bytes > piece.at + piece.bytes.length) piece = { at, bytes: await exactly(source, at, Math.max(bytes, Math.min(65_536, source.size - at))) };
    return piece.bytes.subarray(at - piece.at, at - piece.at + bytes);
  };
  const [forAll, forNext]: [Notes, Notes] = [new Map(), new Map()];
  let [headers, lines, letters] = [0, 0, 0];
  for (let at = 0; at < source.size;) {
    // Each takes its time, also when all of them are about the same file.
    if (++headers > MOST_HEADERS || lines > MOST_LINES || letters > MOST.list) throw new Unreadable('too-big');
    const head = await read(at, Math.min(BLOCK, source.size - at));
    if (head.every((b) => b === 0)) break;
    if (!isHeader(head)) throw damaged();
    const text = (from: number, end: number) => textIn(head.subarray(from, end));
    const kind = text(156, 157) || '0';
    const isNote = /[xXgLK]/u.test(kind);
    const said = (note: string) => (isNote ? undefined : forNext.get(note) ?? forAll.get(note));
    // Nothing comes after links and folders, whatever they say.
    const bytes = /[1-6]/u.test(kind) ? 0 : whole(Number(said('size') ?? numberIn(head, 124, 12)));
    const start = at;
    at += BLOCK;
    if (kind === 'S') for (let more = head[482]; more; at += BLOCK) more = (await read(at, BLOCK))[504];
    const from = at;
    at += Math.ceil(bytes / BLOCK) * BLOCK;
    if (from + bytes > source.size) throw damaged();
    if (isNote) {
      if (bytes > MOST_NOTES) throw damaged();
      const notes = await read(from, bytes);
      if (kind === 'L') forNext.set('path', textIn(notes)); else if (kind === 'K') forNext.set('linkpath', textIn(notes)); else lines += addNotes(kind === 'g' ? forAll : forNext, notes);
      continue;
    }
    // Only headers by the standard have room for a folder. Others have something else there.
    const name = said('GNU.sparse.name') ?? said('path') ?? `${text(257, 265) === 'ustar' ? text(345, 500) : ''}/${text(0, 100)}`;
    const link = said('linkpath') ?? text(157, 257);
    const changed = timeOf(Number(said('mtime') ?? numberIn(head, 136, 12)));
    const hasHoles = kind === 'S' || [...forNext.keys()].some((note) => note.startsWith('GNU.sparse.'));
    const size = !hasHoles ? bytes : whole(Number(said('GNU.sparse.realsize') ?? said('GNU.sparse.size') ?? numberIn(head, 483, 12)));
    // Two older ways have the list among the notes. Those were only written for two years.
    const isOld = kind === 'S';
    const holes = isOld || said('GNU.sparse.major') === '1' ? { list: isOld ? start : from, from, bytes, isOld } : undefined;
    forNext.clear();
    const path = safePath(name);
    if (path === null) continue;
    letters += path.length + link.length;
    const same = kind === '1' ? safePath(link) ?? '' : '';
    // What's packed twice is a link to itself the second time.
    if (same === path) continue;
    // What comes later takes the place of what was there before.
    files.delete(path);
    links.delete(path);
    if (kind === '2') links.set(path, link);
    // Another name for a file from before.
    else if (kind === '1') { const [file, to] = [files.get(same), links.get(same)]; if (file) files.set(path, { ...file, path }); else if (to !== undefined) links.set(path, to); }
    else if (/[07S]/u.test(kind) && !name.endsWith('/')) files.set(path, { path, size, changed, source, ...(hasHoles ? { at: null, holes } : { at: from }) });
    if (files.size + links.size > MOST.files) throw new Unreadable('too-big');
  }
  return archiveOf([...files.values()], links);
}
