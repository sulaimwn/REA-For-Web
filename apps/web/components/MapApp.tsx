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

/** A map that's open. `id` is in the browser's history, and `at` is the place there that it was opened from. */
interface Shown { id: number; made: Opened; at: number; /** The map of the app that this is a file of. */ within: Shown | null }
let ids = 0;
const mapInHistory = (): number | null => { const id: unknown = history.state?.reaMap; return typeof id === 'number' ? id : null; };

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

/** Whoever throws a plain Error wrote it for people to read. The browser's own have names of their own. */
const wordsFor = (e: unknown): string => (e instanceof NotThere ? notThere().message : e instanceof Error && !(e instanceof DOMException) && !/^(?:Type|Range|Syntax|Reference)Error$/u.test(e.name) && e.message ? e.message : 'Your browser couldn’t read that. If the app is running, close it, or copy the file somewhere else first.');

/** The maps that were open when this tab went on to another page of the site: Back leads to them again. */
let left: { here: string; maps: ReadonlyMap<number, Shown> } | null = null;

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
  /** The map in sight. Back leads from it to where it was opened, and Forward to it again. */
  const [shown, setShown] = useState<Shown | null>(null);
  const maps = useRef(new Map<number, Shown>());
  /** Why a file of the open app has no map. */
  const [trouble, setTrouble] = useState<string | null>(null);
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
  const closed = useRef(false);
  const picker = useRef<HTMLInputElement>(null);
  const folderPicker = useRef<HTMLInputElement>(null);
  const place = useRef<HTMLElement>(null);

  const show = useCallback((made: Opened, within: Shown | null = null) => {
    const next: Shown = { id: ++ids, made, at: historyIndex(), within };
    history.pushState({ reaView: next.at + 1, reaMap: next.id }, '');
    maps.current.set(next.id, next);
    left = { here, maps: maps.current };
    setPicked(null);
    setTrouble(null);
    setShown(next);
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
      const { isPlain, look, mapOf, openAtOnce, ReadHereError, whyNot } = await opening();
      try {
        let made = 'again' in given ? null : await openAtOnce(given, how);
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
      setProblem(e instanceof NotThere ? notThere() : { message: wordsFor(e) });
    } finally {
      if (isMine()) { busy.current = null; setLooking(null); setReading(null); }
    }
  }, [show]);
  const stop = () => { busy.current?.abort(); busy.current = null; setLooking(null); setReading(null); };
  /** One file of an open app, as a map of its own. */
  const openFile = async (outer: Shown, path: string) => {
    busy.current?.abort();
    const abort = new AbortController();
    busy.current = abort;
    const isMine = () => busy.current === abort;
    const name = path.split('/').at(-1)!;
    setTrouble(null);
    setReading({ name, share: null });
    try {
      const { openInside } = await opening();
      const made = await openInside(outer.made.app!, path, { signal: abort.signal, onShare: (share) => { if (isMine()) setReading({ name, share }); } });
      if (isMine()) show(made, outer);
    } catch (e) {
      if (isMine()) setTrouble(wordsFor(e));
    } finally {
      if (isMine()) { busy.current = null; setReading(null); }
    }
  };

  const over = useDrop((what) => { if (!shown && !sending) void run(what); });
  useEffect(() => setFolders('webkitdirectory' in HTMLInputElement.prototype), []);
  useEffect(() => {
    // An app that was dropped on another page of this site, or picked before this script had loaded.
    const [given, input] = [takeOver(), picker.current];
    if (given && 'lost' in given) setProblem({ message: `The site was just updated, and ${given.lost} got lost on the way here. Drop it once more.` });
    else if (given) void run(given);
    else if (input?.files?.length) { void run({ folder: null, files: [...input.files] }); input.value = ''; }
    else if (left?.here === here) { const [id, before] = [mapInHistory(), left.maps]; if (id !== null && before.has(id)) { maps.current = new Map(before); setShown(before.get(id)!); void explorer(); } }
    return () => { busy.current?.abort(); busy.current = null; };
  }, [here, run]);
  // Once the page is at rest, everything that reading may need is fetched, so the first map is quick, and works offline.
  useEffect(() => {
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    let on = true;
    const later = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 1_500));
    later(() => { if (on) void Promise.all([opening().then((m) => m.getReady()), explorer(), import('./explorer/ChangesView')]).then(() => { if (on) setIsReady(true); }, () => { /* said when it's needed */ }); });
    return () => { on = false; };
  }, []);
  useEffect(() => {
    const moved = () => { const id = mapInHistory(); setTrouble(null); setShown((was) => { const now = (id === null ? null : maps.current.get(id)) ?? null; if (was && !now) closed.current = true; return now; }); };
    window.addEventListener('popstate', moved);
    return () => window.removeEventListener('popstate', moved);
  }, []);

  const title = reading ? `Reading ${reading.name}…` : shown ? shown.made.title : null;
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
    if (isReading !== wasReading.current && (isReading || !shown)) (isReading ? first.current : picker.current)?.focus({ preventScroll: true });
    wasReading.current = isReading;
  }, [isReading, shown]);
  // What was pressed is gone once the sending starts, and again when it ends without a map.
  const wasSending = useRef(false);
  useEffect(() => {
    if (sending !== wasSending.current) place.current?.focus({ preventScroll: sending });
    wasSending.current = sending;
  }, [sending]);

  /** To where a map was opened: of the outermost one, the page itself. */
  const leave = (map: Shown) => history.go(map.at - historyIndex());
  const close = () => { let first = shown; while (first?.within) first = first.within; if (first) leave(first); };
  /** On to REA: here, or on the page that sends apps. */
  const forRea = (app: Picked['app']) => {
    const given: InHand = { folder: null, files: [], found: app, deeper: true };
    if (api === undefined) { handOn(given); router.push('/upload'); return; }
    if (shown) close();
    void run(given);
  };

  if (shown && !reading) {
    const { project, title: name, note, app, hearsay, other = null } = shown.made;
    const { within } = shown;
    return (
      <ProjectBoundary key={shown.id} again={app ? 'Map another app' : 'Open another file'} isOurs={app !== null} onReset={close}>
        <Suspense fallback={null}>
          <Explorer address="private" project={project} title={name} note={note} hearsay={hearsay} app={app?.file ?? null} other={other} beside={app?.older ?? null} trouble={trouble}
            within={within && { title: within.made.title, onBack: () => leave(shown) }} onFile={app ? (path) => void openFile(shown, path) : null}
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
      <h1 ref={first} tabIndex={-1}>{shown ? 'Reading a file of it' : 'Reading your app'}</h1>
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
            <p>Two versions of one app? {isPhone ? 'Pick' : 'Drop'} both at once and see what changed between them.</p>
          </>
        )}
        <div id="upload-found" aria-live="polite">
          {picked && (
            <About key={picked.app.file.name} picked={picked} api={api} publicSiteKey={publicSiteKey} sending={sending} onWork={setSending} forRea={() => forRea(picked.app)}
              anyway={() => { const before = [...maps.current.values()].find((m) => m.made.app?.file === picked.app.file); if (before) show(before.made); else void run({ again: { ...picked, deeper: false } }); }}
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
