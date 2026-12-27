// What every kind of archive comes down to: a list of files, and a way to get at each of them. Installers, packages and
// disk images are archives too. Nothing in one is ever run, and anything in it may be made up.
import type { Installer } from '@rea-studio/schema';
import type { Source } from '../look/zip.js';

export type { Source } from '../look/zip.js';

/** A file in an archive. */
export interface Kept {
  /** Its place, with slashes. See `safePath`. */
  readonly path: string;
  /** Null where only unpacking it tells. */
  readonly size: number | null;
  /** How many bytes it takes in the archive, where `size` is null: that tells big from small. */
  readonly packed?: number;
  /** When it was last changed, in milliseconds since 1970. 0 where that isn't said. */
  readonly changed: number;
}
export interface Archive {
  /** Folders and links aren't listed. */
  readonly files: readonly Kept[];
  /** All of a file. `onShare`: how much of the work for it is done, from 0 to 1. The bytes may be a part of something bigger that's kept for the next one, so nobody changes them. */
  read(file: Kept, onShare?: (share: number) => void): Promise<Uint8Array>;
  /** Where the file lies as it is, for one that isn't packed. */
  place?(file: Kept): Promise<{ source: Source; at: number; bytes: number } | null>;
  /** Many of its files are packed together: whoever wants one has to unpack all that come before it. */
  readonly isSolid: boolean;
  /** Programs that its shortcuts and menu entries lead to, the main one first. Paths as in `files`. */
  readonly starts?: readonly string[];
  /** What installing it does besides putting files in their place. */
  readonly installing?: Pick<Installer, 'rights' | 'acts'>;
  /** What it says of the app in it. */
  readonly about?: { readonly name?: string | undefined; readonly version?: string | undefined; readonly maker?: string | undefined };
}

const WORDS = {
  damaged: 'This archive is damaged or cut short. Download or copy it again.',
  locked: 'This archive is locked with a password. Unpack it yourself, then drop the folder here.',
  unknown: 'This archive is packed in a way that this site doesn’t know. Unpack it yourself, then drop the folder here.',
  'too-big': 'This archive is too big for a browser to unpack. Unpack it yourself, then drop the folder here.',
} as const;
/** Why an archive can't be read, in words for whoever picked it. */
export class Unreadable extends Error {
  override name = 'Unreadable';
  constructor(readonly why: keyof typeof WORDS) { super(WORDS[why]); }
}
export const damaged = (): Unreadable => new Unreadable('damaged');

/** The most of anything that an archive may have. What says it has more is made up, or nothing a browser could hold. */
export const MOST = { files: 200_000, list: 64 * 1024 * 1024, unpacked: 1_900_000_000 } as const;
/** The most that may come out of so many packed bytes: a hundred times as much, and 1 GB in any case. No app gets that small by packing. What does was made to fill up somebody's memory. */
export const mostIn = (packed: number): number => Math.min(MOST.unpacked, Math.max(1_000_000_000, packed * 100));
/** So many zeros, if there's room for them. */
export function blank(size: number): Uint8Array<ArrayBuffer> { try { return new Uint8Array(size); } catch { throw new Unreadable('too-big'); } }

/** A path the way it's kept here: with slashes, without anything that can't be seen, and never leading out of the archive. Null for one that's nothing but that. */
export function safePath(path: string): string | null {
  // No system has longer ones. Folders in folders in folders could make them endless.
  if (path.length > 4_096) return null;
  const steps = path.replace(/[\0-\x1f\x7f]/gu, '\ufffd').replaceAll('\\', '/').replace(/^[a-z]:/iu, '').split('/').filter((s) => s !== '' && s !== '.' && s !== '..');
  return steps.length ? steps.join('/') : null;
}

/** A part of a file, as a file of its own. It remembers where it's from. */
interface Part extends Source { readonly of: Source; readonly at: number }
export function within(source: Source, at: number, size = source.size - at): Source {
  const part: Part = { size, read: (from, bytes) => source.read(at + from, Math.max(0, Math.min(bytes, size - from))), of: source, at };
  return part;
}
/** Where a place in a part of a file is in the file itself. */
export function outermost(source: Source, at: number): { source: Source; at: number } {
  for (let part = source as Partial<Part> & Source; part.of && part.at !== undefined; part = part.of) { at += part.at; source = part.of; }
  return { source, at };
}
export const inMemory = (bytes: Uint8Array): Source => ({ size: bytes.length, read: async (at, n) => bytes.subarray(at, at + n) });

/** All of it, or an error: what's cut short is damaged. */
export async function exactly(source: Source, at: number, bytes: number): Promise<Uint8Array> {
  if (at < 0 || bytes < 0 || at + bytes > source.size) throw damaged();
  const got = await source.read(at, bytes);
  if (got.length !== bytes) throw damaged();
  return got;
}
export const viewOf = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Unpacks what the web itself can: 'deflate-raw', 'deflate' and 'gzip'. Up to `size` bytes, or as much as there is. */
export async function inflated(packed: Uint8Array, size: number | null, kind: 'deflate-raw' | 'deflate' | 'gzip' = 'deflate-raw', onShare?: (share: number) => void): Promise<Uint8Array> {
  const reader = new Blob([packed as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream(kind)).getReader();
  const most = mostIn(packed.length);
  let out = blank(size ?? Math.min(most, Math.max(65_536, packed.length * 4)));
  let [at, told] = [0, 0];
  for (;;) {
    // What follows the packed data is reported as an error, after all of it came.
    const { done, value } = await reader.read().catch(() => ({ done: true as const, value: undefined }));
    if (done) break;
    if (at + value.length > out.length) {
      if (size !== null || at + value.length > most) { void reader.cancel().catch(() => {}); if (size !== null) { out.set(value.subarray(0, out.length - at), at); at = out.length; break; } throw new Unreadable('too-big'); }
      const more = blank(Math.min(most, Math.max(out.length * 2, at + value.length)));
      more.set(out.subarray(0, at));
      out = more;
    }
    out.set(value, at);
    at += value.length;
    if (size !== null && at - told > 4_000_000) { told = at; onShare?.(at / size); }
  }
  if (size !== null && at !== size) throw damaged();
  return at === out.length ? out : out.subarray(0, at);
}
