'use client';

import { prepareAnatomy } from '@rea-studio/anatomy';
import type { StudioProject } from '@rea-studio/schema';
import { useEffect, useState } from 'react';
import type { DemoEntry } from '../../lib/demos';
import type { Preview as PreviewData } from '../../lib/preview';
import { REPO_URL } from '../site/Chrome';
import { Explorer, Preview } from './Explorer';

/** An example app. Its page arrives with the map drawn; the full project, with all the evidence, follows. */
export function DemoExplorer({ demo, preview }: { demo: Pick<DemoEntry, 'slug' | 'title' | 'what' | 'source' | 'license' | 'sample' | 'since'>; preview: PreviewData }) {
  const [project, setProject] = useState<StudioProject | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    setFailed(false);
    const load = async () => {
      const r = await fetch(`/projects/${demo.slug}.json`, { signal: abort.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json() as StudioProject;
    };
    Promise.all([load(), prepareAnatomy(preview.appKind)])
      .then(([loaded]) => setProject(loaded))
      .catch(() => { if (!abort.signal.aborted) setFailed(true); });
    return () => abort.abort();
  }, [demo.slug, preview.appKind, attempt]);
  if (project) return <Explorer project={project} title={demo.title} what={demo.what} source={demo.source && `${REPO_URL}/tree/main/fixtures/sample-apps/${demo.source}`} note={demo.sample} license={demo.license} address="link" changes={demo.since === null ? null : { since: demo.since, file: `/projects/${demo.slug}.changes.json`, lines: `/projects/${demo.slug}.lines.json` }} actions={<a className="btn btn--small bar__extra" href="/upload">Map your own app</a>} />;
  return (
    <Preview anatomy={preview} title={demo.title} what={demo.what} version={preview.version} canCompare={demo.since !== null}>
      {failed ? (
        <p className="map-line" role="alert">The details behind this map didn’t load. <button type="button" className="act" onClick={() => setAttempt(attempt + 1)}>Try again</button></p>
      ) : <p className="map-line" role="status">Loading the evidence behind it…</p>}
    </Preview>
  );
}
