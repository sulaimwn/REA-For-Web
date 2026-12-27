// ZIP archives, also behind or inside of a program. Squirrel's packages and Windows app packages are ZIPs too.
import { damaged, exactly, inflated, MOST, mostIn, safePath, Unreadable, viewOf, type Archive, type Kept, type Source } from './archive.js';
import { unpackBzip2 } from './bzip2.js';
import { crc32 } from './crc.js';
import { unpackLzma } from './lzma.js';

interface ZipFile extends Kept { readonly size: number; method: number; packed: number; at: number; sum: number; isLocked: boolean }

/** The 128 letters after ASCII, for names that aren't in UTF-8: the ones that MS-DOS had. */
const DOS = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';
function nameOf(bytes: Uint8Array): string {
  // Few tools say that a name is in UTF-8, and most write it so.
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return Array.from(bytes, (b) => (b < 128 ? String.fromCharCode(b) : DOS[b - 128]!)).join(''); }
}

/** Null when it isn't one, or none that's whole. */
export async function openZip(source: Source): Promise<Archive | null> {
  const length = Math.min(source.size, 22 + 0xffff + 20);
  const tail = await source.read(source.size - length, length);
  const v = viewOf(tail);
  let end = tail.length - 22;
  while (end >= 0 && !(v.getUint32(end, true) === 0x06054b50 && end + 22 + v.getUint16(end + 20, true) <= tail.length)) end--;
  if (end < 0) return null;
  let [bytes, from, before] = [v.getUint32(end + 12, true), v.getUint32(end + 16, true), source.size - length + end];
  // This is the last of several files that it was cut into. In the others is what's missing here.
  const isPart = ![0, 0xffff].includes(v.getUint16(end + 4, true));
  // Of a big one, the real numbers are in a longer version of the same.
  if (end >= 20 && v.getUint32(end - 20, true) === 0x07064b50) {
    const at = Number(v.getBigUint64(end - 12, true));
    // Behind a program, places may count from where the archive starts.
    for (const place of [at, before - 20 - 56]) {
      const long = place >= 0 && place + 56 <= source.size ? await source.read(place, 56) : null;
      if (long?.length !== 56 || viewOf(long).getUint32(0, true) !== 0x06064b50) continue;
      [bytes, from, before] = [Number(viewOf(long).getBigUint64(40, true)), Number(viewOf(long).getBigUint64(48, true)), place];
      break;
    }
  }
  if (bytes > MOST.list || bytes > before) return null;
  // The list is right before its end. Where that isn't where it says, something was put in front of the archive.
  const shift = before - bytes - from;
  if (shift < 0) return null;
  const list = await exactly(source, before - bytes, bytes);
  const d = viewOf(list);
  const files = new Map<string, ZipFile>();
  for (let at = 0; at < list.length;) {
    // Behind all files there can be a signature. Anything else means that some of the files got lost.
    if (at + 46 > list.length || d.getUint32(at, true) !== 0x02014b50) { if (at + 4 <= list.length && d.getUint32(at, true) === 0x05054b50) break; throw damaged(); }
    if (files.size === MOST.files) throw new Unreadable('too-big');
    const [flags, method, time, day, sum, nameLength, extra, comment] = [d.getUint16(at + 8, true), d.getUint16(at + 10, true), d.getUint16(at + 12, true), d.getUint16(at + 14, true), d.getUint32(at + 16, true), d.getUint16(at + 28, true), d.getUint16(at + 30, true), d.getUint16(at + 32, true)];
    let [packed, size, place] = [d.getUint32(at + 20, true), d.getUint32(at + 24, true), d.getUint32(at + 42, true)];
    const made = d.getUint32(at + 38, true) >>> 16;
    const said = list.subarray(at + 46, at + 46 + nameLength);
    let name = nameOf(said);
    const last = Math.min(list.length, at + 46 + nameLength + extra);
    for (let p = at + 46 + nameLength; p + 4 <= last; p += 4 + d.getUint16(p + 2, true)) {
      // The same name in UTF-8, from tools that write the other one in the letters of one language.
      if (d.getUint16(p, true) === 0x7075 && p + 9 <= last && d.getUint32(p + 5, true) === crc32(said)) name = nameOf(list.subarray(p + 9, Math.min(last, p + 4 + d.getUint16(p + 2, true))));
      if (d.getUint16(p, true) !== 1) continue;
      let q = p + 4;
      const long = (n: number) => { if (n !== 0xffffffff || q + 8 > last) return n; q += 8; return Number(d.getBigUint64(q - 8, true)); };
      [size, packed, place] = [long(size), long(packed), long(place)];
      if (![size, packed, place].every(Number.isSafeInteger)) throw damaged();
    }
    at += 46 + nameLength + extra + comment;
    const path = safePath(name);
    // Folders end in a slash. Links, and what a Mac notes about each file, are no files of the app.
    if (!path || /[\\/]$/u.test(name) || (made & 0xf000) === 0xa000 || /^__MACOSX\//u.test(path) || files.has(path)) continue;
    files.set(path, { path, size, packed, method, at: place + shift, sum, isLocked: (flags & 1) !== 0, changed: day === 0 ? 0 : Date.UTC(1980 + (day >> 9), ((day >> 5) & 15) - 1, day & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2) });
  }
  const start = async (f: ZipFile): Promise<number> => { const head = viewOf(await exactly(source, f.at, 30)); if (head.getUint32(0, true) !== 0x04034b50) throw isPart ? new Unreadable('unknown') : damaged(); return f.at + 30 + head.getUint16(26, true) + head.getUint16(28, true); };
  return {
    files: [...files.values()], isSolid: false,
    async read(file, onShare) {
      const f = file as ZipFile;
      if (f.isLocked) throw new Unreadable('locked');
      if (f.size > mostIn(f.packed)) throw new Unreadable('too-big');
      // One byte can't hold more than about a thousand. What says so was made to fill up somebody's memory.
      if (f.method === 0 ? f.packed !== f.size : f.size > f.packed * 1_032 * (f.method === 8 ? 1 : 64) + 1_024) throw damaged();
      const packed = await exactly(source, await start(f), f.packed);
      const got = f.method === 0 ? packed : f.method === 8 ? await inflated(packed, f.size, 'deflate-raw', onShare) : f.method === 12 ? unpackBzip2(packed, f.size) : f.method === 14 ? unpackLzma(packed.subarray(4 + viewOf(packed).getUint16(2, true)), packed.subarray(4), f.size, onShare) : null;
      if (!got) throw new Unreadable('unknown');
      // Some tools leave the checksum out.
      if (got.length !== f.size || (f.sum !== 0 && crc32(got) !== f.sum)) throw damaged();
      return got;
    },
    async place(file) { const f = file as ZipFile; return f.method === 0 && !f.isLocked && f.packed === f.size ? { source, at: await start(f), bytes: f.size } : null; },
  };
}
