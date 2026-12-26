import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** One of the example files the build wrote, or null. Works whichever folder the server was started from. */
export async function readExampleFile(name: string): Promise<string | null> {
  for (const dir of ['public', 'apps/web/public']) {
    try {
      return await readFile(join(process.cwd(), dir, 'projects', name), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('Unable to read an example file.');
    }
  }
  return null;
}
