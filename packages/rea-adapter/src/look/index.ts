// First looks at compiled programs, in the browser and without REA: each kind of program by the code that knows it.
import type { StudioProject } from '@rea-studio/schema';
import type { LookedAt } from './program.js';

/** Bigger programs aren't read here: the whole file has to fit in memory. */
export const MOST_BYTES = 600 * 1024 * 1024;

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
