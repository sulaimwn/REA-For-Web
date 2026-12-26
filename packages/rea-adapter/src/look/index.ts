// First looks at compiled programs, in the browser and without REA: each kind of program by the code that knows it.
import type { StudioProject } from '@rea-studio/schema';
import type { LookedAt } from './program.js';
import type { Source } from './zip.js';

export type { Source } from './zip.js';

/** Bigger programs aren't read here: the whole file has to fit in memory. */
export const MOST_BYTES = 600 * 1024 * 1024;

/** Any app but an Electron one. Of an Android app only the parts that matter are read, so it can be of any size. */
export async function lookAtApp(source: Source, app: LookedAt): Promise<StudioProject | null> {
  const head = await source.read(0, 4);
  if (head[0] === 0x50 && head[1] === 0x4b) { const { lookAtAndroid } = await import('./android.js'); return lookAtAndroid(source, app); }
  return source.size > MOST_BYTES ? null : lookAtProgram(await source.read(0, source.size), app);
}

/** Null when it's no kind of program that can be read here. */
export async function lookAtProgram(bytes: Uint8Array, app: LookedAt): Promise<StudioProject | null> {
  if (bytes[0] === 0x4d && bytes[1] === 0x5a) {
    const { Pe } = await import('./pe.js');
    const pe = Pe.open(bytes);
    if (!pe) return null;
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
    return image && mapOfImage(image, bytes, app);
  }
  return null;
}
