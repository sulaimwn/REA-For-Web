'use client';

// Waiting for one upload's map, and then the map. Only the browser tab that uploaded the file holds the job's token,
// so nobody else can open the result, and a lost connection never means starting over.
import { prepareAnatomy } from '@rea-studio/anatomy';
import type { JobStatus } from '@rea-studio/pipeline/contracts';
import type { StudioProject } from '@rea-studio/schema';
import { useEffect, useRef, useState } from 'react';
import { doing, failureWords, queueWords, type Doing } from '../lib/job-words';
import { saveProject } from '../lib/save-project';
import { startAnalysis } from '../lib/send-app';
import { projectForUpload } from '../lib/upload-project';
import { Elapsed } from './Elapsed';
import { Explorer } from './explorer/Explorer';
import { ProjectBoundary } from './ProjectBoundary';
import { Page } from './site/Chrome';
import { Stages } from './Stages';

type Gone = 'private' | 'expired' | 'missing';
const read = (key: string) => { try { return sessionStorage.getItem(key); } catch { return null; } };

/** `api`: the upload server's address, empty when it's this site. */
export function UploadJob({ id, api }: { id: string; api: string }) {
  const [status, setStatus] = useState<JobStatus | null>(null);
  /** The last step worth telling. Some of the analyzer's lines aren't. */
  const [step, setStep] = useState<Doing | null>(null);
  const [project, setProject] = useState<StudioProject | null>(null);
  const [gone, setGone] = useState<Gone | null>(null);
  /** Checks in a row that got no answer. */
  const [lost, setLost] = useState(0);
  const [started, setStarted] = useState(0);
  const checkNow = useRef<() => void>(() => undefined);

  useEffect(() => {
    const token = read(`rea-job:${id}`);
    if (!token) { setGone('private'); return; }
    setStarted(Number(read(`rea-start:${id}`)) || Date.now());
    const abort = new AbortController();
    const headers = { Authorization: `Bearer ${token}` };
    let timer: ReturnType<typeof setTimeout> | undefined;
    let checks = 0;
    let misses = 0;
    let checking = false;
    let over = false;
    const stop = (why?: Gone) => { over = true; if (why) setGone(why); };

    async function check() {
      if (checking || over) return;
      checking = true;
      clearTimeout(timer);
      try {
        const get = (path: string) => fetch(`${api}${path}`, { headers, signal: abort.signal, cache: 'no-store' });
        const response = await get(`/api/jobs/${id}`);
        if ([401, 403, 404, 410].includes(response.status)) return stop('expired');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const state = await response.json() as JobStatus;
        // The upload got here but the request to start on it was lost. Ask again; it only ever starts once.
        if (state.status === 'awaiting-upload' && await startAnalysis(api, id, token!, abort.signal, 1) === 'missing') return stop('missing');
        if (state.status === 'succeeded') {
          setStatus(state);
          const result = await get(`/api/jobs/${id}/project`);
          if ([401, 403, 404, 410].includes(result.status)) return stop('expired');
          if (!result.ok) throw new Error(`HTTP ${result.status}`);
          const made = projectForUpload(await result.json() as StudioProject, state.uploadName);
          await prepareAnatomy(made.target.appKind);
          setProject(made);
          return stop();
        }
        setStatus(state);
        setStep((was) => doing(state.progress) ?? was);
        if (state.status === 'failed') return stop();
        misses = 0;
        setLost(0);
      } catch {
        // A closed laptop or a change of Wi-Fi. The analysis carries on without us, so keep asking.
        if (abort.signal.aborted) return;
        setLost(++misses);
      } finally {
        checking = false;
        checks++;
        if (!over && !abort.signal.aborted) timer = setTimeout(() => void check(), misses ? Math.min(15_000, 1000 * 2 ** misses) : checks < 60 ? 1000 : 3000);
      }
    }
    const soon = () => { if (document.visibilityState === 'visible') void check(); };
    checkNow.current = () => void check();
    void check();
    window.addEventListener('online', soon);
    document.addEventListener('visibilitychange', soon);
    return () => {
      abort.abort();
      clearTimeout(timer);
      window.removeEventListener('online', soon);
      document.removeEventListener('visibilitychange', soon);
    };
  }, [id, api]);

  const name = status?.uploadName ?? null;
  const failed = status?.status === 'failed';
  // Analyses take minutes and people switch tabs, so the tab's own title says how it's going.
  const title = project ? `${project.target.name}: your map is ready` : failed ? 'Your app couldn’t be read' : gone ? 'Map not available' : `Reading ${name ?? 'your app'}…`;
  useEffect(() => { document.title = `${title} | REA for Web`; }, [title]);

  if (project) {
    return (
      <ProjectBoundary again="Upload another app" onReset={() => { location.href = '/upload'; }}>
        <Explorer key={id} address="private" project={project} title={project.target.name} note="Only this browser tab can open this map. Save it to keep it"
          actions={<><button type="button" className="btn btn--small" onClick={() => saveProject(project)}>Save map</button><a className="btn btn--small bar__extra" href="/upload">Another app</a></>} />
      </ProjectBoundary>
    );
  }
  if (gone) {
    const [heading, text] = {
      private: ['This map belongs to another tab', 'Only the browser tab that uploaded the app can open its map. If that tab is still open, go back to it. If it’s closed, the map can’t be reached any more.'],
      expired: ['This map isn’t here any more', 'A map can be opened for a day after uploading. If yours is newer than that, go back to the tab you uploaded from.'],
      missing: ['The file didn’t arrive', 'The connection dropped before the whole file got here, so there’s nothing to read. Sending it again counts as another upload.'],
    }[gone] as [string, string];
    return (
      <Page here="upload">
        <h1>{heading}</h1>
        <p className="page__lead" role="alert">{text}</p>
        <div className="go"><a className="btn btn--main" href="/upload">Upload an app</a><a href="/open">Analyze it on your own computer</a></div>
      </Page>
    );
  }
  if (failed) {
    const { heading, text, tryLocal } = failureWords(status);
    return (
      <Page here="upload">
        <h1>{heading}</h1>
        {name && <p className="upload__name code">{name}</p>}
        <p className="page__lead" role="alert">{text}</p>
        {step && <p className="muted">It got as far as this step: {step.words}.</p>}
        <div className="go"><a className="btn btn--main" href="/upload">Upload another file</a>{tryLocal && <a href="/open">Analyze it on your own computer</a>}</div>
      </Page>
    );
  }
  const reading = status?.status === 'running' || status?.status === 'succeeded';
  return (
    <Page here="upload">
      <h1>Reading your app</h1>
      {name && <p className="upload__name code">{name}</p>}
      <Stages at={reading ? 'read' : 'wait'}>
        <p role="status">{lost > 1 ? 'Can’t reach the site right now. Your app is still being read; trying again…' : status?.status === 'succeeded' ? 'Done. Fetching the map…' : reading ? `${step?.words ?? 'Starting'}…` : status ? queueWords(status.ahead) : 'Checking on it…'}</p>
        {reading && step?.of && <progress className="meter" value={step.done} max={step.of} aria-label="This step" />}
        {started > 0 && <p className="muted"><Elapsed since={started} /> so far</p>}
        {lost > 1 && <button type="button" className="act" onClick={() => checkNow.current()}>Try now</button>}
      </Stages>
      <p>JavaScript and .NET apps usually take a minute or two. Native programs and Android apps can take much longer, up to half an hour.</p>
      <p className="job__keep"><strong>Keep this tab open.</strong> Only this tab can open the map. You can use other tabs, and reloading this one is fine. While you wait, here’s <a href="/explore/github-desktop" target="_blank" rel="noreferrer">GitHub Desktop taken apart</a>.</p>
    </Page>
  );
}
