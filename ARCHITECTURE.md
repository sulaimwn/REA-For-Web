# Architecture

One idea holds it together: **REA finds, the adapter keeps, the anatomy explains.** What was found and how sure it is
travels with every fact from the analyzer to the sentence on the screen.

```
app file ──► REA ──► packages/rea-adapter ──► StudioProject ──► packages/anatomy ──► the map, summary, paths,
             (rea-agents 7.2.0)               facts + evidence   parts, lanes, words      details, Ask and MCP
any app ──► this site's own readers ──────────────────┘ (in the visitor's browser, without REA)
```

- **`packages/rea-adapter`** is the only code that reads REA's output. REA changes fast; only this changes with it.
- **`StudioProject`** (`packages/schema`) is the contract. Everything else reads it and nothing else.
- **`packages/anatomy`** retells a project the way a person would explain the app. The explorer, Ask and MCP all tell
  that one story, so an answer can't disagree with the map beside it.

## Where it runs

| | What | How a push reaches it |
|---|---|---|
| **reaforweb.com** | The site (`apps/web`) on Cloudflare Workers: pages, examples, `/api/mcp`, `/api/ask/free` | By itself, after the checks (`docs/deploy-cloudflare.md`) |
| **uploads.reaforweb.com** | A Linux host: the same web app in a container for its upload API, private Redis, a trusted queue worker, and one sealed container per analysis | By hand (`docs/public-disk-uploads.md`) |
| **Your own computer** | `apps/cli` runs REA and the adapter, and `/open` reads the file | `git pull` |

## Apps, in the browser

An app needs no server. `/upload` and `/open` are the same component with different words around it
(`components/MapApp.tsx`). It looks at what was dropped, takes an app out of what it's wrapped in, lets a worker read it
(`lib/open-app.ts`, `read-here.ts`, `read-here.worker.ts`) and draws the map in place, usually in seconds. Nothing is sent. From the map of an Electron
app, a visitor can hand the same app to REA, which goes through the upload below (`SendToRea.tsx`). So does a program for a processor
that isn't read here.

- **It works offline.** Once the page is at rest it fetches everything that reading and drawing may need, and starts a
  worker that waits. The line that says so appears only then. A part of the page that can't be loaded is never blamed on the file.
- **What goes from page to page** goes in the tab's memory (`lib/dropped.ts`): an app dropped on the front page, or the one
  that REA is to read next. A note in the tab's own storage says that there was something, for when a release of the site
  makes the browser load the next page whole.

- **Installers are opened, and never run.** `openPackage` (`@rea-studio/rea-adapter/unpack`) goes in layer by layer until it's at the
  app's own files: an NSIS installer with a 7z archive in it, a Squirrel setup with a ZIP among its resources and a package in
  that. Each format has a reader of its own in `unpack/`, written from the format's description, and all of them give the
  same thing: a list of files, and a way to get at each (`Archive`). Nothing in there is trusted. Every size and place is
  checked before it's used, and the only error that comes out is `Unreadable`, with words for the visitor.
- **An archive poses as a folder.** `lib/unpack.ts` keeps the file open in a worker and hands out a folder whose files are only
  unpacked when somebody reads them (`lib/folder-entry.ts`). From there on it's the same code as for a folder that was dropped.
  The app's code is read while the bigger programs next to it are still being unpacked. The command unpacks what it needs into
  a temporary folder (`app-installer.ts`).
- **What installing does** comes from the installer's own script and tables: values in the registry, services, commands, a
  package's scripts (`StudioProject.installer`). `anatomy/installing.ts` says in plain words what that means for a computer.
- **Compiled programs** are read by `lookAtProgram` (`@rea-studio/rea-adapter/look`), as bytes and without Ghidra. `clr.ts`
  reads a .NET program's tables and the code of its methods. For machine code, `pe-image.ts`, `elf.ts` and `macho.ts` say
  how a file looks in memory and where its functions are listed, `x86.ts` and `arm64.ts` read instructions, and `follow.ts`
  goes through the code once to find every function, call and borrowed function. `main.ts` finds where the program's own
  code starts, `classes.ts` the names of C++ classes, `inside.ts` the libraries that were built in, and `native.ts` makes the
  map. A program with more than 5,000 functions gets the ones that say the most.
- **Android apps** are read by `lookAtAndroid` (`look/android.ts`), a part of the file at a time. `zip.ts` takes files out,
  `resources.ts` reads the manifest and the texts, `dex.ts` the lists and instructions of the compiled code. `dex-app.ts` makes
  one app of all its code files and goes through it once: who calls whom, who makes whose objects, and what's handed to
  the functions that open a database, a page or another screen. From each part in the manifest it then follows the code,
  up to 12 functions deep, never through a function that everything goes through. That's how the map can say which
  screen gets to the camera, also in an app whose names were cut. `android-features.ts` says what of the phone each of
  Android's functions uses, `android-libraries.ts` whose code a class is. `anatomy/android-ways.ts` retells the ways.
- **An Electron app's map is this site's own too.** `firstLook` (`@rea-studio/rea-adapter/first-look`) lists the archive's files, finds the
  main process, the pages and the source maps, and leaves the rest to the same reader that fills in REA's maps. Its
  `analysis.engine.package` is `rea-for-web`, and every node and link has a `studio-heuristic` origin: `first-look` for what's
  plain to see in the files, `code-reading` for what the code says.
- **Browser extensions** are read by `extensionLook` (`@rea-studio/rea-adapter/extension`), since REA reads none. `manifest.ts` makes one
  shape of the older and newer ways to write a manifest. `uses.ts` lists what each script asks of the browser and of the
  pages it's in. `letters.ts` finds the messages: browsers give them no names, so it learns from the listeners which field
  of a message they look at (`type`, `action`, `command`), reads that field where messages are sent, also through the
  extension's own helper functions, and finds the branch, case or function that runs for each name. What that code leads to
  comes from the same `Doing` as for Electron. A name that somebody sends and that a function is kept under elsewhere is
  taken for the same, and marked as a match by name only. The words for permissions, features and events are in
  `anatomy/names/extension.ts`. Over 64 extensions from the stores, big ones among them, it names 970 messages and finds the
  code that answers two thirds of them.
- **Extensions of code editors** are read by `editorLook` (`@rea-studio/rea-adapter/editor`) on top of `firstLook`, since they're
  JavaScript with all the rights of whoever installed them. Their commands are messages with a title: `js/sinks.ts` knows the
  editor's functions for them, and `editor/kept.ts` finds those that the code keeps in classes and tables by the names that
  package.json lists. The words are in `anatomy/names/editor.ts`.
- **Packages for npm** are read by `npmLook` (`@rea-studio/rea-adapter/npm`), on top of `firstLook` as well. `npm/manifest.ts` says
  what makes their code run: what npm runs when one is installed (with `npm run …` written out, and `node-gyp` for a
  `binding.gyp`), what other code can ask for, and commands. Each of those is an `external-member` node with the feature
  `events`: `postinstall`, `load`, `run:<command>`, `call:<function>`. What it leads to comes from `Doing`, which can start
  from a whole file: `atLoad` tells the calls that run when a file is loaded from those that wait in functions. People decide
  by such a map whether a package may run its scripts, so it says "nothing" only when every bit of them was read:
  `npm/command.ts` puts each part of an install command into files, programs or `unread`, `npm/shelf.ts` finds files the way
  Node.js does, and `isCalm` is only set when nothing in them could get at anything outside. A package in a
  `node_modules` folder or in npm's own archive is always taken for one. Any other folder has to say something that's only for
  others: `exports`, `bin`, `repository`. `installedLook` (`@rea-studio/rea-adapter/installed`) tries all three kinds.
- **Programs that code starts** are `external-module` nodes by the name of the program (`program:git`), for every app in JavaScript.
  `programsIn` takes the names out of command lines, as far as the code settles them.
- **Nothing is said in REA's name.** `ProjectIndex.reader` is `REA` or `this site`, and every sentence about what was and
  wasn't found uses it.
- **It's the same map.** `tests/first-look.test.ts` and `tests/look.test.ts` hold these maps against REA's for our sample
  programs: the same messages, handlers and windows, the same classes, methods and calls, the same functions at the same
  addresses. For Android, `tests/android-look.test.ts` also holds them against a second sample's sources, before and after its
  names are cut. For an Electron app, REA adds the packages inside and the imports between files. The instruction readers
  were checked against objdump on five million instructions, and against Android's dexdump on 1.2 million.
- **A worker with a time limit** keeps the page quick, and is what a file made to be hard to read takes down. The map
  itself is still drawn on the page, in steps that grow with its size and no faster. The worker's
  own security policy lets it load its scripts and nothing else, so the browser itself makes sure that nothing it reads
  is sent anywhere (`READER_POLICY` in `next.config.ts`, and `public/_headers` for Cloudflare).

## Uploads

```
browser, on reaforweb.com                          uploads.reaforweb.com
  look at the file, pick the right one
  GET  /api/uploads                 ─────────────► how many are left? may this page upload here?
  SHA-256
  POST /api/uploads                 ─────────────► a ticket: job id, secret token, signed link
  PUT  the bytes                    ─────────────► private storage, size and hash checked
  POST /api/uploads/:id/complete    ─────────────► queue (one job at a time)
                                                     └─► sealed container: no network, not root, limited time,
                                                         memory and output. REA, then the adapter
  GET  /api/jobs/:id                ◄───────────── place in line, step, count, or why it failed
  GET  /api/jobs/:id/project        ◄───────────── the StudioProject, for this tab only
```

- **The file is looked at first** (`apps/web/lib/identify-upload.ts`). A visitor gets three uploads a day and most first
  picks are an installer or a launcher, so the page says what a file is, takes the right one out of folders and
  bundles, and puts files from `app.asar.unpacked` back, all before anything is sent. A folder of source is packed here:
  only files the analyzer reads go in, never hidden files, settings, data or a project's tools, and the page lists both sorts.
- **An app is found in a folder by one set of rules** (`packages/rea-adapter/src/app-finder.ts`), whether the folder was dropped on the
  page (`apps/web/lib/app-in-folder.ts`) or given to a command (`app-folder.ts`). What lies around the code counts as the
  app's only where Electron's own files lie too: in any other folder those are somebody's private files.
- **Nothing is sent twice by accident** (`lib/send-app.ts`). When an answer is lost, the page asks whether the file
  arrived before it sends it again.
- **Two servers, one site.** The upload host lets `SITE_URL` use its API from a browser (`lib/upload-sharing.ts`). When
  it doesn't answer, because it's down or runs a release from before T082, the page hands the visitor over instead.
- **The token is the key.** It lives in the uploading tab's session, travels only in a header, and never in an address.
  Finished maps are cached by the file's hash and kind, and reused only once the server holds the same bytes itself.
- **The target is never run**, and storage and queue credentials never enter the analysis container.

`packages/pipeline` holds the contracts (`contracts.ts`, safe for browsers), limits, storage and queue. Raise the
adapter's number in `storage.ts` whenever the same file would come out differently.

## The anatomy

`buildAnatomy(project)` gives:

| | |
|---|---|
| `lanes` | Four or five columns that read left to right the way that kind of app works. For Electron: page, bridge, messages, main process, system |
| `cards`, `rows` | A thing and what's in it. `quiet` cards hold what nearly every app has, and start folded |
| `wires` | What's joined to what, each with how sure that is |
| `paths` | What happens, step by step: a click to the file it writes, an icon to the screen it opens |
| `summary`, `checks` | Sentences whose names link to evidence. Checks are facts worth a look, never verdicts |
| `questions`, `places` | Questions this app has answers to, and where each node is drawn |

- **Parts, not nodes** (`parts.ts`). A file, its module and its process are three nodes and one thing. Parts also know
  whose code they are: the app's, a package's, the compiler's.
- **Three degrees of sure.** `observed` is drawn solid, `inferred` (worked out step by step from the code, by REA or by
  this site) dashed, `heuristic` (a guess of this site's, such as two names that match) dotted. A path is only as sure as
  its weakest step. A part's details always say who found it.
- **Big apps stay readable.** Hundreds of messages are sorted into topics by how their names are written, or by who speaks
  to whom (`topics.ts`, `messages.ts`), the ones that do the most first. Many lines between two cards are drawn as one;
  each has `within` set and is drawn when it's picked.
- **Names are read, and the map says so.** What a borrowed function is for (`purposes.ts`, `names/`) comes from tables of
  documented names. The tables are large, so they load per kind of app: await `prepareAnatomy(kind)` first.
- **Machine code inside another app** (`machine.ts`) is told by the names it borrows, which take milliseconds to read. That
  says what it could do, and never that it does. Its own code is only read when somebody opens it as a map of its own.
- **Packed code is laid out** (`unfold.ts`). A kept piece of a packed script begins and ends anywhere, so the layout looks
  for a point from which its words fall where the place begins, shows the statement around the place, and changes white
  space only. `unfoldAll` lays out a whole file, so that two builds of a packed script can be held side by side too.
- **Two versions side by side** (`compare.ts`, loaded by itself as `@rea-studio/anatomy/compare`). It goes by names that
  last from one version to the next, and leaves out what build tools make up anew. What only one of two maps could have
  told is never called a change: kinds that a map holds just a part of are counted, maps by different readers say so, and what
  stands in a script that the other map had no room for is left out. The page and `rea-studio compare` share all of it.
  `lines.ts` finds the changed lines of a file, and `laid.ts` those of a packed one: by what the code says, and not by the
  short names that a packer deals out anew, nor by the order it puts modules in. In the browser a thread looks them up in the two apps on the visitor's disk
  (`lib/read-lines.ts`), and an example brings its own.
- **Every sentence is checked.** `tests/maps.test.ts` draws a map of every committed analysis and checks that nothing is
  drawn twice, points nowhere or reads badly. `tests/known-apps.test.ts` holds our own samples against their source.

The page draws lanes as ordinary HTML at its natural size, so text stays readable, the page scrolls and a screen
reader gets lists in reading order. Only the wires are SVG (`components/Mat.tsx`). An example's page arrives with its map
already drawn from a small `.preview.json`; the full project follows.

## The explorer

`components/explorer/Explorer.tsx` holds one `View` (`lib/view.ts`): the tab, the picked part and row, the path or marks on
the map, and what the panel shows. Everything on the page follows from it.

- **Every step can be taken back.** `useView` puts each view in the browser's history. An example's address carries it,
  so it can be shared. For someone's own app the address never changes and the browser keeps only a number.
- **Several maps, one tab** (`components/useMaps.ts`). The map of an app and those of its files each have a place in the history.
  What was compared, asked and unfolded belongs to the map and not to the page that shows it (`useKept.ts`), so it's there
  again when Back leads to it. Links to a place on the same page go through `Jumps.tsx`: the browser's own jumps make a step
  that Next doesn't know, and going back to one of those loads the page anew, without the map.
- **Lines never seem to start where they don't.** One that skips a lane runs through the gaps between that lane's cards
  (`lib/route.ts`). In words, each line is said where it starts (`lib/leads.ts`): read out loud always, shown where the
  lanes stack and nothing is drawn.
- **The keyboard is never lost.** Whatever opens takes the focus and gives it back; a covered page is `inert`. Changes
  that can't be seen from there are announced (`components/Say.tsx`).
- **Nothing about someone's own app leaves unasked.** The ready-made questions are all answered on the page. For any
  other, the first request to a model waits for the visitor's word (`AskPanel.tsx`).

## Ask

```
question ──► can the map answer it exactly? ──► yes: written from the anatomy, at once, no model
                          │ no
                          ▼
             the overview (the anatomy as text) + parts whose names match + the question
                          │
        ┌─────────────────┴──────────────────┐
   free: Llama 3.3 70B                  Claude, with the visitor's own key
   via /api/ask/free on Workers AI      straight from the browser to Anthropic
        └─────────────────┬──────────────────┘
                          ▼
   lookups run in the browser: project_overview · search_nodes · get_node · get_neighbors · find_path
                          ▼
   Markdown whose links are parts: [notes:save](node:n4) ──► evidence, and marks on the map
```

- **Ready-made questions never need a model** (`direct.ts`; a test asks every one of every sample). An answer that retells a
  path says which, and the map follows it.
- **Lookups never leave the browser.** Only the conversation does. The free route owns the system prompt and the tool
  list, so it can't be used as a general chatbot, and never sees a whole project or a job token.
- **Short ids** (`n4`) stand in for 64-digit ones, both ways. Models miscopy long ones (T079). A made-up id is mended only
  from an exact, unique name, and otherwise shown as not found.
- **The free model** gets one complete request per question, inside a 24k-token context: the facts first, the question
  last. It rarely looks things up by itself, so the obvious lookups are done for it (`seed.ts`).
- **Claude** gets an append-only conversation, streamed, with the overview cached. Refusals fall back to another model on
  the server; the cost shown counts every attempt.
- **MCP** (`packages/mcp`, `/api/mcp`) offers the same lookups to other assistants. **Keep their names and inputs**: the
  upload host may run an older copy of this page that asks its questions through this site.
- App text in lookups is data. The prompts say so, and answers can only ever become text, lists, code and links to
  parts (`answer.ts`).

## On your own computer

`apps/cli` runs REA and the same adapter, so a local map and an uploaded one are the same kind of file. `/open` reads it
in the browser, as it does an Electron app by itself, leaves out what it can't use and says so (`lib/open-project.ts`), and keeps part names out of the
address bar and history.

## Rules

- The UI never sees REA's output. Never invent its format either: build against real output in `fixtures/`.
- **"Not found" is not "absent".** Static analysis never proves a thing isn't there, and no text may say it does.
- This site's own inferences only ever **add** to REA's facts, and are labeled wherever they show.
- Don't keep uploaded programs. Keep only maps.
- Never run an uploaded target, and treat every string in it as hostile text.
- When the site starts talking to another server, add it to the policy in `apps/web/next.config.ts`.

## Repo layout

```
apps/web          the site and its API
apps/worker       runs REA on one upload in a container; the queue consumer
apps/cli          runs REA on your own computer
packages/schema   StudioProject
packages/rea-adapter, anatomy, ask, mcp, pipeline   as above
fixtures          real REA output, and our own sample apps with answer keys
notes/handoffs    what each piece of work did and left open
```

## StudioProject schema (v0.1.0)

The source of truth is [`packages/schema/src/index.ts`](packages/schema/src/index.ts).
It was derived from the real REA 6.4.0 fixtures in `fixtures/` (see
`fixtures/README.md`). This section summarizes it.

```ts
interface StudioProject {
  schemaVersion: '0.1.0';
  id: string;                    // artifact digest, or capture evidence identity for a URL
  target: TargetInfo;            // name, version, sha256, format, appKind
  analysis: AnalysisInfo;        // engine + version, coverage, limitations, stats, omitted parts
  findings: FindingCoverage[];   // one per category: found / not-found / confirmed-absent
  ipcSummary: IpcSummary;        // REA summary.ipc, renamed
  nodes: StudioNode[];           // discriminated union on `kind`
  edges: StudioEdge[];           // REA relation names, verbatim
  excerpts?: CodeExcerpt[];      // the app's own lines behind the evidence, for JavaScript apps
}
```

### Design rules

T021 adds `appKind: dotnet | web`, `format: pe | url`, and the assembly,
managed-type, managed-method, native-import and external-member node kinds.
Managed fields are listed on their type; managed calls come from REA's member
inspection. Findings are target-specific. The additive schema remains 0.1.0,
and existing Electron projects remain readable. For URLs, `target.sha256`
stores the capture identity rather than a nonexistent single-file digest.

T012's optional endpoint assessment preserves REA's candidates and separately
labels the Studio verdict. T008 recovery preserves original observations and
labels any path-based relative-import resolution as a Studio heuristic.

1. **Evidence on everything.** Every node has `evidence[]` (one per REA observation);
   every edge has one `evidence`. Evidence keeps REA's `state`
   (`observed` / `inferred` / `unavailable`), categorical `confidence`
   (`exact` > `high` > `medium` > `low` > `unknown`), `authority`, `extractor`,
   `location` (file + line/column range, or file only), and `limitations`.
   **No numeric confidence scores**, ever.
2. **Origin is explicit.** `origin: { source: 'rea' }` for REA facts.
   Anything Studio infers on top (bridge linking, endpoint filtering, etc.) uses
   `{ source: 'studio-heuristic', heuristic, basis }` and the UI must label it.
3. **"Not found" ≠ "absent".** `findings[]` has one `FindingCoverage` per
   category (`source-files`, `imports`, `processes`, `windows`, `ipc`,
   `bridge-apis`, `native-addons`, `endpoints`, `storage`, `workers`) with
   `status`, `count`, `unresolvedCount`, `coverage`, and `notes`.
   REA static analysis never proves absence, so the adapter emits `not-found`,
   never `confirmed-absent`. That value is reserved for future evidence sources.
4. **Gaps are first-class.** REA `unknown` nodes become `analysis-gap` nodes;
   files whose relationships REA dropped carry `FileNode.analysisIssue`;
   `analysis.coverage` and `analysis.limitations` are passed through.
5. **Recovered source ≠ shipped code.** `source-file` nodes are original files
   recovered from source maps (`app/src/ui/history/compare.tsx`).
   `file` / `module` / `bundle-chunk` nodes are what actually ships.
   REA 6.4.0 gives source files no import edges; don't fake them.
6. **Code is quoted, never rebuilt.** `excerpts[]` holds exact text from files the app ships, cut around the places
   evidence points at: whole lines, or a stretch of a line in minified code. REA's output has no text in it, so
   `@rea-studio/rea-adapter/excerpts` reads it from the very file REA read, and leaves it out when that isn't at hand.
   At most 900,000 characters, the most telling places first. It's an app's untrusted text: shown, never run.
   When the app ships source maps, a place in packed code also has `location.original`: the file, line and column it was
   written at, and excerpts with `map` set hold that text. A source map is the app's own word and can be wrong, so it
   only ever adds to the place in the code that runs, and the page can show both.
7. **v0.1 omits** REA's semantic (dataflow) graph (~75% of output bytes) and
   export-shape nodes. `analysis.omitted` records this. Two things are read out of it
   first and kept as edges: bridge reads and handler reach (see Studio heuristics).

### REA → Studio mapping

| REA node kind | Studio kind | Notes |
|---|---|---|
| `package` | `package` | |
| `javascript-asset`, `artifact` | `file` | `artifact root` becomes the tree root; `projection failure` → `analysisIssue` |
| `asar-entry` (`.asar` inputs only) | folded into the `file` it `maps_to` | root `contains` is re-pointed to that file and the entry's evidence is appended to it; an entry that maps to nothing becomes a `file` with `fileKind: 'other'` |
| `source-module` | `source-file` | path from `source_map_reference.resolution.path` |
| `source-map` | `source-map` | `available: false` when referenced but not shipped |
| `javascript-module`, `semantic_role: source-module` | `module` | `exportNames` from its `export_names` property |
| `javascript-module`, no role, has `module_key` + `bundler` | `module` with `bundler` set | a module recovered from inside a bundle chunk |
| `javascript-module`, `semantic_role: module-reference` (`external` / `not-found`) | `external-module` | **dedupe bare specifiers** (`electron`, `node:path`) into id `external-module:<specifier>`; relative ones (`./types.js`) stay separate |
| `javascript-module`, no role, has `reference_kind` + `resolution: unresolved` | `external-module` (`unresolved`) | e.g. `require('electron')`; same dedupe |
| `javascript-module`, `semantic_role: export-binding` / `export-return-shapes` | dropped | names kept on `module.exportNames` |
| `javascript-chunk` | `bundle-chunk` | |
| `electron-main` / `electron-renderer` / `electron-preload` / `electron-utility` | `process` | `role` = main / renderer / preload / utility |
| `browser-window` | `window` | |
| `context-bridge-api` | `bridge-api` | |
| `ipc-channel` | `ipc-channel` | `channel: null` + `channelExpression` when dynamic |
| `ipc-handler` | `ipc-handler` | |
| `native-addon` | `native-addon` | |
| `endpoint` | `endpoint` | passed through unfiltered; filtering is a heuristic |
| `storage` | `storage` | |
| `worker`, `service-worker` | `worker` | the `loads` edge's `linkKind` tells them apart |
| `url-scheme` | `link-scheme` | a kind of link the app registers, with `roles` for why |
| `native-export` | `native-addon.requestedMembers` | what JavaScript asks an add-on for |
| `unknown` | `analysis-gap` | |

A REA node can carry several observations with different roles; classify by
the first observation that matches a row above, in table order. Counts seen:
tiny-electron 20 observations, GitHub Desktop 1,145 (641 unresolved references,
256 module-references, 198 export nodes, 50 modules).

Relations (`contains`, `imports`, `exposes`, `loads`, `maps_to`, `invokes`,
`sends`, `handles`, `calls`, `persists_to`) are kept verbatim. Edges whose
endpoints were dropped (export-shape nodes) are dropped too, and edges to
deduplicated external modules are re-pointed at the merged node.
REA node kinds the adapter doesn't recognize become `analysis-gap` nodes
(operation `studio-adapter:unrecognized-rea-node:<kind>`) rather than vanishing.

### Adapter API (`@rea-studio/rea-adapter`)

```ts
toStudioProject(rawReaJson: unknown, { reaVersion: '6.4.0', targetName?: string }): StudioProject
adaptReaResult(rawReaJson, { reaVersion }): { project: StudioProject; report: AdapterReport }
```

- Input is the parsed stdout of `rea analyze-javascript-application --format json`.
  REA's JSON doesn't contain its own package version, so the caller passes it.
  `targetName` (e.g. the uploaded file's original name) is used when REA reports no root
  `package.json`; otherwise the name falls back to REA's input path (`target.asar` in the sandbox).
- Throws `ReaOutputError` if the input isn't an `analyze_javascript_application` result.
- `AdapterReport` (not part of the schema) counts dropped and merged nodes and edges, for logs.
- Measured on GitHub Desktop: 50 MB REA JSON → 4.5 MB StudioProject; 0.4 s to parse, 19 ms to adapt.

### Studio heuristics

Heuristics only **add** nodes and edges; they never change or remove REA facts. Every one
has `origin: { source: 'studio-heuristic', heuristic, basis }`,
`inferred` evidence, and `authority: 'studio-heuristic'`. `AdapterReport.heuristicEdges`
counts those made from REA's output by name.

| Heuristic | Adds | Rule | Confidence |
|---|---|---|---|
| `handler-reach` | `<ipc-handler> --calls--> <what it ends up using>` | From a main-process handler, through the app's own functions (at most six), to the first thing outside them: `notes:save` → `saveNote` → `fs.writeFileSync`. `details.member` is what is used, `details.via` the functions on the way. Every step is REA's; walking them is ours | `medium` |
| `code-reading` | Messages with their handlers, bridges, windows, saved settings, web addresses, and imports of Electron and Node.js, with the links between them | This site's own static reader (`packages/rea-adapter/src/js/`) parses the app's scripts with acorn and follows names through the app's own helper functions, tables, classes, enums, modules and packers. It runs after REA, needs the app's files, and adds only what REA doesn't have | `high` |
| `first-look` | Everything in a map made without REA that the app's files show by themselves: the files, packages, pages with their scripts, source maps, and where it starts | Read from the archive's own list, `package.json`, the pages' script tags and the source maps. Evidence is `observed`, and nothing is inferred. Only in maps whose engine is `rea-for-web` | `exact` |
| `bridge-member-read` | `<file> --calls--> <bridge-api>` | REA's semantic graph records a property read `[apiKey, member]` (from `window.notesApi.save`) in that file, and a `bridge-api` exposes that `apiKey` with that member. Location = the read site. | `medium` (name match only) |

Handler reach and bridge reads are the only uses of REA's semantic graph; the graph itself is not copied into
`StudioProject`.

**Why there is a reader of our own.** REA stops at its limits in big packed apps: it named none of Discord's 208
messages and 4 of GitHub Desktop's 75. The reader parses such a bundle in a second or two. It never runs anything, and
in Node it works in a thread with its own memory and time limit (`withAppCode`), so an app made to be hard to read costs
that step and not the map. `tests/reading.test.ts` compares what it finds in a sample app, packed four ways, with what
the app does when it runs against a stand-in for Electron.

### Example (from the tiny-electron fixture, abbreviated)

```json
{
  "id": "ipc-channel:notes:save",
  "kind": "ipc-channel",
  "label": "notes:save",
  "channel": "notes:save",
  "channelExpression": null,
  "resolution": "literal",
  "usages": [
    { "side": "renderer", "operation": "invoke" },
    { "side": "main", "operation": "handle" }
  ],
  "origin": { "source": "rea" },
  "evidence": [
    {
      "state": "observed", "confidence": "exact",
      "authority": "ast-static-analysis", "extractor": "observe-ipc-channel-expression",
      "location": { "kind": "source-range", "file": "src/preload.js",
                    "start": { "line": 4, "column": 18 }, "end": { "line": 4, "column": 56 } },
      "limitations": []
    },
    {
      "state": "observed", "confidence": "exact",
      "authority": "ast-static-analysis", "extractor": "observe-ipc-channel-expression",
      "location": { "kind": "source-range", "file": "src/main/main.js",
                    "start": { "line": 17, "column": 0 }, "end": { "line": 17, "column": 68 } },
      "limitations": []
    }
  ]
}
```

(Real ids are REA `node_id`s such as `jag_node_…`; the id above is shortened.
All other values are copied from the fixture.)
