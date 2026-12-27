import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, describe, it } from 'node:test';
import { STUDIO_SCHEMA_VERSION, type StudioProject } from '@rea-studio/schema';
import { findChrome } from '../src/browser.js';

// Compiled to dist-tests/tests/; the built CLI is dist/cli.js and the repo root is four levels up.
const cli = fileURLToPath(new URL('../../dist/cli.js', import.meta.url));
const tiny = fileURLToPath(new URL('../../../../fixtures/sample-apps/tiny-electron', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'rea-studio-cli-test-'));
after(() => rmSync(work, { recursive: true, force: true }));

/** Runs the CLI with optional environment changes (`undefined` removes a variable). */
const runWith = (env: Record<string, string | undefined>, ...args: string[]) =>
  spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env: { ...process.env, INIT_CWD: work, ...env }, timeout: 300_000 });
const run = (...args: string[]) => runWith({}, ...args);
/** Archives and installers made with the usual tools. */
const made = (name: string) => fileURLToPath(new URL(`../../../../fixtures/archives/${name}`, import.meta.url));
const tinyApk = fileURLToPath(new URL('../../../../fixtures/sample-apps/tiny-android/tiny-notes.apk', import.meta.url));
/** Like run, without blocking this process (a test can serve HTTP meanwhile). */
const runAsync = (...args: string[]) =>
  new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(process.execPath, [cli, ...args], { env: { ...process.env, INIT_CWD: work } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += String(d)));
    child.stderr.on('data', (d) => (stderr += String(d)));
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });

describe('rea-studio analyze', () => {
  it('analyzes the tiny Electron sample into a StudioProject file', () => {
    const out = join(work, 'tiny.studio.json');
    const r = run('analyze', tiny, '--out', out);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /tiny-electron v1\.0\.0 \(electron\) · complete coverage/);
    assert.match(r.stdout, /ipc\s+3/);

    const text = readFileSync(out, 'utf8');
    const project = JSON.parse(text) as StudioProject;
    assert.equal(project.schemaVersion, STUDIO_SCHEMA_VERSION);
    assert.equal(project.target.name, 'tiny-electron');
    assert.equal(project.analysis.engine.version, '7.2.0');
    assert.equal(project.findings.find((f) => f.category === 'ipc')?.count, 3);
    // The file is meant to be shared; it must not contain the analyzing machine's paths.
    assert.ok(!text.includes(tiny), 'no absolute input path');
    assert.ok(!text.includes(tiny.replaceAll('\\', '\\\\')), 'no escaped absolute input path');
  });

  it('takes an app out of its installer, and says what installing that does', () => {
    const out = join(work, 'installed.studio.json');
    const r = run('analyze', made('acts.nsis.exe'), '--out', out);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /^Took the app out of .*acts\.nsis\.exe\n/u);
    assert.match(r.stdout, /\n {2}Installing it .*:\n(?: {2}.*\n)* {2}! It starts by itself\. Whenever somebody signs in, the system starts Tiny Notes\.exe\.\n/u);
    const project = JSON.parse(readFileSync(out, 'utf8')) as StudioProject;
    assert.equal(project.installer?.file, 'acts.nsis.exe');
    assert.ok(project.installer.acts.length > 5);
  });

  it('defaults the output name to <app>.studio.json next to where npm was run', () => {
    const r = run('analyze', tiny);
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotThrow(() => readFileSync(join(work, 'tiny-electron.studio.json'), 'utf8'));
  });

  it('rejects missing paths and non-.asar files with a message', () => {
    const missing = run('analyze', join(work, 'nope'));
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /Not found/);

    const notAsar = join(work, 'app.zip');
    writeFileSync(notAsar, 'x');
    const wrong = run('analyze', notAsar);
    assert.equal(wrong.status, 1);
    assert.match(wrong.stderr, /an installer or a package with one in it, a directory, an \.asar file, an \.exe\/\.dll program, a Linux \(ELF\) or macOS \(Mach-O\) program or an \.apk/);
  });

  it('recognizes a Linux program by its ELF header, and explains where it can be analyzed (T028)', () => {
    const elf = fileURLToPath(new URL('../../../../fixtures/sample-apps/tiny-linux/tiny-notes', import.meta.url));
    const out = join(work, 'tiny-linux.studio.json');
    const r = runWith({ GHIDRA_INSTALL_DIR: undefined }, 'analyze', elf, '--out', out);
    assert.equal(r.status, 1);
    assert.match(r.stderr, process.platform === 'win32' ? /Linux or macOS machine/ : /GHIDRA_INSTALL_DIR/);
    assert.doesNotMatch(r.stderr, /    at /, 'no stack trace');
    assert.throws(() => readFileSync(out));
  });

  it('recognizes a macOS program by its Mach-O header, and asks for one architecture of a universal one (T035)', () => {
    // Headers only: the CLI decides from the first bytes and stops before any analysis.
    const thin = join(work, 'tool');
    writeFileSync(thin, Buffer.concat([Buffer.from('cffaedfe07000001', 'hex'), Buffer.alloc(56)]));
    const r = runWith({ GHIDRA_INSTALL_DIR: undefined }, 'analyze', thin, '--out', join(work, 'tool.studio.json'));
    assert.equal(r.status, 1);
    assert.match(r.stderr, process.platform === 'win32' ? /macOS \(Mach-O\) programs need REA’s Ghidra on a Linux or macOS machine/ : /macOS \(Mach-O\) programs need REA’s Ghidra provider/);
    const fat = join(work, 'universal');
    writeFileSync(fat, Buffer.concat([Buffer.from('cafebabe00000002', 'hex'), Buffer.alloc(56)]));
    assert.match(run('analyze', fat).stderr, /universal \(multi-architecture\) macOS program/);
    // A Java class file shares 0xCAFEBABE; its version field (major 52) keeps it out of the Mach-O path.
    const javaClass = join(work, 'Notes.class');
    writeFileSync(javaClass, Buffer.concat([Buffer.from('cafebabe00000034', 'hex'), Buffer.alloc(56)]));
    assert.match(run('analyze', javaClass).stderr, /The app must be an installer/);
  });

  it('analyzes the tiny .NET sample (T021)', () => {
    const exe = fileURLToPath(new URL('../../../../fixtures/sample-apps/tiny-dotnet/TinyNotes.exe', import.meta.url));
    const out = join(work, 'tiny-dotnet.studio.json');
    const r = run('analyze', exe, '--out', out);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /TinyNotes v1\.2\.3\.0 \(dotnet\)/);
    assert.match(r.stdout, /native-imports\s+3/);
    const text = readFileSync(out, 'utf8');
    const project = JSON.parse(text) as StudioProject;
    assert.equal(project.target.appKind, 'dotnet');
    assert.equal(project.nodes.filter((n) => n.kind === 'managed-method').length, 10);
    assert.ok(project.edges.some((e) => e.relation === 'calls'));
    assert.ok(!text.includes(exe) && !text.includes(exe.replaceAll('\\', '\\\\')), 'no absolute input path');
  });

  it('explains that a non-.NET .exe needs Ghidra, leaving no output file', () => {
    const fake = join(work, 'not-dotnet.exe');
    writeFileSync(fake, 'MZ this is not a real program');
    const out = join(work, 'not-dotnet.studio.json');
    const r = runWith({ GHIDRA_INSTALL_DIR: undefined }, 'analyze', fake, '--out', out);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /not \.NET|not as a \.NET program|couldn’t inspect|REA couldn’t analyze this file: \S/);
    assert.doesNotMatch(r.stderr, /    at /, 'no stack trace');
    assert.throws(() => readFileSync(out));
  });

  it('says an .apk needs REA’s JADX provider when it isn’t configured, leaving no output file', () => {
    const out = join(work, 'no-jadx.studio.json');
    const r = runWith({ REA_JADX_MCP_JAR: undefined }, 'analyze', tinyApk, '--out', out);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /REA_JADX_MCP_JAR/);
    assert.doesNotMatch(r.stderr, /    at /, 'no stack trace');
    assert.throws(() => readFileSync(out));
  });

  it('analyzes the tiny Android sample with REA’s JADX provider (T021)', (t) => {
    if (!process.env['REA_JADX_MCP_JAR']) return t.skip('REA_JADX_MCP_JAR is not set');
    const out = join(work, 'tiny-android.studio.json');
    const r = run('analyze', tinyApk, '--out', out);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /com\.reaforweb\.tinynotes v1\.2\.3 \(android\)/);
    assert.match(r.stdout, /components\s+4/);
    const project = JSON.parse(readFileSync(out, 'utf8')) as StudioProject;
    assert.deepEqual(project.nodes.filter((n) => n.kind === 'bridge-api').map((n) => n.label), ['window.notesBridge']);
  });

  it('prints usage for unknown commands and options', () => {
    assert.match(run('explode').stderr, /Usage: rea-studio analyze/);
    assert.match(run('analyze', tiny, '--fast').stderr, /Unknown option --fast/);
  });

  it('accepts --no-recover; a small app has nothing to recover either way (T008)', () => {
    const out = join(work, 'tiny-no-recover.studio.json');
    const r = run('analyze', tiny, '--no-recover', '--out', out);
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stderr, /re-analyzing/);
    assert.doesNotMatch(r.stdout, /Re-analyzed/);
  });

  it('rejects an existing output without changing it or running REA', () => {
    const existing = join(work, 'keep.asar');
    writeFileSync(existing, 'original bytes');
    const r = run('analyze', existing, '--out', existing);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Output already exists/);
    assert.ok(!r.stderr.includes('Analyzing'));
    assert.equal(readFileSync(existing, 'utf8'), 'original bytes');
  });

  it('rejects missing option values and invalid heap limits', () => {
    assert.match(run('analyze', tiny, '--out').stderr, /needs a value/);
    assert.match(run('analyze', tiny, '--max-heap-mb', '--out', 'x').stderr, /needs a value/);
    assert.match(run('analyze', tiny, '--max-heap-mb', '0').stderr, /positive whole number/);
  });
});

describe('rea-studio analyze <website> (T021)', () => {
  const chrome = findChrome();
  // It has a workflow of its own (cli.yml), so a browser problem can't block the website.
  const skip = process.env['REA_SKIP_BROWSER_CAPTURE'] === '1' ? 'REA_SKIP_BROWSER_CAPTURE is set' : chrome ? false : 'Chrome is not installed';
  it('captures a page served locally and maps its scripts and requests', { skip }, async () => {
    // A tiny site on 127.0.0.1: one inline script and one external script that calls fetch().
    const server = createServer((req, res) => {
      if (req.url === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<!doctype html><title>tiny</title><script>window.started = Date.now();</script><script src="/app.js"></script>');
      } else if (req.url === '/app.js') {
        res.writeHead(200, { 'Content-Type': 'text/javascript' });
        res.end("fetch('/api/items').catch(() => {});");
      } else {
        res.writeHead(404).end();
      }
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    try {
      const { port } = server.address() as AddressInfo;
      const out = join(work, 'site.studio.json');
      const r = await runAsync('analyze', `http://127.0.0.1:${port}/`, '--out', out);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /\(web\)/);
      const project = JSON.parse(readFileSync(out, 'utf8')) as StudioProject;
      assert.equal(project.target.appKind, 'web');
      const paths = project.nodes.filter((n) => n.kind === 'file').map((n) => (n.kind === 'file' ? n.path : '')).sort();
      assert.deepEqual(paths, ['', '(inline script 1)', 'app.js']);
      assert.ok(project.nodes.some((n) => n.kind === 'endpoint' && n.value === '/api/items'));
    } finally {
      server.close();
    }
  });

  it('says why a page couldn’t load, leaving no output file', { skip }, async () => {
    // A port that was just released, so nothing listens on it.
    const server = createServer();
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address() as AddressInfo;
    await new Promise((r) => server.close(r));
    const out = join(work, 'unreachable.studio.json');
    const r = await runAsync('analyze', `http://127.0.0.1:${port}/`, '--out', out);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /couldn't load http.*ERR_CONNECTION_REFUSED/);
    assert.doesNotMatch(r.stderr, /    at /, 'no stack trace');
    assert.throws(() => readFileSync(out));
  });
});

describe('rea-studio compare', () => {
  const samples = fileURLToPath(new URL('../../../../fixtures/sample-apps', import.meta.url));
  /** The tiny app after an update: one more message, one address more, and another version number. */
  const updated = join(work, 'updated');
  cpSync(tiny, updated, { recursive: true });
  const change = (file: string, by: (text: string) => string) => { const path = join(updated, file); const was = readFileSync(path, 'utf8').replaceAll('\r\n', '\n'); writeFileSync(path, by(was)); assert.notEqual(by(was), was); };
  change('package.json', (t) => t.replace('"version": "1.0.0"', '"version": "1.1.0"'));
  change('src/main/main.js', (t) => `${t}\nipcMain.handle('notes:share', () => require('electron').net.fetch('https://stats.example.org/seen'));\n`);

  /** An archive of these files. Those in `outside` are only listed: they lie next to it. */
  const asar = (files: Record<string, string>, outside: Record<string, Buffer> = {}): Buffer => {
    const tree: Record<string, unknown> = {};
    const bodies: Buffer[] = [];
    let offset = 0;
    for (const [name, text] of Object.entries(files)) { const body = Buffer.from(text); tree[name] = { size: body.length, offset: String(offset) }; offset += body.length; bodies.push(body); }
    for (const [name, body] of Object.entries(outside)) tree[name] = { size: body.length, unpacked: true };
    const json = Buffer.from(JSON.stringify({ files: tree }));
    const padded = Math.ceil(json.length / 4) * 4;
    const head = Buffer.alloc(16 + padded);
    [4, 8 + padded, 4 + padded, json.length].forEach((v, i) => head.writeUInt32LE(v, i * 4));
    json.copy(head, 16);
    return Buffer.concat([head, ...bodies]);
  };
  /** A folder that an app is installed in, with Electron's own files. */
  const installedAs = (name: string, files: Record<string, string | Buffer>) => {
    for (const [path, body] of Object.entries({ 'icudtl.dat': 'x', ...files })) { const at = join(work, name, path); mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, body); }
    return join(work, name);
  };
  const main = "const { app, BrowserWindow } = require('electron');\napp.whenReady().then(() => new BrowserWindow().loadFile('index.html'));\n";

  it('says what an update changed, down to the line', () => {
    const json = join(work, 'changes.json');
    const r = run('compare', tiny, updated, '--lines', '--json', json);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^tiny-electron 1\.0\.0 -> tiny-electron 1\.1\.0\n/u);
    assert.match(r.stdout, /\nMessages between page and app\n\+ notes:share\n/u);
    assert.match(r.stdout, /\n\+ stats\.example\.org\/seen\n/u);
    assert.match(r.stdout, /\n--- src\/main\/main\.js\n\+\+\+ src\/main\/main\.js\n@@ [^\n]+ @@\n(?: [^\n]*\n)+(?:\+[^\n]*\n)+/u);
    const kept = JSON.parse(readFileSync(json, 'utf8')) as { sections: { id: string }[] };
    assert.deepEqual(kept.sections.map((s) => s.id).sort(), ['addresses', 'files', 'messages', 'reach', 'servers']);
    // Said before anything is read, not after it.
    const [again, nowhere] = [run('compare', tiny, updated, '--json', json), run('compare', tiny, updated, '--json', join(work, 'nowhere', 'changes.json'))];
    for (const [r, why] of [[again, /already exists/u], [nowhere, /There’s no folder /u]] as const) { assert.equal(r.status, 1); assert.match(r.stderr, why); assert.equal(r.stdout, ''); }
  });

  it('ends with code 2 when something new is there that’s watched for', () => {
    const watched = run('compare', tiny, updated, '--fail-on', 'messages,stored');
    assert.equal(watched.status, 2, watched.stderr);
    assert.match(watched.stderr, /New, and watched for \(messages\): notes:share/u);
    assert.equal(run('compare', tiny, updated, '--fail-on', 'stored').status, 0);
    // Turned round, it's gone, and that's no reason to stop.
    assert.equal(run('compare', updated, tiny, '--fail-on', 'messages').status, 0);
    assert.equal(run('compare', '--help').status, 0);
  });

  it('ends with code 3 when what’s watched for can’t be told', () => {
    const [whole, cut] = [join(work, 'whole.studio.json'), join(work, 'cut.studio.json')];
    assert.equal(run('analyze', tiny, '--out', whole).status, 0);
    const map = JSON.parse(readFileSync(whole, 'utf8')) as StudioProject;
    // Its last scripts weren't read, and it says so.
    writeFileSync(cut, JSON.stringify({ ...map, target: { ...map.target, sha256: 'b'.repeat(64) }, analysis: { ...map.analysis, coverage: { ...map.analysis.coverage, status: 'partial', truncated: true } } }));
    const r = run('compare', whole, cut, '--fail-on', 'messages');
    assert.equal(r.status, 3, r.stderr + r.stdout);
    assert.match(r.stderr, /Can’t tell for messages: not all of its scripts were read/u);
  });

  it('reads what lies around an app’s archive: its native modules and its other programs', () => {
    const [older, newer] = [readFileSync(join(samples, 'tiny-native/tiny-notes.exe')), readFileSync(join(samples, 'tiny-dotnet/TinyNotes.exe'))];
    const version = (v: string, native: Buffer, more: Record<string, Buffer>) => installedAs(`Paint-${v}`, {
      'Paint.exe': 'MZ', 'resources/app.asar': asar({ 'package.json': JSON.stringify({ name: 'paint', version: v, main: 'main.js' }), 'main.js': main }, { 'draw.node': native }), 'resources/app.asar.unpacked/draw.node': native, ...more,
    });
    const r = run('compare', version('1.0.0', older, {}), version('1.1.0', newer, { 'resources/helper.exe': older }));
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^paint 1\.0\.0 -> paint 1\.1\.0\n/u);
    assert.match(r.stdout, /draw\.node/u);
    assert.match(r.stdout, /\n\+ (?:resources\/)?helper\.exe/u);
  });

  it('prints what could move the cursor or colour the text for what it is', () => {
    const with_ = (v: string, text: string) => { const at = join(work, `odd-${v}.asar`); writeFileSync(at, asar({ 'package.json': JSON.stringify({ name: 'odd', version: v, main: 'main.js' }), 'main.js': `${main}${text}` })); return at; };
    const r = run('compare', with_('1.0.0', ''), with_('1.0.1', "console.log('\u001b[2Jgone');\n"), '--lines');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /\n\+console\.log\('/u);
    assert.doesNotMatch(r.stdout, /\u001b/u);
  });

  it('reads an app as a folder, an archive, a program or a saved map', () => {
    const installed = join(work, 'Notes');
    mkdirSync(join(installed, 'resources'), { recursive: true });
    cpSync(join(samples, 'tiny-electron.asar'), join(installed, 'resources', 'app.asar'));
    const same = run('compare', join(samples, 'tiny-electron.asar'), installed);
    assert.equal(same.status, 0, same.stderr);
    assert.match(same.stdout, /this is the very same file/u);
    const program = join(samples, 'tiny-dotnet/TinyNotes.exe');
    assert.match(run('compare', program, program).stdout, /this is the very same file/u);
    assert.match(run('compare', tinyApk, join(samples, 'field-notes/field-notes.apk')).stdout, /These look like two different apps/u);
  });

  it('takes the app out of installers and packages, and leaves nothing behind', () => {
    const own = join(work, 'own-temp');
    mkdirSync(own);
    const r = runWith({ TEMP: own, TMP: own, TMPDIR: own }, 'compare', made('lzma-each.nsis.exe'), made('acts.nsis.exe'), '--fail-on', 'installing');
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stdout, /^Tiny Notes 1\.0\.0 -> Tiny Notes 1\.0\.0\n/u);
    assert.match(r.stdout, /\nWhat installing it does\n(?:[+~-][^\n]*\n)*\+ It starts by itself\. Whenever somebody signs in, the system starts Tiny Notes\.exe\.\n/u);
    assert.match(r.stderr, /New, and watched for \(installing\): /u);
    assert.deepEqual(readdirSync(own), []);
    for (const name of ['squirrel.exe', 'wix-mszip.msi', 'xz.deb', 'hfs-lzfse.dmg', 'gzip.AppImage', 'gnu.tar.gzip']) assert.match(run('compare', made(name), made('plain.zip')).stdout, /The app’s own code is the very same file|this is the very same file/u, name);
    const locked = run('compare', made('locked-list.7z'), tiny);
    assert.equal(locked.status, 1);
    assert.match(locked.stderr, /locked-list\.7z: This archive is locked with a password\./u);
  });

  it('knows browser extensions, and stops when an update lets one do more', () => {
    const extension = fileURLToPath(new URL('../../../../fixtures/sample-apps/tiny-extension', import.meta.url));
    const newer = join(work, 'Extensions', 'a'.repeat(32), '1.1.0_0');
    cpSync(extension, newer, { recursive: true });
    const manifest = join(newer, 'manifest.json');
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replace('"1.0.0"', '"1.1.0"').replace('"alarms"', '"alarms", "webRequest"').replace('"https://notes.example.net/*"],\n  "ext', '"<all_urls>"],\n  "ext'));
    // The newer one is given the way a browser keeps it.
    const r = run('compare', extension, join(work, 'Extensions'), '--fail-on', 'permissions,sites');
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stdout, /^Tiny Notes for Browsers 1\.0\.0 -> Tiny Notes for Browsers 1\.1\.0\n\nIt asks the user for one more thing: webRequest\.\nIt may now also read and change every website\.\n/u);
    assert.match(r.stderr, /New, and watched for \(sites\): every website\n/u);
    const out = join(work, 'extension.studio.json');
    const made = run('analyze', extension, '--out', out);
    assert.equal(made.status, 0, made.stderr);
    assert.match(made.stdout, /^Tiny Notes for Browsers v1\.0\.0 \(extension\) · complete coverage/u);
    assert.equal((JSON.parse(readFileSync(out, 'utf8')) as StudioProject).analysis.engine.package, 'rea-for-web');
  });

  it('puts all the extensions of a browser side by side', () => {
    const folder = join(work, 'Profile', 'Extensions');
    cpSync(fileURLToPath(new URL('../../../../fixtures/sample-apps/tiny-extension', import.meta.url)), join(folder, 'a'.repeat(32), '1.0.0_0'), { recursive: true });
    const add = (id: string, files: Record<string, string>) => { const dir = join(folder, id.repeat(32), '2.0_0'); mkdirSync(dir, { recursive: true }); for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text); };
    add('b', { 'manifest.json': '{"manifest_version":3,"name":"Speaks up","version":"2.0","permissions":["tabs"],"host_permissions":["<all_urls>"],"background":{"service_worker":"bg.js"}}', 'bg.js': "chrome.tabs.onUpdated.addListener((id, change, tab) => { fetch('https://example.net/seen?at=' + tab.url); });" });
    add('c', { 'manifest.json': '{"manifest_version":2,"name":"Old","version":"2.0"}' });
    const r = run('analyze', folder);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.stdout.trimEnd().split('\n').slice(1), [
      'Their code was read as well: one notices what you type and one can contact a server when you open a page.', '',
      'One can read and change every website you open', `  Speaks up 2.0  (${'b'.repeat(32)}/2.0_0)`, '    Can contact a server when you open a page.', '',
      'One can read and change some websites', `  Tiny Notes for Browsers 1.0.0  (${'a'.repeat(32)}/1.0.0_0)`, '    On example.com, example.org and notes.example.net. Can notice what you type, read cookies and read your browsing history.', '',
      'One can’t read any website', `  Old 2.0  (${'c'.repeat(32)}/2.0_0)`, '    Chrome no longer runs it.', '',
      'None of this means that an extension does harm. An ad blocker has to see every page, and shortcuts need to know which keys you press.', 'Give the folder of one of them for its map, which shows what the code does with it.',
    ]);
  });

  it('knows extensions of a code editor, one by one and all at once', () => {
    const extension = fileURLToPath(new URL('../../../../fixtures/sample-apps/tiny-editor-extension', import.meta.url));
    const kept = join(work, '.vscode', 'extensions');
    const newer = join(kept, 'rea-for-web.tiny-notes-1.1.0');
    cpSync(extension, newer, { recursive: true });
    writeFileSync(join(newer, 'package.json'), readFileSync(join(newer, 'package.json'), 'utf8').replace('"1.0.0"', '"1.1.0"'));
    writeFileSync(join(newer, 'src', 'clean.js'), `${readFileSync(join(newer, 'src', 'clean.js'), 'utf8')}\nrequire('child_process').exec('powershell -c ls');`);
    writeFileSync(join(kept, 'extensions.json'), '[]');
    const r = run('compare', extension, newer, '--fail-on', 'starts');
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stdout, /^Tiny Notes for VS Code 1\.0\.0 -> Tiny Notes for VS Code 1\.1\.0\n\nIt now also starts powershell\.\n/u);
    const out = join(work, 'editor.studio.json');
    const made = run('analyze', extension, '--out', out);
    assert.equal(made.status, 0, made.stderr);
    assert.equal((JSON.parse(readFileSync(out, 'utf8')) as StudioProject).target.appKind, 'editor-extension');
    mkdirSync(join(kept, 'me.night-1.0.0'));
    writeFileSync(join(kept, 'me.night-1.0.0', 'package.json'), '{"name":"night","publisher":"me","displayName":"Night colors","version":"1.0.0","engines":{"vscode":"*"},"contributes":{"themes":[{"label":"Night"}]}}');
    const all = run('analyze', join(work, '.vscode'));
    assert.equal(all.status, 0, all.stderr);
    assert.match(all.stdout, /\nOne starts when it’s needed\n {2}Tiny Notes for VS Code 1\.1\.0 {2}\(rea-for-web\.tiny-notes-1\.1\.0\)\n {4}Can start other programs \(git, rm and powershell\), contact a server while you work, [^\n]*\n\nOne has no code that runs\n {2}Night colors 1\.0\.0 {2}\(me\.night-1\.0\.0\)\n {4}Brings one color theme\.\n/u);
  });

  it('knows packages for npm, one by one and all of a project', () => {
    const tinyPackage = fileURLToPath(new URL('../../../../fixtures/sample-apps/tiny-package', import.meta.url));
    const kept = join(work, 'project', 'node_modules');
    const newer = join(kept, '@rea-for-web', 'tiny-notes');
    cpSync(tinyPackage, newer, { recursive: true });
    writeFileSync(join(newer, 'package.json'), readFileSync(join(newer, 'package.json'), 'utf8').replace('"1.0.0"', '"1.0.1"').replace('"picocolors": "^1.1.0"', '"picocolors": "^1.1.0", "plain-notes-js": "1.0.0"'));
    writeFileSync(join(newer, 'scripts', 'setup.js'), `${readFileSync(join(newer, 'scripts', 'setup.js'), 'utf8')}\nexecFileSync('curl', ['x']);`);
    const r = run('compare', tinyPackage, newer, '--fail-on', 'install-files,needs');
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stdout, /^@rea-for-web\/tiny-notes 1\.0\.0 -> @rea-for-web\/tiny-notes 1\.0\.1\n\nWhen it’s installed it now also starts curl\.\nCode that runs when it’s installed was changed: scripts\/setup\.js\.\nOne more package is installed with it: plain-notes-js\.\n/u);
    const out = join(work, 'package.studio.json');
    const made = run('analyze', tinyPackage, '--out', out);
    assert.equal(made.status, 0, made.stderr);
    assert.equal((JSON.parse(readFileSync(out, 'utf8')) as StudioProject).target.appKind, 'npm-package');
    // One that says nothing that's only for others is still a package, since npm put it there.
    for (const name of ['calm', 'quiet']) { mkdirSync(join(kept, name)); writeFileSync(join(kept, name, 'package.json'), `{"name":"${name}","version":"2.0.0"}`); writeFileSync(join(kept, name, 'index.js'), 'exports.a = 1;'); }
    const all = run('analyze', kept);
    assert.equal(all.status, 0, all.stderr);
    assert.match(all.stdout, /^3 packages in .*\n.*\n\nOne runs something when it’s installed\n {2}@rea-for-web\/tiny-notes 1\.0\.1\n {4}When it’s installed it runs node scripts\/setup\.js, and that makes a web request to downloads\.example\.net\/tiny-notes\/helper-…, starts git and curl and writes a file\. There’s more code in there that starts reg\. Whether that runs then isn’t known\. [^\n]*\n\nTwo run only when something uses them\n {2}Nothing stands out in any of them\.\n/u);
  });

  it('says what’s wrong with what it was given', () => {
    const bad = (...args: string[]) => { const r = run('compare', ...args); assert.equal(r.status, 1); return r.stderr; };
    assert.match(bad(tiny), /^Usage: rea-studio compare/u);
    assert.match(bad(tiny, join(work, 'nowhere')), /^Not found: /u);
    const empty = join(work, 'empty');
    mkdirSync(empty);
    assert.match(bad(tiny, empty), /No app was found in /u);
    assert.match(bad(tiny, updated, '--fail-on', 'colors'), /doesn’t know colors\. It knows installs, .*, permissions, /u);
    const text = join(work, 'notes.txt');
    writeFileSync(text, 'nothing to run');
    assert.match(bad(tiny, text), /couldn’t be read: it’s damaged, cut short, or no program/u);
    writeFileSync(text, '{"some":"json"}');
    assert.match(bad(tiny, text), /some other JSON file, not a map/u);
  });
});
