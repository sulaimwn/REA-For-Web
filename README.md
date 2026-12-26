# REA for Web

**See how an app is put together.** Hand it a desktop program or an Android app and get a map of its parts: what talks to what, what it reaches on the computer, and where in the app each thing was found. Desktop programs are read right in your browser, in seconds, and never leave your computer. The app is only read, never run.

**[reaforweb.com](https://reaforweb.com)** · [Map an app](https://reaforweb.com/upload) · [GitHub Desktop, taken apart](https://reaforweb.com/explore/github-desktop) · [REA, the analyzer](https://github.com/morluto/rea)

![A map of a small notes app: its page, the bridge, three messages, the main process and what it reaches, with one message followed from end to end](docs/screenshots/follow.png)

*A small Electron app we wrote ourselves, with one message followed from the click to the file it writes. Every step shows the line of code it was read from, and the style of the lines on the map says how sure each step is.*

The full analysis is done by [REA](https://github.com/morluto/rea) by morluto, an open-source reverse-engineering tool. This project draws what REA finds, says it in plain words and lets you ask about it. It runs **REA 7.2.0**. It also has small readers of its own for Electron apps, .NET programs and native programs. They make a map by themselves in your browser, and fill in what REA leaves out of big packed Electron apps.

## What you can do

- **Read the app in short.** A few sentences say what starts it, what it's made of, what it can do on the computer and which addresses it names. Every name in them opens its evidence.
- **Follow what happens.** Pick a message, a function or an event and the map walks the path: the page calls the bridge, the bridge sends a message, the main process answers, a file is written. For Electron and JavaScript apps, each step shows the app's own line of code.
- **Look around any part.** What leads to it, what it leads to, what REA recorded about it and where.
- **Ask.** Common questions are answered straight from the map, at once. Others go to a free open model, or to Claude with your own key; for an app of your own, only after you've said so. Answers link the parts they're about, so you can check them.
- **See what's missing.** "Blind spots" lists the parts that couldn't be read and why. Not finding something never counts as proof that it isn't there.
- **Keep it.** Add notes, keep answers, save the map as a file, or take a report with you. All of it stays in your browser.

Press **Ctrl K** (**⌘ K** on a Mac) to jump to any part by name. The address bar always holds what you're looking at, so any view of an example can be shared as a link.

### Reading the lines

| | |
|---|---|
| Solid | REA saw it in the code. |
| Dashed | REA worked it out from what it saw. |
| Dotted | This site's own guess. REA didn't report it. |
| Yellow | A message between a page and the app, or the path you're following. |
| Hatched | Something REA couldn't read. |

## Look at an example first

[GitHub Desktop](https://reaforweb.com/explore/github-desktop), [VS Code](https://reaforweb.com/explore/vscode-core), [jq for Windows](https://reaforweb.com/explore/jq), [jq for macOS](https://reaforweb.com/explore/jq-macos), [Binary Eye](https://reaforweb.com/explore/binary-eye) for Android and [Caprine](https://reaforweb.com/explore/caprine). Some are cut down to their core, and say so.

We also wrote the same small notes app five times over, so you can check every line of its map against the source: [Electron](https://reaforweb.com/explore/tiny-electron), [Android](https://reaforweb.com/explore/tiny-android), [.NET](https://reaforweb.com/explore/tiny-dotnet), [Windows](https://reaforweb.com/explore/tiny-native) and [Linux](https://reaforweb.com/explore/tiny-linux). Their code and answer keys are in [`fixtures/sample-apps`](fixtures/sample-apps).

## What it can read

| Kind of app | File | What the map shows |
| --- | --- | --- |
| **Electron and JavaScript** | `.asar`, or the app's folder | Windows and pages, the preload bridge, messages and the code that answers them, what that code does, packages and native add-ons |
| **.NET** | `.exe`, `.dll` | Classes and methods, the .NET and native functions they call, and the addresses and files they name |
| **Windows programs** | `.exe`, `.dll` | Where its own code starts, its functions, the system functions it borrows grouped by use, and the files, addresses and registry keys it names |
| **Android** | `.apk` | What can start it, screens and background parts, stored data and addresses, and every permission in plain words |
| **Linux programs** | `.elf`, `.so` | As for Windows programs |
| **Mac programs** | `.macho`, `.dylib` | As for Windows programs, for one kind of processor |
| **Websites** | an `https://` address, on your own computer only | Scripts, the libraries in them, and the paths and addresses they name |

It has to be the program itself, not its installer. Drop it anywhere on the site, or pick it on [this page](https://reaforweb.com/upload), which looks at the file in your browser, says what it is, and explains how to find the right one. Handing over the app's whole folder is easiest: the right file is picked out for you.

A desktop program needs no server. Your browser reads it and shows the map, usually within a few seconds: 1.4 for Discord's desktop code, 4 for GitHub Desktop and 6 for Excel with its 154,000 functions, on the PC this was written on. For our samples, these maps say the same as REA's. For an Electron app, REA also reads the packages inside and how every file loads the others, and from the finished map you can hand it the app for that. Android apps are uploaded. From a project folder only the files the analyzer reads are sent, and the page lists them first. Hidden files, keys and data stay with you.

## Your file and your privacy

- A desktop program stays on your computer. The map is gone when you close the tab, unless you save it.
- Anything you upload is read inside a sealed container: no network, no privileges, limited time and memory. Nothing in it is ever started.
- The uploaded file is deleted once it's been read. The map stays on the server, and can hold lines of the app's code. Only the browser tab that uploaded the file can open it, for a day; a link to it doesn't work for anyone else. Someone who uploads the very same file gets the same map.
- Up to **512 MB** a file, **3 uploads a day** from one network and 25 a day for the whole site. One app is read at a time, so big ones can take many minutes.
- A question the map can't answer needs a model. The free one gets the question, with the names and lines of code it needs from the app, through this site and Cloudflare. With your own Claude key, they go straight from your browser to Anthropic, and the key stays in your browser. For an app of your own, the page asks before the first one is sent.

To upload nothing at all, analyze the app on your own computer.

## On your own computer

A desktop program only has to be dropped on [reaforweb.com/open](https://reaforweb.com/open). For REA's full reading, or an Android app, you need [Node.js](https://nodejs.org) 24 (24.22.1 or newer) or 26 (26.12.1 or newer). In the 22 line, 22.23.4 or newer also works. For an Electron app, REA's own command is enough:

```sh
npx rea-agents@7.2.0 analyze-javascript-application "path/to/app.asar" --detail summary --evidence_output my-app.rea.json --no-retain
```

Drop the file it writes on [reaforweb.com/open](https://reaforweb.com/open), together with `app.asar` if you want to see the app's code on the map too. Your browser reads both, and nothing is uploaded.

For any other app, and to get more out of very large Electron apps, use this project's tool:

```sh
git clone https://github.com/sulaimwn/REA-For-Web.git
cd REA-For-Web
npm ci --ignore-scripts
npm run analyze -w rea-studio -- "path/to/app.exe"
```

It writes a `.studio.json` file for the same page. .NET apps need nothing else. For the rest:

| Kind of app | Also needs |
| --- | --- |
| Windows programs | [Ghidra](https://ghidra-sre.org) 12.2 and JDK 25, with `GHIDRA_INSTALL_DIR` set |
| Linux and Mac programs | The same, on a Linux or Mac computer |
| Android | [jadx-headless-mcp](https://github.com/1013503897/jadx-headless-mcp/releases/tag/v0.8.0) 0.8.0 and a full JDK 17 or newer, with `REA_JADX_MCP_JAR` set to its JAR file |
| Websites | Chrome. The page does run there, in a fresh profile |

More in the [command's guide](apps/cli/README.md) and the [notes on each kind of app](docs/targets.md).

## Use it from Claude

The examples can be read by any assistant that speaks MCP, at `https://reaforweb.com/api/mcp`. In Claude Code:

```sh
claude mcp add --transport http rea-for-web https://reaforweb.com/api/mcp
```

The [MCP guide](docs/mcp.md) also covers apps you analyzed yourself.

## Work on it

```sh
npm run dev                             # the site, at http://localhost:3000
npm run dev:uploads                     # the site with uploads, at http://localhost:3104 (needs Docker)
npm run typecheck
npm test --workspaces --if-present
npm run build && npm run test:browser -w @rea-studio/web
```

The browser tests use the production build and play the upload server and the models themselves, so nothing leaves your computer. Add `PW_CHANNEL=chrome` to use the Chrome you have. After changing a shared package while `npm run dev` runs, run `npm run build:packages`.

```text
app file ─► upload server ─► queue ─► sealed container with REA ─► adapter ─► StudioProject
                                                                                   │
     your own computer: npm run analyze ───────────────────────────► adapter ─► StudioProject
     your own browser: a desktop program ──────────────► this site's own reader ─► StudioProject
                                                                                   ▼
                                                            anatomy ─► map, summary, paths, Ask, MCP
```

| Folder | What it does |
| --- | --- |
| [`packages/schema`](packages/schema/src/index.ts) | `StudioProject`: what was found, with evidence for each thing |
| [`packages/rea-adapter`](packages/rea-adapter) | Turns REA's output into a `StudioProject`. Nothing else reads REA's output. Also holds this site's own readers: of JavaScript (`src/js`), and of compiled programs (`src/look`) |
| [`packages/anatomy`](packages/anatomy) | Retells a `StudioProject` the way a person would explain the app: parts, lanes, paths, sentences |
| [`packages/ask`](packages/ask) | Answers questions about it: from the map, with a free model, or with Claude |
| [`packages/mcp`](packages/mcp) | The same lookups for other assistants |
| [`packages/pipeline`](packages/pipeline) | Uploads: limits, private storage, the queue and the cache |
| [`apps/web`](apps/web) | The site (Next.js, on Cloudflare Workers) |
| [`apps/worker`](apps/worker/README.md) | Runs REA on an upload inside a container |
| [`apps/cli`](apps/cli) | Runs REA on your own computer |

[ARCHITECTURE.md](ARCHITECTURE.md) explains the design. For hosting it yourself, see [the site](docs/deploy-cloudflare.md) and [the upload server](docs/public-disk-uploads.md). Agents working on this repository start with [AGENTS.md](AGENTS.md).

## What it can't do

A map shows what can be read in the files. Names that are put together while the app runs, scrambled code, code that's downloaded later and anything on a server stay out of sight. Large apps can hit REA's limits, and then the map says which parts are incomplete. Functions in release builds of native programs have usually lost their names; the map describes those by the system functions they call.

Found something wrong or missing? [Open an issue](https://github.com/sulaimwn/REA-For-Web/issues), with the kind of app, the REA version shown under the map, and a public file that shows it if you can. Please leave out private data.

## Credits

[REA](https://github.com/morluto/rea) by morluto does the analysis. This is a separate project built on top of it.

The examples are made from [GitHub Desktop](https://github.com/desktop/desktop), [Code - OSS](https://github.com/microsoft/vscode), [Caprine](https://github.com/sindresorhus/caprine), [jq](https://github.com/jqlang/jq) and [Binary Eye](https://github.com/markusfisch/BinaryEye). Releases, sources and licenses are [listed here](fixtures/sample-apps/real-world.md). The site is set in Sofia Sans and Iosevka, both under the Open Font License.

[MIT licensed](LICENSE). The analyzed apps and tools keep their own licenses.
