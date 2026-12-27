// Bundles made with WiX: setup programs that install several packages, one after another. Behind the program comes a cabinet
// with a list of them. The packages are in further cabinets, as far as they aren't fetched from the internet.
import type { InstallerAct } from '@rea-studio/schema';
import { damaged, exactly, MOST, safePath, Unreadable, viewOf, within, type Archive, type Kept, type Source } from './archive.js';
import { nothingYet, openCab } from './cab.js';
import { programIn } from './program.js';

/** `file`: the same one in its cabinet. */
interface Payload extends Kept { readonly cab: Archive; readonly file: Kept }

/** Null when it isn't one. */
export async function openBurn(source: Source): Promise<Archive | null> {
  const section = (await programIn(source))?.sections.find((s) => s.name === '.wixburn');
  if (!section) return null;
  const v = viewOf(await exactly(source, section.at, Math.min(section.bytes, 512)));
  if (v.byteLength < 52 || v.getUint32(0, true) !== 0xf14300) throw damaged();
  if (v.getUint32(4, true) !== 2) throw new Unreadable('unknown');
  const [first, signed, signature, count] = [v.getUint32(24, true), v.getUint32(32, true), v.getUint32(36, true), v.getUint32(44, true)];
  const sizes = Array.from({ length: Math.min(count, (v.byteLength - 48) >> 2) }, (_, i) => v.getUint32(48 + i * 4, true));
  // The program and the first cabinet can be signed together. What comes after them is behind that signature.
  let at = signed > 0 ? signed + signature : first + (sizes[0] ?? 0);
  const parts = sizes.map((bytes, i) => { if (i === 0) return within(source, first, bytes); at += bytes; return within(source, at - bytes, bytes); });
  const last = nothingYet();
  const cabAt = async (i: number): Promise<Archive> => { const cab = parts[i] && await openCab(parts[i], last); if (!cab) throw damaged(); return cab; };

  const front = await cabAt(0);
  const list = front.files.find((f) => f.path === '0');
  if (!list || list.size! > MOST.list) throw damaged();
  const xml = new TextDecoder().decode(await front.read(list));
  const cabs = new Map<string, { cab: Archive; files: Map<string, Kept> }>();
  let listed = 0;
  for (const { AttachedIndex, Id } of tagsIn(xml, 'Container').filter((c) => Number(c['AttachedIndex']) > 0).slice(0, sizes.length)) {
    const cab = await cabAt(Number(AttachedIndex));
    if ((listed += cab.files.length) > MOST.files) throw damaged();
    cabs.set(Id ?? '', { cab, files: new Map(cab.files.map((f) => [f.path, f])) });
  }
  const [files, names] = [new Map<string, Payload>(), new Map<string, string>()];
  for (const { Id, FilePath, SourcePath, Container } of tagsIn(xml, 'Payload')) {
    names.set(Id ?? '', FilePath ?? '');
    // What isn't in a cabinet is fetched when it's needed, or it's a part of the program itself.
    const from = cabs.get(Container ?? '');
    const path = safePath(FilePath ?? '');
    if (!from || !path || files.has(path)) continue;
    const file = from.files.get(SourcePath ?? '');
    if (!file) throw damaged();
    files.set(path, { path, size: file.size, changed: file.changed, cab: from.cab, file });
  }
  // Those that are programs are just started. The others have tables that say what they do.
  const acts = xml.split(/(?=<ExePackage\s)/u).slice(1).map((part): InstallerAct => {
    const [[how], [what]] = [tagsIn(part, 'ExePackage'), tagsIn(part, 'PayloadRef')];
    return { act: 'runs', command: `"${names.get(what?.['Id'] ?? '') ?? ''}" ${how?.['InstallArguments'] ?? ''}`.trim(), when: 'installing' };
  });
  const [[about], [registration]] = [tagsIn(xml, 'Arp'), tagsIn(xml, 'Registration')];
  return {
    files: [...files.values()], isSolid: [...cabs.values()].some(({ cab }) => cab.isSolid),
    about: { name: about?.['DisplayName'], version: about?.['DisplayVersion'], maker: about?.['Publisher'] },
    installing: { rights: registration?.['PerMachine'] === 'yes' ? 'administrator' : null, acts },
    async read(file, onShare) { const { cab, file: inner } = file as Payload; return cab.read(inner, onShare); },
  };
}

const SIGNS: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' };
/** The attributes of each tag of that name. The list is written by a program, always in the same way. */
function tagsIn(xml: string, name: string): Record<string, string>[] {
  return [...xml.matchAll(new RegExp(`<${name}(\\s[^<>]*)>`, 'gu'))].map(([, inside]) => Object.fromEntries([...inside!.matchAll(/\s([\w:]+)="([^"]*)"/gu)].map(([, key, value]) => [key!, value!.replace(/&(\w+);/gu, (all, sign: string) => SIGNS[sign] ?? all)])));
}
