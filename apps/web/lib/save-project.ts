import { titleOf } from '@rea-studio/anatomy';
import type { StudioProject } from '@rea-studio/schema';
import { saveFile } from './save-file';

const fileName = (title: string) => title.replace(/\.(?:asar|exe|dll|apk|elf|so|macho|dylib)$/iu, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/gu, '-').trim() || 'app';

/** Saves a map as a .studio.json file, which the "Without uploading" page opens again. */
export function saveProject(project: StudioProject): void {
  saveFile(new Blob([JSON.stringify(project)], { type: 'application/json' }), `${fileName(titleOf(project))}.studio.json`);
}
