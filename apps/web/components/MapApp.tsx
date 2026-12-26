'use client';

// Where an app or a finished map comes in, picked or dropped. This browser looks at it, reads it and draws the map, right
// here on this page. Only an app that it can't read, or that a visitor wants REA to read as well, goes to the server.
import { useRouter } from 'next/navigation';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { handOn, nameOf, pickedFolder, takeOver, type InHand } from '../lib/dropped';
import type { Opened, Picked } from '../lib/open-app';
import { saveProject } from '../lib/save-project';
import { megabytes } from '../lib/sizes';
import { ProjectBoundary } from './ProjectBoundary';
import { Page, REA_REPO_URL } from './site/Chrome';
import { showGuide } from './site/WhereToFind';
import { useDrop } from './useDrop';
import { historyIndex } from './useView';

/** Loading a part of the site that's only needed now. After a new release, or without a connection, it isn't there. */
class NotThere extends Error {}
const part = <T,>(load: () => Promise<T>): Promise<T> => load().catch(() => { throw new NotThere(); });
const opening = () => part(() => import('../lib/open-app'));
const explorer = () => import('./explorer/Explorer');
const Explorer = lazy(() => explorer().then((m) => ({ default: m.Explorer })));
const SendToRea = lazy(() => import('./SendToRea').then((m) => ({ default: m.SendToRea })));

interface Problem { message: string; reload?: boolean }
const notThere = (): Problem => ({
  message: navigator.onLine ? 'The site was updated since you opened this page. Reload it, then pick the app again.' : 'You’re offline, and the part of this page that reads apps hadn’t arrived yet. Connect once and reload the page. From then on it works without a connection.',
  reload: navigator.onLine,
});

/** The map that was open when this tab went on to another page of the site: Back leads to it again. */
let left: { here: string; at: number; made: Opened } | null = null;

interface Props {
  here: 'upload' | 'open';
  /** Where apps are sent: the server's address, empty for this site, null for nowhere. Left out where another page does that. */
  api?: string | null;
  publicSiteKey?: string | undefined;
  /** The page is on an Android phone or tablet, where an app is a file and never a folder. */
  isPhone?: boolean;
  /** The page's own words, above the box and below it. */
  heading: ReactNode;
  children: ReactNode;
}

export function MapApp({ here, api, publicSiteKey, isPhone = false, heading, children }: Props) {
  const router = useRouter();
  const [opened, setOpened] = useState<Opened | null>(null);
  /** Back leads from a map to the page it was opened on, and Forward to the map again. */
  const [inside, setInside] = useState(false);
  const [looking, setLooking] = useState<string | null>(null);
  const [reading, setReading] = useState<{ name: string; share: number | null } | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [sending, setSending] = useState(false);
  /** Everything for reading and drawing is here, so the connection isn't needed any more. */
  const [isReady, setIsReady] = useState(false);
  /** Some phones can't pick a folder. The button is there from the start, so nothing on the page moves for everyone else. */
  const [folders, setFolders] = useState(true);
  const busy = useRef<AbortController | null>(null);
  /** The browser's place in history when a map was opened. */
  const from = useRef(0);
  const closed = useRef(false);
  const picker = useRef<HTMLInputElement>(null);
  const folderPicker = useRef<HTMLInputElement>(null);
  const place = useRef<HTMLElement>(null);

  const show = useCallback((made: Opened) => {
    from.current = historyIndex();
    history.pushState({ reaView: from.current + 1 }, '');
    left = { here, at: from.current, made };
    setPicked(null);
    setOpened(made);
    setInside(true);
    window.scrollTo(0, 0);
  }, [here]);

  /** `anyway`: whoever picked it has read what's said about it, and wants the map all the same. */
  const run = useCallback(async (given: InHand | { again: Picked }) => {
    if ('files' in given && !given.folder && !given.found && !given.files.length) return;
    busy.current?.abort();
    const abort = new AbortController();
    busy.current = abort;
    const isMine = () => busy.current === abort;
    const name = 'again' in given ? given.again.name : nameOf(given);
    const how = { signal: abort.signal, onShare: (share: number) => { if (isMine()) setReading({ name, share }); } };
    let what: Picked | null = null;
    setProblem(null);
    setPicked(null);
    setLooking(name);
    try {
      const { isPlain, look, mapOf, openMap, openPair, ReadHereError, whyNot } = await opening();
      try {
        let made = 'again' in given ? null : await openMap(given, how);
        const two = !made && 'files' in given && !given.folder && !given.found ? given.files : [];
        if (two.length === 2) { setReading({ name, share: null }); made = await openPair([two[0]!, two[1]!], how); }
        if (!made) {
          what = 'again' in given ? given.again : await look(given, abort.signal);
          if (!isMine()) return;
          if (!isPlain(what) && !('again' in given)) { setPicked(what); return; }
          setReading({ name, share: null });
          made = await mapOf(what, how);
        }
        await part(explorer);
        if (isMine()) show(made);
      } catch (e) {
        if (!(e instanceof ReadHereError)) throw e;
        const stuck = whyNot(e.problem);
        if (!isMine() || e.problem === 'stopped') return;
        if (stuck && what) setPicked({ ...what, stuck });
        else setProblem(e.problem === 'not-loaded' ? notThere() : { message: 'This map wasn’t made from this app. An app that updates itself can change between the two: make the map again, then open both.' });
      }
    } catch (e) {
      if (!isMine()) return;
      // Whoever throws a plain Error wrote it for people to read. The browser's own have names of their own.
      setProblem(e instanceof NotThere ? notThere() : { message: e instanceof Error && !(e instanceof DOMException) && !/^(?:Type|Range|Syntax|Reference)Error$/u.test(e.name) && e.message ? e.message : 'Your browser couldn’t read that. If the app is running, close it, or copy the file somewhere else first.' });
    } finally {
      if (isMine()) { busy.current = null; setLooking(null); setReading(null); }
    }
  }, [show]);
  const stop = () => { busy.current?.abort(); busy.current = null; setLooking(null); setReading(null); };

  const over = useDrop((what) => { if (!inside && !sending) void run(what); });
  useEffect(() => setFolders('webkitdirectory' in HTMLInputElement.prototype), []);
  useEffect(() => {
    // An app that was dropped on another page of this site, or picked before this script had loaded.
    const [given, input] = [takeOver(), picker.current];
    if (given && 'lost' in given) setProblem({ message: `The site was just updated, and ${given.lost} got lost on the way here. Drop it once more.` });
    else if (given) void run(given);
    else if (input?.files?.length) { void run({ folder: null, files: [...input.files] }); input.value = ''; }
    else if (left?.here === here && historyIndex() > left.at) { from.current = left.at; setOpened(left.made); setInside(true); void explorer(); }
    return () => { busy.current?.abort(); busy.current = null; };
  }, [here, run]);
  // Once the page is at rest, everything that reading may need is fetched, so the first map is quick, and works offline.
  useEffect(() => {
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    let on = true;
    const later = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 1_500));
    later(() => { if (on) void Promise.all([opening().then((m) => m.getReady()), explorer()]).then(() => { if (on) setIsReady(true); }, () => { /* said when it's needed */ }); });
    return () => { on = false; };
  }, []);
  useEffect(() => {
    const moved = () => setInside((was) => { const now = historyIndex() > from.current; if (was && !now) closed.current = true; return now; });
    window.addEventListener('popstate', moved);
    return () => window.removeEventListener('popstate', moved);
  }, []);

  const shown = inside ? opened : null;
  const title = shown ? shown.title : reading ? `Reading ${reading.name}…` : null;
  useEffect(() => {
    if (!title) return;
    const before = document.title;
    document.title = `${title} | REA for Web`;
    return () => { document.title = before; };
  }, [title]);
  useEffect(() => {
    if (shown || !closed.current) return;
    closed.current = false;
    window.scrollTo(0, 0);
    picker.current?.focus({ preventScroll: true });
  }, [shown]);
  // The page turns into another one when the reading starts, and back when it ends without a map.
  const first = useRef<HTMLHeadingElement>(null);
  const wasReading = useRef(false);
  const isReading = reading !== null;
  useEffect(() => {
    if (isReading !== wasReading.current && !shown) (isReading ? first.current : picker.current)?.focus({ preventScroll: true });
    wasReading.current = isReading;
  }, [isReading, shown]);
  // What was pressed is gone once the sending starts, and again when it ends without a map.
  const wasSending = useRef(false);
  useEffect(() => {
    if (sending !== wasSending.current) place.current?.focus({ preventScroll: sending });
    wasSending.current = sending;
  }, [sending]);

  const close = () => history.go(from.current - historyIndex());
  /** On to REA: here, or on the page that sends apps. */
  const forRea = (app: Picked['app']) => {
    const given: InHand = { folder: null, files: [], found: app, deeper: true };
    if (api === undefined) { handOn(given); router.push('/upload'); return; }
    if (inside) close();
    void run(given);
  };

  if (shown) {
    const { project, note, app } = shown;
    return (
      <ProjectBoundary again={app ? 'Map another app' : 'Open another file'} isOurs={app !== null} onReset={close}>
        <Suspense fallback={null}>
          <Explorer address="private" project={project} title={shown.title} note={note} hearsay={shown.hearsay} other={shown.other ?? null}
            beside={app?.older ? { version: app.older.version, take: async () => ({ folder: null, files: [], found: await app.older!.take() }) } : null}
            more={app && api !== null && (project.target.appKind === 'electron' || project.target.appKind === 'javascript') && (
              <div className="about__more">
                <p>Your browser made this map by itself. <a href={REA_REPO_URL}>REA</a> takes a few minutes and goes further: it also reads the packages inside, and how every file loads the others.</p>
                <button type="button" className="btn btn--small" onClick={() => forRea(app)}>Upload it for REA to read</button>
              </div>
            )}
            actions={<>
              {app && <button type="button" className="btn btn--small" onClick={() => saveProject(project)}>Save map</button>}
              <button type="button" className={`btn btn--small${app ? ' bar__extra' : ''}`} onClick={close}>{app ? 'Another app' : 'Open another'}</button>
            </>} />
        </Suspense>
      </ProjectBoundary>
    );
  }
  if (reading) return (
    <Page here={here}>
      <h1 ref={first} tabIndex={-1}>Reading your app</h1>
      <p className="upload__name code">{reading.name}</p>
      <p className="page__lead" role="status">Your browser is reading it, right here. Nothing is uploaded.</p>
      <progress className="meter" {...(reading.share === null ? {} : { value: reading.share })} max={1} aria-label="Code read" />
      <div className="go"><button type="button" className="btn" onClick={stop}>Stop</button></div>
    </Page>
  );

  const pick = () => picker.current?.click();
  const forApps = here === 'upload';
  return (
    <Page here={here}>
      {picked?.deeper ? (
        <>
          <h1>Have REA read it</h1>
          <p className="page__lead">REA reads apps on our server, so this one has to be uploaded. The file is deleted right after, and it’s never run.</p>
        </>
      ) : heading}
      <section aria-label={sending ? `Uploading ${picked?.name}` : forApps ? 'Pick an app' : 'Pick a map or an app'} tabIndex={-1} ref={place} className="upload">
        {!sending && (
          <label className={`drop${over ? ' is-over' : ''}`}>
            {/* No "accept": Mac and Linux programs have no ending, and a word on a wrong pick helps more than a greyed-out file. */}
            <input ref={picker} id={forApps ? 'app-file' : 'map-file'} type="file" multiple aria-describedby="upload-found" onChange={(e) => { void run({ folder: null, files: [...e.target.files ?? []] }); e.target.value = ''; }} />
            <span className={`drop__title${picked || looking ? ' code' : ''}`}>{looking ?? picked?.name ?? (!forApps ? 'Drop a map or an app here' : isPhone ? 'Tap to pick an app' : 'Drop an app here')}</span>
            <span className="drop__hint">{looking ? 'Having a look at it…' : picked ? `${megabytes(picked.app.file.size)}. Click to pick a different file` : !forApps ? 'Or click to choose a file.' : isPhone ? 'An .apk, .apks, .xapk or .apkm file.' : 'For a desktop app, its whole folder is best. Or click to pick a file.'}</span>
          </label>
        )}
        {!sending && !picked?.deeper && (
          <>
            {forApps && folders && !isPhone && (
              <p className="upload__folder">
                <button type="button" className="btn btn--small" onClick={() => folderPicker.current?.click()}>Pick a folder</button>
                <span className="muted small">Your browser will ask if it may upload the folder. That only lets this page look inside it.</span>
                <input ref={folderPicker} type="file" hidden {...{ webkitdirectory: '' }} onChange={(e) => { const folder = pickedFolder(e.target.files ?? []); if (folder) void run({ folder, files: [] }); e.target.value = ''; }} />
              </p>
            )}
            <p className="upload__limits">Nothing is sent anywhere unless you ask for it. <span className={isReady ? undefined : 'is-coming'}>See for yourself: go offline now, and it still works.</span></p>
          </>
        )}
        <div id="upload-found" aria-live="polite">
          {picked && (
            <About key={picked.app.file.name} picked={picked} api={api} publicSiteKey={publicSiteKey} sending={sending} onWork={setSending} forRea={() => forRea(picked.app)}
              anyway={() => { if (left?.made.app && left.made.app.file === picked.app.file) show(left.made); else void run({ again: { ...picked, deeper: false } }); }}
              fix={(file) => void run({ folder: null, files: [], found: { file, missing: [], prepared: true } })} onProblem={setProblem} pick={pick} pickFolder={forApps && folders && !isPhone ? () => folderPicker.current?.click() : undefined} guides={forApps} />
          )}
        </div>
        {problem && !sending && (
          <div className="notice notice--bad upload__problem" role="alert">
            <p>{problem.message}</p>
            {problem.reload && <div className="row"><button type="button" className="btn btn--small" onClick={() => location.reload()}>Reload the page</button></div>}
          </div>
        )}
      </section>
      {!sending && children}
    </Page>
  );
}

/** What was picked, when there's something to say about it before a map, or instead of one. */
function About({ picked, api, publicSiteKey, sending, onWork, forRea, anyway, fix, onProblem, pick, pickFolder, guides }: {
  picked: Picked; api: string | null | undefined; publicSiteKey: string | undefined; sending: boolean; onWork: (working: boolean) => void; forRea: () => void;
  anyway: () => void; fix: (file: File) => void; onProblem: (problem: Problem) => void; pick: () => void; pickFolder: (() => void) | undefined; guides: boolean;
}) {
  const { app, what, stuck, deeper } = picked;
  const said = stuck ?? what;
  /** The server knows the same kinds of file, apart from Android apps in several parts. */
  const isForRea = (deeper || stuck?.rea) && !/^(?:aab|apk-parts)$/u.test(what.id);
  const canMap = !stuck && (what.verdict === 'warn' || deeper);
  const other = (
    <>
      {canMap && <button type="button" className={`btn${isForRea ? '' : ' btn--main'}`} onClick={anyway}>{deeper ? 'See the map my browser makes' : 'Map it anyway'}</button>}
      {!deeper && what.verdict !== 'fixable' && <button type="button" className={`btn${canMap || isForRea || (what.help === 'folder' && pickFolder) ? '' : ' btn--main'}`} onClick={pick}>Pick another file</button>}
      {what.help && !['map', 'folder', 'local'].includes(what.help) && !deeper && (guides ? <button type="button" className="act" onClick={() => showGuide(what.help!)}>Show me where to find it</button> : <a href="/upload#where-title">Where to find it</a>)}
      {!what.help && !deeper && (stuck ? !stuck.rea : what.verdict === 'stop') && <a href={guides ? '#where-title' : '/upload#where-title'}>Where to find an app’s file</a>}
    </>
  );
  return (
    <div className={`found found--${stuck ? 'stop' : what.verdict}`}>
      {!sending && (
        <>
          <h2>{said.title}</h2>
          <p>{said.message}</p>
          {app.missing.length > 0 && <p>The app lists {app.missing.length === 1 ? 'a file that wasn’t' : `${app.missing.length} files that weren’t`} in the folder, so the map can’t show {app.missing.length === 1 ? 'it' : 'them'}: <span className="code">{app.missing.slice(0, 3).join(', ')}{app.missing.length > 3 && '…'}</span></p>}
        </>
      )}
      {isForRea && typeof api === 'string' ? <Suspense fallback={null}><SendToRea api={api} publicSiteKey={publicSiteKey} picked={picked} onWork={onWork}>{other}</SendToRea></Suspense> : (
        <>
          {isForRea && api === null && <p className="muted">Uploads are closed on this copy of the site. You can <a href="/open#rea">run REA on your own computer</a> instead.</p>}
          <div className="go">
            {isForRea && api === undefined && <button type="button" className="btn btn--main" onClick={forRea}>Upload it for REA to read</button>}
            {!stuck && what.verdict === 'fixable' && what.fixes?.map(({ label, run }, i) => <button key={`${i} ${label}`} type="button" className={`btn${i === 0 && what.id !== 'several' ? ' btn--main' : ''}`} onClick={() => void run().then(fix, (e: unknown) => onProblem({ message: e instanceof Error ? e.message : 'That didn’t work. Unpack it first, then pick the app’s own file.' }))}>{label}</button>)}
            {what.help === 'folder' && pickFolder && <button type="button" className="btn btn--main" onClick={pickFolder}>Pick its folder</button>}
            {other}
          </div>
        </>
      )}
    </div>
  );
}
