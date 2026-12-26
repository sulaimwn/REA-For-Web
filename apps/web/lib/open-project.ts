// Reads a StudioProject JSON file chosen by the user. Runs in the browser only; the file is never uploaded.
import type { StudioProject } from '@rea-studio/schema';
import { checkProject, parseStudioProject, ProjectFileError } from '@rea-studio/schema/check';

export { parseStudioProject, ProjectFileError } from '@rea-studio/schema/check';

/** Larger than any analysis we've measured (GitHub Desktop's project is 4.5 MB). */
export const MAX_PROJECT_BYTES = 512 * 1024 * 1024;

/** On the page that opens maps, the commands that make them are listed further down. */
function check(read: () => StudioProject): StudioProject {
  try { return read(); } catch (e) { throw e instanceof ProjectFileError && e.why === 'other-file' ? new ProjectFileError(`${e.message} Pick the file that one of the commands below wrote.`) : e; }
}

/** A finished map, or the file REA's own command wrote, which becomes one here. */
export async function readProjectFile(file: File): Promise<StudioProject> {
  if (file.size > MAX_PROJECT_BYTES) throw new ProjectFileError('This file is too large to open in the browser.');
  const source = await file.text();
  let raw: unknown;
  try { raw = JSON.parse(source); } catch { return check(() => parseStudioProject(source)); }
  if (raw !== null && typeof raw === 'object' && (raw as { schemaVersion?: unknown }).schemaVersion !== undefined) return check(() => checkProject(raw));
  // Only files from REA itself need the code that reads its output.
  const { isReaFile, projectFromReaFile } = await import('@rea-studio/rea-adapter/rea-file');
  if (!isReaFile(raw)) return check(() => checkProject(raw));
  try {
    return checkProject(projectFromReaFile(raw));
  } catch (e) {
    if (e instanceof ProjectFileError) throw e;
    // The adapter's own errors are written for people. Any other means a damaged file.
    throw new ProjectFileError(`REA wrote this file, but there’s no map to make from it. ${e instanceof Error && e.name === 'ReaOutputError' ? e.message : 'It may be damaged.'}`);
  }
}
