'use client';

// Picking an app and looking at it here first. An Electron app goes no further than the visitor's own browser, which
// reads it on the next page. Any other goes to the server, and a visitor gets a few uploads a day, so what the file is
// gets checked before anything leaves the browser: most first picks are an installer or a launcher.
import type { UploadLimits } from '@rea-studio/pipeline/contracts';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { handOn, takeOver, type InHand } from '../lib/dropped';
import { findInDroppedFolder, identifyUpload, isReadableHere, pickedFolder, type Found, type Identified, type Packed } from '../lib/identify-upload';
import { saveFile } from '../lib/save-file';
import { sendApp, type SendStage } from '../lib/send-app';
import { megabytes, timeLeft } from '../lib/sizes';
import { requestUploadChallenge } from '../lib/upload-challenge';
import { UploadError } from '../lib/upload-error';
import { askLimits, limitWords } from '../lib/upload-limits';
import { showGuide } from './site/WhereToFind';
import { Stages } from './Stages';
import { useDrop } from './useDrop';

/** `prepared`: the file was taken out of something or put together here, so it's not the one on the visitor's disk. */
interface Picked { file: File; found: Identified; missing: string[]; packed?: Packed | undefined; prepared: boolean }
const inHand = ({ file, missing, packed, prepared }: Picked): InHand => ({ folder: null, files: [], found: { file, missing, prepared, ...(packed ? { packed } : {}) } });
/** `job`: the upload is over and this is where its map will be. */
interface Work { stage: SendStage | 'security' | 'over'; loaded: number; since: number; file: File; job?: string }
interface Problem { message: string; again: boolean; tryLocal: boolean }
const said = (message: string): Problem => ({ message, again: false, tryLocal: false });

/** How long the analysis usually takes, for the kinds of app that differ most. */
const usualWait = (id: string) => (/^(?:asar|dotnet)/u.test(id) ? 'It usually takes a minute or two.' : 'It can take a while: up to half an hour for a big one.');

/** The server and this page both stop a transfer after this long. */
const TRANSFER_MS = 10 * 60 * 1000;

/** Without session storage the map couldn't be opened afterwards, so find out before using up an upload. */
function canKeepToken(): boolean {
  try {
    sessionStorage.setItem('rea-check', '1');
    sessionStorage.removeItem('rea-check');
    return true;
  } catch {
    return false;
  }
}

interface Props {
  /** The upload server's address; empty when it's this site, and null when uploads are closed. */
  api: string | null;
  publicSiteKey?: string | undefined;
}

export function UploadForm({ api, publicSiteKey }: Props) {
  /** `direct`: files go from this page. `apart`: the upload server only takes them on its own page. `closed`: nowhere. */
  const [service, setService] = useState<'asking' | 'direct' | 'apart' | 'closed'>(api === null ? 'closed' : api ? 'asking' : 'direct');
  const [limits, setLimits] = useState<UploadLimits | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [looking, setLooking] = useState<string | null>(null);
  const [work, setWork] = useState<Work | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const folderPicker = useRef<HTMLInputElement>(null);
  /** Some phones can't pick a folder. The button is there from the start, so nothing on the page moves for everyone else. */
  const [folders, setFolders] = useState(true);
  useEffect(() => setFolders('webkitdirectory' in HTMLInputElement.prototype), []);
  const place = useRef<HTMLElement>(null);
  const challengeBox = useRef<HTMLDivElement>(null);
  const controller = useRef<AbortController | null>(null);
  const turn = useRef(0);
  /**
   * Whether the server reads archives that list files kept outside them. Ones that answer this page do; older ones
   * turn such an archive down, so there the whole folder is needed.
   */
  const readsPartial = useRef<Promise<boolean>>(Promise.resolve(api === ''));
  const router = useRouter();

  useEffect(() => {
    if (api === null) return;
    const abort = new AbortController();
    const asked = askLimits(api, abort.signal);
    if (api) readsPartial.current = asked.then((answer) => answer !== null);
    void asked.then((answer) => {
      if (abort.signal.aborted) return;
      setLimits(answer);
      if (api) setService(answer ? 'direct' : 'apart');
    });
    return () => abort.abort();
  }, [api]);

  /** `deeper`: the visitor has seen what their browser makes of it, and wants REA to read it. */
  const look = useCallback(async (name: string, get: () => Promise<Found | File | null> | Found | File, { prepared = false, deeper = false } = {}) => {
    const mine = ++turn.current;
    setProblem(null);
    setPicked(null);
    setLooking(name);
    try {
      const got = await get();
      if (turn.current !== mine) return;
      if (!got) { setProblem(said(`There’s no app.asar in ${name}, so it’s probably not an Electron app. Pick the program file itself.`)); return; }
      const { file, missing, packed } = got instanceof File ? { file: got, missing: [] } : got;
      const found = await identifyUpload(file, { unpackedAsarSupported: await readsPartial.current });
      if (turn.current !== mine) return;
      const next: Picked = { file: found.file ?? file, found, missing, packed, prepared: prepared || (found.file !== undefined && found.file !== file) };
      // A finished map needs no reading, and an Electron app no server: the next page does both, in this browser.
      if (!deeper && (found.help === 'map' || (isReadableHere(found) && found.verdict !== 'warn'))) {
        handOn(found.help === 'map' ? { folder: null, files: [file] } : inHand(next));
        router.push('/open');
        return;
      }
      setPicked(next);
    } catch (e) {
      if (turn.current === mine) setProblem(said(e instanceof DOMException ? 'Your browser couldn’t read that. If the app is running, close it, or copy the file somewhere else first.' : e instanceof Error ? e.message : 'That file couldn’t be read.'));
    } finally {
      if (turn.current === mine) setLooking(null);
    }
  }, [router]);
  const choose = useCallback((files: FileList | File[] | null) => {
    if (controller.current || !files?.length) return;
    if (files.length > 1) { setPicked(null); setProblem(said('One app at a time, please. Pick a single file, or drop the app’s whole folder.')); return; }
    void look(files[0]!.name, () => files[0]!);
  }, [look]);

  // The browser's own picker works before this script has loaded. Take what was picked in the meantime.
  useEffect(() => {
    const input = picker.current;
    if (input?.files?.length) {
      choose(input.files);
      input.value = '';
    }
  }, [choose]);
  useEffect(() => () => { controller.current?.abort(); controller.current = null; }, []);
  // Leaving now would lose the upload, and one of today's tries with it. Once the server has it all, leaving is the
  // way on: the job's page may load as a whole page, and nobody should be asked whether they really want that.
  const guarding = useRef(false);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (guarding.current) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  // What was pressed is gone once the sending starts, and again when it ends without a map.
  const working = work !== null;
  const wasWorking = useRef(false);
  useEffect(() => {
    if (working !== wasWorking.current) place.current?.focus({ preventScroll: working });
    wasWorking.current = working;
  }, [working]);

  /** In a dropped folder, or a Mac app, which is one, the right file is somewhere inside. */
  const lookIn = useCallback((folder: FileSystemDirectoryEntry) => void look(folder.name, () => findInDroppedFolder(folder), { prepared: true }), [look]);
  const take = useCallback(({ folder, files, found, deeper = false }: InHand) => {
    if (controller.current) return;
    if (found) void look(found.file.name, () => found, { prepared: found.prepared ?? false, deeper });
    else if (folder) lookIn(folder);
    else choose(files);
  }, [look, lookIn, choose]);
  const over = useDrop(take);
  // An app that was dropped on another page of this site, or that this browser has read and REA is to read next.
  useEffect(() => { const given = takeOver(); if (given) take(given); }, [take]);
  function chooseFolder(files: FileList | null) {
    if (controller.current || !files?.length) return;
    const folder = pickedFolder(files);
    if (folder) lookIn(folder);
  }

  async function send(file: File) {
    if (controller.current || api === null) return;
    if (!canKeepToken()) { setProblem(said('Your browser is blocking storage for this site, so you couldn’t open the map afterwards. Allow it, or use another browser window.')); return; }
    const abort = new AbortController();
    controller.current = abort;
    setProblem(null);
    const siteKey = limits?.siteKey ?? publicSiteKey;
    const stage = (to: Work['stage'], loaded: number) => {
      guarding.current = to === 'send' || to === 'start';
      if (controller.current === abort) setWork((w) => ({ stage: to, loaded, file, since: w?.stage === to ? w.since : Date.now() }));
    };
    try {
      const id = await sendApp({
        api, file, signal: abort.signal, onStage: stage,
        challenge: siteKey ? () => {
          stage('security', 0);
          if (!challengeBox.current) throw new UploadError('The security check couldn’t start. Reload the page and try again.', null);
          return requestUploadChallenge(challengeBox.current, siteKey, abort.signal);
        } : undefined,
        onTicket: (ticket) => {
          sessionStorage.setItem(`rea-job:${ticket.jobId}`, ticket.jobToken);
          sessionStorage.setItem(`rea-start:${ticket.jobId}`, String(Date.now()));
        },
      });
      guarding.current = false;
      // Stays busy: the job's page may take a moment to load, and a second click would upload again.
      setWork((w) => w && { ...w, stage: 'over', job: `/jobs/${id}` });
      router.push(`/jobs/${id}`);
    } catch (e) {
      guarding.current = false;
      if (controller.current !== abort) return;
      controller.current = null;
      setWork(null);
      if (!abort.signal.aborted) setProblem({ message: e instanceof Error ? e.message : 'The upload didn’t work. Try again.', again: !(e instanceof UploadError && e.status === 429), tryLocal: e instanceof UploadError && e.tryLocal });
      void askLimits(api, new AbortController().signal).then((answer) => { if (answer) setLimits(answer); });
    }
  }

  if (work) {
    const { file, loaded, stage, since, job } = work;
    const share = file.size ? loaded / file.size : 0;
    const gone = Date.now() - since;
    const left = stage === 'send' ? timeLeft(loaded, file.size, gone) : null;
    const tooSlow = stage === 'send' && gone > 8000 && loaded > 0 && (gone / loaded) * file.size > TRANSFER_MS;
    return (
      <section aria-label={`Uploading ${file.name}`} tabIndex={-1} ref={place} className="upload">
        <p className="upload__name code">{file.name}</p>
        <Stages at={stage === 'over' ? 'wait' : stage === 'send' || stage === 'start' ? 'send' : 'check'}>
          {stage === 'check' && <><p role="status">Taking its fingerprint, so a copy that got damaged on the way is noticed.</p><progress className="meter" value={share} max={1} aria-label="File checked" /></>}
          {stage === 'security' && <p role="status">One quick check that you’re a person.</p>}
          {stage === 'send' && <><p className="num">{megabytes(loaded)} of {megabytes(file.size)}{left && `, ${left}`}</p><progress className="meter" value={share} max={1} aria-label="File sent" /></>}
          {stage === 'start' && <p role="status">It arrived. Getting it in line…</p>}
          {job && <p role="status">It’s in line. <a href={job}>Go to its page</a></p>}
        </Stages>
        {tooSlow && <p className="notice">At this speed the file won’t make it: an upload has to finish within 10 minutes. Try a faster connection, or <a href="/open">analyze it on your own computer</a>.</p>}
        {/* Kept in place through every stage: the security check draws itself in here. */}
        <div ref={challengeBox} />
        {stage !== 'start' && stage !== 'over' && <button type="button" className="btn" onClick={() => controller.current?.abort()}>Cancel</button>}
      </section>
    );
  }
  const found = picked?.found;
  const words = service === 'direct' && limits ? limitWords(limits) : null;
  const none = service === 'direct' && limits?.left === 0;
  const canSend = found?.verdict === 'ok' || found?.verdict === 'warn';
  const isOpen = service === 'direct' || service === 'asking';
  /** The browser can make a map of it, or has. */
  const readable = found !== undefined && isReadableHere(found);
  const seeHere = () => { if (picked) { handOn(inHand(picked)); router.push('/open'); } };
  return (
    <section aria-label="Pick an app" tabIndex={-1} ref={place} className="upload">

      <label className={`drop${over ? ' is-over' : ''}`}>
        {/* No "accept": Mac and Linux programs have no ending, and the check below explains a wrong pick better than a greyed-out file. */}
        <input ref={picker} id="app-file" type="file" aria-describedby="upload-found" onChange={(e) => { choose(e.target.files); e.target.value = ''; }} />
        <span className={`drop__title${picked || looking ? ' code' : ''}`}>{looking ?? picked?.file.name ?? 'Drop an app here'}</span>
        <span className="drop__hint">{looking ? 'Having a look at it…' : picked ? `${megabytes(picked.file.size)}. Click to pick a different file` : 'The whole folder is best. Or click to pick its file.'}</span>
      </label>
      {folders && (
        <p className="upload__folder">
          <button type="button" className="btn btn--small" onClick={() => folderPicker.current?.click()}>Pick a folder</button>
          <span className="muted small">Your browser will ask if it may upload the folder. That only lets this page look inside it.</span>
          <input ref={folderPicker} type="file" hidden {...{ webkitdirectory: '' }} onChange={(e) => { chooseFolder(e.target.files); e.target.value = ''; }} />
        </p>
      )}
      {/* This line has its place before the server has answered. */}
      <p className={none ? 'notice upload__problem' : 'upload__limits'}>
        {service === 'asking' ? 'Checking how many uploads are left…'
          : service === 'closed' ? <>Electron apps are read in your browser. Uploads are closed on this copy of the site, so for anything else, <a href="/open">analyze it on your own computer</a>.</>
            : service === 'apart' ? <>Electron apps are read in your browser. For now, other files are sent from another address, {new URL(api!).host}. Check yours here first, then pick it once more there.</>
              : words && <>Electron apps are read in your browser, as many as you like. Others are uploaded. {words}{none && <> You can also <a href="/open">analyze it on your own computer</a>, as often as you like.</>}</>}
      </p>
      <div id="upload-found" aria-live="polite">
        {picked && found && (
          <div className={`found found--${found.verdict}`}>
            <h2>{found.title}</h2>
            <p>{found.message}</p>
            {picked.missing.length > 0 && <p>The app lists {picked.missing.length === 1 ? 'a file that wasn’t' : `${picked.missing.length} files that weren’t`} in the folder, so the map can’t show {picked.missing.length === 1 ? 'it' : 'them'}: <span className="code">{picked.missing.slice(0, 3).join(', ')}{picked.missing.length > 3 && '…'}</span></p>}
            {picked.packed && <PackedList packed={picked.packed} />}
            {readable && canSend && <p>REA reads all of it, the packages inside too, and records how every file loads the others.</p>}
            {canSend && isOpen && <p className="muted">Your file is deleted from the server once it’s been read. Only this browser tab can open the map, for a day, so save it if you want to keep it. {usualWait(found.id)}</p>}
            {canSend && service === 'apart' && <Handover api={api!} picked={picked} />}
            <div className="go">
              {found.verdict === 'ok' && isOpen && <button type="button" className="btn btn--main" disabled={none || service === 'asking'} onClick={() => void send(picked.file)}>Upload and map it</button>}
              {found.verdict === 'fixable' && found.fixes?.map((fix, i) => <button key={fix.label} type="button" className={`btn${i === 0 ? ' btn--main' : ''}`} onClick={() => void look(fix.label.replace(/^Use (?:the )?/u, ''), fix.run, { prepared: true })}>{fix.label}</button>)}
              {found.help === 'folder' && folders && <button type="button" className="btn btn--main" onClick={() => folderPicker.current?.click()}>Pick its folder</button>}
              {(found.verdict === 'warn' || found.verdict === 'stop') && <button type="button" className={`btn${found.help === 'folder' && folders ? '' : ' btn--main'}`} onClick={() => picker.current?.click()}>Pick another file</button>}
              {readable && <button type="button" className="btn" onClick={seeHere}>{found.verdict === 'warn' ? 'Map it anyway' : 'See the map my browser makes'}</button>}
              {found.verdict === 'warn' && !readable && isOpen && <button type="button" className="btn" disabled={none || service === 'asking'} onClick={() => void send(picked.file)}>Upload it anyway</button>}
              {found.help === 'local' ? <a href="/open">How to analyze it on your computer</a>
                : found.help && found.verdict !== 'ok' && <button type="button" className="act" onClick={() => showGuide(found.help!)}>Show me where to find it</button>}
            </div>
            {found.verdict === 'stop' && <p className="muted small">Nothing was uploaded, so this didn’t use one of your uploads.</p>}
          </div>
        )}
      </div>
      {problem && (
        <div className="notice notice--bad upload__problem" role="alert">
          <p>{problem.message}</p>
          {(problem.tryLocal || (problem.again && picked)) && (
            <div className="row">
              {problem.again && picked && <button type="button" className="btn btn--small" onClick={() => void send(picked.file)}>Try again</button>}
              {problem.tryLocal && <a href="/open">Analyze it on your own computer instead</a>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** What was put together from an app's folder: every file that goes, and what stays behind. */
function PackedList({ packed: { sent, kept } }: { packed: Packed }) {
  const files = (n: number) => (n === 1 ? 'One file' : `${n.toLocaleString('en-US')} files`);
  const List = ({ names }: { names: string[] }) => <ul className="upload__files code">{names.slice(0, 500).map((n) => <li key={n}>{n}</li>)}{names.length > 500 && <li>and {(names.length - 500).toLocaleString('en-US')} more</li>}</ul>;
  return (
    <>
      <p>This is an app’s folder, so its code is put together into one file here and sent as that.</p>
      <details><summary>{files(sent.length)} from the folder {sent.length === 1 ? 'goes' : 'go'} along</summary><List names={sent} /></details>
      {kept.length > 0 && <details><summary>{files(kept.length)} or {kept.length === 1 ? 'folder stays' : 'folders stay'} on your computer</summary><p className="small">Hidden files, keys, data, pictures and the project’s own tools aren’t sent.</p><List names={kept} /></details>}
      <p className="small muted">Anything in the first list that you’d rather keep? Take it out of the folder and pick that again.</p>
    </>
  );
}

/** For an upload server that only takes files on its own page: hand over the right file, ready to pick. */
function Handover({ api, picked }: { api: string; picked: Picked }) {
  const go = <a className="btn btn--main" href={`${api}/upload?here`}>Continue on {new URL(api).host}</a>;
  if (!picked.prepared) return <><p>This is the right file. Pick the same one again on the next page.</p><div className="go">{go}</div></>;
  return (
    <ol className="numbered">
      <li><button type="button" className="btn" onClick={() => saveFile(picked.file, picked.file.name)}>Save {picked.file.name}</button> It was put together here, so it isn’t on your disk yet.</li>
      <li>{go} and pick the file you saved there.</li>
    </ol>
  );
}
