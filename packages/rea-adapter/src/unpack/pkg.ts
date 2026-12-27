// Mac installer packages: a xar archive, whose table of contents is packed XML. It has one component or several. Each says
// where on the Mac its files go, and has them in a packed cpio archive. Its scripts are in another one.
import type { Installer, InstallerAct } from '@rea-studio/schema';
import { damaged, exactly, inflated, MOST, mostIn, safePath, Unreadable, viewOf, type Archive, type Source } from './archive.js';
import { openCpio } from './cpio.js';
import { unpackStream } from './stream.js';
import { archiveOf, textIn, whole, type Linked, type Placed } from './tar.js';
import { plain, tagsIn } from './xml.js';
import { unpackXz } from './xz.js';

type OnShare = (share: number) => void;
/** Something in the xar: where it is, how many bytes it takes there, and how many once it's unpacked. `sum`: the checksum of what's there. */
interface Part { path: string; at: number; packed: number; size: number; packing: string; sum: readonly [way: string, value: string] }
/** The most that a script or a file with settings may have. */
const MOST_TEXT = 500_000;
/** When scripts are run, and what they're called unless the package says otherwise. */
const TIMES = ['preinstall', 'postinstall', 'preupgrade', 'postupgrade', 'preflight', 'postflight'];

/** Null when it isn't one. */
export async function openPkg(source: Source, onShare?: OnShare): Promise<Archive | null> {
  const parts = await partsOf(source);
  if (!parts) return null;
  const components = [...parts.keys()].filter((path) => /(?:^|\/)PackageInfo$/u.test(path)).map((path) => {
    const folder = path.slice(0, -'PackageInfo'.length);
    return { info: parts.get(path)!, payload: parts.get(`${folder}Payload`), scripts: parts.get(`${folder}Scripts`) };
  });
  if (!components.length) throw new Unreadable('unknown');
  const all = components.reduce((n, { payload, scripts }) => n + (payload?.packed ?? 0) + (scripts?.packed ?? 0), 0);
  if (components.length > 1_000 || all > source.size) throw damaged();
  let [done, unpacked] = [0, 0];
  const cpioIn = async (part: Part): Promise<Linked> => {
    const bytes = await unpackPayload(await takeOut(source, part), (share) => onShare?.((done + share * part.packed) / all));
    done += part.packed;
    unpacked += bytes.length;
    if (unpacked > mostIn(source.size)) throw new Unreadable('too-big');
    const archive = openCpio(bytes);
    if (!archive) throw new Unreadable('unknown');
    return archive;
  };

  let letters = 0;
  /** Packed, the same text a thousand times takes next to nothing. Here, all of it is there, and settings take a while to go through. */
  const count = (more: number): void => { letters += more; if (letters > MOST.list) throw new Unreadable('too-big'); };
  const xmlIn = async (part: Part | undefined): Promise<string> => { if (!part || Math.max(part.size, part.packed) > MOST_TEXT) return ''; count(part.size * 8); return textIn(await takeOut(source, part)); };
  // Into their own folder people install things themselves, whatever the components ask for.
  const [domains] = tagsIn(await xmlIn(parts.get('Distribution')), 'domains');
  const isForOne = domains?.['enable_currentUserHome'] === 'true' && domains['enable_localSystem'] === 'false' && domains['enable_anywhere'] === 'false';

  const files = new Map<string, Placed>();
  const acts: InstallerAct[] = [];
  let about: NonNullable<Archive['about']> = {};
  let rights: Installer['rights'] = isForOne ? 'user' : null;
  let most = -1;
  for (const { info, payload, scripts } of components) {
    const xml = await xmlIn(info);
    const settings = tagsIn(xml, 'pkg-info')[0] ?? {};
    if (!isForOne && /^root$/iu.test(settings['auth'] ?? '')) rights = 'administrator';
    // Of the apps in there, one that isn't inside of another one. Next to the app itself there can be one that only keeps it up to date.
    const [app] = tagsIn(xml, 'bundle').filter((b) => b['path']?.endsWith('.app')).sort((a, b) => a['path']!.length - b['path']!.length);
    if (app && (payload?.packed ?? 0) > most) { most = payload?.packed ?? 0; about = { name: app['path']!.split('/').at(-1)!.slice(0, -'.app'.length), version: app['CFBundleShortVersionString'] ?? settings['version'] }; }
    for (const file of payload ? (await cpioIn(payload)).files : []) {
      const path = safePath(`${settings['install-location'] ?? ''}/${file.path}`);
      if (path === null) continue;
      count(path.length);
      files.set(path, { ...file, path });
    }
    if (files.size > MOST.files) throw new Unreadable('too-big');
    const inside = scripts && await cpioIn(scripts);
    const named = TIMES.flatMap((time) => tagsIn(xml, time)).map((tag) => safePath(tag['file'] ?? ''));
    for (const file of inside?.files ?? []) {
      if (!(named.length ? named : TIMES).includes(file.path)) continue;
      // Of a very long one it's only the beginning. Some aren't scripts at all, but programs.
      const front = (await inside!.read(file)).subarray(0, MOST_TEXT);
      count(front.length);
      acts.push(front.includes(0) ? { act: 'runs', command: file.path, when: 'installing' } : { act: 'script', name: file.path, text: textIn(front), when: 'installing' });
    }
  }
  return { ...archiveOf([...files.values()]), about, installing: { rights, acts } };
}

/** What the xar holds, by path. Null when it isn't one. */
async function partsOf(source: Source): Promise<Map<string, Part> | null> {
  const head = await source.read(0, 28);
  if (head.length < 28 || textIn(head.subarray(0, 4)) !== 'xar!') return null;
  const v = viewOf(head);
  const [from, packed, size] = [v.getUint16(4), Number(v.getBigUint64(8)), Number(v.getBigUint64(16))];
  if (packed > MOST.list || size > Math.min(MOST.list, packed * 1_032)) throw damaged();
  const xml = textIn(await inflated(await exactly(source, from, packed), size, 'deflate'));
  const parts = new Map<string, Part>();
  // The elements around, and those of them that are files or folders. Folders have what's in them inside of them.
  const [around, open]: [string[], Part[]] = [[], []];
  let letters = 0;
  for (let at = xml.indexOf('<'), next = 0; at >= 0; at = next) {
    next = xml.indexOf('<', at + 1);
    const end = xml.indexOf('>', at);
    if (end < 0 || (next >= 0 && next < end) || around.length > 200) throw damaged();
    const [tag, text] = [xml.slice(at + 1, end), xml.slice(end + 1, next < 0 ? undefined : next)];
    const name = /^\/?[\w:.-]*/u.exec(tag)![0];
    const [parent, file] = [around.at(-1), open.at(-1)];
    if (name.startsWith('/')) {
      if (around.pop() !== name.slice(1)) throw damaged();
      if (name === '/file' && open.pop()!.at > 0) parts.set(file!.path, file!);
      continue;
    }
    if (name === 'file') open.push({ path: '', at: 0, packed: 0, size: 0, packing: '', sum: ['', ''] });
    else if (parent === 'file' && name === 'name') {
      // No system has longer ones, in whatever letters.
      if (text.length < 20_000) file!.path = safePath(`./${open.at(-2)?.path ?? ''}/${/base64/u.test(tag) ? fromBase64(text) : plain(text)}`) ?? '';
      letters += file!.path.length;
      if (letters > MOST.list) throw new Unreadable('too-big');
    } else if (parent === 'data' && file) {
      // Places count from the end of this table.
      if (name === 'offset') file.at = from + packed + whole(Number(text));
      else if (name === 'length') file.packed = whole(Number(text));
      else if (name === 'size') file.size = whole(Number(text));
      else if (name === 'encoding') file.packing = /style="([^"]*)"/u.exec(tag)?.[1] ?? '';
      else if (name === 'archived-checksum') file.sum = [/style="([^"]*)"/u.exec(tag)?.[1] ?? '', text.trim()];
    }
    if (!/^[!?]|\/$/u.test(tag)) around.push(name);
    if (parts.size > MOST.files) throw new Unreadable('too-big');
  }
  return parts;
}
const fromBase64 = (text: string): string => { try { return textIn(Uint8Array.from(atob(text), (c) => c.charCodeAt(0))); } catch { throw damaged(); } };

/** The ways to make a checksum that the web has as well. */
const WAYS = new Map([['sha1', 'SHA-1'], ['sha256', 'SHA-256'], ['sha512', 'SHA-512']]);
async function isWhole(bytes: Uint8Array, [way, value]: Part['sum']): Promise<boolean> {
  const known = WAYS.get(way.toLowerCase());
  // A page that didn't come over a safe connection has none of them.
  if (!known || !globalThis.crypto?.subtle) return true;
  const sum = new Uint8Array(await crypto.subtle.digest(known, bytes as Uint8Array<ArrayBuffer>));
  return Array.from(sum, (b) => b.toString(16).padStart(2, '0')).join('') === value.toLowerCase();
}

/** A part the way it was before it went into the xar. */
async function takeOut(source: Source, { at, packed, size, packing, sum }: Part): Promise<Uint8Array> {
  const bytes = await exactly(source, at, packed);
  // What gzip packed has a checksum of its own, and that's looked at anyway.
  if (!(bytes[0] === 0x1f && bytes[1] === 0x8b) && !await isWhole(bytes, sum)) throw damaged();
  if (packing === 'application/octet-stream') return bytes;
  if (size > mostIn(packed)) throw new Unreadable('too-big');
  if (size > packed * 1_032) throw damaged();
  // That's zlib's, whatever it says.
  if (packing === 'application/x-gzip') return inflated(bytes, size, 'deflate');
  const got = await unpackStream(bytes);
  if (!got) throw new Unreadable('unknown');
  return got;
}

/** What a cpio archive is packed with: like anything else, or in pieces of 16 MB. */
async function unpackPayload(bytes: Uint8Array, onShare?: OnShare): Promise<Uint8Array> {
  if (textIn(bytes.subarray(0, 4)) !== 'pbzx') return await unpackStream(bytes, onShare) ?? bytes;
  const v = viewOf(bytes);
  const pieces: { at: number; packed: number; size: number }[] = [];
  let size = 0;
  for (let at = 12; at < bytes.length;) {
    if (at + 16 > bytes.length) throw damaged();
    const piece = { at: at + 16, packed: Number(v.getBigUint64(at + 8)), size: Number(v.getBigUint64(at)) };
    at = piece.at + piece.packed;
    if (at > bytes.length || piece.size > piece.packed * 7_100) throw damaged();
    if (piece.size > 0) pieces.push(piece);
    size += piece.size;
  }
  if (size > mostIn(bytes.length)) throw new Unreadable('too-big');
  const out = new Uint8Array(size);
  let to = 0;
  for (const piece of pieces) {
    const packed = bytes.subarray(piece.at, piece.at + piece.packed);
    // One that didn't get any smaller is left as it was.
    const got = piece.packed === piece.size ? packed : unpackXz(packed);
    if (got.length !== piece.size) throw damaged();
    out.set(got, to);
    to += got.length;
    onShare?.(to / size);
  }
  return out;
}
