// RPM packages: 96 bytes that nobody needs any more, two headers full of numbered fields, and the files in a packed cpio.
import type { InstallerAct } from '@rea-studio/schema';
import { damaged, exactly, MOST, Unreadable, viewOf, type Source } from './archive.js';
import { openCpio, type Entry } from './cpio.js';
import { menuIn, withoutAddress, type LinuxPackage } from './deb.js';
import { unpackStream } from './stream.js';
import { textIn } from './tar.js';

const NAME = 1000, VERSION = 1001, SUMMARY = 1004, VENDOR = 1011, PACKAGER = 1015, SIZES = 1028, MODES = 1030, TIMES = 1034, DEVICES = 1095, NODES = 1096, FOLDER_OF = 1116, NAMES = 1117, FOLDERS = 1118, FORMAT = 1124, LONG_SIZES = 5008, SUMS = [5092, 5097], SUM_KIND = 5093;
/** The scripts of a package and the programs that run them, what they're called where it's described, and when each one runs. */
const SCRIPTS: readonly [number, number, string, 'installing' | 'removing'][] = [[1151, 1153, '%pretrans', 'installing'], [1023, 1085, '%pre', 'installing'], [1024, 1086, '%post', 'installing'], [1152, 1154, '%posttrans', 'installing'], [1025, 1087, '%preun', 'removing'], [1026, 1088, '%postun', 'removing']];

interface Field { kind: number; at: number; count: number }
/** Its fields have numbers for names, and each can have many values. */
class Header {
  constructor(private readonly fields: ReadonlyMap<number, Field>, private readonly bytes: Uint8Array) {}
  texts(tag: number, most: number = MOST.files): string[] {
    const { at: from, count } = this.fields.get(tag) ?? { at: 0, count: 0 };
    const texts: string[] = [];
    for (let at = from; texts.length < Math.min(count, most);) {
      const end = this.bytes.indexOf(0, at);
      if (end < 0) throw damaged();
      texts.push(textIn(this.bytes.subarray(at, end)));
      at = end + 1;
    }
    return texts;
  }
  text(tag: number): string | undefined { return this.texts(tag, 1)[0] || undefined; }
  numbers(tag: number): number[] {
    const { kind, at, count } = this.fields.get(tag) ?? { kind: 2, at: 0, count: 0 };
    // Kinds 2 to 5 have one, two, four and eight bytes.
    const size = 2 ** (kind - 2);
    if (kind < 2 || kind > 5 || count > MOST.files || at + count * size > this.bytes.length) throw damaged();
    const v = viewOf(this.bytes);
    return Array.from({ length: count }, (_, i) => (size === 8 ? Number(v.getBigUint64(at + i * 8)) : size === 4 ? v.getUint32(at + i * 4) : size === 2 ? v.getUint16(at + i * 2) : v.getUint8(at + i)));
  }
}
/** Gives where it ends as well. */
async function headerAt(source: Source, at: number): Promise<[Header, number]> {
  const head = viewOf(await exactly(source, at, 16));
  const [count, size] = [head.getUint32(8), head.getUint32(12)];
  if (head.getUint32(0) >>> 8 !== 0x8eade8 || count > 65_536 || size > MOST.list) throw damaged();
  const list = viewOf(await exactly(source, at + 16, count * 16));
  const fields = new Map<number, Field>();
  for (let i = 0; i < count * 16; i += 16) fields.set(list.getUint32(i), { kind: list.getUint32(i + 4), at: list.getUint32(i + 8), count: list.getUint32(i + 12) });
  const from = at + 16 + count * 16;
  return [new Header(fields, await exactly(source, from, size)), from + size];
}

/** Null when it isn't one. */
export async function openRpm(source: Source, onShare?: (share: number) => void): Promise<LinuxPackage | null> {
  const lead = await source.read(0, 96);
  if (lead.length < 96 || viewOf(lead).getUint32(0) !== 0xedabeedb) return null;
  // The first header has signatures. The second one begins at a multiple of eight.
  const [, end] = await headerAt(source, 96);
  const [header, from] = await headerAt(source, Math.ceil(end / 8) * 8);
  // Some have only what changed since the version before.
  if ((header.text(FORMAT) ?? 'cpio') !== 'cpio') throw new Unreadable('unknown');
  if (source.size - from > MOST.unpacked) throw new Unreadable('too-big');
  const packed = await exactly(source, from, source.size - from);
  if (!await isWhole(header, packed)) throw damaged();
  const archive = openCpio(await unpackStream(packed, onShare) ?? packed, entriesOf(header));
  if (!archive) throw new Unreadable('unknown');
  const about = { name: header.text(NAME), version: header.text(VERSION), maker: header.text(VENDOR) ?? withoutAddress(header.text(PACKAGER)), summary: header.text(SUMMARY) };
  // Without a script, the program is all that runs. For most libraries that's ldconfig.
  const scripts = SCRIPTS.flatMap(([tag, program, name, when]): InstallerAct[] => { const [text, command] = [header.text(tag), header.text(program)]; return text ? [{ act: 'script', name, text, when }] : command ? [{ act: 'runs', command, when }] : []; });
  const { starts, acts, title } = await menuIn(archive, about.name);
  return { ...archive, about: { ...about, name: title ?? about.name }, starts, installing: { rights: 'administrator', acts: [...scripts, ...acts] } };
}

/** Whether the packed files have the checksum that the header says. There's a second one for when somebody unpacked them, and none in old packages. The web only does it for pages that come by https. */
async function isWhole(header: Header, packed: Uint8Array): Promise<boolean> {
  const said = SUMS.flatMap((tag) => header.text(tag) ?? []);
  if (!said.length || header.numbers(SUM_KIND)[0] !== 8 || !globalThis.crypto?.subtle) return true;
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', packed as Uint8Array<ArrayBuffer>));
  return said.includes(Array.from(sum, (b) => b.toString(16).padStart(2, '0')).join(''));
}

/** What the header says of each file. Nearly all packages say it again right before the file, and then nobody asks for it here. */
function entriesOf(header: Header): (index: number) => Entry | undefined {
  let entries: Entry[] | undefined;
  return (index) => (entries ??= allEntries(header))[index];
}
function allEntries(header: Header): Entry[] {
  const [folders, folderOf, modes, times, sizes, devices, nodes] = [header.texts(FOLDERS), header.numbers(FOLDER_OF), header.numbers(MODES), header.numbers(TIMES), [...header.numbers(LONG_SIZES), ...header.numbers(SIZES)], header.numbers(DEVICES), header.numbers(NODES)];
  const entries = header.texts(NAMES).map((name, i): Entry => ({ path: `${folders[folderOf[i]!] ?? ''}${name}`, mode: modes[i] ?? 0, size: sizes[i] ?? 0, changed: times[i] ?? 0, shared: null }));
  // Of a file with several names, only the last one has the bytes.
  const last = new Map<string, Entry>();
  for (const [i, entry] of entries.entries()) {
    if ((entry.mode & 0xf000) !== 0x8000) continue;
    const id = `${devices[i]} ${nodes[i]}`;
    const before = last.get(id);
    if (before) { before.size = 0; before.shared = entry.shared = id; }
    last.set(id, entry);
  }
  return entries;
}
