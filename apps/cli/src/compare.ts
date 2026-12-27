// rea-studio compare <older> <newer>: what an update of an app changed. Both versions are read by this project's own
// reader, in seconds and without REA. Nothing in them is run, and nothing leaves this computer.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, realpathSync, statSync } from 'node:fs';
import { mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { prepareFor, visible } from '@rea-studio/anatomy';
import { cantTell, changesText, COMPARED, compareMaps, newIn, type Comparison, type TextAt } from '@rea-studio/anatomy/compare';
import { changesIn } from '@rea-studio/anatomy/laid';
import { patchText } from '@rea-studio/anatomy/lines';
import { openListed, type ListedApp } from '@rea-studio/rea-adapter/app-files';
import { aroundApp, findAppIn, SeveralApps, type FoundApp } from '@rea-studio/rea-adapter/app-folder';
import { takeOut, type TakenOut } from '@rea-studio/rea-adapter/app-installer';
import { sourcesIn, withMachineCode } from '@rea-studio/rea-adapter/code';
import { editorLook } from '@rea-studio/rea-adapter/editor';
import { extensionLook } from '@rea-studio/rea-adapter/extension';
import { firstLook } from '@rea-studio/rea-adapter/first-look';
import { withInstaller } from '@rea-studio/rea-adapter/installer';
import { lookAtApp, whyUnread } from '@rea-studio/rea-adapter/look';
import type { StudioProject } from '@rea-studio/schema';
import { parseStudioProject } from '@rea-studio/schema/check';

export const COMPARE_USAGE = `Usage: rea-studio compare <older> <newer> [--lines] [--json <file>] [--fail-on <kinds>]

  <older> <newer>  Two versions of one app: installers (.exe, .msi, .dmg, .deb,
                   .rpm, .AppImage, .zip and more), app folders, .asar files,
                   programs (Windows, .NET, Linux, macOS), Android apps (.apk,
                   .apks, .xapk, .aab), browser extensions (.crx, .xpi, or
                   their folder), or maps saved earlier (.studio.json).
                   Nothing is installed or run: installers are only unpacked.
  --lines          Also print the lines that changed, for files with text.
  --json <file>    Write the whole comparison to a file.
  --fail-on <…>    End with code 2 when the newer version has something new of
                   these kinds, such as permissions,libraries,servers, and
                   with code 3 when that can't be told, because an app is too
                   big to be read in full. For checks that run on every
                   build. All of them:
                   ${COMPARED.map((k) => k.id).join(', ').replace(/(.{40,55}?), /gu, '$1,\n                   ')}`;

class CompareError extends Error { override name = 'CompareError'; }

interface Version { project: StudioProject; /** Its files, when there's an app and not only a map. */ files: ListedApp | null }
/** Apps out of installers lie in these until everything is said. */
type Scratch = string[];

/** The file or folder with the code, and the folder that's the app's. `taken`: what the installer that it was in says. */
async function appIn(given: string, scratch: Scratch): Promise<FoundApp & { taken?: TakenOut }> {
  if (!existsSync(given)) throw new CompareError(`Not found: ${given}`);
  let path = realpathSync(given);
  let taken: TakenOut | null = null;
  if (!statSync(path).isDirectory()) {
    const into = await mkdtemp(join(tmpdir(), 'rea-studio-'));
    scratch.push(into);
    taken = await takeOut(path, into).catch((e: unknown) => { throw e instanceof Error && e.name === 'Unreadable' ? new CompareError(`${given}: ${e.message}`) : e; });
    if (!taken) return { path, home: null };
    if (taken.isProgram) return { path: taken.path, home: null, taken };
    process.stderr.write(`Took the app out of ${given}\n`);
    path = taken.path;
  }
  const found = await findAppIn(path).catch((e: unknown) => { throw e instanceof SeveralApps ? new CompareError(`${given}: ${e.message}`) : e; });
  if (!found) throw new CompareError(`No app was found in ${given}. Give its installer, its app.asar, its program, or the folder with its package.json.`);
  return { ...found, ...(taken ? { taken } : {}) };
}

const WHY: Record<Awaited<ReturnType<typeof whyUnread>>, string> = {
  processor: 'it’s made for a processor that this reader doesn’t know', 'no-code': 'there’s no code in it', damaged: 'it’s damaged, cut short, or no program', 'too-big': 'it’s too big', encrypted: 'Apple encrypted it, as all apps in its App Store are',
};

/** With what its native modules borrow, and what else is in its folder. */
async function whole(project: StudioProject | null, files: ListedApp, given: string, app: FoundApp): Promise<Version> {
  if (!project) { await files.close(); throw new CompareError(`${given}: there’s no code in it.`); }
  return { project: await withMachineCode(project, files, await aroundApp(app)), files };
}

async function read(given: string, scratch: Scratch): Promise<Version> {
  const app = await appIn(given, scratch);
  const { project, files } = await readFrom(given, app);
  return { project: app.taken ? withInstaller(project, { file: basename(given), ...app.taken }) : project, files };
}

async function readFrom(given: string, app: FoundApp): Promise<Version> {
  const { path } = app;
  if (app.home) process.stderr.write(`Reading ${path}\n`);
  const name = basename(path) === 'app.asar' || basename(path) === 'app' ? basename(given) : basename(path);
  if (statSync(path).isDirectory()) {
    const files = await openListed(path);
    // A folder has no bytes of its own to tell it by: the files in it do.
    const all = createHash('sha256');
    for (const f of files.list()) { all.update(`${f.path}\0${f.bytes}\0`); for await (const part of createReadStream(join(path, f.path))) all.update(part as Buffer); }
    const about = { name, sha256: all.digest('hex'), format: 'directory' as const };
    if (app.isExtension) { const project = await extensionLook(files, about) ?? await editorLook(files, about); if (project) return { project, files }; }
    return whole(await firstLook(files, about), files, given, app);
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
  const text = await readFile(path, 'utf8');
  try { return parseStudioProject(text); } catch (e) { throw new CompareError(`${path}: ${(e as Error).message}`); }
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
      if (!edits.hunks.length) { yield `${file}: ${edits.laid ? 'only names and marks that its build tools made up are different' : 'its lines are the same. Only how they end, or a mark at the start of the file, is different'}.\n`; continue; }
      // An app can hold characters that move the cursor or colour what comes after them. They're printed for what they are.
      const hunks = edits.hunks.map((h) => ({ ...h, lines: h.lines.map((l) => ({ ...l, text: visible(l.text) })) }));
      yield `${edits.laid ? `${file} is packed into a few endless lines. This is its code laid out, so the line numbers aren’t the file’s.\n` : ''}${patchText(from?.file ?? null, to?.file ?? null, { ...edits, hunks })}`;
    }
  }
}

/** What to end with: 0, or 2 when there's something new that shouldn't be, or 3 when that can't be told. */
export async function compare(argv: string[]): Promise<number> {
  // `npm run compare -w rea-studio -- …` runs in apps/cli. Paths are meant from where npm was run.
  const cwd = process.env['INIT_CWD'] ?? process.cwd();
  const apps: string[] = [];
  let [json, lines]: [string | null, boolean] = [null, false];
  let watched: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const value = () => { const v = argv[++i]; if (!v || v.startsWith('--')) throw new CompareError(`${arg} needs a value`); return v; };
    if (arg === '--help' || arg === '-h') { process.stdout.write(`${COMPARE_USAGE}\n`); return 0; }
    else if (arg === '--lines') lines = true;
    else if (arg === '--json') json = resolve(cwd, value());
    else if (arg === '--fail-on') watched = value().split(',').map((k) => k.trim()).filter(Boolean);
    else if (arg.startsWith('--')) throw new CompareError(`Unknown option ${arg}\n\n${COMPARE_USAGE}`);
    else apps.push(resolve(cwd, arg));
  }
  if (apps.length !== 2) throw new CompareError(COMPARE_USAGE);
  const unknown = watched.filter((k) => !COMPARED.some(({ id }) => id === k));
  if (unknown.length) throw new CompareError(`--fail-on doesn’t know ${unknown.join(', ')}. It knows ${COMPARED.map((k) => k.id).join(', ')}.`);

  // Known before minutes of reading, not after.
  if (json && existsSync(json)) throw new CompareError(`Output already exists: ${json}. Choose another name.`);
  if (json && !existsSync(dirname(json))) throw new CompareError(`There’s no folder ${dirname(json)} to write to.`);

  const scratch: Scratch = [];
  const versions: Version[] = [];
  try {
    for (const app of apps) versions.push(await read(app, scratch));
    const [before, after] = versions as [Version, Version];
    await Promise.all([before, after].map((v) => prepareFor(v.project)));
    const comparison = compareMaps(before.project, after.project);
    process.stdout.write(changesText(comparison));
    if (lines && !(before.files && after.files)) process.stderr.write('--lines needs the app itself on both sides: a saved map, or a program without text files, has no lines to show.\n');
    if (lines && before.files && after.files) for await (const patch of changedLines(comparison, before.files, after.files)) process.stdout.write(`\n${patch}`);
    // Whatever becomes of the file, whoever waits for the verdict gets it.
    const written = json ? await writeFile(json, `${JSON.stringify(comparison)}\n`, { flag: 'wx' }).then(() => true, (e: Error) => { process.stderr.write(`Couldn’t write ${json}: ${e.message}\n`); return false; }) : true;

    let [isNew, isBlind] = [false, false];
    for (const id of watched) {
      const [found, why] = [newIn(comparison, id), cantTell(comparison, id)];
      if (found.length) { isNew = true; process.stderr.write(`New, and watched for (${id}): ${found.map(visible).join(', ')}\n`); }
      if (why) { isBlind = true; process.stderr.write(`Can’t tell for ${id}: ${why}.\n`); }
    }
    return isNew ? 2 : isBlind ? 3 : written ? 0 : 1;
  } finally {
    for (const v of versions) await v.files?.close();
    for (const dir of scratch) await rm(dir, { recursive: true, force: true });
  }
}
