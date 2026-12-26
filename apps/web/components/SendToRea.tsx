'use client';

// Sending an app to the server, for REA to read. Only ever after a visitor said so: each network gets a few a day.
import { readableName } from '@rea-studio/anatomy';
import type { UploadLimits } from '@rea-studio/pipeline/contracts';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Picked } from '../lib/open-app';
import { saveFile } from '../lib/save-file';
import { sendApp, type SendStage } from '../lib/send-app';
import { megabytes, MOST_UPLOAD, timeLeft } from '../lib/sizes';
import { requestUploadChallenge } from '../lib/upload-challenge';
import { UploadError } from '../lib/upload-error';
import { askLimits, limitWords } from '../lib/upload-limits';
import { Stages } from './Stages';

/** `job`: the upload is over and this is where its map will be. */
interface Work { stage: SendStage | 'security' | 'over'; loaded: number; since: number; job?: string }
interface Problem { message: string; again: boolean; tryLocal: boolean }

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
  /** The upload server's address, empty when it's this site. */
  api: string;
  publicSiteKey?: string | undefined;
  picked: Picked;
  /** While a file is on its way, nothing else on the page can be pressed. */
  onWork: (working: boolean) => void;
  /** The server has all of it. `job`: the page where its map will be. */
  onSent: (job: string) => void;
  /** Other things to do with this app. */
  children?: ReactNode;
}

export function SendToRea({ api, publicSiteKey, picked, onWork, onSent, children }: Props) {
  const { app: { file, packed }, what } = picked;
  /** `direct`: files go from this page. `apart`: the upload server only takes them on its own page. */
  const [service, setService] = useState<'asking' | 'direct' | 'apart'>(api ? 'asking' : 'direct');
  const [limits, setLimits] = useState<UploadLimits | null>(null);
  const [work, setWork] = useState<Work | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const challengeBox = useRef<HTMLDivElement>(null);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    void askLimits(api, abort.signal).then((answer) => {
      if (abort.signal.aborted) return;
      setLimits(answer);
      if (api) setService(answer ? 'direct' : 'apart');
    });
    return () => abort.abort();
  }, [api]);
  useEffect(() => () => { controller.current?.abort(); controller.current = null; }, []);
  // Leaving now would lose the upload, and one of today's tries with it. Once the server has it all, leaving is the
  // way on: the job's page may load as a whole page, and nobody should be asked whether they really want that.
  const guarding = useRef(false);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (guarding.current) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  async function send() {
    if (controller.current) return;
    if (!canKeepToken()) { setProblem({ message: 'Your browser is blocking storage for this site, so you couldn’t open the map afterwards. Allow it, or use another browser window.', again: false, tryLocal: false }); return; }
    const abort = new AbortController();
    controller.current = abort;
    setProblem(null);
    onWork(true);
    const siteKey = limits?.siteKey ?? publicSiteKey;
    const stage = (to: Work['stage'], loaded: number) => {
      guarding.current = to === 'send' || to === 'start';
      if (controller.current === abort) setWork((w) => ({ stage: to, loaded, since: w?.stage === to ? w.since : Date.now() }));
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
      onSent(`/jobs/${id}`);
    } catch (e) {
      guarding.current = false;
      if (controller.current !== abort) return;
      controller.current = null;
      setWork(null);
      onWork(false);
      if (!abort.signal.aborted) setProblem({ message: e instanceof Error ? e.message : 'The upload didn’t work. Try again.', again: !(e instanceof UploadError && e.status === 429), tryLocal: e instanceof UploadError && e.tryLocal });
      void askLimits(api, new AbortController().signal).then((answer) => { if (answer) setLimits(answer); });
    }
  }

  if (work) {
    const { loaded, stage, since, job } = work;
    const share = file.size ? loaded / file.size : 0;
    const gone = Date.now() - since;
    const left = stage === 'send' ? timeLeft(loaded, file.size, gone) : null;
    const tooSlow = stage === 'send' && gone > 8000 && loaded > 0 && (gone / loaded) * file.size > TRANSFER_MS;
    return (
      <>
        <p className="upload__name code">{file.name}</p>
        <Stages at={stage === 'over' ? 'wait' : stage === 'send' || stage === 'start' ? 'send' : 'check'}>
          {stage === 'check' && <><p role="status">Taking its fingerprint, so a copy that got damaged on the way is noticed.</p><progress className="meter" value={share} max={1} aria-label="File checked" /></>}
          {stage === 'security' && <p role="status">One quick check that you’re a person.</p>}
          {stage === 'send' && <><p className="num">{megabytes(loaded)} of {megabytes(file.size)}{left && `, ${left}`}</p><progress className="meter" value={share} max={1} aria-label="File sent" /></>}
          {stage === 'start' && <p role="status">It arrived. Getting it in line…</p>}
          {job && <p role="status">It’s in line. <a href={job}>Go to its page</a></p>}
        </Stages>
        {tooSlow && <p className="notice">At this speed the file won’t make it: an upload has to finish within 10 minutes. Try a faster connection, or <a href="/open#rea">analyze it on your own computer</a>.</p>}
        {/* Kept in place through every stage: the security check draws itself in here. */}
        <div ref={challengeBox} />
        {stage !== 'start' && stage !== 'over' && <button type="button" className="btn" onClick={() => controller.current?.abort()}>Cancel</button>}
      </>
    );
  }
  if (file.size > MOST_UPLOAD) return (
    <>
      <p>REA’s server takes files of up to {megabytes(MOST_UPLOAD)}, and this one has {megabytes(file.size)}.</p>
      <div className="go"><a className="btn btn--main" href="/open#rea">Run REA on your own computer</a>{children}</div>
    </>
  );
  const words = service === 'direct' && limits ? limitWords(limits) : null;
  const none = service === 'direct' && limits?.left === 0;
  return (
    <>
      {what.id.startsWith('asar') && <p>REA reads all of it, the packages inside too, and records how every file loads the others.</p>}
      {packed && <PackedList packed={packed} />}
      <p className="muted">Your file is deleted from the server once it’s been read. Only this browser tab can open the map, for a day, so save it if you want to keep it. {usualWait(what.id)}</p>
      {/* This line has its place before the server has answered. */}
      <p className={none ? 'notice' : 'muted'}>
        {service === 'asking' ? 'Checking how many uploads are left…'
          : service === 'apart' ? <>For now, uploads go through another address, {new URL(api).host}.</>
            : words && <>{words}{none && <> You can also <a href="/open#rea">run REA on your own computer</a>, as often as you like.</>}</>}
      </p>
      {service === 'apart' && <Handover api={api} picked={picked} />}
      <div className="go">
        {service !== 'apart' && <button type="button" className="btn btn--main" disabled={none || service === 'asking'} onClick={() => void send()}>Upload and map it</button>}
        {children}
      </div>
      {problem && (
        <div className="notice notice--bad upload__problem" role="alert">
          <p>{problem.message}</p>
          {(problem.tryLocal || problem.again) && (
            <div className="row">
              {problem.again && <button type="button" className="btn btn--small" onClick={() => void send()}>Try again</button>}
              {problem.tryLocal && <a href="/open#rea">Analyze it on your own computer instead</a>}
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** What was put together from an app's folder: every file that goes, and what stays behind. */
function PackedList({ packed: { sent, kept } }: { packed: { sent: string[]; kept: string[] } }) {
  const files = (n: number) => (n === 1 ? 'One file' : `${n.toLocaleString('en-US')} files`);
  const List = ({ names }: { names: string[] }) => <ul className="upload__files code">{names.slice(0, 500).map((n) => <li key={n}>{readableName(n)}</li>)}{names.length > 500 && <li>and {(names.length - 500).toLocaleString('en-US')} more</li>}</ul>;
  return (
    <>
      <p>This is an app’s folder, so its code is put together into one file here and sent as that.</p>
      <details open><summary>{files(sent.length)} from the folder {sent.length === 1 ? 'goes' : 'go'} along</summary><List names={sent} /></details>
      {kept.length > 0 && <details><summary>{files(kept.length)} or {kept.length === 1 ? 'folder stays' : 'folders stay'} on your computer</summary><p className="small">Hidden files, settings, keys, data, pictures and the project’s own tools aren’t sent.</p><List names={kept} /></details>}
      <p className="small muted">A key that’s written in a script goes along with it. Anything in the first list that you’d rather keep? Take it out of the folder and pick that again.</p>
    </>
  );
}

/** For an upload server that only takes files on its own page: hand over the right file, ready to pick. */
function Handover({ api, picked: { app } }: { api: string; picked: Picked }) {
  const go = <a className="btn btn--main" href={`${api}/upload?here`}>Continue on {new URL(api).host}</a>;
  if (!app.prepared) return <><p>This is the right file. Pick the same one again on the next page.</p><div className="go">{go}</div></>;
  return (
    <ol className="numbered">
      <li><button type="button" className="btn" onClick={() => saveFile(app.file, app.file.name)}>Save {app.file.name}</button> It was put together here, so it isn’t on your disk yet.</li>
      <li>{go} and pick the file you saved there.</li>
    </ol>
  );
}
