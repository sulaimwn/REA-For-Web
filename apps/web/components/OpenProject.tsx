'use client';

// Maps that stay on the visitor's own computer: one made here from an app, or a file that a command wrote.
// Either way the file is read here in the browser and goes nowhere.
import { prepareAnatomy, titleOf } from '@rea-studio/anatomy';
import type { StudioProject } from '@rea-studio/schema';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { handOn, takeOver, type InHand } from '../lib/dropped';
import type { Found } from '../lib/identify-upload';
import { ProjectFileError, readProjectFile } from '../lib/open-project';
import { readHere, ReadHereError, whyNot } from '../lib/read-here';
import { saveProject } from '../lib/save-project';
import { Explorer } from './explorer/Explorer';
import { ProjectBoundary } from './ProjectBoundary';
import { useDrop } from './useDrop';
import { historyIndex } from './useView';
import { Page, REA_REPO_URL, REPO_URL } from './site/Chrome';
import { CopyLine } from './site/CopyLine';

interface Opened {
  project: StudioProject;
  note: string;
  /** The app this browser made the map from, for REA to read next. */
  app: Found | null;
}
/** `offer`: an app that this browser can't read, but REA can. */
interface Problem { message: string; offer: InHand | null }
interface Work { name: string; share: number | null }

/** Maps are JSON. Programs for Linux and Mac have no ending to know them by, so what's inside decides. */
const isMap = async (f: File) => (await f.slice(0, 64).text()).trimStart().startsWith('{');
const nameOf = ({ folder, files, found }: InHand) => folder?.name ?? found?.file.name ?? files.map((f) => f.name).join(' + ');

class NotHere extends ProjectFileError {
  constructor(message: string, readonly offer: InHand | null) { super(message); }
}

/** A map from what was picked: a finished one, one with the app it was made from, or an app alone. */
async function mapFrom(given: InHand, how: { signal: AbortSignal; onShare: (share: number) => void }): Promise<Opened> {
  const { folder, files } = given;
  const maps = folder || given.found ? [] : await Promise.all(files.map(isMap));
  const map = files.find((_, i) => maps[i]);
  if (map) {
    const read = await readProjectFile(map);
    const app = files.find((f) => /\.asar$/iu.test(f.name));
    const opened = 'Opened from a file on this computer, without uploading it';
    // The code in a map file is whatever its maker put there. The app itself always says it better.
    if (app) return { project: await readHere({ app, project: read }, how), note: opened, app: null };
    return { project: read, note: read.excerpts?.length ? `${opened}. The lines of code are the ones in the map file. Open the app’s own app.asar with it to see them from there` : opened, app: null };
  }
  const { findInDroppedFolder, isReadableHere, openUp } = await import('../lib/identify-upload');
  const inside = folder ? await findInDroppedFolder(folder) : null;
  if (folder && !inside) throw new NotHere(`No program was found in ${folder.name}. Pick the app’s own file instead.`, null);
  const found: Found = given.found ?? (inside ? { ...inside, prepared: true } : { file: files[0]!, missing: [] });
  const { found: what, file, taken } = await openUp(found.file, { unpackedAsarSupported: true, maxBytes: Infinity });
  if (!isReadableHere(what)) throw new NotHere(`${what.title}. ${what.message}`, null);
  const app: Found = { ...found, file, ...(taken ? { prepared: true } : {}) };
  try {
    const project = await readHere({ app: app.file, folder: found.packed !== undefined }, how);
    const lost = found.missing.length;
    return { project, app, note: `Your browser read the app by itself, without uploading it${lost ? `. It lists ${lost === 1 ? 'a file that wasn’t' : `${lost.toLocaleString('en-US')} files that weren’t`} in the folder` : ''}` };
  } catch (e) {
    if (e instanceof ReadHereError && e.problem === 'stopped') throw e;
    throw new NotHere(`${whyNot(e)}${e instanceof ReadHereError && e.problem === 'no-code' ? '' : ' REA can still read it on our server.'}`, { ...given, found: app, deeper: true });
  }
}

export function OpenProject() {
  const router = useRouter();
  const [opened, setOpened] = useState<Opened | null>(null);
  /** Back leads from a map to the page it was opened on, and Forward to the map again. */
  const [inside, setInside] = useState(false);
  const [work, setWork] = useState<Work | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const reading = useRef<AbortController | null>(null);
  /** The browser's place in history when a map was opened. */
  const from = useRef(0);
  const picker = useRef<HTMLInputElement>(null);
  const closed = useRef(false);

  const open = useCallback(async (given: InHand) => {
    if (!given.folder && !given.found && !given.files.length) return;
    reading.current?.abort();
    const abort = new AbortController();
    reading.current = abort;
    const name = nameOf(given);
    setProblem(null);
    setWork({ name, share: null });
    try {
      const made = await mapFrom(given, { signal: abort.signal, onShare: (share) => { if (reading.current === abort) setWork({ name, share }); } });
      await prepareAnatomy(made.project.target.appKind).catch(() => { throw new ProjectFileError('The site was updated since you opened this page. Reload the page, then pick the file again.'); });
      if (reading.current !== abort) return;
      from.current = historyIndex();
      history.pushState({ reaView: from.current + 1 }, '');
      setOpened(made);
      setInside(true);
      window.scrollTo(0, 0);
    } catch (e) {
      if (reading.current !== abort || abort.signal.aborted) return;
      setProblem({ message: e instanceof ProjectFileError ? e.message : e instanceof ReadHereError ? whyNot(e) : 'Your browser couldn’t read this file. Try copying it somewhere else first.', offer: e instanceof NotHere ? e.offer : null });
    } finally {
      if (reading.current === abort) { reading.current = null; setWork(null); }
    }
  }, []);
  const stop = () => { reading.current?.abort(); reading.current = null; setWork(null); };

  // An app that was dropped on another page of this site.
  useEffect(() => { const given = takeOver(); if (given) void open(given); }, [open]);
  useEffect(() => () => { reading.current?.abort(); reading.current = null; }, []);
  useEffect(() => {
    const moved = () => setInside((was) => { const now = historyIndex() > from.current; if (was && !now) closed.current = true; return now; });
    window.addEventListener('popstate', moved);
    return () => window.removeEventListener('popstate', moved);
  }, []);
  const over = useDrop((what) => { if (!inside) void open(what); });

  const shown = inside ? opened : null;
  const name = shown ? titleOf(shown.project) : work ? `Reading ${work.name}…` : undefined;
  useEffect(() => {
    if (!name) return;
    const before = document.title;
    document.title = `${name} | REA for Web`;
    return () => { document.title = before; };
  }, [name]);
  useEffect(() => {
    if (shown || !closed.current) return;
    closed.current = false;
    window.scrollTo(0, 0);
    picker.current?.focus({ preventScroll: true });
  }, [shown]);

  /** On to the page that sends apps, with this one in hand. */
  const upload = (what: InHand) => { handOn(what); router.push('/upload'); };
  if (shown) {
    const { project, note, app } = shown;
    const close = () => history.go(from.current - historyIndex());
    return (
      <ProjectBoundary again="Open another file" onReset={close}>
        <Explorer address="private" project={project} title={titleOf(project)} note={note}
          more={app && (project.target.appKind === 'electron' || project.target.appKind === 'javascript') && (
            <div className="about__more">
              <p>Your browser made this map by itself. <a href={REA_REPO_URL}>REA</a> takes a few minutes and goes further: it also reads the packages inside, and how every file loads the others.</p>
              <button type="button" className="btn btn--small" onClick={() => upload({ folder: null, files: [], found: app, deeper: true })}>Upload it for REA to read</button>
            </div>
          )}
          actions={<>
            {app && <button type="button" className="btn btn--small" onClick={() => saveProject(project)}>Save map</button>}
            <button type="button" className={`btn btn--small${app ? ' bar__extra' : ''}`} onClick={close}>{app ? 'Another app' : 'Open another'}</button>
          </>} />
      </ProjectBoundary>
    );
  }
  if (work) {
    return (
      <Page here="open">
        <h1>Reading your app</h1>
        <p className="upload__name code">{work.name}</p>
        <p className="page__lead" role="status">Your browser is reading it, right here. Nothing is uploaded.</p>
        <progress className="meter" {...(work.share === null ? {} : { value: work.share })} max={1} aria-label="Code read" />
        <div className="go"><button type="button" className="btn" onClick={stop}>Stop</button></div>
      </Page>
    );
  }
  return (
    <Page here="open">
      <h1>Open a map</h1>
      <p className="page__lead">Drop a map here that you saved, or that REA made on your own computer. An app works just as well: your browser reads it by itself. Nothing is sent anywhere.</p>
      <label className={`drop${over ? ' is-over' : ''}`}>
        <input ref={picker} id="map-file" type="file" multiple onChange={(e) => { void open({ folder: null, files: [...e.target.files ?? []] }); e.target.value = ''; }} />
        <span className="drop__title">Drop a map or an app here</span>
        <span className="drop__hint">Or click to choose a file.</span>
      </label>
      {problem && (
        <div className="notice notice--bad upload__problem" role="alert">
          <p>{problem.message}</p>
          {problem.offer && <div className="row"><button type="button" className="btn btn--small" onClick={() => upload(problem.offer!)}>Upload it instead</button></div>}
        </div>
      )}

      <h2>What your browser can read</h2>
      <dl className="reads">
        <div><dt>Finished maps</dt><dd>The <span className="code">.studio.json</span> that this site saves, and the <span className="code">.rea.json</span> that REA writes.</dd></div>
        <div><dt>Electron apps</dt><dd>Discord, Slack, Notion, Obsidian, VS Code and thousands more. Their code is in a file called <span className="code">app.asar</span>, or a folder called <span className="code">app</span>, inside <span className="code">resources</span>.</dd></div>
        <div><dt>.NET programs</dt><dd>An <span className="code">.exe</span> or <span className="code">.dll</span>, also ones packed into a single file.</dd></div>
        <div><dt>Windows, Linux and Mac programs</dt><dd>For Intel, AMD and 64-bit ARM processors. Excel’s 80 MB take about five seconds.</dd></div>
        <div><dt>Android apps</dt><dd>An <span className="code">.apk</span>, or the <span className="code">.apks</span>, <span className="code">.xapk</span> or <span className="code">.apkm</span> file that holds one. YouTube takes about three seconds.</dd></div>
      </dl>
      <p>For a desktop app, the easiest way is to drop its whole folder: the right file is found for you. There’s also <a href="/upload#where-title">step-by-step help for finding it</a>.</p>
      <p className="muted">Asking the open map a question is the one thing that can send something: when the map itself has no answer, the page asks you first.</p>

      <h2 id="rea">With REA, on your own computer</h2>
      <p><a href={REA_REPO_URL}>REA</a> is the full analyzer. It takes minutes rather than seconds, and it also reads what your browser can’t: the packages inside an Electron app, programs for uncommon processors, and websites. It only reads an app and never starts it.</p>
      <ol className="numbered">
        <li>
          Get this project’s tool once. You need Git and <a href="https://nodejs.org">Node.js</a> 24 (24.22.1 or newer) or 26 (26.12.1 or newer).
          <CopyLine text={`git clone ${REPO_URL}`} label="the download command" />
          <CopyLine text="cd REA-For-Web" label="the command that opens the folder" />
          <CopyLine text="npm ci --ignore-scripts" label="the install command" />
        </li>
        <li>
          Point it at an app.
          <CopyLine text={'npm run analyze -w rea-studio -- "path/to/app.asar"'} label="the analyze command" />
        </li>
        <li>It writes <span className="code">app.studio.json</span> in the REA-For-Web folder. Drop that on the green box above.</li>
      </ol>
      <p className="muted">If Windows says that running scripts is disabled, type <span className="code">npm.cmd</span> instead of <span className="code">npm</span>. REA is a large download the first time.</p>

      <h2>What the command can read</h2>
      <dl className="reads">
        <div><dt>Electron, JavaScript and .NET</dt><dd>An <span className="code">.asar</span> file, an unpacked app folder, an <span className="code">.exe</span> or a <span className="code">.dll</span>. Nothing else to install.</dd></div>
        <div><dt>Native programs</dt><dd>Windows, Linux or Mac. Needs <a href="https://ghidra-sre.org">Ghidra</a> 12.2 and JDK 25, with <span className="code">GHIDRA_INSTALL_DIR</span> set to Ghidra’s folder. Linux and Mac programs can’t be read on Windows.</dd></div>
        <div><dt>Android apps</dt><dd>An <span className="code">.apk</span>. Needs a full JDK 17 or newer and <a href="https://github.com/1013503897/jadx-headless-mcp/releases/tag/v0.8.0">jadx-headless-mcp</a> 0.8.0, with <span className="code">REA_JADX_MCP_JAR</span> set to its JAR file.</dd></div>
        <div><dt>Websites</dt><dd>An <span className="code">https://</span> address. It opens in a fresh, hidden Chrome, so the page does run there.</dd></div>
      </dl>
      <p>More in the <a href={`${REPO_URL}/blob/main/apps/cli/README.md`}>command’s own guide</a>.</p>

      <h2>With REA alone</h2>
      <p>REA can also be run by itself on an Electron app. Drop the file it writes on the green box, together with <span className="code">app.asar</span> if you want to see the code:</p>
      <CopyLine text={'npx rea-agents@7.2.0 analyze-javascript-application "path/to/app.asar" --detail summary --evidence_output my-app.rea.json --no-retain'} label="the command" />
    </Page>
  );
}
