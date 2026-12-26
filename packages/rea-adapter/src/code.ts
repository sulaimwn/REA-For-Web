// An app's own code, joined to its map: first what this site reads in it, then the lines behind everything that was
// found. Files are read as text and never run. No Node imports: a browser can do this with a file someone picked.
import type { StudioProject } from '@rea-studio/schema';
import { withAbout } from './about.js';
import { withCodeReading } from './code-reading.js';
import { withExcerpts, type AppFiles } from './excerpts.js';
import { Originals } from './originals.js';

export { asarFiles, type AppFiles, type ReadAt } from './excerpts.js';

/**
 * `files` has to be the app REA read. A map is whole without this, so trouble with the code only leaves it out. `room`: how
 * many characters of code there's memory for, at about 60 bytes each.
 */
export async function withCode(project: StudioProject, files: AppFiles, room?: number): Promise<StudioProject> {
  const originals = new Originals(project, files);
  let read = await withAbout(project, files);
  try { read = await withCodeReading(read, files, originals, room); } catch { /* the map stays as REA made it */ }
  return withExcerpts(read, files, {}, originals);
}
