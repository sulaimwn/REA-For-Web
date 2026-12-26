import type { StudioProject } from '@rea-studio/schema';

const fileName = (title: string) => title.replace(/\.(?:asar|exe|dll|apk|elf|so|macho|dylib)$/iu, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/gu, '-').trim() || 'app';

/** Saves a map as a .studio.json file, which the "Without uploading" page opens again. */
export function saveProject(project: StudioProject): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(project)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileName(project.target.name)}.studio.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
