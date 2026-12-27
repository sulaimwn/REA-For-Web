// cpio archives, the way RPM and Mac packages keep their files: a header before each one, with its numbers in letters.
import { damaged, inMemory, MOST, safePath, Unreadable } from './archive.js';
import { archiveOf, textIn, timeOf, type Linked, type Placed } from './tar.js';

/** What's said of a file before its bytes. */
export interface Entry {
  path: string;
  /** What kind of file it is. Its lower bits say who may do what with it. */
  mode: number;
  size: number;
  /** In seconds. */
  changed: number;
  /** The same for all names of one file. Null for a file with one name. */
  shared: string | null;
}

/** A number in letters, such as 000081a4. */
function numberAt(bytes: Uint8Array, at: number, length: number, base: 8 | 16): number {
  let n = 0;
  for (const end = at + length; at < end; at++) {
    const c = (bytes[at] ?? 0) | 32;
    const digit = c >= 48 && c < 58 ? c - 48 : c >= 97 && c < 103 ? c - 87 : 16;
    if (digit >= base) throw damaged();
    n = n * base + digit;
  }
  return n;
}
/** No system has longer names. */
const textAt = (bytes: Uint8Array, at: number, length: number): string => { if (length > 4096) throw damaged(); return textIn(bytes.subarray(at, at + length)); };
const upTo4 = (at: number): number => Math.ceil(at / 4) * 4;

/**
 * Null when it isn't one. `numbered`: what's said of each file elsewhere. RPM has a kind for files over 4 GB with nothing but
 * a number before each one.
 */
export function openCpio(bytes: Uint8Array, numbered?: (index: number) => Entry | undefined): Linked | null {
  if (!/^0707(?:0[12X]|07)$/u.test(textAt(bytes, 0, 6))) return null;
  const source = inMemory(bytes);
  const files = new Map<string, Placed>();
  const links = new Map<string, string>();
  const shared: [Placed, string][] = [];
  let [count, letters] = [0, 0];
  for (let at = 0;;) {
    // Each takes its time, also when all of them are about the same file.
    if (++count > MOST.files * 5 || letters > MOST.list) throw new Unreadable('too-big');
    const mark = textAt(bytes, at, 6);
    const isOld = mark === '070707';
    let entry: Entry | undefined;
    if (isOld) {
      const number = (from: number, length = 6) => numberAt(bytes, at + from, length, 8);
      const length = number(59);
      entry = { path: textAt(bytes, at + 76, length), mode: number(18), size: number(65, 11), changed: number(48, 11), shared: number(36) > 1 ? `${number(6)} ${number(12)}` : null };
      at += 76 + length;
    } else if (mark === '070701' || mark === '070702') {
      const number = (i: number) => numberAt(bytes, at + 6 + i * 8, 8, 16);
      const length = number(11);
      entry = { path: textAt(bytes, at + 110, length), mode: number(1), size: number(6), changed: number(5), shared: number(4) > 1 ? `${number(7)} ${number(8)} ${number(0)}` : null };
      at = upTo4(at + 110 + length);
    } else if (mark === '07070X') {
      entry = numbered?.(numberAt(bytes, at + 6, 8, 16));
      at = upTo4(at + 14);
    }
    if (!entry) throw damaged();
    if (entry.path === 'TRAILER!!!') break;
    const [from, end, kind, path] = [at, at + entry.size, entry.mode & 0xf000, safePath(entry.path)];
    if (end > bytes.length) throw damaged();
    at = isOld ? end : upTo4(end);
    if (path === null) continue;
    // What comes later takes the place of what was there before.
    files.delete(path);
    links.delete(path);
    letters += path.length;
    if (kind === 0xa000) { links.set(path, textAt(bytes, from, entry.size)); letters += entry.size; }
    else if (kind === 0x8000) {
      const file = { path, size: entry.size, changed: timeOf(entry.changed), source, at: from };
      files.set(path, file);
      if (entry.shared) shared.push([file, entry.shared]);
    }
    if (files.size + links.size > MOST.files) throw new Unreadable('too-big');
  }
  // Of a file with several names, only the last one has the bytes.
  const contents = new Map(shared.filter(([file]) => file.size > 0).map(([file, id]) => [id, file]));
  for (const [file, id] of shared) { const same = contents.get(id); if (same && file.size === 0 && files.get(file.path) === file) files.set(file.path, { ...same, path: file.path }); }
  return archiveOf([...files.values()], links);
}
