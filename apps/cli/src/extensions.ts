// rea-studio analyze <folder with a browser's extensions>: all of them, by how far each gets into the websites that
// somebody opens. It says what the site says for the same folder.
import { buildAnatomy, prepareFor, readableName } from '@rea-studio/anatomy';
import { groupsOf, lineOf, NO_HARM, toldOf, type Seen } from '@rea-studio/anatomy/glance';
import { openListed } from '@rea-studio/rea-adapter/app-files';
import type { extensionsIn } from '@rea-studio/rea-adapter/app-folder';
import { extensionLook } from '@rea-studio/rea-adapter/extension';

type Extension = Awaited<ReturnType<typeof extensionsIn>>[number];

/** What stands out in its code. Null when that can't be read. */
async function seenIn({ name, path }: Extension): Promise<Seen> {
  const files = await openListed(path);
  try {
    const project = await extensionLook(files, { name, sha256: name, format: 'directory' });
    if (!project) return null;
    await prepareFor(project);
    return buildAnatomy(project).checks.map((c) => c.id);
  } catch { return null; } finally { await files.close(); }
}

export async function tellExtensions(all: readonly Extension[], folder: string): Promise<string> {
  const seen = new Map<Extension, Seen>();
  const isTold = process.stderr.isTTY;
  if (!isTold) process.stderr.write(`Reading ${all.length} extensions (none of them is run)\n`);
  for (const one of all) {
    if (isTold) process.stderr.write(`\r\x1b[2KReading extension ${seen.size + 1} of ${all.length} (none of them is run)`);
    seen.set(one, await seenIn(one));
  }
  if (isTold) process.stderr.write('\r\x1b[2K');
  const lines = [`${all.length} extensions in ${folder}`, toldOf([...seen.values()])];
  for (const { title, all: group } of groupsOf(all.map((one) => ({ one, asks: one.manifest })))) {
    lines.push('', title);
    for (const { one } of group) {
      const { name, version, on, can, more } = lineOf(one.manifest, seen.get(one));
      lines.push(`  ${name}${version ? ` ${version}` : ''}  (${readableName(one.at)})`, `    ${[on, can ?? 'Nothing else stands out.', ...more].filter((x) => x !== null).join(' ')}`);
    }
  }
  return [...lines, '', NO_HARM, 'Give the folder of one of them for its map, which shows what the code does with it.'].join('\n');
}
