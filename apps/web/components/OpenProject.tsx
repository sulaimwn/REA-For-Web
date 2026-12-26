'use client';

// Opening a map made on the visitor's own computer. The file is read here in the browser and goes nowhere.
import { prepareAnatomy } from '@rea-studio/anatomy';
import type { StudioProject } from '@rea-studio/schema';
import { useRef, useState, type DragEvent } from 'react';
import { addCode, ProjectFileError, readProjectFile } from '../lib/open-project';
import { Explorer } from './explorer/Explorer';
import { ProjectBoundary } from './ProjectBoundary';
import { Page, REPO_URL } from './site/Chrome';
import { CopyLine } from './site/CopyLine';

export function OpenProject() {
  const [project, setProject] = useState<StudioProject | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const turn = useRef(0);

  /** The map, with or without the app it was made from. */
  async function open(files: File[]) {
    if (!files.length) return;
    const mine = ++turn.current;
    setBusy(true);
    setError(null);
    try {
      const isApp = (f: File) => /\.(?:asar|exe|dll|apk)$/iu.test(f.name);
      const app = files.find(isApp);
      const map = files.find((f) => !isApp(f));
      if (!map) throw new ProjectFileError(`${app!.name} is the app itself. Make its map first with one of the commands below, then drop the file that it writes.`);
      let read = await readProjectFile(map);
      if (app && /\.asar$/iu.test(app.name) && !read.excerpts) read = await addCode(read, app);
      await prepareAnatomy(read.target.appKind);
      if (turn.current === mine) setProject(read);
    } catch (e) {
      if (turn.current === mine) setError(e instanceof ProjectFileError ? e.message : 'Your browser couldn’t read this file. Try copying it somewhere else first.');
    } finally {
      if (turn.current === mine) setBusy(false);
    }
  }
  function drop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    void open([...e.dataTransfer.files]);
  }
  const close = () => { turn.current++; setProject(null); window.scrollTo(0, 0); };

  if (project) {
    return (
      <ProjectBoundary again="Open another file" onReset={close}>
        <Explorer address="private" project={project} title={project.target.name} note="Opened from a file on this computer. Nothing was uploaded"
          actions={<button type="button" className="btn btn--small" onClick={close}>Open another</button>} />
      </ProjectBoundary>
    );
  }
  return (
    <Page here="open">
      <h1>See your app without uploading it</h1>
      <p className="page__lead">Analyze it on your own computer with one command, then open the result here. Your browser reads the file itself, and nothing is sent anywhere.</p>
      <label className={`drop${over ? ' is-over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
        <input type="file" multiple accept=".json,application/json,.asar" aria-label="Choose a map file" onChange={(e) => { void open([...(e.target.files ?? [])]); e.target.value = ''; }} />
        <span className="drop__title">{busy ? 'Reading it…' : 'Drop the map file here'}</span>
        <span className="drop__hint">It ends in .rea.json or .studio.json. Or click to pick it.</span>
      </label>
      {error && <p className="notice notice--bad upload__problem" role="alert">{error}</p>}

      <h2>An Electron app, with one command</h2>
      <p>You need <a href="https://nodejs.org">Node.js</a> 24.22.1 or newer. This fetches REA, reads the app without running it, and writes <span className="code">my-app.rea.json</span> in the folder you’re in:</p>
      <CopyLine text={'npx rea-agents@7.2.0 analyze-javascript-application "path/to/app.asar" --detail summary --evidence_output my-app.rea.json --no-retain'} label="the command" />
      <p>Drop that file on the mat above. Drop <span className="code">app.asar</span> together with it, and the map can also show the app’s code.</p>
      <p className="muted">If Windows says that running scripts is disabled, type <span className="code">npx.cmd</span> instead of <span className="code">npx</span>. REA is a large download the first time.</p>

      <h2>Any other app, with this project’s tool</h2>
      <p>It also finds more in very large Electron apps, by reading their biggest files a second time.</p>
      <ol className="numbered">
        <li>
          Get it once. You need Git too.
          <CopyLine text={`git clone ${REPO_URL}`} label="the download command" />
          <CopyLine text="cd REA-For-Web" label="the command that opens the folder" />
          <CopyLine text="npm ci --ignore-scripts" label="the install command" />
        </li>
        <li>
          Point it at an app. It only reads the file and never runs it.
          <CopyLine text={'npm run analyze -w rea-studio -- "path/to/app.exe"'} label="the analyze command" />
        </li>
        <li>It writes <span className="code">app.studio.json</span> in the same folder. Drop that on the mat above.</li>
      </ol>

      <h2>What it can read</h2>
      <dl className="reads">
        <div><dt>Electron and JavaScript apps</dt><dd>An <span className="code">.asar</span> file or an unpacked app folder. Nothing else to install.</dd></div>
        <div><dt>.NET programs</dt><dd>An <span className="code">.exe</span> or <span className="code">.dll</span>. Nothing else to install.</dd></div>
        <div><dt>Native programs</dt><dd>Windows, Linux or Mac. Needs <a href="https://ghidra-sre.org">Ghidra</a> 12.2 and JDK 25, with <span className="code">GHIDRA_INSTALL_DIR</span> set to Ghidra’s folder. Linux and Mac programs can’t be read on Windows.</dd></div>
        <div><dt>Android apps</dt><dd>An <span className="code">.apk</span>. Needs a full JDK 17 or newer and <a href="https://github.com/1013503897/jadx-headless-mcp/releases/tag/v0.8.0">jadx-headless-mcp</a> 0.8.0, with <span className="code">REA_JADX_MCP_JAR</span> set to its JAR file.</dd></div>
        <div><dt>Websites</dt><dd>An <span className="code">https://</span> address. It opens in a fresh, hidden Chrome, so the page does run there.</dd></div>
      </dl>
      <p>More in the <a href={`${REPO_URL}/blob/main/apps/cli/README.md`}>command’s own guide</a>.</p>
    </Page>
  );
}
