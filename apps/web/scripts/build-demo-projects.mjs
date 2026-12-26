// Builds the example apps from the committed REA fixtures: the full project for the explorer, a small preview
// that lets its page draw the map before the project loads, and a manifest with a thumbnail and summary for each.
// Output: apps/web/public/projects/ (gitignored; rebuilt before dev, build and typecheck).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildAnatomy, codeIn, plainText, prepareAnatomy } from '@rea-studio/anatomy';
import { recoverDroppedRelationships, toStudioProject } from '@rea-studio/rea-adapter';
import { openApp } from '@rea-studio/rea-adapter/app-files';
import { withCode } from '@rea-studio/rea-adapter/code';
import { thumbOf } from '../lib/preview.ts';

const samples = new URL('../../../fixtures/samples/', import.meta.url);
const out = new URL('../public/projects/', import.meta.url);

/** The app the landing page follows a message through. */
const ON_LANDING = 'tiny-electron';

/**
 * In the order the site lists them: well-known apps first, then our own small ones with answer keys.
 * `app`: the app itself, where it's in this repository, so its map can show its code.
 * `what`: what the app is, for people who have never heard of it. `source`: its folder in this repository.
 */
const OURS = 'A small notes app that we wrote ourselves, to check this site’s maps against.';
const DEMOS = [
  {
    slug: 'github-desktop', title: 'GitHub Desktop', file: 'github-desktop-3.6.5.trimmed.rea-6.4.0.json',
    what: 'GitHub’s own app for Git, which keeps track of every change to a project’s files.',
    blurb: 'A Git client. It ships 10 compiled add-ons, from password storage to the Windows registry, and its page uses Node.js directly.',
    // REA drops links when a whole big app shares one result budget. These two files were also analyzed alone,
    // as the upload worker does, so their links can be put back (T008).
    isolated: [
      { path: 'main.js', file: 'github-desktop-3.6.5.isolated.main.js.rea-6.4.0.json' },
      { path: 'crash.js', file: 'github-desktop-3.6.5.isolated.crash.js.rea-6.4.0.json' },
    ],
  },
  {
    slug: 'vscode-core', title: 'VS Code', file: 'vscode-core-1.141.0.trimmed.rea-6.4.0.json',
    what: 'Microsoft’s code editor. This is the part of it that starts first.',
    blurb: 'The part of the editor that starts first, and the 17 named messages that run its built-in browser.',
    note: 'Core of the app only: its main process and three preload scripts',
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
    note: 'Most of its classes have scrambled names and are left out of this map',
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
for (const { slug, title, file, what, source = null, blurb, note, targetName, app, isolated = [] } of DEMOS) {
  const { raw, project: whole } = load(file, targetName ? { targetName } : {});
  const joined = isolated.length ? recoverDroppedRelationships(whole, isolated.map((run) => ({ path: run.path, project: load(run.file).project }))).project : whole;
  const project = app ? await codeOf(joined, app) : joined;
  writeFileSync(new URL(`${slug}.json`, out), JSON.stringify(project));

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
    slug, title, what, source, blurb,
    name: project.target.name, version: project.target.version, appKind: project.target.appKind,
    nodes: project.nodes.length, edges: project.edges.length, coverage: project.analysis.coverage.status,
    sample: [note, trim && trim.nodes_kept < trim.nodes_original ? `This example keeps ${trim.nodes_kept.toLocaleString('en-US')} of the ${trim.nodes_original.toLocaleString('en-US')} items REA found` : null].filter(Boolean).join('. ') || null,
    summary: anatomy.summary.slice(0, 3).map(plainText).join(' '),
    thumb: thumbOf(lanes, wires),
  });
}
writeFileSync(new URL('index.json', out), JSON.stringify(index));
console.log(`example apps: ${index.map((d) => `${d.slug} (${d.nodes} nodes)`).join(', ')}`);
