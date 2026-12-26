'use client';

// Picking a file, looking at it here first, and sending it. A visitor gets a few uploads a day, so the browser
// checks what the file is before anything leaves it: most first picks are an installer or a launcher.
import type { UploadLimits } from '@rea-studio/pipeline/contracts';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { findInDroppedFolder, identifyUpload, type Found, type Identified } from '../lib/identify-upload';
import { saveFile } from '../lib/save-file';
import { sendApp, type SendStage } from '../lib/send-app';
import { megabytes, timeLeft } from '../lib/sizes';
import { requestUploadChallenge } from '../lib/upload-challenge';
import { UploadError } from '../lib/upload-error';
import { askLimits, limitWords } from '../lib/upload-limits';
import { showGuide } from './site/WhereToFind';
import { Stages } from './Stages';

/** `prepared`: the file was taken out of something or put together here, so it's not the one on the visitor's disk. */
interface Picked { file: File; found: Identified; missing: string[]; prepared: boolean }
interface Work { stage: SendStage | 'security'; loaded: number; since: number; file: File }
interface Problem { message: string; again: boolean; tryLocal: boolean }
const said = (message: string): Problem => ({ message, again: false, tryLocal: false });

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
  /** The upload server's address; empty when it's this site. */
  api: string;
  publicSiteKey?: string | undefined;
}

export function UploadForm({ api, publicSiteKey }: Props) {
  /** `direct`: files go from this page. `apart`: the upload server only takes them on its own page. */
  const [service, setService] = useState<'asking' | 'direct' | 'apart'>(api ? 'asking' : 'direct');
  const [limits, setLimits] = useState<UploadLimits | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [looking, setLooking] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [work, setWork] = useState<Work | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const picker = useRef<HTMLInputElement>(null);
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

  const look = useCallback(async (name: string, get: () => Promise<Found | File | null> | File, prepared = false) => {
    const mine = ++turn.current;
    setProblem(null);
    setPicked(null);
    setLooking(name);
    try {
      const got = await get();
      if (turn.current !== mine) return;
      if (!got) { setProblem(said(`There’s no app.asar in ${name}, so it’s probably not an Electron app. Pick the program file itself.`)); return; }
      const { file, missing } = got instanceof File ? { file: got, missing: [] } : got;
      const found = await identifyUpload(file, { unpackedAsarSupported: await readsPartial.current });
      if (turn.current === mine) setPicked({ file: found.file ?? file, found, missing, prepared: prepared || (found.file !== undefined && found.file !== file) });
    } catch (e) {
      if (turn.current === mine) setProblem(said(e instanceof DOMException ? 'Your browser couldn’t read that. If the app is running, close it, or copy the file somewhere else first.' : e instanceof Error ? e.message : 'That file couldn’t be read.'));
    } finally {
      if (turn.current === mine) setLooking(null);
    }
  }, []);
  const choose = useCallback((files: FileList | null) => {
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
  // Leaving now would lose the upload, and one of today's tries with it.
  const sending = work?.stage === 'send' || work?.stage === 'start';
  useEffect(() => {
    if (!sending) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [sending]);

  function drop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    if (controller.current) return;
    // A dropped folder, or a Mac app, which is one: find the right file inside. Ask now; the browser forgets after this event.
    const entry = e.dataTransfer.items.length === 1 ? e.dataTransfer.items[0]?.webkitGetAsEntry?.() : null;
    if (entry?.isDirectory) void look(entry.name, () => findInDroppedFolder(entry as FileSystemDirectoryEntry), true);
    else choose(e.dataTransfer.files);
  }

  async function send(file: File) {
    if (controller.current) return;
    if (!canKeepToken()) { setProblem(said('Your browser is blocking storage for this site, so you couldn’t open the map afterwards. Allow it, or use another browser window.')); return; }
    const abort = new AbortController();
    controller.current = abort;
    setProblem(null);
    const siteKey = limits?.siteKey ?? publicSiteKey;
    const stage = (to: Work['stage'], loaded: number) => {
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
      // Stays busy: the job's page may take a moment to load, and a second click would upload again.
      router.push(`/jobs/${id}`);
    } catch (e) {
      if (controller.current !== abort) return;
      controller.current = null;
      setWork(null);
      if (!abort.signal.aborted) setProblem({ message: e instanceof Error ? e.message : 'The upload didn’t work. Try again.', again: !(e instanceof UploadError && e.status === 429), tryLocal: e instanceof UploadError && e.tryLocal });
      void askLimits(api, new AbortController().signal).then((answer) => { if (answer) setLimits(answer); });
    }
  }

  if (work) {
    const { file, loaded, stage, since } = work;
    const share = file.size ? loaded / file.size : 0;
    const gone = Date.now() - since;
    const left = stage === 'send' ? timeLeft(loaded, file.size, gone) : null;
    const tooSlow = stage === 'send' && gone > 8000 && loaded > 0 && (gone / loaded) * file.size > TRANSFER_MS;
    return (
      <section aria-label="Uploading">
        <p className="upload__name code">{file.name}</p>
        <Stages at={stage === 'send' || stage === 'start' ? 'send' : 'check'}>
          {stage === 'check' && <><p role="status">Taking its fingerprint, so a copy that got damaged on the way is noticed.</p><progress className="meter" value={share} max={1} aria-label="File checked" /></>}
          {stage === 'security' && <p role="status">One quick check that you’re a person.</p>}
          {stage === 'send' && <><p className="num">{megabytes(loaded)} of {megabytes(file.size)}{left && `, ${left}`}</p><progress className="meter" value={share} max={1} aria-label="File sent" /></>}
          {stage === 'start' && <p role="status">It arrived. Getting it in line…</p>}
        </Stages>
        {tooSlow && <p className="notice">At this speed the file won’t make it: an upload has to finish within 10 minutes. Try a faster connection, or <a href="/open">analyze it on your own computer</a>.</p>}
        {/* Kept in place through every stage: the security check draws itself in here. */}
        <div ref={challengeBox} />
        {stage !== 'start' && <button type="button" className="btn" onClick={() => controller.current?.abort()}>Cancel</button>}
      </section>
    );
  }
  const found = picked?.found;
  const words = service === 'direct' && limits ? limitWords(limits) : null;
  const none = service === 'direct' && limits?.left === 0;
  return (
    <section aria-label="Upload an app">
      <label className={`drop${over ? ' is-over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
        {/* No "accept": Mac and Linux programs have no ending, and the check below explains a wrong pick better than a greyed-out file. */}
        <input ref={picker} id="app-file" type="file" aria-label="Choose an app’s file" aria-describedby="upload-found" onChange={(e) => { choose(e.target.files); e.target.value = ''; }} />
        <span className={`drop__title${picked || looking ? ' code' : ''}`}>{looking ?? picked?.file.name ?? 'Drop an app here'}</span>
        <span className="drop__hint">{looking ? 'Having a look at it…' : picked ? `${megabytes(picked.file.size)}. Click to pick a different file` : 'The whole folder is best. Or click to pick its file.'}</span>
      </label>
      <div id="upload-found" aria-live="polite">
        {picked && found && (
          <div className={`found found--${found.verdict}`}>
            <h2>{found.title}</h2>
            <p>{found.message}</p>
            {picked.missing.length > 0 && <p>The app lists {picked.missing.length === 1 ? 'a file that wasn’t' : `${picked.missing.length} files that weren’t`} in the folder, so the map can’t show {picked.missing.length === 1 ? 'it' : 'them'}: <span className="code">{picked.missing.slice(0, 3).join(', ')}{picked.missing.length > 3 && '…'}</span></p>}
            {(found.verdict === 'ok' || found.verdict === 'warn') && service === 'apart' && <Handover api={api} picked={picked} />}
            <div className="go">
              {found.verdict === 'ok' && service !== 'apart' && <button type="button" className="btn btn--main" disabled={none || service === 'asking'} onClick={() => void send(picked.file)}>Upload and map it</button>}
              {found.verdict === 'fixable' && found.fixes?.map((fix, i) => <button key={fix.label} type="button" className={`btn${i === 0 ? ' btn--main' : ''}`} onClick={() => void look(fix.label.replace(/^Use (?:the )?/u, ''), fix.run, true)}>{fix.label}</button>)}
              {(found.verdict === 'warn' || found.verdict === 'stop') && <button type="button" className="btn btn--main" onClick={() => picker.current?.click()}>Pick another file</button>}
              {found.verdict === 'warn' && service !== 'apart' && <button type="button" className="btn" disabled={none || service === 'asking'} onClick={() => void send(picked.file)}>Upload it anyway</button>}
              {found.help === 'local' ? <a href="/open">How to analyze it on your computer</a>
                : found.help && found.verdict !== 'ok' && <button type="button" className="act" onClick={() => showGuide(found.help!)}>Show me where to find it</button>}
            </div>
            {found.verdict === 'stop' && <p className="muted small">Nothing was uploaded, so this didn’t use one of your uploads.</p>}
          </div>
        )}
      </div>
      {words && <p className={none ? 'notice upload__problem' : 'upload__limits'}>{words}{none && <> You can also <a href="/open">analyze it on your own computer</a>, as often as you like.</>}</p>}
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

/** For an upload server that only takes files on its own page: hand over the right file, ready to pick. */
function Handover({ api, picked }: { api: string; picked: Picked }) {
  const go = <a className="btn btn--main" href={`${api}/upload?here`}>Go to the upload page</a>;
  if (!picked.prepared) return <><p>This is the right file. It’s sent from another page: pick the same file there.</p><div className="go">{go}</div></>;
  return (
    <ol className="numbered">
      <li><button type="button" className="btn" onClick={() => saveFile(picked.file, picked.file.name)}>Save {picked.file.name}</button> It was put together here, so it isn’t on your disk yet.</li>
      <li>{go} and pick the file you saved there.</li>
    </ol>
  );
}
