'use client';

// Picking a file, looking at it here first, and sending it. A visitor gets a few uploads a day, so the browser
// checks what the file is before anything leaves it: most first picks are an installer or a launcher.
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { findInDroppedFolder, identifyUpload, type Identified } from '../lib/identify-upload';
import { sendApp, type SendStage } from '../lib/send-app';
import { megabytes, timeLeft } from '../lib/sizes';
import { requestUploadChallenge } from '../lib/upload-challenge';
import { UploadError } from '../lib/upload-error';
import { showGuide } from './site/WhereToFind';
import { Stages } from './Stages';

interface Picked { file: File; found: Identified }
interface Work { stage: SendStage | 'security'; loaded: number; since: number; file: File }

export function UploadForm({ publicSiteKey }: { publicSiteKey?: string | undefined }) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const [looking, setLooking] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [work, setWork] = useState<Work | null>(null);
  const [problem, setProblem] = useState<{ message: string; again: boolean; tryLocal: boolean } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const challengeBox = useRef<HTMLDivElement>(null);
  const controller = useRef<AbortController | null>(null);
  const turn = useRef(0);
  const router = useRouter();

  const look = useCallback(async (name: string, get: () => Promise<File | null> | File) => {
    const mine = ++turn.current;
    setProblem(null);
    setPicked(null);
    setLooking(name);
    try {
      const file = await get();
      if (turn.current !== mine) return;
      if (!file) {
        setProblem({ message: `There’s no app.asar in ${name}, so it’s probably not an Electron app. Pick the program file itself.`, again: false, tryLocal: false });
        return;
      }
      const found = await identifyUpload(file);
      if (turn.current === mine) setPicked({ file: found.file ?? file, found });
    } catch (e) {
      if (turn.current === mine) setProblem({ message: e instanceof DOMException ? 'Your browser couldn’t read that file. If the app is running, close it or copy the file somewhere else first.' : e instanceof Error ? e.message : 'That file couldn’t be read.', again: false, tryLocal: false });
    } finally {
      if (turn.current === mine) setLooking(null);
    }
  }, []);
  const choose = useCallback((files: FileList | null) => {
    if (controller.current || !files?.length) return;
    if (files.length > 1) { setPicked(null); setProblem({ message: 'One app at a time, please. Pick a single file.', again: false, tryLocal: false }); return; }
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
    // A dropped folder, or a Mac app, which is one: find the right file inside.
    const entry = e.dataTransfer.items.length === 1 ? e.dataTransfer.items[0]?.webkitGetAsEntry?.() : null;
    if (entry?.isDirectory) void look(entry.name, () => findInDroppedFolder(entry as FileSystemDirectoryEntry));
    else choose(e.dataTransfer.files);
  }

  async function send(file: File) {
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setProblem(null);
    const stage = (to: Work['stage'], loaded: number) => {
      if (controller.current === abort) setWork((w) => ({ stage: to, loaded, file, since: w?.stage === to ? w.since : Date.now() }));
    };
    try {
      const id = await sendApp({
        file, signal: abort.signal, onStage: stage,
        challenge: publicSiteKey ? () => {
          stage('security', 0);
          if (!challengeBox.current) throw new UploadError('The security check couldn’t start. Reload the page and try again.', null);
          return requestUploadChallenge(challengeBox.current, publicSiteKey, abort.signal);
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
      if (!abort.signal.aborted) setProblem({ message: e instanceof Error ? e.message : 'The upload didn’t work. Try again.', again: true, tryLocal: e instanceof UploadError && e.tryLocal });
    }
  }

  const found = picked?.found;
  if (work) {
    const share = work.file.size ? work.loaded / work.file.size : 0;
    const left = work.stage === 'send' ? timeLeft(work.loaded, work.file.size, Date.now() - work.since) : null;
    return (
      <section aria-label="Uploading">
        <p className="upload__name code">{work.file.name}</p>
        <Stages at={work.stage === 'send' || work.stage === 'start' ? 'send' : 'check'}>
          {work.stage === 'check' && <><p role="status">Taking its fingerprint, so a copy that got damaged on the way is noticed.</p><progress className="meter" value={share} max={1} aria-label="File checked" /></>}
          {work.stage === 'security' && <p role="status">One quick check that you’re a person.</p>}
          {work.stage === 'send' && <><p className="num">{megabytes(work.loaded)} of {megabytes(work.file.size)}{left && `, ${left}`}</p><progress className="meter" value={share} max={1} aria-label="File sent" /></>}
          {work.stage === 'start' && <p role="status">It arrived. Getting it in line…</p>}
        </Stages>
        {/* Kept in place through every stage: the security check draws itself in here. */}
        <div ref={challengeBox} />
        {work.stage !== 'start' && <button type="button" className="btn" onClick={() => controller.current?.abort()}>Cancel</button>}
      </section>
    );
  }
  return (
    <section aria-label="Upload an app">
      <label className={`drop${over ? ' is-over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
        {/* No "accept": Mac and Linux programs have no ending, and the check below explains a wrong pick better than a greyed-out file. */}
        <input ref={picker} id="app-file" type="file" aria-label="Choose an app’s file" aria-describedby="upload-found" onChange={(e) => { choose(e.target.files); e.target.value = ''; }} />
        <span className={`drop__title${picked || looking ? ' code' : ''}`}>{looking ?? picked?.file.name ?? 'Drop an app here'}</span>
        <span className="drop__hint">{looking ? 'Having a look at it…' : picked ? `${megabytes(picked.file.size)}. Click to pick a different file` : 'or click to pick its file. You can also drop the app’s whole folder.'}</span>
      </label>
      <div id="upload-found" aria-live="polite">
        {picked && found && (
          <div className={`found found--${found.verdict}`}>
            <h2>{found.title}</h2>
            <p>{found.message}</p>
            <div className="go">
              {found.verdict === 'ok' && <button type="button" className="btn btn--main" onClick={() => void send(picked.file)}>Upload and map it</button>}
              {found.verdict === 'fixable' && found.fixes?.map((fix, i) => <button key={fix.label} type="button" className={`btn${i === 0 ? ' btn--main' : ''}`} onClick={() => void look(fix.label.replace(/^Use (?:the )?/u, ''), fix.run)}>{fix.label}</button>)}
              {(found.verdict === 'warn' || found.verdict === 'stop') && <button type="button" className="btn btn--main" onClick={() => picker.current?.click()}>Pick another file</button>}
              {found.verdict === 'warn' && <button type="button" className="btn" onClick={() => void send(picked.file)}>Upload it anyway</button>}
              {found.help === 'local' ? <a href="/open">How to analyze it on your computer</a>
                : found.help && found.verdict !== 'ok' && <button type="button" className="act" onClick={() => showGuide(found.help!)}>Show me where to find it</button>}
            </div>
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
