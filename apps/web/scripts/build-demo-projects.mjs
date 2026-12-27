// Builds the example apps from the committed REA fixtures, and one from the app itself, as a visitor's browser would: the full project for the explorer, a small preview
// that lets its page draw the map before the project loads, and a manifest with a thumbnail and summary for each.
// Output: apps/web/public/projects/ (gitignored; rebuilt before dev, build and typecheck).
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildAnatomy, codeIn, plainText, prepareAnatomy } from '@rea-studio/anatomy';
import { buildInstalling } from '@rea-studio/anatomy/installing';
import { toStudioProject } from '@rea-studio/rea-adapter';
import { openApp } from '@rea-studio/rea-adapter/app-files';
import { withCode } from '@rea-studio/rea-adapter/code';
import { installedLook } from '@rea-studio/rea-adapter/installed';
import { lookAtApp } from '@rea-studio/rea-adapter/look';
import { openPackage } from '@rea-studio/rea-adapter/unpack';
import { thumbOf } from '../lib/preview.ts';

const samples = new URL('../../../fixtures/samples/', import.meta.url);
const out = new URL('../public/projects/', import.meta.url);

/** The app the landing page follows a message through, and a stretch of an update that it shows. */
const ON_LANDING = 'tiny-electron';
const UPDATE_ON_LANDING = { slug: 'github-desktop', kinds: ['libraries', 'servers', 'messages', 'sources', 'programs', 'native-files'], file: 'app/src/lib/git/cherry-pick.ts', has: 'pathExists(cherryPickHeadPath)' };

/**
 * In the order the site lists them: well-known apps first, then our own small ones with answer keys.
 * `app`: the app itself, where it's in this repository, so its map can show its code.
 * `what`: what the app is, for people who have never heard of it. `source`: its folder in this repository.
 * `license`: the one its code is under, for a map that shows lines of code somebody else wrote. It goes wherever they go.
 */
const OURS = 'A small notes app that we wrote ourselves, to check this site’s maps against.';
const DEMOS = [
  {
    // A finished map of the folder that the app is installed in: made with `npm run analyze` and scripts/map-app.mjs, and
    // cut down by scripts/trim-map.mjs. What changed since an earlier version: scripts/compare-maps.mjs, from this site's
    // own maps of both. fixtures/README.md has the commands.
    slug: 'github-desktop', title: 'GitHub Desktop', map: 'github-desktop-3.6.3.studio.json', changes: 'github-desktop-3.5.5-3.6.3',
    what: 'GitHub’s own app for Git, which keeps track of every change to a project’s files.',
    blurb: 'A Git client. Follow one of the 75 messages between its pages and its main process to the line of TypeScript that answers it, or see what the update from 3.5.5 changed.',
    note: 'The code shown is GitHub Desktop’s own, © GitHub, Inc., under the MIT license', license: 'github-desktop-3.6.3.LICENSE.txt',
  },
  {
    slug: 'vscode-core', title: 'VS Code', file: 'vscode-core-1.141.0.trimmed.rea-6.4.0.json',
    what: 'Microsoft’s code editor. This is the part of it that starts first.',
    blurb: 'The part of the editor that starts first, and the 17 named messages that run its built-in browser.',
    note: 'Core of the app only: its main process and three preload scripts',
  },
  // Both read by this site alone, on GitHub and from their authors' own releases: scripts/example-maps.mjs.
  {
    slug: 'dark-reader', title: 'Dark Reader', map: 'dark-reader-4.9.138.studio.json',
    what: 'An extension for browsers that gives every website dark colors.',
    blurb: 'It’s in every website you open. See what it does in there, which one address it asks, and the 34 messages between its parts.',
    note: 'The code shown is Dark Reader’s own, © Dark Reader Ltd., under the MIT license', license: 'dark-reader-4.9.138.LICENSE.txt',
  },
  {
    slug: 'live-server', title: 'Live Server', map: 'live-server-5.7.10.studio.json',
    what: 'An extension for VS Code that shows the web page you’re working on, and loads it again whenever you save.',
    blurb: 'Three commands and nine small files. Follow “Open with Live Server” to the code that answers it, and see what the packages are for.',
    note: 'The code shown is Live Server’s own, © Ritwick Dey, under the MIT license', license: 'live-server-5.7.10.LICENSE.txt',
  },
  {
    slug: 'jq', title: 'jq for Windows', file: 'jq-1.8.2-windows.rea-6.4.0.json', targetName: 'jq.exe',
    what: 'A command-line tool that picks apart and rearranges JSON, a text format for data.',
    blurb: 'A command-line tool with every function name stripped out. The map still finds where its own code starts.',
  },
  {
    slug: 'binary-eye', title: 'Binary Eye', file: 'binaryeye-1.75.5.rea-6.4.0.json',
    what: 'A barcode and QR code scanner for Android.',
    blurb: 'An Android barcode scanner with 13 screens, and what other apps can ask it to do.',
    note: 'This map was made before this site could read an Android app’s code by itself. Drop one on the site to see what its code does with the phone too',
  },
  {
    slug: 'field-notes', title: 'Field Notes', read: 'field-notes/field-notes.apk', source: 'field-notes',
    what: 'A small notes app for Android that we wrote ourselves, with photos, places and a library that counts what people do.',
    blurb: 'An Android app read by this site alone: which screen gets to the camera and to your location, and what runs before you see anything.',
    note: 'The tracking library in it is a stand-in that we wrote, under the real one’s names',
  },
  {
    slug: 'caprine', title: 'Caprine', file: 'caprine-2.61.0.trimmed.rea-6.4.0.json',
    what: 'An unofficial desktop app for Facebook Messenger.',
    blurb: 'A Messenger client: a little of its own code, standing on 15 packages.',
    note: 'The files of the packages it uses are left out',
  },
  {
    slug: 'jq-macos', title: 'jq for macOS', file: 'jq-1.8.2-macos.rea-6.4.0.json', targetName: 'jq',
    what: 'A command-line tool that picks apart and rearranges JSON, a text format for data. This is its Mac version.',
    blurb: 'The same release built for the Mac: 1,537 functions, and the system calls they lean on.',
  },
  { slug: 'tiny-electron', title: 'Tiny Notes for Electron', file: 'tiny-electron.asar.rea-7.2.0.json', app: 'tiny-electron.asar', what: OURS, source: 'tiny-electron', blurb: 'Seven files we wrote ourselves, so every line on its map can be checked.' },
  { slug: 'tiny-android', title: 'Tiny Notes for Android', file: 'tiny-android.rea-7.2.0.json', what: OURS, source: 'tiny-android', blurb: 'A screen, a service, a receiver and a provider, with a web page inside.' },
  { slug: 'tiny-dotnet', title: 'Tiny Notes for .NET', file: 'tiny-dotnet.rea-7.2.0.json', what: OURS, source: 'tiny-dotnet', blurb: 'A small C# program with three calls into native code.' },
  { slug: 'tiny-native', title: 'Tiny Notes for Windows', file: 'tiny-native.rea-7.2.0.json', what: OURS, source: 'tiny-native', blurb: 'A small C program: a file, a registry key and a web address.' },
  { slug: 'tiny-linux', title: 'Tiny Notes for Linux', file: 'tiny-linux.rea-7.2.0.json', what: OURS, source: 'tiny-linux', blurb: 'The same idea in C for Linux: two files and a web address.' },
  { slug: 'tiny-extension', title: 'Tiny Notes for browsers', extension: 'tiny-extension', what: 'A small notes extension for browsers that we wrote ourselves, to check this site’s maps against.', source: 'tiny-extension', blurb: 'A browser extension read by this site alone: where it runs, what it listens for, and what each message leads to.' },
  { slug: 'tiny-editor-extension', title: 'Tiny Notes for VS Code', extension: 'tiny-editor-extension', what: 'A small notes extension for VS Code that we wrote ourselves, to check this site’s maps against.', source: 'tiny-editor-extension', blurb: 'An extension for a code editor read by this site alone: four commands, and what each does with the computer.' },
  { slug: 'tiny-package', title: 'Tiny Notes for npm', extension: 'tiny-package', what: 'A small package for npm that we wrote ourselves, to check this site’s maps against. It isn’t on npm.', source: 'tiny-package', blurb: 'A package for npm read by this site alone: what npm runs when it’s installed, and what each of its functions does.' },
  {
    slug: 'reaforweb-site', title: 'reaforweb.com', file: 'reaforweb-dev-landing.web-bundle.rea-6.4.0.json',
    what: 'The first version of the site you’re on.',
    blurb: 'The first version of this site, captured in a browser: its scripts and the libraries in them.', note: 'The first version of this site, captured in October 2026 from a development build, so its scripts aren’t minified',
  },
];

const versionOf = (file) => {
  const version = /\.rea-(\d+\.\d+\.\d+)\.json$/u.exec(file)?.[1];
  if (!version) throw new Error(`Missing REA version in fixture name: ${file}`);
  return version;
};
const load = (file, extra = {}) => {
  const raw = JSON.parse(readFileSync(new URL(file, samples), 'utf8'));
  return { raw, project: toStudioProject(raw, { reaVersion: versionOf(file), ...extra }) };
};

const finished = (file) => { const raw = JSON.parse(readFileSync(new URL(file, samples), 'utf8')); const { _fixture_trim, ...project } = raw; return { raw, project }; };

/** A map of one of our own apps, made the way a visitor's browser makes it. */
async function readHere(path) {
  const bytes = readFileSync(new URL(`../../../fixtures/sample-apps/${path}`, import.meta.url));
  const project = await lookAtApp({ size: bytes.length, read: async (at, n) => new Uint8Array(bytes.subarray(at, at + n)) }, { name: path.split('/').pop(), sha256: createHash('sha256').update(bytes).digest('hex') });
  if (!project) throw new Error(`${path} can’t be read`);
  return { raw: {}, project };
}

/** The same for an extension of a browser or an editor, or a package for npm, from its folder. */
async function readExtension(folder) {
  const root = new URL(`../../../fixtures/sample-apps/${folder}/`, import.meta.url);
  const files = readdirSync(root, { recursive: true }).map((p) => p.replaceAll('\\', '/')).filter((p) => statSync(new URL(p, root)).isFile()).sort();
  const hash = createHash('sha256');
  for (const p of files) hash.update(p).update(readFileSync(new URL(p, root)));
  const project = await installedLook({ list: () => files.map((path) => ({ path, bytes: statSync(new URL(path, root)).size, beside: false })), read: async (p) => (files.includes(p) ? readFileSync(new URL(p, root), 'utf8') : null) }, { name: folder, sha256: hash.digest('hex'), format: 'directory' });
  if (!project) throw new Error(`${folder} can’t be read`);
  return { raw: {}, project };
}

const PREVIEW_ROWS = 8;
/** The project with what its code says and the lines behind it, read from the same file REA read. */
async function codeOf(project, app) {
  const files = await openApp(fileURLToPath(new URL(`../../../fixtures/sample-apps/${app}`, import.meta.url)));
  try { return await withCode(project, files); } finally { await files.close(); }
}

/** The map without its long tails: folded cards keep their heading, the rest their first rows. */
function previewLanes(lanes) {
  return lanes.map((lane) => ({ ...lane, cards: lane.cards.map((card) => {
    const keep = card.quiet && card.rows.length > 2 ? 0 : card.rows.length <= PREVIEW_ROWS ? PREVIEW_ROWS : PREVIEW_ROWS - 1;
    return { ...card, ids: card.ids.slice(0, 1), rows: card.rows.slice(0, keep).map((r) => ({ ...r, ids: r.ids.slice(0, 1) })), more: Math.max(0, card.rows.length - keep) };
  }) }));
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const index = [];
for (const { slug, title, file, map, read, extension, what, source = null, blurb, note, targetName, app, changes, license } of DEMOS) {
  const { raw, project: whole } = extension ? await readExtension(extension) : read ? await readHere(read) : map ? finished(map) : load(file, targetName ? { targetName } : {});
  const project = app ? await codeOf(whole, app) : whole;
  writeFileSync(new URL(`${slug}.json`, out), JSON.stringify(project));
  if (map && !license) throw new Error(`${title} shows code without its license`);
  if (license) copyFileSync(new URL(license, samples), new URL(`${slug}.license.txt`, out));

  const comparison = changes ? JSON.parse(readFileSync(new URL(`${changes}.changes.json`, samples), 'utf8')) : null;
  if (comparison && comparison.after.version !== project.target.version) throw new Error(`${changes} is about ${comparison.after.version}, and the map of ${title} about ${project.target.version}`);
  if (comparison) writeFileSync(new URL(`${slug}.changes.json`, out), JSON.stringify(comparison));
  if (comparison) copyFileSync(new URL(`${changes}.lines.json`, samples), new URL(`${slug}.lines.json`, out));
  if (slug === UPDATE_ON_LANDING.slug) {
    const { kinds, file, has } = UPDATE_ON_LANDING;
    const hunk = JSON.parse(readFileSync(new URL(`${changes}.lines.json`, samples), 'utf8'))[file]?.hunks.find((h) => h.lines.some((l) => l.text.includes(has)));
    const rows = comparison.sections.filter((s) => kinds.includes(s.id)).map((s) => ({ title: s.title, added: s.added.length, gone: s.gone.length, changed: s.changed.length }));
    if (!hunk || rows.length !== kinds.length) throw new Error('The update on the front page isn’t in the example any more');
    writeFileSync(new URL('update.json', out), JSON.stringify({ slug, title, since: comparison.before.version, version: comparison.after.version, rows, file, hunk }));
  }

  await prepareAnatomy(project.target.appKind);
  const anatomy = buildAnatomy(project);
  const lanes = previewLanes(anatomy.lanes);
  const drawn = new Set(lanes.flatMap((l) => l.cards.flatMap((c) => [c.id, ...c.rows.map((r) => r.id)])));
  const cardOf = new Map(anatomy.lanes.flatMap((l) => l.cards.flatMap((c) => c.rows.map((r) => [r.id, c.id]))));
  // Lines to rows the preview leaves out go to the card's 'N more' row, as they do on the full map.
  const end = (id) => (drawn.has(id) || !cardOf.has(id) ? id : `more:${cardOf.get(id)}`);
  const wires = [...new Map(anatomy.wires.filter((w) => !w.within).map((w) => ({ ...w, from: end(w.from), to: end(w.to) })).filter((w) => w.from !== w.to)
    .map((w) => [`${w.from}|${w.to}`, { ...w, id: `${w.from}|${w.to}`, through: w.through.filter((id) => drawn.has(id)) }])).values()];
  const code = codeIn(project);
  const paths = slug !== ON_LANDING ? [] : anatomy.paths.map((p) => ({ ...p, steps: p.steps.map(({ range, ...step }) => ({ ...step, ...(code(range) ? { code: code(range, { lines: 1 }) } : {}) })) }));
  const preview = { appKind: anatomy.appKind, title, version: project.target.version, lanes, wires, paths, summary: anatomy.summary };
  writeFileSync(new URL(`${slug}.preview.json`, out), JSON.stringify(preview));

  const trim = raw._fixture_trim?.graph;
  index.push({
    slug, title, what, source, license: license ? `/projects/${slug}.license.txt` : null, blurb, since: comparison?.before.version ?? null,
    name: project.target.name, version: project.target.version, appKind: project.target.appKind,
    nodes: project.nodes.length, edges: project.edges.length, coverage: project.analysis.coverage.status,
    sample: [note, trim && trim.nodes_kept < trim.nodes_original ? `This example keeps ${trim.nodes_kept.toLocaleString('en-US')} of the ${trim.nodes_original.toLocaleString('en-US')} items found` : null].filter(Boolean).join('. ') || null,
    summary: anatomy.summary.slice(0, 3).map(plainText).join(' '),
    thumb: thumbOf(lanes, wires),
  });
}
writeFileSync(new URL('index.json', out), JSON.stringify(index));

// What an installer does, for the landing page: read out of our own sample's, the way the site reads a visitor's.
{
  const bytes = new Uint8Array(readFileSync(new URL('../archives/acts.nsis.exe', samples)));
  const { installing } = await openPackage({ size: bytes.length, read: async (at, n) => bytes.subarray(at, at + n) }, 'acts.nsis.exe');
  const deeds = buildInstalling({ file: 'acts.nsis.exe', ...installing });
  const shown = ['service', 'starts', 'firewall', 'links'].map((id) => deeds.find((d) => d.id === id));
  if (shown.some((d) => !d)) throw new Error('The installer on the front page doesn’t do all of that any more');
  // And what our own extension can do, with the lines that say so.
  const theirs = async (folder, kind, lines) => {
    const { project } = await readExtension(folder);
    await prepareAnatomy(kind);
    const { checks } = buildAnatomy(project);
    const root = new URL(`../../../fixtures/sample-apps/${folder}/`, import.meta.url);
    const all = readdirSync(root, { recursive: true }).filter((p) => /\.js(?:on)?$/u.test(p)).map((p) => readFileSync(new URL(p.replaceAll('\\', '/'), root), 'utf8')).join('\n');
    return Object.entries(lines).map(([id, line]) => { const c = checks.find((x) => x.id === id); if (!c || !all.includes(line)) throw new Error(`An extension on the front page has no ${id} any more`); return { id, title: c.title, text: plainText(c.text).replace(/^It asks for .*? uses? it\. /u, ''), line }; });
  };
  const extension = await theirs('tiny-extension', 'extension', { keys: 'document.addEventListener(\'keydown\', (event) => {', 'may:cookies': '"permissions": ["storage", "contextMenus", "alarms", "cookies", "history"]' });
  const npm = await theirs('tiny-package', 'npm-package', { installs: 'https.get(url, (answer) => {' });
  const editor = await theirs('tiny-editor-extension', 'editor-extension', { programs: 'const out = await run(\'git\', [\'log\', \'--oneline\', \'--\', file]);', visits: 'vscode.workspace.onDidSaveTextDocument((document) => { if (document.languageId === \'markdown\') share(context); }),' });
  writeFileSync(new URL('installing.json', out), JSON.stringify({ installer: shown.map(({ id, title, text, lines }) => ({ id, title, text: plainText(text), line: lines[0] })), extension, editor, npm }));
}
console.log(`example apps: ${index.map((d) => `${d.slug} (${d.nodes} nodes)`).join(', ')}`);
