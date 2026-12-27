// Makes the maps of well-known extensions that the site shows as examples: from their authors' own releases, each held
// against its checksum, and read by this site's reader. Nothing in them is run.
//
//   npm run build -w @rea-studio/schema -w @rea-studio/anatomy -w @rea-studio/rea-adapter && node scripts/example-maps.mjs <folder for the maps>
//
// GitHub runs it for a push to the branch make-example-maps (.github/workflows/example-maps.yml).
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openListed } from '@rea-studio/rea-adapter/app-files';
import { findAppIn } from '@rea-studio/rea-adapter/app-folder';
import { takeOut } from '@rea-studio/rea-adapter/app-installer';
import { editorLook } from '@rea-studio/rea-adapter/editor';
import { extensionLook } from '@rea-studio/rea-adapter/extension';

const EXAMPLES = [
  { slug: 'dark-reader', url: 'https://github.com/darkreader/darkreader/releases/download/v4.9.138/darkreader-chrome-mv3.zip', sha256: '78670b6509aa75776e21d85d9587cb8e9c77450df98dc17d46f05e4c2ed1ab19', license: 'https://raw.githubusercontent.com/darkreader/darkreader/v4.9.138/LICENSE' },
  { slug: 'live-server', url: 'https://open-vsx.org/api/ritwickdey/LiveServer/5.7.10/file/ritwickdey.LiveServer-5.7.10.vsix', sha256: '0f8ef819d4c2007f1bfb3b8efb533e72796e29f06fee600c76d1fb17befb5b95', license: 'https://raw.githubusercontent.com/ritwickdey/vscode-live-server/master/LICENSE' },
];

const [out] = process.argv.slice(2);
if (!out) throw new Error('Usage: node scripts/example-maps.mjs <folder for the maps>');
await mkdir(out, { recursive: true });
const get = async (url) => { const got = await fetch(url); if (!got.ok) throw new Error(`${url}: ${got.status}`); return Buffer.from(await got.arrayBuffer()); };
for (const { slug, url, sha256, license } of EXAMPLES) {
  const bytes = await get(url);
  const sum = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== sum) throw new Error(`${url} isn’t the file that was looked at: its checksum is ${sum}`);
  const work = await mkdtemp(join(tmpdir(), 'rea-example-'));
  try {
    const file = join(work, url.split('/').at(-1));
    await writeFile(file, bytes);
    await mkdir(join(work, 'inside'));
    const taken = await takeOut(file, join(work, 'inside'));
    const found = taken && await findAppIn(taken.path);
    if (!found?.isExtension) throw new Error(`${url} is no extension`);
    const files = await openListed(found.path);
    const about = { name: slug, sha256: sum, format: url.endsWith('.vsix') ? 'vsix' : 'crx' };
    const project = await extensionLook(files, about) ?? await editorLook(files, about);
    await files.close();
    await writeFile(join(out, `${slug}-${project.target.version}.studio.json`), `${JSON.stringify(project)}\n`);
    // The map shows lines of their code, so their license goes with it.
    await writeFile(join(out, `${slug}-${project.target.version}.LICENSE.txt`), await get(license));
    console.log(`${project.target.about?.productName ?? project.target.name} ${project.target.version}: ${project.nodes.length} parts, ${project.edges.length} links, ${sum}`);
  } finally { await rm(work, { recursive: true, force: true }); }
}
