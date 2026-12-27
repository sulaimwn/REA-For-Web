// Setup programs made with Advanced Installer. Behind the program come a Windows Installer package, often two of them for
// different computers, and the cabinets that belong to those. A list at the very end says what there is. Nobody describes
// the format: this was worked out from a real one.
import { damaged, exactly, Unreadable, viewOf, within, type Archive, type Source } from './archive.js';
import { openMsi } from './msi.js';
import { programIn } from './program.js';

/** Null when it isn't one. Gives what the package installs, for 64 bits if there's a choice. */
export async function openAdvanced(source: Source): Promise<Archive | null> {
  const after = (await programIn(source))?.after;
  if (!after || after.bytes < 100) return null;
  const tail = await exactly(source, after.at + after.bytes - 100, 100);
  const mark = new TextDecoder('latin1').decode(tail).lastIndexOf('ADVINSTSFX');
  if (mark < 60) return null;
  const v = viewOf(tail);
  const [end, count, from] = [v.getUint32(mark - 60, true), v.getUint32(mark - 56, true), v.getUint32(mark - 44, true)];
  if (end < from || end - from > 1_000_000) throw damaged();
  const list = await exactly(source, from, end - from);
  const l = viewOf(list);
  const files = new Map<string, Source>();
  for (let at = 0, i = 0; i < count; i++) {
    if (at + 24 > list.length) throw damaged();
    const [kind, bytes, place, next] = [l.getUint32(at + 8, true), l.getUint32(at + 12, true), l.getUint32(at + 16, true), at + 24 + l.getUint32(at + 20, true) * 2];
    if (next > list.length || place + bytes > source.size) throw damaged();
    const part = within(source, place, bytes);
    files.set(new TextDecoder('utf-16le').decode(list.subarray(at + 24, next)).toLowerCase(), kind === 2 ? turnedBack(part) : part);
    at = next;
  }
  const packages = [...files.keys()].filter((name) => name.endsWith('.msi')).sort((a, b) => Number(/x64/u.test(b)) - Number(/x64/u.test(a)));
  if (!packages[0]) throw new Unreadable('unknown');
  return openMsi(files.get(packages[0])!, (name) => files.get(name.toLowerCase()) ?? null);
}

/** In the first 512 bytes of most files, every bit is the other way round. */
const turnedBack = (source: Source): Source => ({
  size: source.size,
  async read(at, bytes) {
    const part = await source.read(at, bytes);
    if (at >= 512) return part;
    const back = part.slice();
    for (let i = 0; i < Math.min(back.length, 512 - at); i++) back[i]! ^= 0xff;
    return back;
  },
});
