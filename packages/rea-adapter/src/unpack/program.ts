// What a Windows program carries besides itself: whatever follows it in its file, and what's among its resources. That's
// where installers have what they install.
import type { Installer } from '@rea-studio/schema';
import { viewOf, type Source } from './archive.js';
import { tagsIn } from './xml.js';

export interface Part { at: number; bytes: number }
export interface Program {
  sections: readonly { name: string; at: number; bytes: number }[];
  /** What comes after it in the file, without the signature at the very end. Null when nothing does. */
  after: Part | null;
  /** Resources that aren't icons, texts or the like, the biggest first. */
  carried: () => Promise<Part[]>;
  /** Whose rights Windows gives it. Null where it takes what whoever starts it has, or doesn't say. */
  rights: () => Promise<Installer['rights']>;
}

/** Null for anything but a Windows program. */
export async function programIn(source: Source): Promise<Program | null> {
  const head = await source.read(0, 0x40);
  if (head.length < 0x40 || head[0] !== 0x4d || head[1] !== 0x5a) return null;
  const at = viewOf(head).getUint32(0x3c, true);
  const nt = await source.read(at, 8192);
  const v = viewOf(nt);
  if (nt.length < 264 || v.getUint32(0, true) !== 0x4550) return null;
  const table = 24 + v.getUint16(20, true);
  const lists = 24 + (v.getUint16(24, true) === 0x20b ? 112 : 96);
  const sections: { name: string; at: number; bytes: number; rva: number }[] = [];
  for (let i = 0; i < v.getUint16(6, true) && table + i * 40 + 40 <= nt.length; i++) {
    const p = table + i * 40;
    sections.push({ name: new TextDecoder('latin1').decode(nt.subarray(p, p + 8)).replace(/\0.*$/su, ''), rva: v.getUint32(p + 12, true), bytes: v.getUint32(p + 16, true), at: v.getUint32(p + 20, true) });
  }
  const end = sections.reduce((n, s) => (s.bytes ? Math.max(n, s.at + s.bytes) : n), 0);
  // The one list whose place is a place in the file.
  const signature = v.getUint32(lists + 32, true);
  const stop = signature >= end && signature < source.size && signature > 0 ? signature : source.size;
  const placeOf = (rva: number) => { const s = sections.find((x) => rva >= x.rva && rva < x.rva + x.bytes); return s ? rva - s.rva + s.at : null; };
  const resources = placeOf(v.getUint32(lists + 16, true));
  /** Resources of one kind, by its number, and of every kind that has a name. */
  const resourcesOf = async (wanted: number): Promise<Part[]> => {
    const found: Part[] = [];
    if (resources === null) return found;
    let left = 4_000;
    // Three levels: what kind it is, which one, and in which language.
    const walk = async (dir: number, level: number): Promise<void> => {
      const list = await source.read(resources + dir, 16);
      if (list.length < 16) return;
      const [named, plain] = [viewOf(list).getUint16(12, true), viewOf(list).getUint16(14, true)];
      const entries = await source.read(resources + dir + 16, Math.min(named + plain, 2_000) * 8);
      for (let p = 0; p + 8 <= entries.length && left-- > 0; p += 8) {
        const [id, to] = [viewOf(entries).getUint32(p, true), viewOf(entries).getUint32(p + 4, true)];
        if (level === 0 && id < 0x80000000 && id !== wanted) continue;
        if (to >= 0x80000000) { if (level < 3) await walk(to - 0x80000000, level + 1); continue; }
        const data = await source.read(resources + to, 16);
        const place = data.length === 16 ? placeOf(viewOf(data).getUint32(0, true)) : null;
        const bytes = data.length === 16 ? viewOf(data).getUint32(4, true) : 0;
        if (place !== null && bytes > 0 && place + bytes <= source.size) found.push({ at: place, bytes });
      }
    };
    await walk(0, 0);
    return found.sort((a, b) => b.bytes - a.bytes);
  };
  return {
    sections, after: end > 0 && end < stop ? { at: end, bytes: stop - end } : null,
    // Of the kinds that have a number, only this one is for anything at all.
    carried: () => resourcesOf(10),
    async rights() {
      for (const { at, bytes } of await resourcesOf(24)) {
        const level = bytes < 100_000 ? tagsIn(new TextDecoder().decode(await source.read(at, bytes)), 'requestedExecutionLevel')[0]?.['level'] : undefined;
        if (level) return level === 'requireAdministrator' ? 'administrator' : level === 'asInvoker' ? 'user' : null;
      }
      return null;
    },
  };
}
