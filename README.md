# REA for Web

**See how an app is put together.** Hand it a desktop program, an Android app, or an extension of your browser or of VS Code, and get a map of its parts: what talks to what, what it reaches on the computer or the phone, and where in the app each thing was found. Your browser reads it by itself, in seconds. Nothing is uploaded, and the app is never run.

**[reaforweb.com](https://reaforweb.com)** · [Map an app](https://reaforweb.com/upload) · [GitHub Desktop, taken apart](https://reaforweb.com/explore/github-desktop) · [REA, the analyzer](https://github.com/morluto/rea)

![A map of a small notes app: its page, the bridge, three messages, the main process and what it reaches, with one message followed from end to end](docs/screenshots/follow.png)

*A small Electron app we wrote ourselves, with one message followed from the click to the file it writes. Every step shows the line of code it was read from, and the style of the lines on the map says how sure each step is.*

It's built around [REA](https://github.com/morluto/rea) by morluto, an open-source reverse-engineering tool. This project draws what REA finds, says it in plain words and lets you ask about it. The examples were read by REA 6.4.0 and 7.2.0; each says which. The project also has readers of its own, for Electron, .NET, native and Android apps, and for the extensions of browsers and code editors. They make a map by themselves in your browser, and fill in what REA leaves out of big packed Electron apps: most of GitHub Desktop's messages are their work.

## What you can do

- **Read the app in short.** A few sentences say what starts it, what it's made of, what it can do on the computer and which addresses it names. Every name in them opens its evidence.
- **Follow what happens.** Pick a message, a function or an event and the map walks the path: the page calls the bridge, the bridge sends a message, the main process answers, a file is written. For Electron and JavaScript apps, each step shows the app's own code. Where that's packed into one endless line, it's laid out for reading, with nothing but white space added. For Android apps, it shows which screen's code gets to the camera, your location or your contacts, and what Android asks you first.
- **Look before you install.** An installer says what it does besides copying files: starting by itself, a service, a driver, a certificate. A browser extension says which websites it can read, whether it listens for keys or looks for password fields there, what its permissions really allow and whether any of its code uses them. Each comes with the lines that say so.
- **Look inside what it brings along.** Every program, native add-on and library in an app opens as a map of its own. Before you open one, the map already says what it could do, by the functions it borrows from the system: use saved passwords, watch keys, list the programs that are running.
- **See where the space goes.** How much of an app's folder is Electron itself, its own scripts, packages, and programs that come along.
- **Look around any part.** What leads to it, what it leads to, what was recorded about it and where.
- **See what an update changed.** Bring an older or a newer version of the same app, and the page says what one of them has and the other doesn't: permissions, libraries, servers, messages, settings, classes, the programs and native modules it brings along. Where an app ships its source maps, that goes down to the original files that were added, dropped and edited, line by line. Without them, packed scripts are laid out and compared statement by statement. See [what changed in GitHub Desktop from 3.5.5 to 3.6.3](https://reaforweb.com/explore/github-desktop?view=changes).
- **Ask.** Common questions are answered straight from the map, at once. Others go to a free open model, or to Claude with your own key; for an app of your own, only after you've said so. Answers link the parts they're about, so you can check them.
- **See what's missing.** "Blind spots" lists the parts that couldn't be read and why. Not finding something never counts as proof that it isn't there.
- **Keep it.** Add notes, keep answers, save the map as a file, or take a report with you. All of it stays in your browser.

Press **Ctrl K** (**⌘ K** on a Mac) to jump to any part by name. The address bar always holds what you're looking at, so any view of an example can be shared as a link.

### Reading the lines

| | |
|---|---|
| Solid | Seen in the code. |
| Dashed | Worked out from the code. |
| Dotted | This site's own guess. |
| Yellow | A message between a page and the app, or the path you're following. |
| Hatched | Something that couldn't be read. |

## Look at an example first

[GitHub Desktop](https://reaforweb.com/explore/github-desktop), [VS Code](https://reaforweb.com/explore/vscode-core), [jq for Windows](https://reaforweb.com/explore/jq), [jq for macOS](https://reaforweb.com/explore/jq-macos), [Binary Eye](https://reaforweb.com/explore/binary-eye) for Android and [Caprine](https://reaforweb.com/explore/caprine). Among extensions: [Dark Reader](https://reaforweb.com/explore/dark-reader) for browsers and [Live Server](https://reaforweb.com/explore/live-server) for VS Code. Some are cut down to their core, and say so.

We also wrote the same small notes app eight times over, so you can check every line of its map against the source: [Electron](https://reaforweb.com/explore/tiny-electron), [Android](https://reaforweb.com/explore/tiny-android), [.NET](https://reaforweb.com/explore/tiny-dotnet), [Windows](https://reaforweb.com/explore/tiny-native), [Linux](https://reaforweb.com/explore/tiny-linux), [browsers](https://reaforweb.com/explore/tiny-extension), [VS Code](https://reaforweb.com/explore/tiny-editor-extension) and [npm](https://reaforweb.com/explore/tiny-package). Their code and answer keys are in [`fixtures/sample-apps`](fixtures/sample-apps), with a second, richer Android app to try.

## What it can read

| Kind of app | File | What the map shows |
| --- | --- | --- |
| **Electron and JavaScript** | `.asar`, or the app's folder | Windows and pages, the preload bridge, messages and the code that answers them, what that code does, packages and native add-ons |
| **.NET** | `.exe`, `.dll` | Classes and methods, what they use of .NET, of Windows and of the program's other files, and the addresses and files they name |
| **Windows programs** | `.exe`, `.dll` | Where its own code starts, its functions, what it borrows from the system and from other files, grouped by use, the libraries built into it, and the files, addresses and registry keys it names. For a library, what it offers other programs |
| **Android** | `.apk`; `.apks`, `.xapk` and `.apkm`, where an app comes in several parts; `.aab` | What can start it, its screens and background parts, what its code does with the phone and which screen does it, what it listens for and hands to other apps, stored data and addresses, every permission in plain words, and the libraries inside, ads and trackers first |
| **Browser extensions** | `.crx`, `.xpi`, `.zip`, or the folder they're kept in | Which websites it can read and change, its own pages, the messages between its parts and what the code behind each does, what it waits for in the background, what it uses of the browser and of the pages it's in, every permission in plain words, and the servers it talks to |
| **Packages for npm** | `.tgz`, a package's folder, or a project's `node_modules` | What npm runs when it's installed and what that code does, the functions it offers and its commands, each with what it leads to, the programs it starts, the servers it asks, and what of the environment it reads |
| **Linux programs** | `.elf`, `.so` | As for Windows programs, with the libraries it needs |
| **Mac programs** | `.app`, `.dylib` | As for Windows programs |
| **iPhone apps** | `.ipa`, if it isn't encrypted | As for Windows programs. What comes from the App Store is encrypted, and only the iPhone it was downloaded for can read it |
| **Go programs** | any of these | Its own packages, what each does, and the modules it was built from |
| **Websites** | an `https://` address, on your own computer only | Scripts, the libraries in them, and the paths and addresses they name |

Hand it what you downloaded, or what's installed. Drop it anywhere on the site, or pick it on [this page](https://reaforweb.com/upload), which says what a file is and explains how to find the right one.

- **An installer or a package:** setup programs (electron-builder and others made with NSIS, Squirrel, Inno Setup, WiX, 7-Zip), `.msi`, `.msix`, `.dmg`, `.pkg`, `.deb`, `.rpm`, AppImages and snaps, and plain `.zip`, `.7z` and `.tar` archives. Your browser unpacks it by itself, as far in as the app. Nothing is installed or run.
- **A browser extension:** its `.crx` or `.xpi`. Or the folder where your browser keeps all of them: then you see them side by side, by how far each gets into the websites you open.
- **An extension of VS Code**, or of an editor like it: its `.vsix`, or the folder `.vscode/extensions` with all of them. These run with all of your rights and ask for nothing, so the map says what's in their code: which programs they start, which servers they contact and when, whether they see what you type.
- **A package for npm:** its `.tgz`, which `npm pack <name>` gets you without installing or running anything. Or the `node_modules` folder of a project: then those that have npm run something when they're installed come first, each with what that does. Since version 12, npm leaves these scripts out until you allow them, one by one.
- **The folder it's installed in:** the right file is picked out for you, of several releases the newest, and with several apps in one folder it asks which.

Either way the map also knows which Electron runs the app, and the native modules that lie around its code. Two versions at once are compared.

No server is needed. Your browser reads the app and shows the map, usually within a few seconds: 2 for Discord's start-up code, 4 for GitHub Desktop, 4 for YouTube on Android, 5 for Excel with its 154,000 functions and 10 for Claude's desktop app with its 2,200 messages, on the PC this was written on. Once the page has loaded it works without a connection, so you can go offline first and see for yourself that nothing is sent. For our samples, these maps say all that REA's do.

Two things still go to a server, and only when you ask for them. For an Electron app, REA also reads the packages inside and how every file loads the others: from the finished map you can hand it the app. And it can read programs for processors that your browser can't. From a project folder only the files the analyzer reads are sent, and the page lists them first. Hidden files, settings and data stay with you. A key that's written in a script goes along with it.

## Your file and your privacy

- The app stays with you. Your browser reads it, and the map is gone when you close the tab, unless you save it.
- If you do upload it for REA, it's read inside a sealed container: no network, no privileges, limited time and memory. Nothing in it is ever started.
- The uploaded file is deleted once it's been read. The map stays on the server, and can hold lines of the app's code. Only the browser tab that uploaded the file can open it, for a day; a link to it doesn't work for anyone else. Someone who uploads the very same file gets the same map.
- Up to **512 MB** a file, **3 uploads a day** from one network and 25 a day for the whole site. One app is read at a time, so big ones can take many minutes.
- A question the map can't answer needs a model. The free one gets the question, with the names and lines of code it needs from the app, through this site and Cloudflare. With your own Claude key, they go straight from your browser to Anthropic, and the key stays in your browser. For an app of your own, the page asks before the first one is sent.

REA can also run on your own computer, so that nothing is uploaded there either.

## On your own computer

Your browser does its reading on your own computer already. For REA's, you need [Node.js](https://nodejs.org) 24 (24.22.1 or newer) or 26 (26.12.1 or newer). In the 22 line, 22.23.4 or newer also works. For an Electron app, REA's own command is enough:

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

The same tool says what changed between two versions, without REA and in seconds. With `--fail-on`, it stops a build that brings along a new permission, library or server:

```sh
npm run compare -w rea-studio -- old.apk new.apk --fail-on permissions,features,libraries
```

For a package that you get from npm, that's what npm would run when it's installed, what that code does, and which other packages come with it:

```sh
npm pack esbuild@0.28.1 esbuild@0.28.2
npm run compare -w rea-studio -- esbuild-0.28.1.tgz esbuild-0.28.2.tgz --fail-on installs,install-files,needs,elsewhere
npm run analyze -w rea-studio -- path/to/project/node_modules   # all of a project's packages, side by side
```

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
     your own browser: any app ────────────────────────► this site's own reader ─► StudioProject
                                                                                   ▼
                                                            anatomy ─► map, summary, paths, Ask, MCP
```

| Folder | What it does |
| --- | --- |
| [`packages/schema`](packages/schema/src/index.ts) | `StudioProject`: what was found, with evidence for each thing |
| [`packages/rea-adapter`](packages/rea-adapter) | Turns REA's output into a `StudioProject`. Nothing else reads REA's output. Also holds this site's own readers: of JavaScript (`src/js`), and of compiled programs and Android apps (`src/look`) |
| [`packages/anatomy`](packages/anatomy) | Retells a `StudioProject` the way a person would explain the app: parts, lanes, paths, sentences |
| [`packages/ask`](packages/ask) | Answers questions about it: from the map, with a free model, or with Claude |
| [`packages/mcp`](packages/mcp) | The same lookups for other assistants |
| [`packages/pipeline`](packages/pipeline) | Uploads: limits, private storage, the queue and the cache |
| [`apps/web`](apps/web) | The site (Next.js, on Cloudflare Workers) |
| [`apps/worker`](apps/worker/README.md) | Runs REA on an upload inside a container |
| [`apps/cli`](apps/cli) | Runs REA on your own computer |

[ARCHITECTURE.md](ARCHITECTURE.md) explains the design. For hosting it yourself, see [the site](docs/deploy-cloudflare.md) and [the upload server](docs/public-disk-uploads.md). Agents working on this repository start with [AGENTS.md](AGENTS.md).

## What it can't do

A map shows what can be read in the files. Names that are put together while the app runs, scrambled code, code that's downloaded later and anything on a server stay out of sight. Large apps can hit REA's limits, and then the map says which parts are incomplete. Functions in release builds of native programs have usually lost their names, and so have most classes in Android apps from a store; the map describes those by what they do. Apps made with Flutter, Unity or React Native keep their own code in files of its own. The Android reader only picks the web addresses out of those, and the map says so. Machine code inside an Android app is listed and not read; taken out of the app, such a file gets a map of its own.

Found something wrong or missing? [Open an issue](https://github.com/sulaimwn/REA-For-Web/issues), with the kind of app, the REA version shown under the map, and a public file that shows it if you can. Please leave out private data.

## Credits

[REA](https://github.com/morluto/rea) by morluto is the analyzer that this is built around. This is a separate project.

The examples are made from [GitHub Desktop](https://github.com/desktop/desktop), [Code - OSS](https://github.com/microsoft/vscode), [Caprine](https://github.com/sindresorhus/caprine), [jq](https://github.com/jqlang/jq), [Binary Eye](https://github.com/markusfisch/BinaryEye), [Dark Reader](https://github.com/darkreader/darkreader) and [Live Server](https://github.com/ritwickdey/vscode-live-server). Releases, sources and licenses are [listed here](fixtures/sample-apps/real-world.md). The site is set in Sofia Sans and Iosevka, both under the Open Font License.

[MIT licensed](LICENSE). The analyzed apps and tools keep their own licenses.
