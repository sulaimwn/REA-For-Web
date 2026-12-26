'use client';

import { buildAnatomy, buildAround, buildParts, codeIn, idCodec, indexProject, type Anatomy, type AppKind } from '@rea-studio/anatomy';
import type { StudioProject } from '@rea-studio/schema';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MAX_CITES, searchFromView, START, type Tab, type View } from '../../lib/view';
import { Mat } from '../Mat';
import { Mark, REA_REPO_URL, REPO_URL } from '../site/Chrome';
import { tabId, Tabs } from '../Tabs';
import { ThemeSwitch } from '../ThemeSwitch';
import { useView } from '../useView';
import { useWorkspace } from '../useWorkspace';
import { AboutApp, AppIntro } from './AboutApp';
import { AskPanel } from './AskPanel';
import { CodeContext } from './Code';
import { EverythingView } from './EverythingView';
import { FilesView } from './FilesView';
import { Finder, type Action } from './Finder';
import { LimitsView } from './LimitsView';
import { NoteEditor, Notebook } from './Notebook';
import { PartDetails } from './PartDetails';
import { RefContext, type Refs } from './RefLink';

export const APP_KIND: Record<AppKind, string> = {
  electron: 'Electron app', javascript: 'JavaScript app', dotnet: '.NET program', web: 'Website', native: 'Native program', android: 'Android app',
};

interface HeadProps {
  title: string;
  version: string | null;
  appKind: AppKind;
  tools?: ReactNode;
}

export function ExplorerHead({ title, version, appKind, tools }: HeadProps) {
  return (
    <header className="bar">
      <Mark />
      <div className="bar__app">
        <h1>{title}</h1>
        <p>{[version, APP_KIND[appKind]].filter(Boolean).join(', ')}</p>
      </div>
      <div className="bar__tools">
        {tools}
        <ThemeSwitch />
      </div>
    </header>
  );
}

const TABS: [Tab, string][] = [['map', 'Map'], ['parts', 'Everything'], ['files', 'Files'], ['limits', 'What REA couldn’t see']];
type Side = 'about' | 'ask' | 'notes';
/** Where the panel is a sheet over the page instead of a column beside the map. The same width as in explorer.css. */
const isNarrow = () => window.matchMedia('(max-width: 1200px)').matches;

interface Props {
  project: StudioProject;
  title: string;
  /** What's different about this copy of the app, e.g. that a demo was trimmed. */
  note?: string | null;
  /** Extra controls for the top bar. */
  actions?: ReactNode;
  /**
   * `link`: the address carries the view and can be shared. `private`: someone's own app, whose part names shouldn't
   * end up in the address bar, the browser's history or a server's log.
   */
  address: 'link' | 'private';
}

/** The explorer for a loaded project. */
export function Explorer({ project, title, note = null, actions, address }: Props) {
  const ix = useMemo(() => indexProject(project), [project]);
  const parts = useMemo(() => buildParts(ix), [ix]);
  const anatomy = useMemo(() => buildAnatomy(project, ix, parts), [project, ix, parts]);
  const code = useMemo(() => codeIn(project), [project]);
  const { view, visit } = useView(ix, address);
  const workspace = useWorkspace(project.id, title, true);
  const [side, setSide] = useState<Side>('about');
  /** On small screens the panel is a sheet over the page; this opens it. */
  const [sheet, setSheet] = useState(false);
  const [asked, setAsked] = useState<{ text: string; n: number } | null>(null);
  const [everAsked, setEverAsked] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  /** What had the keyboard's focus before the sheet took it. */
  const cameFrom = useRef<HTMLElement | null>(null);

  const part = view.part ? parts.partOf.get(view.part) ?? null : null;
  const aroundPart = view.around ? parts.partOf.get(view.around) ?? null : null;
  const around = useMemo(() => (aroundPart ? buildAround(parts, aroundPart) : null), [aroundPart, parts]);
  const places = around?.places ?? anatomy.places;
  const following = anatomy.paths.find((p) => p.id === view.path) ?? null;
  const placed = (id: string) => places.get(id) ?? parts.partOf.get(id)?.nodes.map((n) => places.get(n.id)).find((a) => a !== undefined);
  const cited = useMemo(() => {
    if (!view.cites.length) return null;
    return { anchors: [...new Set(view.cites.map(placed).filter((a): a is string => a !== undefined))], missing: view.cites.filter((id) => placed(id) === undefined).map((id) => parts.partOf.get(id)!) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.cites, places, parts]);
  const [anchor, setAnchor] = useState<string | null>(null);
  const picked = part ? (anchor && places.size && [...part.nodes].some((n) => places.get(n.id) === anchor || anchor.startsWith(`${n.id}#`)) ? anchor : placed(part.id) ?? null) : null;

  const reveal = useCallback(() => {
    panel.current?.scrollTo({ top: 0 });
    if (!isNarrow()) return;
    if (!panel.current?.contains(document.activeElement)) cameFrom.current = document.activeElement as HTMLElement | null;
    setSheet(true);
  }, []);
  const shut = useCallback(() => {
    setSheet(false);
    cameFrom.current?.focus({ preventScroll: true });
  }, []);
  const openPart = useCallback((id: string) => {
    setSide('about');
    setAnchor(null);
    visit((v) => ({ part: id, path: null, cites: v.cites.includes(id) ? v.cites : [], ...(v.around ? { around: id } : {}) }));
    reveal();
  }, [visit, reveal]);
  const pick = useCallback((ids: string[], at: string) => {
    const id = ids[0]!;
    setSide('about');
    setAnchor(at);
    // On the whole-app map, picking the picked thing again puts it down. Around a part, picking walks to it.
    visit((v) => (v.around ? { part: id, around: id, path: null, cites: [] } : { part: v.part === id && at === anchor ? null : id, path: null, cites: [] }));
    reveal();
  }, [visit, reveal, anchor]);
  // A name stands for one part, which opens, or for several, which the map marks together.
  const refs = useMemo<Refs>(() => {
    const ids = idCodec(ix);
    const isOne = (at: string[]) => new Set(at.map((id) => parts.partOf.get(id)?.id)).size === 1;
    const several = (at: string[]): Partial<View> => ({ tab: 'map', around: null, part: null, path: null, cites: at.slice(0, MAX_CITES) });
    return {
      open: (at) => { if (isOne(at)) openPart(at[0]!); else visit(several(at)); },
      href: (at) => (address === 'private' ? '#explorer-main' : searchFromView({ ...START, ...(isOne(at) ? { part: at[0]! } : several(at)) }, ids)),
    };
  }, [ix, parts, openPart, visit, address]);
  /** On small screens the panel covers the map. Anything that changes the map has to bring it back into view. */
  const showMap = useCallback(() => {
    if (!isNarrow()) return;
    setSheet(false);
    const map = document.getElementById('view');
    map?.focus({ preventScroll: true });
    map?.scrollIntoView({ block: 'start' });
  }, []);
  // An answer marks its parts on the map by itself, but only there: it never closes or moves what someone is reading.
  const cite = useCallback((ids: string[], arrived = false) => {
    if (arrived) visit((v) => (ids.length && (v.tab !== 'map' || v.around) ? {} : { cites: ids.slice(0, MAX_CITES), ...(ids.length ? { path: null } : {}) }), true);
    else {
      visit({ tab: 'map', around: null, path: null, part: null, cites: ids.slice(0, MAX_CITES) });
      showMap();
    }
  }, [visit, showMap]);
  const ask = useCallback((text: string) => {
    setSide('ask');
    setEverAsked(true);
    setAsked((q) => ({ text, n: (q?.n ?? 0) + 1 }));
    reveal();
  }, [reveal]);
  const turnTo = (s: Side) => {
    setSide(s);
    if (s === 'ask') setEverAsked(true);
    panel.current?.scrollTo({ top: 0 });
  };
  const openSide = (s: Side) => {
    turnTo(s);
    reveal();
  };

  useEffect(() => {
    if (!sheet) return;
    panel.current?.focus({ preventScroll: true });
    const press = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) shut(); };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [sheet, shut]);

  const copy = useCopy();
  const tools: Action[] = [
    { name: 'Show the whole map', run: () => visit({ tab: 'map', around: null, part: null, path: null, cites: [] }) },
    { name: 'List everything found', run: () => visit({ tab: 'parts' }) },
    { name: 'Browse files', run: () => visit({ tab: 'files' }) },
    { name: 'What REA couldn’t see', run: () => visit({ tab: 'limits' }) },
    { name: 'Ask a question', run: () => openSide('ask') },
    { name: 'Notes and report', run: () => openSide('notes') },
    ...(part ? [{ name: `Show what’s around ${part.name}`, run: () => visit({ tab: 'map', around: part.id }) }] : []),
  ];
  const follow = (path: string | null) => {
    visit({ tab: 'map', around: null, part: null, cites: [], path });
    if (path) showMap();
  };
  const kept = workspace.records.bookmarks.length + workspace.records.answers.length;
  const partial = project.analysis.coverage.status !== 'complete' || project.analysis.coverage.truncated;

  return (
    <RefContext.Provider value={refs}><CodeContext.Provider value={code}>
    <div className="explorer">
      <a className="skip" href="#explorer-main">Skip to the map</a>
      <ExplorerHead title={title} version={project.target.version} appKind={project.target.appKind} tools={<>
        <Finder parts={parts} actions={tools} onPart={openPart} />
        {address === 'link' && <button type="button" className="btn btn--small bar__share" onClick={() => copy.run(location.href)}>{copy.done ? 'Link copied' : 'Copy link'}</button>}
        {actions}
      </>} />
      <div className="explorer__body">
        <main id="explorer-main" className="explorer__main">
          <div className="explorer__intro"><AppIntro title={title} summary={anatomy.summary} onMore={() => openSide('about')} /></div>
          <Tabs name="Views" panel="view" at={view.tab} onGo={(tab) => visit({ tab })}
            tabs={TABS.map(([id, label]) => [id, id === 'limits' && partial ? <>{label}<span className="tabs__flag" title="This app was only read in part"> partly read</span></> : label] as const)} />
          <div id="view" role="tabpanel" aria-labelledby={tabId('view', view.tab)} tabIndex={-1}>
            {view.tab === 'map' && (
              <>
                {around ? (
                  <p className="map-line"><button type="button" className="act" onClick={() => visit({ around: null })}>Whole app</button> <span aria-hidden="true">/</span> Around <span className="code">{around.part.name}</span></p>
                ) : cited ? (
                  <p className="map-line">Showing what the answer cites. <button type="button" className="act" onClick={() => visit({ cites: [] })}>Show everything again</button></p>
                ) : following ? (
                  <p className="map-line">Following <span className="code">{following.title}</span>. <button type="button" className="act" onClick={() => visit({ path: null })}>Stop</button></p>
                ) : null}
                <Mat key={around ? `around:${around.part.id}` : 'whole'} name={around ? `What’s around ${around.part.name}` : `Map of ${title}`} lanes={around?.lanes ?? anatomy.lanes} wires={around?.wires ?? anatomy.wires}
                  paths={around ? [] : anatomy.paths} picked={around ? null : picked} following={around ? null : following} cited={cited?.anchors ?? null} onPick={pick} />
                {cited && cited.missing.length > 0 && (
                  <p className="map-line">Also cited, but not drawn on this map: {cited.missing.slice(0, 12).map((p, i) => <span key={p.id}>{i > 0 && ', '}<button type="button" className="act code" onClick={() => openPart(p.id)}>{p.name}</button></span>)}.</p>
                )}
                <Legend kind={project.target.appKind} />
              </>
            )}
            {view.tab === 'parts' && <EverythingView parts={parts} picked={view.part} onPart={openPart} />}
            {view.tab === 'files' && <FilesView ix={ix} picked={view.part} onPart={openPart} />}
            {view.tab === 'limits' && <LimitsView ix={ix} note={note} onPart={openPart} />}
          </div>
          <p className="credits">
            {note && <>{note}. </>}
            Read by <a href={REA_REPO_URL}>REA</a>{/^\d/u.test(project.analysis.engine.version) && ` ${project.analysis.engine.version}`}, which finds things without running the app. Drawn by <a href={REPO_URL}>REA for Web</a>. You can <a href="/upload">upload an app of your own</a>.
          </p>
        </main>

        <aside className={`panel${sheet ? ' is-open' : ''}`} aria-label="Details">
          {/* On wide screens the panel changes beside the map while the focus stays on it. */}
          <p className="sr-only" role="status">{part && !sheet ? `Details of ${part.name} are in the panel.` : ''}</p>
          <div className="panel__tabs">
            <Tabs name="Details, questions and notes" panel="panel" at={side} onGo={turnTo}
              tabs={[['about', part ? 'Details' : 'About'], ['ask', 'Ask'], ['notes', kept ? <>Notes <span className="muted num">{kept}</span></> : 'Notes']]} />
            <button type="button" className="btn btn--small panel__shut" onClick={shut}>Close</button>
          </div>
          <div className="panel__body" id="panel" role="tabpanel" aria-labelledby={tabId('panel', side)} tabIndex={-1} ref={panel}>
            {workspace.error && <p role="alert" className="notice notice--bad">{workspace.error}</p>}
            {side === 'about' && (part ? (
              <PartDetails key={`${part.id} ${anchor}`} part={part} parts={parts} anatomy={anatomy} appKind={project.target.appKind} anchor={anchor} around={aroundPart === part} onPart={openPart}
                onAround={(on) => { visit({ tab: 'map', around: on ? part.id : null, path: null, cites: [] }); showMap(); }} onClose={() => { setAnchor(null); visit({ part: null, around: null }); if (sheet) shut(); }}
                note={<NoteEditor key={part.id} workspace={workspace} part={part} />} />
            ) : <AboutApp title={title} anatomy={anatomy} following={view.path} onFollow={follow} onAsk={ask} />)}
            {everAsked && <div hidden={side !== 'ask'}><AskPanel ix={ix} parts={parts} anatomy={anatomy} title={title} workspace={workspace} asked={asked} onCite={cite} /></div>}
            {side === 'notes' && <Notebook ix={ix} parts={parts} anatomy={anatomy} title={title} about={note} workspace={workspace} onPart={openPart} onCite={cite} />}
          </div>
        </aside>
        <div className="dock">
          <button type="button" className="btn btn--main" onClick={() => openSide('ask')}>Ask</button>
          <button type="button" className="btn" onClick={() => openSide('about')}>{part ? 'Details' : 'About'}</button>
          <button type="button" className="btn" onClick={() => openSide('notes')}>Notes</button>
        </div>
      </div>
    </div>
    </CodeContext.Provider></RefContext.Provider>
  );
}

export function Legend({ kind }: { kind: AppKind }) {
  return (
    <ul className="legend" aria-label="How to read the lines">
      <li><span className="sample" /> Seen in the code</li>
      <li><span className="sample sample--inferred" /> Worked out by REA</li>
      <li><span className="sample sample--heuristic" /> This site’s own guess</li>
      {kind === 'electron' && <li><span className="sample legend__message" /> Yellow: a message between page and app</li>}
      <li><span className="shape shape--gap" /> Hatched: couldn’t be read</li>
    </ul>
  );
}

function useCopy() {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 2500);
    return () => clearTimeout(t);
  }, [done]);
  return { done, run: (text: string) => void navigator.clipboard?.writeText(text).then(() => setDone(true), () => undefined) };
}

/** The first look, drawn from data built ahead of time, while the full project loads. */
export function Preview({ anatomy, title, version, children }: { anatomy: Pick<Anatomy, 'appKind' | 'lanes' | 'wires' | 'summary'>; title: string; version: string | null; children?: ReactNode }) {
  return (
    <div className="explorer" aria-busy="true">
      <ExplorerHead title={title} version={version} appKind={anatomy.appKind} />
      <div className="explorer__body">
        <main className="explorer__main">
          <div className="explorer__intro"><AppIntro title={title} summary={anatomy.summary} /></div>
          <div className="tabs" aria-hidden="true">{TABS.map(([id, label]) => <span key={id} className="tabs__tab" aria-selected={id === 'map'}>{label}</span>)}</div>
          <Mat name={`Map of ${title}`} lanes={anatomy.lanes} wires={anatomy.wires} />
          {children}
        </main>
        <aside className="panel" aria-label="Details">
          <div className="panel__body"><AboutApp title={title} anatomy={{ ...anatomy, checks: [], paths: [], questions: [] }} following={null} /></div>
        </aside>
      </div>
    </div>
  );
}
