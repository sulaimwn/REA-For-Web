// An app's own code, joined to its map: first what this site reads in it, then the lines behind everything that was
// found. Files are read as text and never run. No Node imports: a browser can do this with a file someone picked.
import type { StudioProject } from '@rea-studio/schema';
import { withAbout } from './about.js';
import { withMachineCode, type Around } from './around.js';
import { withCodeReading } from './code-reading.js';
import { contentsOf } from './contents.js';
import { withExcerpts, type AppFiles, type ListedFiles } from './excerpts.js';
import { addonIn } from './first-look.js';
import type { Reading } from './js/app.js';
import { Originals } from './originals.js';

export { asarFiles, type AppFiles, type ReadAt } from './excerpts.js';
export { sourcesIn } from './originals.js';
export { unlistedIn, withMachineCode, type Around } from './around.js';
export { contentsOf } from './contents.js';

/** With everything that was shipped, and what the machine code among it borrows. REA names the add-ons it met on its way, and the rest are there too. */
export async function withShipped(project: StudioProject, files: ListedFiles, around: Around | null): Promise<StudioProject> {
  const known = new Set(project.nodes.flatMap((n) => ('path' in n && typeof n.path === 'string' && n.path ? [n.path] : [])));
  const more = files.list().filter((f) => /\.node$/iu.test(f.path) && !known.has(f.path)).map(addonIn);
  const contents = project.contents ?? contentsOf(files.list(), (path) => known.has(path) || /\.node$/iu.test(path));
  return withMachineCode({ ...project, nodes: [...project.nodes, ...more], contents }, files, around);
}

/**
 * `files` has to be the app REA read. A map is whole without this, so trouble with the code only leaves it out. Every
 * million characters of code take about 60 MB: `how.room` is how many there are. `around`: the rest of the folder that
 * the app is installed in.
 */
export async function withCode(project: StudioProject, files: AppFiles | ListedFiles, how: Reading = {}, around: Around | null = null): Promise<StudioProject> {
  const originals = new Originals(project, files);
  let read = await withAbout(project, files);
  try { read = await withCodeReading(read, files, originals, how); } catch { /* the map stays as REA made it */ }
  if ('list' in files) try { read = await withShipped(read, files, around); } catch { /* and without its machine code */ }
  return withExcerpts(read, files, {}, originals);
}
