# rea-studio (local mode CLI)

Analyze an application **on your own machine** and write a
REA for Web project file you can open in the browser. Nothing is uploaded.

You may not need this: drop an app on [reaforweb.com](https://reaforweb.com/upload) and your browser maps it by itself,
without uploading it. This tool is for what [REA](https://github.com/morluto/rea) adds: the packages inside an Electron app, native programs
through Ghidra, uncommon processors, and websites. For an Electron app, the site also opens the file that REA's
own command writes. This tool reads the other kinds of app too, reads the largest
files of big Electron apps a second time to find more, and keeps the lines of code behind
what it found, so the map can show them. It needs Node.js 24
(24.22.1 or newer) or 26 (26.12.1 or newer), and says so if yours won't do. In the 22 line, 22.23.4 or newer works too.

```sh
# from the repository root
npm run analyze -w rea-studio -- path/to/Setup.exe    # an installer or a package: .exe, .msi, .dmg, .deb, .rpm, .AppImage, .zip…
npm run analyze -w rea-studio -- path/to/MyApp        # the folder an Electron app is installed in, or its unpacked code
npm run analyze -w rea-studio -- path/to/notes.crx    # a browser extension: .crx, .xpi, or its folder
npm run analyze -w rea-studio -- path/to/Extensions   # all of a browser's: which websites each can read, and what else it can do
npm run analyze -w rea-studio -- path/to/notes.vsix   # an extension of VS Code or an editor like it. All of them: ~/.vscode/extensions
npm run analyze -w rea-studio -- esbuild-0.28.2.tgz   # a package for npm: what npm runs when it's installed, and what that does
npm run analyze -w rea-studio -- path/to/node_modules # all of a project's packages, those that run something first
npm run analyze -w rea-studio -- path/to/app.asar     # or only its code, an .asar archive
npm run analyze -w rea-studio -- path/to/Program.exe  # or a .NET program (.exe or .dll)
npm run analyze -w rea-studio -- path/to/app.apk      # Android, with JADX configured
npm run analyze -w rea-studio -- https://example.com # capture a website in fresh Chrome
```

This runs [REA](https://github.com/morluto/rea) (`rea-agents@7.2.0`, pinned),
converts its output with `@rea-studio/rea-adapter`, and writes `<app>.studio.json`
in the directory you ran npm from. Electron/JS apps use
`analyze-javascript-application`. .NET programs use the three `inspect-managed-*`
commands and `project-managed-application-graph`: REA reads the .NET metadata and
IL without loading the assembly. Native Windows programs use Ghidra when
`GHIDRA_INSTALL_DIR` is set. Linux ELF and single-architecture macOS Mach-O
programs also use Ghidra and require a Linux or macOS host. Android APKs need
a full JDK 17+ (including the compiler, not a JRE) and the JADX headless MCP
0.8.0 JAR at `REA_JADX_MCP_JAR`; website URLs need
Chrome (optionally at `CHROME_PATH`). See the [target/provider notes](../../docs/targets.md).
From the folder that an app is installed in, REA gets the app's own code. The map also lists everything else in
there: its native modules, the other programs, and which release of Electron runs it.
Then open [the site's /open page](https://reaforweb.com/open) (locally: `npm run dev`, then
http://localhost:3000/open) and drop the file in. Your browser reads it; it
isn't sent anywhere.

| Option | |
|---|---|
| `--out <file>` | Output path (default `<app name>.studio.json`) |
| `--max-heap-mb <n>` | Heap budget in MiB for REA's JavaScript analyzer workers. |
| `--no-recover` | Skip re-analyzing JavaScript files whose relationships were dropped by the whole-app result budget. Faster, with less detail on large apps. |

## Compare two versions

```sh
npm run compare -w rea-studio -- path/to/app-1.2.0 path/to/app-1.3.0
npm run compare -w rea-studio -- old.apk new.apk --fail-on permissions,features,libraries
```

This says what an update changed, the way the site's "What changed" does: permissions, libraries, addresses, messages,
settings, classes and files. It uses this project's own reader and not REA, so it takes seconds and needs nothing
else installed. Either side can be an installer or a package, an app's folder, an `.asar`, a program, an Android app or a saved `.studio.json`.

Installers are only unpacked, into a temporary folder that's gone afterwards. Nothing is installed or run:

```sh
npm run compare -w rea-studio -- MyApp-Setup-1.2.0.exe MyApp-Setup-1.3.0.exe --fail-on servers,libraries
```

Before you take a new version of a package from npm: `npm pack` gets both without installing or running anything. An
update that goes bad has npm run something else, or brings along a package that wasn't there before:

```sh
npm pack esbuild@0.28.1 esbuild@0.28.2
npm run compare -w rea-studio -- esbuild-0.28.1.tgz esbuild-0.28.2.tgz --fail-on installs,install-files,needs,elsewhere
```

`install-files` is any change in a file that npm runs then. `install-deeds` in its place only stops for something that code does now and
didn't before, as far as that could be read.

Give it an installer or the whole folder that an Electron app is installed in, if you can. Then the comparison covers its native
modules, the other programs in there and the Electron release too. Of several releases side by side, as Discord and
GitHub Desktop keep them, the newest is read; give the `app-…` folder itself to read another one.

| Option | |
|---|---|
| `--lines` | Also print the changed lines: of the original files in its source maps, and of its scripts. A script that's packed into a few endless lines is laid out first, and names that only its build tools made up don't count as changes |
| `--json <file>` | Write the whole comparison to a file |
| `--fail-on <kinds>` | End with code 2 when the newer version has something new of these kinds, e.g. `permissions,servers`. `--help` lists all of them |

| It ends with | |
|---|---|
| 0 | Compared, and nothing new of the kinds that `--fail-on` watches for |
| 1 | It didn't work: something wasn't found or couldn't be read, or the `--json` file couldn't be written. The message says what |
| 2 | There's something new of a kind that's watched for |
| 3 | Whether there is can't be told, because an app was too big to be read in full |

Put `--fail-on` in the checks that run on every build, and no update brings along a tracker or a new permission unseen.

## What to know about `analyze`

**Safety:** program analysis parses files without executing the target. Website
capture loads the requested page, including its scripts, in a temporary Chrome
profile. Both run with your user's permissions, on your machine. No application
or project file is uploaded; using Ask separately sends analysis context to its
selected model provider.

Existing output files are never overwritten; choose a new `--out` name for a
second analysis. Raw analyzer output is limited to 1 GiB while it is written.

**What to expect:** the tiny Electron sample takes seconds; large applications
can take many minutes. Per-file JavaScript recovery is enabled by default and
adds work when the whole-app result dropped relationships. Use `--no-recover`
to trade that detail for speed. Native and Android timings depend on their
providers and collection budgets. See [fixture measurements](../../fixtures/README.md)
for historical runs and coverage limits; those timings are not a promise for
the current default CLI or a different machine.

The project file can contain code, strings and paths recovered from the target.
Review its contents before sharing an analysis of a private application.
