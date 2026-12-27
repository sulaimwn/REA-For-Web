'use client';

// Where an app or a finished map comes in, picked or dropped. This browser looks at it, reads it and draws the map, right
// here on this page. Only an app that it can't read, or that a visitor wants REA to read as well, goes to the server.
import { useRouter } from 'next/navigation';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { handOn, nameOf, pickedFolder, takeOver, type InHand } from '../lib/dropped';
import type { Choice, Found } from '../lib/app-in-folder';
import type { Picked } from '../lib/open-app';
import { saveProject } from '../lib/save-project';
import { megabytes } from '../lib/sizes';
import { ProjectBoundary } from './ProjectBoundary';
import { Page, REA_REPO_URL } from './site/Chrome';
import { showGuide } from './site/WhereToFind';
import { useDrop } from './useDrop';
import { useMaps, type Shown } from './useMaps';

/** Loading a part of the site that's only needed now. After a new release, or without a connection, it isn't there. */
class NotThere extends Error {}
const part = <T,>(load: () => Promise<T>): Promise<T> => load().catch(() => { throw new NotThere(); });
const opening = () => part(() => import('../lib/open-app'));
const explorer = () => import('./explorer/Explorer');
const Explorer = lazy(() => explorer().then((m) => ({ default: m.Explorer })));
const SendToRea = lazy(() => import('./SendToRea').then((m) => ({ default: m.SendToRea })));
const Extensions = lazy(() => import('./Extensions').then((m) => ({ default: m.Extensions })));

interface Problem { message: string; reload?: boolean }
const notThere = (): Problem => ({
  message: navigator.onLine ? 'The site was updated since you opened this page. Reload it, then pick the app again.' : 'You’re offline, and the part of this page that reads apps hadn’t arrived yet. Connect once and reload the page. From then on it works without a connection.',
  reload: navigator.onLine,
});

/** Whoever throws a plain Error wrote it for people to read. The browser's own have names of their own. */
const wordsFor = (e: unknown): string => (e instanceof NotThere ? notThere().message : e instanceof Error && !(e instanceof DOMException) && !/^(?:Type|Range|Syntax|Reference)Error$/u.test(e.name) && e.message ? e.message : 'Your browser couldn’t read that. If the app is running, close it, or copy the file somewhere else first.');

interface Reading { name: string; share: number | null }
/** A folder with more in it than this takes a while, so its progress is shown, and a way to stop. */
const MANY_SEEN = 2_000;

interface Props {
  here: 'upload' | 'open';
  /** Where apps are sent: the server's address, empty for this site, null for nowhere. Left out where another page does that. */
  api?: string | null;
  publicSiteKey?: string | undefined;
  /** The page is on a phone or a tablet, where an app is a file and never a folder. `isApple`: one that keeps its own apps' files to itself. */
  isPhone?: boolean;
  isApple?: boolean;
  /** The page's own words, above the box and below it. */
  heading: ReactNode;
  children: ReactNode;
}

export function MapApp({ here, api, publicSiteKey, isPhone = false, isApple = false, heading, children }: Props) {
  const router = useRouter();
  /** `seen`: how many files and folders of a big folder were looked at so far. `unpacked`: how much of an installer is unpacked. */
  const [looking, setLooking] = useState<{ name: string; seen: number; unpacked?: number } | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  /** The same for one file of the app that's open. Its map stays in sight meanwhile. `trouble`: why there's none of this file. */
  const [inner, setInner] = useState<(Reading & { trouble?: string }) | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  /** Several apps that came as one. They're there to pick another one of when the map of one is closed. */
  const [several, setSeveral] = useState<Picked | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** An app on its way to the server, or the page where its map will be. It goes on while its map from here is looked at. */
  const [sending, setSending] = useState<{ app: File; job: string | null } | null>(null);
  /** Everything for reading and drawing is here, so the connection isn't needed any more. */
  const [isReady, setIsReady] = useState(false);
  /** Some phones can't pick a folder. The button is there from the start, so nothing on the page moves for everyone else. */
  const [folders, setFolders] = useState(true);
  const busy = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const folderPicker = useRef<HTMLInputElement>(null);
  const place = useRef<HTMLElement>(null);

  const stop = useCallback(() => { busy.current?.abort(); busy.current = null; setLooking(null); setReading(null); setInner(null); }, []);
  const { shown, isGone, go, open, leave, known } = useMaps(stop);

  /** `again`: whoever picked it has read what's said about it, and wants the map all the same. `isOneOf`: it's one of several that came as one. */
  const run = useCallback(async (given: InHand | { again: Picked }, isOneOf = false) => {
    if ('files' in given && !given.folder && !given.found && !given.files.length) return;
    busy.current?.abort();
    const abort = new AbortController();
    busy.current = abort;
    const isMine = () => busy.current === abort;
    const name = 'again' in given ? given.again.called : nameOf(given);
    const how = { signal: abort.signal, onShare: (share: number) => { if (isMine()) setReading({ name, share }); }, onSeen: (seen: number) => { if (isMine()) setLooking({ name, seen }); }, onUnpack: (unpacked: number) => { if (isMine()) setLooking({ name, seen: 0, unpacked }); } };
    let what: Picked | null = null;
    setProblem(null);
    setPicked(null);
    if (!isOneOf) setSeveral(null);
    setLooking({ name, seen: 0 });
    try {
      const { isPlain, look, mapOf, openAtOnce, ReadHereError, whyNot } = await opening();
      try {
        let made = 'again' in given ? null : await openAtOnce(given, how);
        if (!made) {
          what = 'again' in given ? given.again : await look(given, how);
          if (!isMine()) return;
          if (!isPlain(what) && !('again' in given)) { (what.which ? setSeveral : setPicked)(what); return; }
          setReading({ name: what.called, share: null });
          made = await mapOf(what, how);
        }
        await part(explorer);
        if (isMine()) open(made);
      } catch (e) {
        if (!(e instanceof ReadHereError)) throw e;
        const stuck = whyNot(e.problem);
        if (!isMine() || e.problem === 'stopped') return;
        if (stuck && what) setPicked({ ...what, stuck });
        else setProblem(e.problem === 'not-loaded' ? notThere() : { message: e.message });
      }
    } catch (e) {
      if (!isMine()) return;
      setProblem(e instanceof NotThere ? notThere() : { message: wordsFor(e) });
    } finally {
      if (isMine()) { busy.current = null; setLooking(null); setReading(null); }
    }
  }, [open]);
  /** One of several. Its map may still be there from before. */
  const taken = useRef(new WeakMap<Choice, Found>());
  const pickOne = async (choice: Choice) => {
    stop();
    const abort = new AbortController();
    busy.current = abort;
    setProblem(null);
    setLooking({ name: choice.label, seen: 0 });
    try {
      const found = taken.current.get(choice) ?? { prepared: true, ...await choice.take() };
      if (busy.current !== abort) return;
      taken.current.set(choice, found);
      const before = known(found.file);
      if (before) { stop(); go(before); } else void run({ folder: null, files: [], found }, true);
    } catch (e) {
      if (busy.current === abort) { stop(); setProblem({ message: wordsFor(e) }); }
    }
  };
  /** One file of an open app, as a map of its own. */
  const openFile = async (outer: Shown, path: string) => {
    stop();
    const app = outer.made.app!;
    const before = known(app.file, { map: outer, path });
    if (before) { open(before.made, { map: outer, path }); return; }
    const abort = new AbortController();
    busy.current = abort;
    const isMine = () => busy.current === abort;
    const name = path.split('/').at(-1)!;
    setInner({ name, share: null });
    try {
      const { openInside } = await opening();
      const made = await openInside(app, path, { signal: abort.signal, onShare: (share) => { if (isMine()) setInner({ name, share }); } });
      if (isMine()) { setInner(null); open(made, { map: outer, path }); }
    } catch (e) {
      if (isMine()) setInner({ name, share: null, trouble: wordsFor(e) });
    } finally {
      if (isMine()) busy.current = null;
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
    return () => { busy.current?.abort(); busy.current = null; };
  }, [run]);
  // Once the page is at rest, everything that reading may need is fetched, so the first map is quick, and works offline.
  useEffect(() => {
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    let on = true;
    const later = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 1_500));
    later(() => { if (on) void Promise.all([opening().then((m) => m.getReady()), explorer().then((m) => m.loadRest())]).then(() => { if (on) setIsReady(true); }, () => { /* said when it's needed */ }); });
    return () => { on = false; };
  }, []);

  // Browsers keep titles in their history. The app's own name is there to find the tab by; the names of its files aren't.
  let outermost = shown;
  while (outermost?.within) outermost = outermost.within.map;
  const title = reading ? `Reading ${reading.name}…` : outermost?.made.title ?? null;
  useEffect(() => {
    if (!title) return;
    const [before, mine] = [document.title, `${title} | REA for Web`];
    document.title = mine;
    // Another page of the site has put its own there by now.
    return () => { if (document.title === mine) document.title = before; };
  }, [title]);
  // The page turns into another one when a map opens, when the reading starts, and back when either ends without a map.
  const first = useRef<HTMLHeadingElement>(null);
  const at = reading ? 'reading' : shown ? 'map' : 'page';
  const wasAt = useRef(at);
  useEffect(() => {
    if (at === wasAt.current) return;
    wasAt.current = at;
    if (at === 'map') return;
    if (at === 'page' && sending) { place.current?.focus({ preventScroll: true }); return; }
    // Zoomed far in, the site's header fills the window by itself.
    if (at === 'reading') first.current?.scrollIntoView({ block: 'start' }); else window.scrollTo(0, 0);
    (at === 'reading' ? first.current : picker.current)?.focus({ preventScroll: true });
  }, [at, sending]);
  // What was pressed is gone once the sending starts, and again when it ends without a map.
  const wasSending = useRef(false);
  const isSending = sending !== null;
  useEffect(() => {
    if (isSending !== wasSending.current) place.current?.focus({ preventScroll: isSending });
    wasSending.current = isSending;
  }, [isSending]);

  /** From a map to the page itself, for another app. */
  const close = () => go(null);
  /** On to REA: here, or on the page that sends apps. */
  const forRea = (app: Picked['app']) => {
    const given: InHand = { folder: null, files: [], found: app, deeper: true };
    if (api === undefined) { handOn(given); router.push('/upload'); return; }
    if (shown) close();
    void run(given);
  };
  const onSent = (job: string) => { if (shown) setSending((s) => s && { ...s, job }); else router.push(job); };
  const onSentLatest = useRef(onSent);
  useEffect(() => { onSentLatest.current = onSent; });

  const pick = () => picker.current?.click();
  const forApps = here === 'upload';
  const about = picked ?? several;
  return (
    <>
      {shown && <OpenMap key={shown.id} shown={shown} isOneOf={several !== null} canPickFolders={folders && !isPhone} onLeave={() => leave(shown)} onAnother={close} onFile={(path) => void openFile(shown, path)}
        more={<>
          {shown.made.app?.packages && (
            <div className="about__more">
              <p>The packages that npm installed for it came along, in <span className="code">node_modules</span>.</p>
              <button type="button" className="btn btn--small" onClick={() => { const folder = shown.made.app!.packages!; close(); void run({ folder, files: [] }); }}>See what its packages run when they’re installed</button>
            </div>
          )}
          {shown.made.app && api !== null && <ForRea app={shown.made.app} project={shown.made.project} sending={sending} onSend={forRea} onSee={close} onJob={(job) => router.push(job)} />}
        </>} />}
      {shown && inner && <Inner {...inner} onStop={stop} />}
      {/* While an app is being sent, this stays where it is, out of sight: it goes on behind the map. */}
      {(!shown || sending) && (
        <div className="under" hidden={shown !== null}>
          {reading ? (
            <Page here={here}>
              <h1 ref={first} tabIndex={-1}>Reading your app</h1>
              <p className="upload__name code">{reading.name}</p>
              <p className="page__lead" role="status">Your browser is reading it, right here. Nothing is uploaded.</p>
              <progress className="meter" {...(reading.share === null ? {} : { value: reading.share })} max={1} aria-label="Code read" />
              <div className="go"><button type="button" className="btn" onClick={stop}>Stop</button></div>
            </Page>
          ) : (
            <Page here={here}>
              {picked?.deeper ? (
                <>
                  <h1>Have REA read it</h1>
                  <p className="page__lead">REA reads apps on our server, so this one has to be uploaded. The file is deleted right after, and it’s never run.</p>
                </>
              ) : heading}
              {isGone && !about && !looking && <p className="notice upload__gone">The map that was open here is gone, because the page was loaded anew. Maps aren’t kept anywhere unless you save them. Pick the app again, or open a map that you saved.</p>}
              <section aria-label={sending ? `Uploading ${picked?.name}` : forApps ? 'Pick an app' : 'Pick a map or an app'} tabIndex={-1} ref={place} className="upload">
                {!sending && (
                  <label className={`drop${over ? ' is-over' : ''}`}>
                    {/* No "accept": Mac and Linux programs have no ending, and a word on a wrong pick helps more than a greyed-out file. */}
                    <input ref={picker} id={forApps ? 'app-file' : 'map-file'} type="file" multiple aria-describedby="upload-found" onChange={(e) => { void run({ folder: null, files: [...e.target.files ?? []] }); e.target.value = ''; }} />
                    <span className={`drop__title${about || looking ? ' code' : ''}`}>{looking?.name ?? about?.name ?? (!forApps ? 'Drop a map or an app here' : isPhone ? 'Tap to pick an app' : 'Drop an app here')}</span>
                    <span className="drop__hint">{looking?.unpacked !== undefined ? `Unpacking it, right here… ${Math.floor(looking.unpacked * 100)}%` : looking ? `Having a look at it…${looking.seen > MANY_SEEN ? ` ${looking.seen.toLocaleString('en-US')} files and folders so far.` : ''}` : !picked && several ? 'Click to pick a different file' : picked ? `${megabytes(picked.app.file.size)}. Click to pick a different file` : !forApps ? 'Or click to choose a file.' : isApple ? 'The file of an Android, Windows, Mac or Linux app.' : isPhone ? 'An .apk, .apks, .xapk or .apkm file.' : 'The installer you downloaded, or the folder it’s installed in. Or click to pick a file.'}</span>
                  </label>
                )}
                {looking && (looking.seen > MANY_SEEN || looking.unpacked !== undefined) && <p className="go"><button type="button" className="btn" onClick={stop}>Stop</button></p>}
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
                  {about && (
                    <About key={about.app.file.name} picked={about} api={api} publicSiteKey={publicSiteKey} sending={sending !== null} onWork={(on) => setSending(on ? { app: about.app.file, job: null } : null)} onSent={(job) => onSentLatest.current(job)} forRea={() => forRea(about.app)} onBack={picked && several ? () => setPicked(null) : undefined}
                      anyway={() => { const before = known(about.app.file); if (before) go(before); else void run({ again: { ...about, deeper: false } }, several !== null); }}
                      fix={(file) => void run({ folder: null, files: [], found: { file, missing: [], prepared: true } })} onWhich={(choice) => void pickOne(choice)} onProblem={setProblem} pick={pick} pickFolder={forApps && folders && !isPhone ? () => folderPicker.current?.click() : undefined} guides={forApps} />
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
          )}
        </div>
      )}
    </>
  );
}

/** A map in the place of the page. */
function OpenMap({ shown, isOneOf, canPickFolders, onLeave, onAnother, onFile, more }: { shown: Shown; isOneOf: boolean; canPickFolders: boolean; onLeave: () => void; onAnother: () => void; onFile: (path: string) => void; more: ReactNode }) {
  const { made: { project, title, note, app, hearsay, other = null, called, changed }, within } = shown;
  const outer = within?.map.made.title;
  return (
    <ProjectBoundary again={outer ? `Back to ${outer}` : app ? 'Map another app' : 'Open another file'} isOurs={app !== null} onReset={outer ? onLeave : onAnother}>
      <Suspense fallback={null}>
        <Explorer address="private" project={project} title={title} note={note} hearsay={hearsay} app={app?.file ?? null} called={called} changed={changed} other={other} beside={app?.older ?? null} canPickFolders={canPickFolders}
          within={outer ? { title: outer, onBack: onLeave } : null} onFile={app ? onFile : null} onAnother={onAnother} more={more}
          actions={<>
            {app && <button type="button" className="btn btn--small" onClick={() => saveProject(project)}>Save map</button>}
            <button type="button" className={`btn btn--small${app ? ' bar__extra' : ''}`} onClick={onAnother}>{isOneOf ? 'Back to the list' : app ? 'Another app' : 'Open another'}</button>
          </>} />
      </Suspense>
    </ProjectBoundary>
  );
}

/** What REA can add to a map that was made here, and how far it is with that. */
function ForRea({ app, project, sending, onSend, onSee, onJob }: { app: Picked['app']; project: Shown['made']['project']; sending: { app: File; job: string | null } | null; onSend: (app: Picked['app']) => void; onSee: () => void; onJob: (job: string) => void }) {
  if (sending) {
    const { job } = sending;
    if (sending.app !== app.file) return null;
    return (
      <div className="about__more" role="status">
        <p>{job ? 'It’s uploaded, and REA is about to read it.' : 'It’s on its way to REA, while you look around here.'}</p>
        {job ? <a className="btn btn--small" href={job} onClick={(e) => { if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); onJob(job); } }}>Go to its page</a> : <button type="button" className="btn btn--small" onClick={onSee}>See how far it is</button>}
      </div>
    );
  }
  if (project.target.appKind !== 'electron' && project.target.appKind !== 'javascript') return null;
  return (
    <div className="about__more">
      <p>Your browser made this map by itself. <a href={REA_REPO_URL}>REA</a> takes a few minutes and goes further: it also reads the packages inside, and how every file loads the others.</p>
      <button type="button" className="btn btn--small" onClick={() => onSend(app)}>Upload it for REA to read</button>
    </div>
  );
}

/** Over the open map while one of its files is read, or when that has no map. */
function Inner({ name, share, trouble, onStop }: Reading & { trouble?: string; onStop: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  // Closed while it's still on the page: only then does the browser put the focus back where it was.
  useLayoutEffect(() => { const dialog = box.current!; dialog.showModal(); return () => dialog.close(); }, []);
  return (
    <dialog ref={box} className="inner" aria-labelledby="inner-title" onCancel={(e) => { e.preventDefault(); onStop(); }}>
      <h2 id="inner-title">{trouble ? 'There’s no map of this file' : 'Reading a file of it'}</h2>
      {trouble ? <p role="alert">{trouble}</p> : (
        <>
          <p className="upload__name code">{name}</p>
          <p role="status">Your browser is reading it, right here. Nothing is uploaded.</p>
          <progress className="meter" {...(share === null ? {} : { value: share })} max={1} aria-label="Code read" />
        </>
      )}
      <button key={trouble ? 'close' : 'stop'} type="button" className="btn" autoFocus onClick={onStop}>{trouble ? 'Back to the map' : 'Stop'}</button>
    </dialog>
  );
}

/** What was picked, when there's something to say about it before a map, or instead of one. */
function About({ picked, api, publicSiteKey, sending, onWork, onSent, forRea, anyway, fix, onWhich, onBack, onProblem, pick, pickFolder, guides }: {
  picked: Picked; api: string | null | undefined; publicSiteKey: string | undefined; sending: boolean; onWork: (working: boolean) => void; onSent: (job: string) => void; forRea: () => void;
  anyway: () => void; fix: (file: File) => void; onWhich: (which: Choice) => void; onBack: (() => void) | undefined; onProblem: (problem: Problem) => void; pick: () => void; pickFolder: (() => void) | undefined; guides: boolean;
}) {
  const { app, what, stuck, deeper, which } = picked;
  const said = stuck ?? what;
  const { unread = [] } = app;
  /** The server knows the same kinds of file, apart from Android apps in several parts. */
  const isForRea = (deeper || Boolean(stuck?.rea)) && !/^(?:aab|apk-parts)$/u.test(what.id);
  const canMap = !stuck && (what.verdict === 'warn' || deeper);
  const areExtensions = which?.every((w) => w.manifest) ?? false;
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
          <p>{said.message}{stuck?.rea && isForRea && ` ${stuck.rea}`}</p>
          {app.missing.length > 0 && <p>The app lists {app.missing.length === 1 ? 'a file that wasn’t' : `${app.missing.length} files that weren’t`} in the folder, so the map can’t show {app.missing.length === 1 ? 'it' : 'them'}: <span className="code">{app.missing.slice(0, 3).join(', ')}{app.missing.length > 3 && '…'}</span></p>}
          {unread.length > 0 && <p>{unread.length === 1 ? 'One file or folder in it' : `${unread.length.toLocaleString('en-US')} files and folders in it`} couldn’t be opened, so {unread.length === 1 ? 'it’s' : 'they’re'} left out: <span className="code">{unread.slice(0, 3).join(', ')}{unread.length > 3 && '…'}</span></p>}
        </>
      )}
      {which && areExtensions && <Suspense fallback={null}><Extensions which={which} onPick={onWhich} /></Suspense>}
      {isForRea && typeof api === 'string' ? <Suspense fallback={null}><SendToRea api={api} publicSiteKey={publicSiteKey} picked={picked} onWork={onWork} onSent={onSent}>{other}</SendToRea></Suspense> : (
        <>
          {isForRea && api === null && <p className="muted">Uploads are closed on this copy of the site. You can <a href="/open#rea">run REA on your own computer</a> instead.</p>}
          <div className="go">
            {isForRea && api === undefined && <button type="button" className="btn btn--main" onClick={forRea}>Upload it for REA to read</button>}
            {onBack && <button type="button" className="btn" onClick={onBack}>Back to the list</button>}
            {!areExtensions && which?.map((one, i) => <button key={`${i} ${one.label}`} type="button" className="btn" onClick={() => onWhich(one)}>{one.label}</button>)}
            {!stuck && what.verdict === 'fixable' && what.fixes?.map(({ label, run }, i) => <button key={`${i} ${label}`} type="button" className={`btn${i === 0 ? ' btn--main' : ''}`} onClick={() => void run().then(fix, (e: unknown) => onProblem({ message: e instanceof Error ? e.message : 'That didn’t work. Unpack it first, then pick the app’s own file.' }))}>{label}</button>)}
            {what.help === 'folder' && pickFolder && <button type="button" className="btn btn--main" onClick={pickFolder}>Pick its folder</button>}
            {other}
          </div>
        </>
      )}
    </div>
  );
}
