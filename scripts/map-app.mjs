// Maps an installed Electron app for an example on the site, with all that's in its folder.
//
//   node scripts/map-app.mjs <app folder> <out.studio.json> [--unread <folder>]… [--rea <map.studio.json>]
//
// `--unread` leaves a folder inside the app alone: its files are listed by name and size, and nothing is read from them.
// For whatever comes with an app under another license. `--rea` starts from a map that `npm run analyze` made of the
// same app without those folders, and adds what this site reads in the files. Without it, the map is this site's own.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { findAppIn, aroundApp } from '@rea-studio/rea-adapter/app-folder';
import { openListed } from '@rea-studio/rea-adapter/app-files';
import { withMachineCode, withShipped } from '@rea-studio/rea-adapter/code';
import { firstLook } from '@rea-studio/rea-adapter/first-look';

const args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(name); return i === -1 ? null : args.splice(i, 2)[1]; };
const unread = [];
for (let dir = option('--unread'); dir; dir = option('--unread')) unread.push(`${dir.replace(/\/+$/u, '')}/`);
const rea = option('--rea');
const [folder, out] = args;
if (!folder || !out) throw new Error('Usage: node scripts/map-app.mjs <app folder> <out.studio.json> [--unread <folder>]… [--rea <map.studio.json>]');

const found = await findAppIn(folder);
if (!found) throw new Error(`No app was found in ${folder}.`);
const all = await openListed(found.path);
const isClosed = (path) => unread.some((dir) => path.startsWith(dir));
const files = { ...all, read: async (path) => (isClosed(path) ? null : all.read(path)), source: (path) => (isClosed(path) ? null : all.source(path)) };
const around = await aroundApp(found);
// A folder has no bytes of its own to tell it by: the names and sizes of all its files do.
const sha256 = createHash('sha256').update(all.list().map((f) => `${f.path}\0${f.bytes}`).join('\0')).digest('hex');
const project = rea
  ? await withShipped({ ...JSON.parse(readFileSync(rea, 'utf8')), contents: undefined }, files, around)
  : await withMachineCode(await firstLook(files, { name: 'app', sha256, format: 'directory' }), files, around);
await all.close();
writeFileSync(out, `${JSON.stringify(project)}\n`);
console.log(`${project.target.name} ${project.target.version}: ${project.nodes.length} parts, ${project.contents.length + project.around.length} entries in the lists of files, on Electron ${project.target.runsOn?.electron ?? '?'}`);
