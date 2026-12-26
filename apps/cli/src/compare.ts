// rea-studio compare <older> <newer>: what an update of an app changed. Both versions are read by this project's own
// reader, in seconds and without REA. Nothing in them is run, and nothing leaves this computer.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, realpathSync, statSync } from 'node:fs';
import { open, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { prepareFor, visible } from '@rea-studio/anatomy';
import { changesText, COMPARED, compareMaps, type Comparison, type TextAt } from '@rea-studio/anatomy/compare';
import { changesIn } from '@rea-studio/anatomy/laid';
import { patchText } from '@rea-studio/anatomy/lines';
import { openListed, type ListedApp } from '@rea-studio/rea-adapter/app-files';
import { aroundApp, findAppIn, type FoundApp } from '@rea-studio/rea-adapter/app-folder';
import { sourcesIn, withMachineCode } from '@rea-studio/rea-adapter/code';
import { firstLook } from '@rea-studio/rea-adapter/first-look';
import { lookAtApp, whyUnread } from '@rea-studio/rea-adapter/look';
import { STUDIO_SCHEMA_VERSION, type StudioProject } from '@rea-studio/schema';

export const COMPARE_USAGE = `Usage: rea-studio compare <older> <newer> [--lines] [--json <file>] [--fail-on <kinds>]

  <older> <newer>  Two versions of one app: .asar files, app folders, programs
                   (Windows, .NET, Linux, macOS), Android apps (.apk, .apks,
                   .xapk, .aab), or maps saved earlier (.studio.json).
  --lines          Also print the lines that changed, for files with text.
  --json <file>    Write the whole comparison to a file.
  --fail-on <…>    End with code 2 when the newer version has something new of
                   these kinds, such as permissions,libraries,servers. For
                   checks that run on every build. All of them:
                   ${COMPARED.map((k) => k.id).join(', ').replace(/(.{40,55}?), /gu, '$1,\n                   ')}`;

class CompareError extends Error { override name = 'CompareError'; }

interface Version { project: StudioProject; /** Its files, when there's an app and not only a map. */ files: ListedApp | null }

/** The file or folder with the code, and the folder that's the app's. */
async function appIn(given: string): Promise<FoundApp> {
  if (!existsSync(given)) throw new CompareError(`Not found: ${given}`);
  const path = realpathSync(given);
  if (!statSync(path).isDirectory()) return { path, home: null };
  const found = await findAppIn(path);
  if (!found) throw new CompareError(`No app was found in ${given}. Give its app.asar, its program, or the folder with its package.json.`);
  return found;
}

const WHY: Record<Awaited<ReturnType<typeof whyUnread>>, string> = {
  processor: 'it’s made for a processor that this reader doesn’t know', 'no-code': 'there’s no code in it', damaged: 'it’s damaged, cut short, or no program', 'too-big': 'it’s too big',
};

/** With what its native modules borrow, and what else is in its folder. */
async function whole(project: StudioProject | null, files: ListedApp, given: string, app: FoundApp): Promise<Version> {
  if (!project) { await files.close(); throw new CompareError(`${given}: there’s no code in it.`); }
  return { project: await withMachineCode(project, files, await aroundApp(app)), files };
}

async function read(given: string): Promise<Version> {
  const app = await appIn(given);
  const { path } = app;
  if (app.home) process.stderr.write(`Reading ${path}\n`);
  const name = basename(path) === 'app.asar' || basename(path) === 'app' ? basename(given) : basename(path);
  if (statSync(path).isDirectory()) {
    const files = await openListed(path);
    // A folder has no bytes of its own to tell it by: the files in it do.
    const all = createHash('sha256');
    for (const f of files.list()) { all.update(`${f.path}\0${f.bytes}\0`); for await (const part of createReadStream(join(path, f.path))) all.update(part as Buffer); }
    return whole(await firstLook(files, { name, sha256: all.digest('hex'), format: 'directory' }), files, given, app);
  }
  const handle = await open(path, 'r');
  try {
    const { size } = await handle.stat();
    const bytes = async (at: number, n: number) => { const b = Buffer.alloc(Math.max(0, Math.min(n, size - at))); await handle.read(b, 0, b.length, at); return new Uint8Array(b.buffer, b.byteOffset, b.length); };
    const head = await bytes(0, 64);
    if (Buffer.from(head).toString().trimStart().startsWith('{')) return { project: await mapFrom(path), files: null };
    const all = createHash('sha256');
    for await (const part of createReadStream(path)) all.update(part as Buffer);
    const sha256 = all.digest('hex');
    if (head[0] === 4 && !head[1] && !head[2] && !head[3]) {
      const files = await openListed(path).catch(() => { throw new CompareError(`${given} couldn’t be read: ${WHY.damaged}.`); });
      return whole(await firstLook(files, { name, sha256, format: 'asar' }), files, given, app);
    }
    const source = { size, read: bytes };
    const project = await lookAtApp(source, { name, sha256 });
    if (!project) throw new CompareError(`${given} couldn’t be read: ${WHY[await whyUnread(source)]}.`);
    return { project, files: null };
  } finally {
    await handle.close();
  }
}

async function mapFrom(path: string): Promise<StudioProject> {
  let map: Partial<StudioProject>;
  try { map = JSON.parse(await readFile(path, 'utf8')) as Partial<StudioProject>; } catch { throw new CompareError(`${path} isn’t a map: it’s no valid JSON.`); }
  if (map.schemaVersion !== STUDIO_SCHEMA_VERSION || !Array.isArray(map.nodes) || !map.target) throw new CompareError(`${path} isn’t a map that this version can read.`);
  return map as StudioProject;
}

/** Looks up texts in one version. A source map is read once, however many files are in it. */
function textsOf(files: ListedApp) {
  const maps = new Map<string, Promise<Map<string, string | null>>>();
  return async (at: TextAt | undefined): Promise<string | null> => {
    if (!at) return '';
    if (at.map === undefined) return files.read(at.file);
    let map = maps.get(at.map);
    if (!map) maps.set(at.map, map = sourcesIn(at.map, files).then((all) => new Map(all.map(({ file, text }) => [file, text]))));
    return (await map).get(at.file) ?? null;
  };
}

async function* changedLines(comparison: Comparison, before: ListedApp, after: ListedApp): AsyncGenerator<string> {
  const [old, now] = [textsOf(before), textsOf(after)];
  for (const s of comparison.sections) {
    const pairs = [...s.added.map((x) => [undefined, x.text]), ...s.gone.map((x) => [x.text, undefined]), ...s.changed.map((x) => (x.wasText && x.text ? [x.wasText, x.text] : []))];
    for (const [from, to] of pairs) {
      if (!from && !to) continue;
      const [a, b] = [await old(from), await now(to)];
      const file = (to ?? from)!.file;
      if (a === null || b === null) { yield `${file}: its text couldn’t be found any more.\n`; continue; }
      const edits = changesIn(file, a, b, { wide: Infinity });
      if (!edits) { yield `${file}: packed into a few endless lines, so there’s nothing to hold side by side.\n`; continue; }
      if (!edits.hunks.length) { if (edits.laid) yield `${file}: only names and marks that its build tools made up are different.\n`; continue; }
      // An app can hold characters that move the cursor or colour what comes after them. They're printed for what they are.
      const hunks = edits.hunks.map((h) => ({ ...h, lines: h.lines.map((l) => ({ ...l, text: visible(l.text) })) }));
      yield `${edits.laid ? `${file} is packed into a few endless lines. This is its code laid out, so the line numbers aren’t the file’s.\n` : ''}${patchText(from?.file ?? null, to?.file ?? null, { ...edits, hunks })}`;
    }
  }
}

/** What to end with: 0, or 2 when there's something new that shouldn't be. */
export async function compare(argv: string[]): Promise<number> {
  // `npm run compare -w rea-studio -- …` runs in apps/cli. Paths are meant from where npm was run.
  const cwd = process.env['INIT_CWD'] ?? process.cwd();
  const apps: string[] = [];
  let [json, lines]: [string | null, boolean] = [null, false];
  let watched: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const value = () => { const v = argv[++i]; if (!v || v.startsWith('--')) throw new CompareError(`${arg} needs a value`); return v; };
    if (arg === '--help' || arg === '-h') throw new CompareError(COMPARE_USAGE);
    else if (arg === '--lines') lines = true;
    else if (arg === '--json') json = resolve(cwd, value());
    else if (arg === '--fail-on') watched = value().split(',').map((k) => k.trim()).filter(Boolean);
    else if (arg.startsWith('--')) throw new CompareError(`Unknown option ${arg}\n\n${COMPARE_USAGE}`);
    else apps.push(resolve(cwd, arg));
  }
  if (apps.length !== 2) throw new CompareError(COMPARE_USAGE);
  const unknown = watched.filter((k) => !COMPARED.some(({ id }) => id === k));
  if (unknown.length) throw new CompareError(`--fail-on doesn’t know ${unknown.join(', ')}. It knows ${COMPARED.map((k) => k.id).join(', ')}.`);

  const [before, after] = [await read(apps[0]!), await read(apps[1]!)];
  try {
    await Promise.all([before, after].map((v) => prepareFor(v.project)));
    const comparison = compareMaps(before.project, after.project);
    process.stdout.write(changesText(comparison));
    if (lines && !(before.files && after.files)) process.stderr.write('--lines needs the app itself on both sides: a saved map, or a program without text files, has no lines to show.\n');
    if (lines && before.files && after.files) for await (const patch of changedLines(comparison, before.files, after.files)) process.stdout.write(`\n${patch}`);
    if (json) await writeFile(json, `${JSON.stringify(comparison)}\n`, { flag: 'wx' }).catch((e: NodeJS.ErrnoException) => { throw e.code === 'EEXIST' ? new CompareError(`Output already exists: ${json}. Choose another name.`) : e; });

    const found = comparison.sections.filter((s) => watched.includes(s.id) && s.added.length);
    const blind = COMPARED.filter((k) => watched.includes(k.id) && comparison.tooMany.includes(k.id));
    if (blind.length) process.stderr.write(`Can’t tell for ${blind.map((k) => k.id).join(', ')}: an app this big has more of them than a map holds.\n`);
    for (const s of found) process.stderr.write(`New, and watched for (${s.id}): ${s.added.map((x) => x.label).join(', ')}\n`);
    return found.length ? 2 : 0;
  } finally {
    await before.files?.close();
    await after.files?.close();
  }
}
