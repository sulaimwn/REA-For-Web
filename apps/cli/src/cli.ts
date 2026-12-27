#!/usr/bin/env node
// rea-studio compare <older> <newer>: see compare.ts.
// rea-studio analyze <app>: runs REA's static analysis on this machine (JavaScript/
// Electron apps, Windows programs, Android APKs; websites load in a browser), converts the result with @rea-studio/rea-adapter,
// and writes a .studio.json file the website opens locally (/open). Nothing is
// uploaded, and REA only reads the app's files; the app is never run.
import { spawn } from 'node:child_process';
import { closeSync, createWriteStream, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { recoverDroppedRelationships, type IsolatedRun } from '@rea-studio/rea-adapter';
import { openListed, withAppCode } from '@rea-studio/rea-adapter/app-files';
import { extensionsIn, findAppIn, SeveralApps, type FoundApp } from '@rea-studio/rea-adapter/app-folder';
import { plainText } from '@rea-studio/anatomy';
import { buildInstalling } from '@rea-studio/anatomy/installing';
import { takeOut, type TakenOut } from '@rea-studio/rea-adapter/app-installer';
import { adaptManagedFiles, adaptReaFile, reaOutputArgs, checkManagedArtifactFile, extractedArtifactRoot, isManagedArtifactFile, managedProjectionInput, reaErrorMessage } from '@rea-studio/rea-adapter/file';
import { installedLook } from '@rea-studio/rea-adapter/installed';
import { withInstaller } from '@rea-studio/rea-adapter/installer';
import { collectNativeBundle, ghidraConfigured } from '@rea-studio/rea-adapter/native-session';
import { collectAndroidBundle, jadxConfigured } from '@rea-studio/rea-adapter/android-session';
import type { StudioNode, StudioProject } from '@rea-studio/schema';
import { findChrome, openPage } from './browser.js';
import { compare, COMPARE_USAGE } from './compare.js';
import { tellExtensions } from './extensions.js';
import { pipeBoundedOutput } from './output.js';

const USAGE = `Usage: rea-studio analyze <app> [--out <file>] [--max-heap-mb <n>] [--no-recover]

  <app>            An installer or package (.exe, .msi, .dmg, .deb, .rpm,
                   .AppImage, .zip and more): the app is taken out of it,
                   and nothing is installed or run. Or the folder that an
                   Electron app is installed in, an extracted
                   Electron/JS app directory, an .asar file,
                   a Windows program (.exe or .dll: .NET, or native with
                   GHIDRA_INSTALL_DIR set), a Linux (ELF) or macOS
                   (Mach-O, single architecture) program (with
                   GHIDRA_INSTALL_DIR set, on a Linux or macOS machine),
                   an Android app (.apk, with REA_JADX_MCP_JAR set), a
                   extension of a browser (.crx, .xpi) or of VS Code
                   (.vsix), or a package for npm (.tgz), or the folder
                   of one: read by this tool alone, REA knows none, or a
                   website (https://…, opened in a headless Chrome with a
                   throwaway profile).
                   For the folder with all extensions of a browser or an
                   editor, or a node_modules folder, it puts them side by
                   side: which websites each can read, when it runs, what
                   npm runs when it's installed, and what else it can do.
  --out <file>     Where to write the project (default: <app name>.studio.json).
  --max-heap-mb    Heap for REA's JavaScript analyzer workers (REA default: 1024).
  --no-recover     Skip re-analyzing files whose relationships REA's whole-app
                   result budget dropped (faster, less complete for big apps).

Then open the file at /open on the REA for Web site. It stays on your machine.

${COMPARE_USAGE}`;

/** What kind of REA analysis the input needs. */
type TargetKind = 'javascript' | 'managed' | 'elf' | 'macho' | 'android' | 'web' | 'extension';
const MANAGED_EXTENSIONS = new Set(['.exe', '.dll']);

/** Linux programs and shared libraries usually have no extension; recognize them by their header. */
const ELF_MAGIC = Buffer.from([0x7f, 0x45, 0x4c, 0x46]);
/** Thin Mach-O, 32- and 64-bit, in either byte order. */
const MACHO_MAGICS = ['cffaedfe', 'cefaedfe', 'feedfacf', 'feedface'].map((hex) => Buffer.from(hex, 'hex'));

/** A Linux (ELF) or macOS (thin Mach-O) program, by its header; `fat-macho` for a universal macOS binary. */
function programHeader(path: string): 'elf' | 'macho' | 'fat-macho' | null {
  const fd = openSync(path, 'r');
  try {
    const head = Buffer.alloc(8);
    const read = readSync(fd, head, 0, 8, 0);
    const magic = head.subarray(0, 4);
    if (read >= 4 && magic.equals(ELF_MAGIC)) return 'elf';
    if (read >= 4 && MACHO_MAGICS.some((m) => magic.equals(m))) return 'macho';
    // 0xCAFEBABE also starts Java class files, whose next field (minor, major version) reads as 45 or more.
    const archs = read === 8 ? head.readUInt32BE(4) : 0;
    if (head.readUInt32BE(0) === 0xcafebabe && archs > 0 && archs < 45) return 'fat-macho';
    return null;
  } finally {
    closeSync(fd);
  }
}

/** Raw REA output this large can't be parsed as one JavaScript string anyway. */
const MAX_REA_OUTPUT_BYTES = 1024 * 1024 * 1024;

class CliError extends Error {}

interface Options {
  target: string;
  /** Null until somebody has looked whether it's an installer with the app in it. */
  kind: TargetKind | null;
  /** It was where only packages for npm are. */
  isSure?: true | undefined;
  /** The name that npm put it under. */
  installedAs?: string | undefined;
  out: string;
  maxHeapMb: string | null;
  /** Re-analyze files whose relationships the whole-app run dropped (T008). */
  recover: boolean;
}

/** Isolated REA runs at once during recovery. Each can use about 1 GB of memory on big files. */
const RECOVERY_CONCURRENCY = 2;

function parseArgs(argv: string[]): Options {
  const [command, ...rest] = argv;
  if (command !== 'analyze' || rest.includes('--help') || rest.includes('-h')) throw new CliError(USAGE);
  // `npm run analyze -w rea-studio -- <app>` runs in apps/cli; resolve paths from where the user ran npm.
  const cwd = process.env['INIT_CWD'] ?? process.cwd();
  let target: string | null = null;
  let out: string | null = null;
  let maxHeapMb: string | null = null;
  let recover = true;
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i] as string;
    if (arg === '--no-recover') recover = false;
    else if (arg === '--out' || arg === '--max-heap-mb') {
      const value = rest[++i];
      if (!value || value.startsWith('--')) throw new CliError(`${arg} needs a value`);
      if (arg === '--out') out = value;
      else maxHeapMb = value;
    }
    else if (arg.startsWith('--')) throw new CliError(`Unknown option ${arg}\n\n${USAGE}`);
    else if (target === null) target = arg;
    else throw new CliError(`Unexpected argument ${arg}\n\n${USAGE}`);
  }
  if (target === null) throw new CliError(USAGE);
  if (maxHeapMb !== null && (!/^\d+$/.test(maxHeapMb) || !Number.isSafeInteger(Number(maxHeapMb)) || Number(maxHeapMb) < 1)) {
    throw new CliError('--max-heap-mb must be a positive whole number');
  }
  if (/^https?:\/\//iu.test(target)) {
    let url: URL;
    try { url = new URL(target); } catch { throw new CliError(`Not a valid URL: ${target}`); }
    const name = url.host.replace(/[^a-z0-9.-]+/giu, '-') || 'site';
    return { target: url.href, kind: 'web', out: resolve(cwd, out ?? `${name}.studio.json`), maxHeapMb, recover };
  }
  const abs = resolve(cwd, target);
  if (!existsSync(abs)) throw new CliError(`Not found: ${abs}`);
  const name = basename(abs, statSync(abs).isDirectory() ? '' : extname(abs)) || 'app';
  return { target: abs, kind: null, out: resolve(cwd, out ?? `${name}.studio.json`), maxHeapMb, recover };
}

function kindOf(abs: string): TargetKind {
  const isDir = statSync(abs).isDirectory();
  const ext = isDir ? '' : extname(abs).toLowerCase();
  const program = !isDir && ext !== '.asar' && ext !== '.apk' && !MANAGED_EXTENSIONS.has(ext) ? programHeader(abs) : null;
  if (program === 'fat-macho') {
    throw new CliError('This is a universal (multi-architecture) macOS program, which isn’t supported yet. Analyze one architecture: on a Mac, `lipo <program> -thin x86_64 -output <program>-x86_64` (or arm64).');
  }
  if (!isDir && !program && ext !== '.asar' && ext !== '.apk' && !MANAGED_EXTENSIONS.has(ext)) {
    throw new CliError('The app must be an installer or a package with one in it, a directory, an .asar file, an .exe/.dll program, a Linux (ELF) or macOS (Mach-O) program or an .apk.');
  }
  return program ?? (MANAGED_EXTENSIONS.has(ext) ? 'managed' : ext === '.apk' ? 'android' : 'javascript');
}

/** In .NET Core and later, `Name.exe` is a small native starter for `Name.dll`. The settings file tells them from other pairs. */
function startedLibrary(program: string): string | null {
  const stem = program.slice(0, -extname(program).length);
  return /^\.exe$/iu.test(extname(program)) && existsSync(`${stem}.dll`) && existsSync(`${stem}.runtimeconfig.json`) ? `${stem}.dll` : null;
}

function reaInstall(): { script: string; version: string } {
  const require = createRequire(import.meta.url);
  const pkgPath = require.resolve('rea-agents/package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version: string };
  return { script: join(dirname(pkgPath), 'scripts', 'rea.mjs'), version: pkg.version };
}

/** Runs one REA command, streaming stdout to a file and (unless quiet) showing its stderr progress events. */
async function runRea(script: string, command: string[], outFile: string, quiet = false): Promise<void> {
  const args = [script, ...command, ...reaOutputArgs(command[0] ?? '')];
    const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const exited = new Promise<number | null>((resolvePromise, reject) => {
      child.once('error', reject);
      child.once('close', resolvePromise);
    });
    const captured = pipeBoundedOutput(child.stdout, createWriteStream(outFile), MAX_REA_OUTPUT_BYTES)
      .catch((error: unknown) => {
        child.kill();
        throw error;
      });
    const otherStderr: string[] = [];
    const tty = process.stderr.isTTY && !quiet;
    createInterface({ input: child.stderr }).on('line', (line) => {
      let message: string | null = null;
      try {
        const ev = JSON.parse(line) as { rea_progress?: { message?: string } };
        message = ev.rea_progress?.message ?? null;
      } catch {
        // Not a progress event.
      }
      if (message === null) {
        otherStderr.push(line);
        if (otherStderr.length > 40) otherStderr.shift();
      } else if (quiet) {
        // Parallel recovery runs report their own progress.
      } else if (tty) {
        process.stderr.write(`\r\x1b[2K  ${message.slice(0, (process.stderr.columns ?? 100) - 4)}`);
      } else {
        process.stderr.write(`  ${message}\n`);
      }
    });
    try {
      // Wait for both streams and the process, even if a disk/size error kills REA.
      const [output, exit] = await Promise.allSettled([captured, exited]);
      if (output.status === 'rejected') throw output.reason;
      if (exit.status === 'rejected') throw exit.reason;
      if (exit.value !== 0) {
        const reason = await reaErrorMessage(outFile, MAX_REA_OUTPUT_BYTES);
        throw new CliError(`REA couldn’t analyze this file${reason ? `: ${reason}` : ` (exit code ${exit.value})`}.\n${otherStderr.join('\n')}`.trimEnd());
      }
    } finally {
      if (tty) process.stderr.write('\r\x1b[2K');
    }
}

/**
 * T008: REA's shared whole-app result budget drops the relationships of many files in big apps.
 * Re-analyze each such file on its own (with its .map and the root package.json at the same
 * relative paths) and merge what it finds. An .asar is unpacked once with REA's own extractor.
 */
async function recoverDropped(script: string, opts: Options, project: StudioProject, work: string): Promise<{ project: StudioProject; recovered: number; failed: number }> {
  const files = project.nodes
    .filter((n): n is Extract<StudioNode, { kind: 'file' }> => n.kind === 'file' && n.analysisIssue !== null && n.path !== '')
    // Paths come from REA's output; never let one escape the scratch folder.
    .filter((n) => !isAbsolute(n.path) && !n.path.split(/[\\/]/).includes('..'))
    .sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0));
  if (files.length === 0) return { project, recovered: 0, failed: 0 };
  process.stderr.write(`REA's whole-app result budget dropped the relationships of ${files.length} files; re-analyzing each on its own (--no-recover skips this)\n`);

  let appDir = opts.target;
  let extracted: string | null = null;
  try {
    if (!statSync(opts.target).isDirectory()) {
      const result = join(work, 'extract.json');
      await runRea(script, ['extract-artifact', opts.target], result, true);
      extracted = await extractedArtifactRoot(result, MAX_REA_OUTPUT_BYTES);
      appDir = extracted;
    }
    const runs: IsolatedRun[] = [];
    let failed = 0;
    let done = 0;
    const queue = [...files];
    await Promise.all(Array.from({ length: RECOVERY_CONCURRENCY }, async (_, worker) => {
      for (let file = queue.shift(); file; file = queue.shift()) {
        const dir = await mkdtemp(join(work, `isolated-${worker}-`));
        try {
          for (const rel of ['package.json', file.path, `${file.path}.map`]) {
            const from = join(appDir, rel);
            if (!existsSync(from)) continue;
            await mkdir(dirname(join(dir, rel)), { recursive: true });
            await copyFile(from, join(dir, rel));
          }
          const out = join(work, `isolated-${worker}.json`);
          await runRea(script, ['analyze-javascript-application', dir, ...(opts.maxHeapMb ? ['--max-heap-mb', opts.maxHeapMb] : [])], out, true);
          const { project: isolated } = await adaptReaFile(out, { reaVersion: project.analysis.engine.version, maxBytes: MAX_REA_OUTPUT_BYTES });
          runs.push({ path: file.path, project: isolated });
        } catch {
          failed++; // that file keeps its whole-app facts only
        } finally {
          await rm(dir, { recursive: true, force: true });
        }
        done++;
        process.stderr.write(process.stderr.isTTY ? `\r\x1b[2K  re-analyzed ${done}/${files.length}` : `  re-analyzed ${done}/${files.length}: ${file.path}\n`);
      }
    }));
    if (process.stderr.isTTY) process.stderr.write('\r\x1b[2K');
    const merged = recoverDroppedRelationships(project, runs);
    return { project: merged.project, recovered: merged.report.recoveredFiles.length, failed: failed + merged.report.skipped.length };
  } finally {
    if (extracted) await rm(extracted, { recursive: true, force: true });
  }
}

function summarize(project: StudioProject, outFile: string, seconds: number, recovery: { recovered: number; failed: number } | null = null): string {
  const t = project.target;
  const a = project.analysis;
  const lines = [
    `${t.name}${t.version ? ` v${t.version}` : ''} (${t.appKind}) · ${a.coverage.status} coverage · ${seconds.toFixed(1)}s`,
    `${project.nodes.length.toLocaleString()} nodes · ${project.edges.length.toLocaleString()} links`,
    '',
  ];
  for (const f of project.findings) {
    const count = f.status === 'found' ? String(f.count) : 'not found';
    const extra = f.unresolvedCount > 0 ? ` (${f.unresolvedCount} unresolved)` : '';
    lines.push(`  ${f.category.padEnd(15)} ${count}${extra}`);
  }
  if (recovery) {
    lines.push('', `  Re-analyzed ${recovery.recovered} files on their own to recover relationships REA's whole-app budget dropped${recovery.failed > 0 ? ` (${recovery.failed} couldn't be)` : ''}.`);
  }
  const deeds = project.installer ? buildInstalling(project.installer) : [];
  if (deeds.length) lines.push('', '  Installing it (as its installer is written, nothing was run):', ...deeds.map((d) => `  ${d.isNotable ? '!' : ' '} ${d.title}. ${plainText(d.text)}`));
  if (a.filesWithAnalysisIssues > 0) lines.push('', `  ${a.filesWithAnalysisIssues} files lost relationship details to REA resource limits.`);
  lines.push('', `Wrote ${outFile}`, 'Open it at /open on the REA for Web site (or `npm run dev` → http://localhost:3000/open).');
  return lines.join('\n');
}

async function main() {
  const given = parseArgs(process.argv.slice(2));
  const scratch = given.kind === null && !statSync(given.target).isDirectory() ? await mkdtemp(join(tmpdir(), 'rea-studio-')) : null;
  try {
    const taken = scratch ? await takeOut(given.target, scratch).catch((e: unknown) => { throw e instanceof Error && e.name === 'Unreadable' ? new CliError(`${given.target}: ${e.message}`) : e; }) : null;
    if (taken) process.stderr.write(`Took the app out of ${given.target}\n`);
    const target = taken?.path ?? given.target;
    // The folder of an extension, or one where a browser keeps them.
    const all = given.kind === null && statSync(target).isDirectory() ? await extensionsIn(target) : [];
    if (all.length > 1) { process.stdout.write(`${await tellExtensions(all, given.target)}\n`); return; }
    const extension = given.kind === null && statSync(target).isDirectory() ? await findAppIn(target, taken?.isPublished).catch(() => null) : null;
    await analyze(extension?.isExtension ? { ...given, target: extension.path, kind: 'extension', isSure: extension.isSure, installedAs: extension.installedAs } : { ...given, target, kind: given.kind ?? kindOf(target) }, basename(given.target), taken);
  } finally {
    if (scratch) await rm(scratch, { recursive: true, force: true });
  }
}

/** `called`: what it's named after where the app itself doesn't say. `taken`: what the installer that it came in says. */
async function analyze(opts: Options & { kind: TargetKind }, called: string, taken: TakenOut | null) {
  const rea = reaInstall();
  // Reserve the destination before analysis. Never truncate an existing file,
  // including when --out accidentally names the app being analyzed.
  const destination = await open(opts.out, 'wx').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'EEXIST') throw new CliError(`Output already exists: ${opts.out}. Choose a new --out path.`);
    throw error;
  });
  let complete = false;
  let work: string | undefined;
  try {
    work = await mkdtemp(join(tmpdir(), 'rea-studio-'));
    process.stderr.write(opts.kind === 'web'
      ? `Opening ${opts.target} in a headless Chrome (throwaway profile) and analyzing its scripts with rea-agents@${rea.version}\n`
      : `Analyzing ${opts.target} with rea-agents@${rea.version} (static analysis; the app is not run)\n`);
    const started = Date.now();
    const adapterOptions = { reaVersion: rea.version, targetName: opts.kind === 'web' ? new URL(opts.target).host : called, maxBytes: MAX_REA_OUTPUT_BYTES };
    let project: StudioProject;
    let recovery: { recovered: number; failed: number } | null = null;
    if (opts.kind === 'web') {
      // Websites: the page loads in Chrome like a normal visit; REA captures and statically analyzes its scripts.
      const chrome = findChrome();
      if (!chrome) throw new CliError('Website analysis needs Google Chrome or Chromium. Install it, or set CHROME_PATH.');
      const browser = await openPage(chrome, opts.target).catch((error: Error) => { throw new CliError(error.message); });
      try {
        const raw = join(work, 'web-bundle.json');
        await runRea(rea.script, ['analyze-web-bundle', browser.endpoint, browser.targetId, '--observation-ms', '3000'], raw);
        ({ project } = await adaptReaFile(raw, adapterOptions));
      } finally {
        // A cleanup problem must not discard a finished analysis or hide why one failed.
        await browser.close().catch((error: Error) => process.stderr.write(`Chrome cleanup failed: ${error.message}\n`));
      }
    } else if (opts.kind === 'managed') {
      // .NET: three read-only metadata inspections, then REA's projection of them into a graph.
      const files = {
        artifact: join(work, 'managed-artifact.json'),
        members: join(work, 'managed-members.json'),
        boundaries: join(work, 'managed-native-boundaries.json'),
        projection: join(work, 'managed-graph.json'),
      };
      await runRea(rea.script, ['inspect-managed-artifact', opts.target], files.artifact);
      const managed = await isManagedArtifactFile(files.artifact, MAX_REA_OUTPUT_BYTES);
      const starts = managed ? null : startedLibrary(opts.target);
      if (starts) throw new CliError(`${basename(opts.target)} only starts the program. Its code is in ${basename(starts)}, next to it. Run this again with that file:\n  ${starts}`);
      if (!managed && ghidraConfigured()) {
        // A native program: REA's Ghidra provider maps its functions, imports, calls and strings.
        process.stderr.write('  native program: analyzing with Ghidra through REA\n');
        const bundle = join(work, 'native-bundle.json');
        await writeFile(bundle, JSON.stringify(await collectNativeBundle({
          reaScript: rea.script, program: opts.target, onProgress: (m) => process.stderr.write(`  ${m}\n`),
        })));
        ({ project } = await adaptReaFile(bundle, adapterOptions));
      } else {
        await checkManagedArtifactFile(files.artifact, MAX_REA_OUTPUT_BYTES); // a native .exe without Ghidra stops here
        await runRea(rea.script, ['inspect-managed-members', opts.target], files.members);
        await runRea(rea.script, ['inspect-managed-native-boundaries', opts.target], files.boundaries);
        const input = join(work, 'managed-graph-input.json');
        await writeFile(input, await managedProjectionInput(files, MAX_REA_OUTPUT_BYTES));
        await runRea(rea.script, ['project-managed-application-graph', input], files.projection);
        ({ project } = await adaptManagedFiles(files, adapterOptions));
      }
    } else if (opts.kind === 'elf' || opts.kind === 'macho') {
      // Linux and macOS programs: REA's Ghidra provider, which reads ELF and Mach-O only on Linux/macOS hosts.
      const what = opts.kind === 'elf' ? 'Linux (ELF)' : 'macOS (Mach-O)';
      if (process.platform === 'win32') {
        throw new CliError(`${what} programs need REA’s Ghidra on a Linux or macOS machine: on Windows, REA’s Ghidra provider reads only Windows programs. The analysis worker (native image) can read them.`);
      }
      if (!ghidraConfigured()) throw new CliError(`${what} programs need REA’s Ghidra provider: set GHIDRA_INSTALL_DIR to Ghidra 12.2 (and have a JDK 25).`);
      const bundle = join(work, 'native-bundle.json');
      await writeFile(bundle, JSON.stringify(await collectNativeBundle({
        reaScript: rea.script, program: opts.target, onProgress: (m) => process.stderr.write(`  ${m}\n`),
      })));
      ({ project } = await adaptReaFile(bundle, adapterOptions));
    } else if (opts.kind === 'android') {
      // Android: REA's JADX provider reads the manifest, the app's classes and their decompiled code.
      if (!jadxConfigured()) {
        throw new CliError('Android apps need REA’s JADX provider: set REA_JADX_MCP_JAR to a jadx-headless-mcp 0.8.0 JAR (and have a JDK). REA doesn’t download it.');
      }
      const bundle = join(work, 'android-bundle.json');
      await writeFile(bundle, JSON.stringify(await collectAndroidBundle({
        reaScript: rea.script, apk: opts.target, onProgress: (m) => process.stderr.write(`  ${m}\n`),
      })));
      ({ project } = await adaptReaFile(bundle, adapterOptions));
    } else if (opts.kind === 'extension') {
      const files = await openListed(opts.target);
      try {
        const all = createHash('sha256');
        for (const f of files.list()) all.update(`${f.path}\0${f.bytes}\0`).update(await readFile(join(opts.target, f.path)));
        const made = await installedLook(files, { name: called, sha256: all.digest('hex'), format: 'directory', isSure: opts.isSure, installedAs: opts.installedAs });
        if (!made) throw new CliError(`${opts.target} has no manifest of an extension or a package.`);
        project = made;
      } finally { await files.close(); }
    } else {
      // The folder that an app is installed in has its code further down, and more that belongs to it.
      let home: FoundApp['home'] = null;
      if (statSync(opts.target).isDirectory() && !existsSync(join(opts.target, 'package.json'))) {
        const found = await findAppIn(opts.target).catch((e: unknown) => { throw e instanceof SeveralApps ? new CliError(e.message) : e; });
        if (!found) throw new CliError(`No app was found in ${opts.target}. Give its app.asar, or the folder with its package.json.`);
        process.stderr.write(`  found ${found.path}\n`);
        opts.target = found.path;
        home = found.home;
      }
      const raw = join(work, 'rea-output.json');
      const command = ['analyze-javascript-application', opts.target];
      if (opts.maxHeapMb) command.push('--max-heap-mb', opts.maxHeapMb);
      await runRea(rea.script, command, raw);
      ({ project } = await adaptReaFile(raw, adapterOptions));
      if (opts.recover) {
        const r = await recoverDropped(rea.script, opts, project, work);
        project = r.project;
        if (r.recovered + r.failed > 0) recovery = r;
      }
      project = await withAppCode(project, opts.target, {}, home);
    }
    if (taken) project = withInstaller(project, { file: called, ...taken });
    await destination.writeFile(JSON.stringify(project));
    complete = true;
    process.stdout.write(`${summarize(project, opts.out, (Date.now() - started) / 1000, recovery)}\n`);
  } finally {
    await destination.close();
    if (!complete) await rm(opts.out, { force: true });
    if (work) await rm(work, { recursive: true, force: true });
  }
}

const [command, ...rest] = process.argv.slice(2);
(command === 'compare' ? compare(rest).then((code) => { process.exitCode = code; }) : main()).catch((e: unknown) => {
  // Adapter errors explain the input (e.g. "This is a native program, not .NET"); no stack needed.
  const plain = e instanceof CliError || (e instanceof Error && /^(?:ReaOutputError|CompareError)$/u.test(e.name));
  process.stderr.write(`${plain ? (e as Error).message : e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`);
  process.exitCode = 1;
});
