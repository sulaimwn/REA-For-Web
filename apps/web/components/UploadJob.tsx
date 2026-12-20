'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { StudioProject } from '@rea-studio/schema';
import type { JobStatus } from '@rea-studio/pipeline/contracts';
import { Elapsed } from './Elapsed';
import { ProjectExplorer } from './Explorer';
import { projectForUpload } from '../lib/upload-project';
import { SiteFooter, SiteHeader } from './SiteChrome';

export function UploadJob({ id }: { id: string }) {
  const [status, setStatus] = useState<JobStatus | null>(null),
    [project, setProject] = useState<StudioProject | null>(null),
    [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [started, setStarted] = useState(0);
  const [canRetry, setCanRetry] = useState(false);
  useEffect(() => {
    setError(null);
    const token = sessionStorage.getItem(`rea-job:${id}`);
    if (!token) {
      setError(
        'This result is private to the browser session that uploaded it.',
      );
      return;
    }
    setCanRetry(true);
    setStarted(prev => prev || Number(sessionStorage.getItem('rea-start:' + id)) || Date.now());
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const headers = { Authorization: `Bearer ${token}` };
        const response = await fetch(`/api/jobs/${id}`, {
          headers,
          signal: abort.signal,
          cache: 'no-store',
        });
        if ([401, 403, 404, 410].includes(response.status)) {
          setCanRetry(false);
          throw new Error('This result has expired or is unavailable in this session. Check the original tab or start a new upload.');
        }
        const payload = await response.json();
        if (!response.ok)
          throw new Error(payload.error ?? 'Could not read analysis status.');
        const state = payload as JobStatus;
        setStatus(state);
        if (state.status === 'failed') return;
        if (state.status === 'succeeded') {
          const result = await fetch(`/api/jobs/${id}/project`, {
            headers,
            signal: abort.signal,
            cache: 'no-store',
          });
          if (!result.ok)
            throw new Error('Could not load the analysis result.');
          setProject(projectForUpload((await result.json()) as StudioProject, state.uploadName));
          return;
        }
        timer = setTimeout(() => void poll(), 1000);
      } catch (e) {
        if (!abort.signal.aborted)
          setError(e instanceof TypeError || e instanceof SyntaxError ? 'Connection interrupted while checking the analysis.' : e instanceof Error ? e.message : 'Analysis is unavailable.');
      }
    }
    void poll();
    return () => {
      abort.abort();
      if (timer) clearTimeout(timer);
    };
  }, [id, attempt]);
  if (project)
    return (
      <ProjectExplorer
        key={id}
        project={project}
        title={project.target.name}
      />
    );
  const failed = status?.status === 'failed';
  return (
    <>
    <SiteHeader uploadsAvailable />
    <main className="doc">
      <Link href="/upload">← Upload an app</Link>
      <h1>
        {status?.errorCode === 'timeout'
          ? 'Analysis timed out'
          : error || failed
            ? 'Analysis unavailable'
            : 'Analyzing your app'}
      </h1>
      {status?.uploadName && <strong className="job-name">{status.uploadName}</strong>}
      {!failed && !error && started > 0 && <p><Elapsed since={started} /></p>}
      {!failed && !error && (
        <ol className="analysis-stages" aria-label="Analysis stages">
          <li>Upload received</li>
          <li aria-current={status?.status === 'queued' ? 'step' : undefined}>
            {status?.status === 'running' || status?.status === 'succeeded' ? 'Worker started' : 'Waiting for a worker'}
          </li>
          <li aria-current={status?.status === 'running' ? 'step' : undefined}>Analyze the app and build its map</li>
        </ol>
      )}
      <p role="status" aria-live="polite">
        {error ??
          status?.error ??
          status?.progress?.message ??
          (status?.status === 'queued'
            ? 'Waiting for the analysis worker…'
            : 'Checking analysis status…')}
      </p>
      {error && canRetry && <>
        <p>Your job may still be running. Check again without uploading the file a second time.</p>
        <button className="btn" onClick={() => setAttempt(n => n + 1)}>Retry status check</button>
      </>}
      {failed ? (
        <>
          {status.progress && (
            <p className="muted">Last step: {status.progress.message}</p>
          )}
          {status.errorCode === 'timeout' && <p>This app reached the analysis time limit. Try a smaller build or <Link href="/open">analyze locally</Link>.</p>}
          <Link className="btn" href="/upload">
            Choose another file
          </Link>
        </>
      ) : !error ? (
        <p className="muted">
          Large apps may take several minutes. You can reload this page while
          analysis runs.
        </p>
      ) : null}
      <SiteFooter />
    </main>
    </>
  );
}
