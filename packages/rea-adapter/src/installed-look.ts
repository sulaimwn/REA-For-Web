// A map of what's installed into something else and says so in a file of its own: an extension of a browser or of a code
// editor, or a package for npm. This site reads those by itself, since REA has no part for them.
import type { StudioProject } from '@rea-studio/schema';
import { editorLook } from './editor/look.js';
import type { ListedFiles } from './excerpts.js';
import { extensionLook } from './extension/look.js';
import type { Reading } from './js/app.js';
import { npmLook } from './npm/look.js';

/** Null when it's none of them. `isSure`: it was where only packages for npm are. */
export async function installedLook(files: ListedFiles, app: { name: string; sha256: string; format: 'directory'; beside?: readonly { path: string; bytes: number }[] | undefined; isSure?: boolean | undefined; installedAs?: string | undefined }, how: Reading = {}): Promise<StudioProject | null> {
  // Where npm puts packages there's nothing else, whatever one of them has in it.
  return (app.isSure ? await npmLook(files, app, how) : null) ?? await extensionLook(files, app, how) ?? await editorLook(files, app, how) ?? (app.isSure ? null : npmLook(files, app, how));
}
