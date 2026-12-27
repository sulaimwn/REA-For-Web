// rea-studio analyze <folder with the extensions of a browser or a code editor, or node_modules>: all of them, by how far each
// gets into the websites that somebody opens, or by when it runs. It says what the site says for the same folder.
import { buildAnatomy, prepareFor, readableName } from '@rea-studio/anatomy';
import { groupsOf, isQuiet, kindOf, lineOf, NO_HARM, quietWords, toldOf, type Seen } from '@rea-studio/anatomy/glance';
import { openListed } from '@rea-studio/rea-adapter/app-files';
import type { extensionsIn } from '@rea-studio/rea-adapter/app-folder';
import { installedLook } from '@rea-studio/rea-adapter/installed';

type Extension = Awaited<ReturnType<typeof extensionsIn>>[number];

/** What stands out in its code. Null when that can't be read. */
async function seenIn({ name, path, manifest }: Extension): Promise<Seen> {
  const files = await openListed(path);
  try {
    const project = await installedLook(files, { name, sha256: name, format: 'directory', ...('installs' in manifest ? { isSure: true, installedAs: name } : {}) });
    if (!project) return null;
    await prepareFor(project);
    return buildAnatomy(project).checks.map(({ id, short, fact }) => ({ id, short, fact }));
  } catch { return null; } finally { await files.close(); }
}

export async function tellExtensions(all: readonly Extension[], folder: string): Promise<string> {
  const seen = new Map<Extension, Seen>();
  const isTold = process.stderr.isTTY;
  const of = all[0] ? kindOf(all[0].manifest) : 'browser';
  const [one, many] = of === 'package' ? ['package', 'packages'] : ['extension', 'extensions'];
  if (!isTold) process.stderr.write(`Reading ${all.length} ${many} (none of them is run)\n`);
  for (const x of all) {
    if (isTold) process.stderr.write(`\r\x1b[2KReading ${one} ${seen.size + 1} of ${all.length} (none of them is run)`);
    seen.set(x, await seenIn(x));
  }
  if (isTold) process.stderr.write('\r\x1b[2K');
  const lines = [`${all.length} ${many} in ${folder}`, toldOf([...seen.values()], of)];
  for (const { title, all: group } of groupsOf(all.map((x) => ({ x, asks: x.manifest })))) {
    lines.push('', title);
    const quiet = group.filter(({ x }) => isQuiet(x.manifest, seen.get(x)));
    for (const { x } of group) {
      if (quiet.some((q) => q.x === x)) continue;
      const { name, version, on, can, plain, more } = lineOf(x.manifest, seen.get(x));
      lines.push(`  ${name}${version ? ` ${version}` : ''}${of === 'package' && x.at === name ? '' : `  (${readableName(x.at)})`}`, `    ${[on, can ?? plain, ...more].filter((s) => s !== null).join(' ')}`);
    }
    const rest = quietWords(quiet.map(({ x }) => seen.get(x)), group.length);
    if (rest) lines.push(`  ${rest}`);
  }
  return [...lines, '', NO_HARM[of], 'Give the folder of one of them for its map, which shows what the code does with it.'].join('\n');
}
