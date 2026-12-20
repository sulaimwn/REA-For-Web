'use client';

import type { StudioProject } from '@rea-studio/schema';
import '@xyflow/react/dist/style.css';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Focus } from '../lib/graph-view';
import { indexProject, type DemoEntry, type Tour } from '../lib/project';
import { CommandPalette } from './CommandPalette';
import { PaneDivider, usePaneSizes } from './PaneDivider';
import { useExplorerHistory } from './useExplorerHistory';
import { GraphPane } from './GraphPane';
import { AskPanel } from './AskPanel';
import { Inspector } from './Inspector';
import { Bookmark, Overview, Saved } from './Workspace';
import { useWorkspace } from './useWorkspace';
import { Sidebar } from './Sidebar';
import { RepositoryLinks } from './SiteChrome';

const APP_KIND_LABEL: Record<StudioProject['target']['appKind'], string> = {
  electron: 'Electron app',
  javascript: 'JavaScript app',
  dotnet: '.NET program',
  web: 'Website',
  native: 'Native program',
  android: 'Android app',
};

/** Loads a pre-built demo project by slug, then shows it. */
export function Explorer({ demo, embedded = false, actions }: { demo: DemoEntry; embedded?: boolean; actions?: ReactNode }) {
  const [project, setProject] = useState<StudioProject | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tours, setTours] = useState<Tour[]>([]);

  useEffect(() => {
    let live = true;
    if (demo.tours > 0) {
      fetch(`/projects/${demo.slug}.tours.json`)
        .then((r) => (r.ok ? (r.json() as Promise<{ tours: Tour[] }>) : { tours: [] }))
        .then((d) => live && setTours(d.tours))
        .catch(() => undefined); // Tours are optional; the explorer works without them.
    }
    fetch(`/projects/${demo.slug}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<StudioProject>;
      })
      .then((p) => live && setProject(p))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [demo.slug, demo.tours]);

  const Wrap = embedded ? 'div' : 'main';
  if (error) return <Wrap className="center">Couldn’t load this project ({error}).</Wrap>;
  if (!project) return <Wrap className="center">Loading {demo.title}…</Wrap>;
  return <ProjectExplorer project={project} title={demo.title} note={demo.sample} tours={tours} embedded={embedded} actions={actions} />;
}

interface ProjectExplorerProps {
  project: StudioProject;
  title: string;
  /** Extra context shown in the banner, e.g. that a demo fixture is trimmed. */
  note?: string | null;
  /** Extra controls for the top bar, e.g. "Open another file". */
  actions?: ReactNode;
  /** Pre-generated Ask answers to show in the Ask tab. */
  tours?: Tour[];
  /** Shown inside another page (the landing): no site name, no URL syncing, fills its container. */
  embedded?: boolean;
  localFile?: boolean;
}

/** The three-pane explorer for an already-loaded StudioProject. */
export function ProjectExplorer({ project, title, note = null, actions, tours = [], embedded = false, localFile = false }: ProjectExplorerProps) {
  const ix = useMemo(() => indexProject(project), [project]);
  const panes = usePaneSizes();
  const { selectedId, focus, visit, move, canBack, canForward } = useExplorerHistory(ix, !embedded && !localFile);
  const workspace = useWorkspace(project.id, title, !embedded);
  const tabs = embedded ? ['inspector', 'ask'] as const : ['overview', 'inspector', 'ask', 'saved'] as const;
  const [chosenTab, setSideTab] = useState<typeof tabs[number] | null>(null);
  const sideTab = chosenTab ?? (embedded || selectedId ? 'inspector' : 'overview');
  const [filterOpen, setFilterOpen] = useState(false);
  const setFocus = (focus: Focus) => visit(prev => ({ ...prev, focus }));
  const showAnswerNodes = useCallback((ids: string[]) => {
    visit(prev => {
      if (ids.length) return { ...prev, focus: { mode: 'set', ids, label: 'Nodes in the answer' } };
      return prev.focus.mode === 'set' ? { ...prev, focus: { mode: 'overview' } } : prev;
    });
  }, [visit]);
  const inspector = useRef<HTMLDivElement>(null);
  const inspectorTab = useRef<HTMLButtonElement>(null);
  const select = useCallback((id: string, zoom = false) => {
    visit(prev => ({ selectedId: id, focus: zoom ? { mode: 'node', id } : prev.focus }));
    setSideTab('inspector');
    if (inspector.current) inspector.current.scrollTop = 0;
  }, [visit]);
  const inspectCitation = useCallback((id: string) => {
    select(id);
    inspectorTab.current?.focus({ preventScroll: true });
    inspectorTab.current?.scrollIntoView({ block: 'nearest' });
  }, [select]);
  const selectAndFocus = useCallback((id: string) => {
    select(id, true);
  }, [select]);

  const a = project.analysis;
  const gaps = ix.byKind.get('analysis-gap')?.length ?? 0;
  const complete = a.coverage.status === 'complete';
  return (
    <div className={`explorer ${embedded ? 'explorer--embedded' : ''}`}>
      <header className="topbar">
        {!embedded && (
          <Link href="/" className="wordmark">
            REA for Web
          </Link>
        )}
        <div className="topbar__app">
          <strong>{title}</strong>
          {project.target.version && <span className="topbar__version">{project.target.version}</span>}
          <span className="muted">{APP_KIND_LABEL[project.target.appKind]}</span>
          <span className={`status ${complete ? 'status--complete' : 'status--partial'}`}>{complete ? 'Complete analysis' : 'Partial analysis'}</span>
        </div>
        {!embedded && <CommandPalette ix={ix} onSelect={selectAndFocus} actions={{
          'Architecture overview': () => setFocus({ mode: 'overview' }),
          'Graph filters': () => setFilterOpen(true),
          'Project overview and export': () => setSideTab('overview'),
          'Saved work and recent projects': () => setSideTab('saved'),
          'Open Inspector': () => setSideTab('inspector'),
          'Open Ask': () => setSideTab('ask'),
          ...(selectedId ? { 'Focus selected node': () => selectAndFocus(selectedId) } : {}),
          ...(canBack ? { 'Go back': () => move(-1) } : {}),
          ...(canForward ? { 'Go forward': () => move(1) } : {}),
        }} />}
        {actions}
        {!embedded && <RepositoryLinks />}
        <div className="topbar__meta num">
          {a.engine.package} {a.engine.version} · {project.nodes.length.toLocaleString()} nodes · {project.edges.length.toLocaleString()} links
        </div>
      </header>

      {(a.coverage.status !== 'complete' || note) && (
        <div className="banner" role="note">
          {a.coverage.status !== 'complete' && (
            <span>
              REA couldn’t fully analyze this app
              {a.filesWithAnalysisIssues > 0 && <> ({a.filesWithAnalysisIssues} files lost relationship details{gaps > 0 && `, ${gaps} gaps`})</>}. Anything
              marked “not found” may still exist.
            </span>
          )}
          {note && <span className="muted"> {note}.</span>}
        </div>
      )}

      <div className="panes" style={embedded ? undefined : panes.style}>
        <Sidebar ix={ix} selectedId={selectedId} onSelect={selectAndFocus} />
        {!embedded && <PaneDivider side="left" panes={panes} />}
        <GraphPane ix={ix} filterOpen={filterOpen} setFilterOpen={setFilterOpen}
          back={canBack ? () => move(-1) : null} forward={canForward ? () => move(1) : null} focus={focus} selectedId={selectedId} onSelect={select} onFocus={setFocus} />
        {!embedded && <PaneDivider side="right" panes={panes} />}
        <div className="side">
          <div className="tabs side__tabs" role="tablist" aria-label="Details">
            {tabs.map((t) => (
              <button key={t} ref={t === 'inspector' ? inspectorTab : null} type="button" role="tab" aria-selected={sideTab === t} className={`tab ${sideTab === t ? 'tab--on' : ''}`} onClick={() => setSideTab(t)}>
                {t[0]!.toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
          {workspace.error && <p role="alert" className="error">{workspace.error}</p>}
          {!embedded && <div className="side__panel" hidden={sideTab !== 'overview'}>
            <Overview ix={ix} title={title} note={note} workspace={workspace} onSelect={selectAndFocus} />
          </div>}
          {!embedded && <div className="side__panel" hidden={sideTab !== 'saved'}>
            <Saved ix={ix} workspace={workspace} onSelect={selectAndFocus} onShowNodes={showAnswerNodes} />
          </div>}
          <div ref={inspector} className="side__panel" hidden={sideTab !== 'inspector'}>
            {selectedId && !embedded && <Bookmark key={selectedId} id={selectedId} workspace={workspace} />}
            <Inspector ix={ix} node={selectedId ? ix.byId.get(selectedId) ?? null : null} onSelect={selectAndFocus} onFocus={setFocus} />
          </div>
          <div className="side__panel" hidden={sideTab !== 'ask'}>
            <AskPanel workspace={embedded ? null : workspace} ix={ix} tours={tours} onSelect={inspectCitation} onShowNodes={showAnswerNodes} />
          </div>
        </div>
      </div>
    </div>
  );
}
