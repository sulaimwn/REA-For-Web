// First looks at compiled programs, in the browser and without REA: each kind of program by the code that knows it.
import type { StudioProject } from '@rea-studio/schema';
import type { LookedAt } from './program.js';
import type { Source } from './zip.js';

export type { Source } from './zip.js';

/** Bigger programs aren't read here: the whole file has to fit in memory. */
export const MOST_BYTES = 600 * 1024 * 1024;

/** Loads what every kind of app needs, for whoever wants to read one later without a connection. */
export const loadAll = () => Promise.all([import('./android.js'), import('./pe.js'), import('./dotnet.js'), import('./pe-image.js'), import('./native.js'), import('./elf.js'), import('./macho.js')]);

/** Any app but an Electron one. Of an Android app only the parts that matter are read, so it can be of any size. */
export async function lookAtApp(source: Source, app: LookedAt): Promise<StudioProject | null> {
  const head = await source.read(0, 4);
  if (head[0] === 0x50 && head[1] === 0x4b) { const { lookAtAndroid } = await import('./android.js'); return lookAtAndroid(source, app); }
  return source.size > MOST_BYTES ? null : lookAtProgram(await source.read(0, source.size), app);
}

/** Why there's no map of a file: it's for a processor nobody here reads, holds no code, isn't whole, is too big to hold, or its code is encrypted. */
export type Unread = 'processor' | 'no-code' | 'damaged' | 'too-big' | 'encrypted';
export async function whyUnread(source: Source): Promise<Unread> {
  const head = await source.read(0, 4);
  if (head[0] === 0x50 && head[1] === 0x4b) return 'damaged';
  if (source.size > MOST_BYTES) return 'too-big';
  const bytes = await source.read(0, source.size);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (head[0] === 0x4d && head[1] === 0x5a) {
    const { Pe } = await import('./pe.js');
    const pe = Pe.open(bytes);
    if (!pe || pe.isCut) return 'damaged';
    // Pictures and texts for other programs come in files like this one too, and those say nothing about a processor.
    if (pe.directories[14]?.rva || !pe.sections.some((s) => s.runs && s.rawSize > 0)) return 'no-code';
    return pe.machine === 0x8664 || pe.machine === 0x14c || pe.machine === 0xaa64 ? 'no-code' : 'processor';
  }
  if (head[0] === 0x7f && head[1] === 0x45) {
    // The other way round, as some routers and older servers have it.
    if (bytes[5] === 2) return 'processor';
    const { elfImage } = await import('./elf.js');
    const image = elfImage(bytes);
    return !image ? 'damaged' : image.cpu ? 'no-code' : 'processor';
  }
  if (head[1] === 0xfa && head[2] === 0xed && head[3] === 0xfe) {
    // 32-bit programs, which no Mac has run since 2019.
    if (head[0] === 0xce) return 'processor';
    const { machoImage } = await import('./macho.js');
    const image = v.byteLength > 32 ? machoImage(bytes) : null;
    return !image ? 'damaged' : image.isLocked ? 'encrypted' : image.cpu ? 'no-code' : 'processor';
  }
  return 'damaged';
}

/** Null when it's no kind of program that can be read here. */
export async function lookAtProgram(bytes: Uint8Array, app: LookedAt): Promise<StudioProject | null> {
  if (bytes[0] === 0x4d && bytes[1] === 0x5a) {
    const { Pe } = await import('./pe.js');
    const pe = Pe.open(bytes);
    // Half a program would give half a map, and nobody could tell.
    if (!pe || pe.isCut) return null;
    if (pe.directories[14]?.rva) { const { lookAtDotnet } = await import('./dotnet.js'); return lookAtDotnet(bytes, app); }
    const [{ peImage }, { mapOfImage }] = await Promise.all([import('./pe-image.js'), import('./native.js')]);
    return mapOfImage(peImage(pe), bytes, app);
  }
  if (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) {
    const [{ elfImage }, { mapOfImage }] = await Promise.all([import('./elf.js'), import('./native.js')]);
    const image = elfImage(bytes);
    return image && mapOfImage(image, bytes, app);
  }
  if (bytes[0] === 0xcf && bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe) {
    const [{ machoImage }, { mapOfImage }] = await Promise.all([import('./macho.js'), import('./native.js')]);
    const image = machoImage(bytes);
    return image && !image.isLocked ? mapOfImage(image, bytes, app) : null;
  }
  return null;
}
