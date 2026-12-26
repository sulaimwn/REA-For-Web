'use client';

import type { StudioProject } from '@rea-studio/schema';
import { useEffect, useState } from 'react';
import type { DemoEntry } from '../../lib/demos';
import type { Preview as PreviewData } from '../../lib/preview';
import { Explorer, Preview } from './Explorer';

/** An example app. Its page arrives with the map drawn; the full project, with all the evidence, follows. */
export function DemoExplorer({ demo, preview }: { demo: Pick<DemoEntry, 'slug' | 'title' | 'sample'>; preview: PreviewData }) {
  const [project, setProject] = useState<StudioProject | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    setFailed(false);
    fetch(`/projects/${demo.slug}.json`, { signal: abort.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<StudioProject>;
      })
      .then(setProject)
      .catch(() => { if (!abort.signal.aborted) setFailed(true); });
    return () => abort.abort();
  }, [demo.slug, attempt]);
  if (project) return <Explorer project={project} title={demo.title} note={demo.sample} shareable />;
  return (
    <Preview anatomy={preview} title={demo.title} version={preview.version}>
      {failed ? (
        <p className="map-line" role="alert">The details behind this map didn’t load. <button type="button" className="act" onClick={() => setAttempt(attempt + 1)}>Try again</button></p>
      ) : <p className="map-line" role="status">Loading the evidence behind it…</p>}
    </Preview>
  );
}
