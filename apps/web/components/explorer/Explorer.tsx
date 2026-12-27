'use client';

import { buildAround, count, idCodec, type Anatomy, type AppKind, type Card, type Lane, type Part, type Row } from '@rea-studio/anatomy';
import type { Comparison } from '@rea-studio/anatomy/compare';
import type { StudioProject } from '@rea-studio/schema';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { joinedTo } from '../../lib/leads';
import { notHere } from '../../lib/not-here';
import type { Version } from '../../lib/open-app';
import { tell } from '../../lib/told';
import { spots } from '../../lib/trace';
import { MAX_CITES, searchFromView, START, type Side, type Tab, type View } from '../../lib/view';
import { anchorSelector, Mat } from '../Mat';
import { nameOf, type InHand } from '../../lib/dropped';
import type { Found } from '../../lib/app-in-folder';
import { Announcer, useSay } from '../Say';
import { Mark, REA_REPO_URL, REPO_URL } from '../site/Chrome';
import { tabId, Tabs } from '../Tabs';
import { ThemeSwitch } from '../ThemeSwitch';
import { useCopy } from '../useCopy';
import { useDrop } from '../useDrop';
import { useNarrow, useView } from '../useView';
import { useWorkspace } from '../useWorkspace';
import { AboutApp, AppIntro, Steps } from './AboutApp';
import type { AskProps, Marks } from './AskPanel';
import { CodeContext } from './Code';
import { useAgainst } from './useAgainst';
import { Finder, type Action } from './Finder';
import { NoteEditor } from './NoteEditor';
import { GroupDetails, PartDetails } from './PartDetails';
import { RefContext, type Refs } from './RefLink';

export const APP_KIND: Record<AppKind, string> = {
  electron: 'Electron app', javascript: 'JavaScript app', dotnet: '.NET program', web: 'Website', native: 'Native program', android: 'Android app', extension: 'Browser extension', 'editor-extension': 'VS Code extension', 'npm-package': 'npm package',
};

interface HeadProps {
  title: string;
  /** The map this one was opened from: the app that this is a file of. */
  within?: { title: string; onBack: () => void } | null;
  version: string | null;
  appKind: AppKind;
  tools?: ReactNode;
}

export function ExplorerHead({ title, version, appKind, tools, within = null }: HeadProps) {
  return (
    <header className="bar">
      <Mark />
      <div className="bar__app">
        {within && <p className="bar__within"><button type="button" className="act" onClick={within.onBack}>{within.title}</button> <span aria-hidden="true">/</span></p>}
        <h1 tabIndex={-1}>{title}</h1>
        <p>{[version, APP_KIND[appKind]].filter(Boolean).join(', ')}</p>
      </div>
      <div className="bar__tools">
        {tools}
        <ThemeSwitch />
      </div>
    </header>
  );
}

const TABS: [Tab, string][] = [['map', 'Map'], ['parts', 'Everything'], ['files', 'Files'], ['limits', 'Blind spots'], ['changes', 'What changed']];
/** Whatever isn't in sight at first comes once the map is drawn. */
const LATER = {
  changes: () => import('./ChangesView').then((m) => ({ default: m.ChangesView }), () => ({ default: NotThere })),
  parts: () => import('./EverythingView').then((m) => ({ default: m.EverythingView }), () => ({ default: NotThere })),
  files: () => import('./FilesView').then((m) => ({ default: m.FilesView }), () => ({ default: NotThere })),
  limits: () => import('./LimitsView').then((m) => ({ default: m.LimitsView }), () => ({ default: NotThere })),
  notes: () => import('./Notebook').then((m) => ({ default: m.Notebook }), () => ({ default: NotThere })),
};
const askPanel = () => import('./AskPanel');
/** All of it at once, so that nobody waits for it later, and it's there without a connection. */
export const loadRest = () => Promise.all([askPanel().then((m) => m.loadAnswers()), ...Object.values(LATER).map((load) => load())]);
const [ChangesView, EverythingView, FilesView, LimitsView, Notebook] = [lazy(LATER.changes), lazy(LATER.parts), lazy(LATER.files), lazy(LATER.limits), lazy(LATER.notes)];
/** A part of the page that's only fetched when it's needed. After a new release of the site it's gone from the server. */
function NotThere() { return <p className="notice" role="alert">{notHere('shows this')}</p>; }
/** An example with messages to follow, for apps that have none. */
const WITH_PATHS = { title: 'Tiny Notes for Electron', href: '/explore/tiny-electron' };

/** What the yellow lines stand for, in the kinds of maps that have them. */
const YELLOW: Partial<Record<StudioProject['target']['appKind'], string>> = { electron: 'a message between page and app', extension: 'a message from one part to another', 'editor-extension': 'what runs when you pick or do that', 'npm-package': 'what runs then' };

export interface ExplorerProps {
  project: StudioProject;
  title: string;
  /** What the app is, in a sentence, for one of the site's own examples. */
  what?: string | null;
  /** Where its source code can be read, for the examples we wrote ourselves. */
  source?: string | null;
  /** What's different about this copy of the app, e.g. that a demo was trimmed. */
  note?: string | null;
  /** The license that the code in it is under, for an example that somebody else wrote. */
  license?: string | null;
  /** Extra controls for the top bar. */
  actions?: ReactNode;
  /** What else can be done with this app, right below its summary. */
  more?: ReactNode;
  /**
   * `link`: the address carries the view and can be shared. `private`: someone's own app, whose part names shouldn't
   * end up in the address bar, the browser's history or a server's log.
   */
  address: 'link' | 'private';
  /** The map came as a file, without the app. What it says of itself, nobody here can check. */
  hearsay?: boolean;
  /** The app this map was made from, on the visitor's own disk, with what it's called there and when it was last changed. */
  app?: File | null;
  called?: string | null;
  changed?: number | null;
  /** Another version of the app, that came along with it. */
  other?: Version | null;
  /** An older version that lay in the same folder. */
  beside?: Found['older'] | null;
  /** The map this one was opened from, when it's of a single file of an app. */
  within?: HeadProps['within'];
  /** Opens the map of one file of the app. Null where the app isn't at hand. */
  onFile?: ((path: string) => void) | null;
  /** Makes room for another app, on a page where that can't be a link: it would throw this map away. */
  onAnother?: (() => void) | null;
  /** The other version of an app can be a folder. Not on a phone. */
  canPickFolders?: boolean;
  /** An example's comparison with an earlier version: which one, the file that has it, and the one with the lines. */
  changes?: { since: string; file: string; lines: string } | null;
}

/** The explorer for a loaded project. */
export function Explorer(props: ExplorerProps) {
  return <Announcer><Exploring {...props} /></Announcer>;
}

const NOTHING_MARKED: Partial<View> = { path: null, cites: [] };
const placesOf = (lanes: readonly Lane[]) => new Map<string, Row | Card>(lanes.flatMap((l) => l.cards.flatMap((c) => [[c.id, c] as const, ...c.rows.map((r) => [r.id, r] as const)])));

function Exploring({ project, title, what = null, source = null, note = null, license = null, actions, more, address, hearsay = false, app = null, called = null, changed = null, other = null, beside = null, changes = null, within = null, onFile = null, onAnother = null, canPickFolders = false }: ExplorerProps) {
  const { ix, parts, anatomy, code } = tell(project);
  const { view, visit } = useView(ix, address, project);
  const { side } = view;
  const narrow = useNarrow();
  /** The panel is open over the page, which can't be reached until it's closed. */
  const covered = narrow && view.open;
  const workspace = useWorkspace(project.id, title, true);
  const say = useSay();
  const [asked, setAsked] = useState<{ text: string; n: number } | null>(null);
  const [everAsked, setEverAsked] = useState(false);
  const { panel: asking, load: loadAsk } = useAskPanel();
  const panel = useRef<HTMLDivElement>(null);
  const aside = useRef<HTMLElement>(null);

  const part = view.part ? parts.partOf.get(view.part) ?? null : null;
  const aroundPart = view.around ? parts.partOf.get(view.around) ?? null : null;
  const around = useMemo(() => (aroundPart ? buildAround(ix, parts, aroundPart) : null), [aroundPart, ix, parts]);
  const lanes = around?.lanes ?? anatomy.lanes;
  const places = around?.places ?? anatomy.places;
  const drawn = useMemo(() => placesOf(lanes), [lanes]);
  const following = anatomy.paths.find((p) => p.id === view.path) ?? null;
  const placed = (id: string) => places.get(id) ?? parts.partOf.get(id)?.nodes.map((n) => places.get(n.id)).find((a) => a !== undefined);
  const cited = useMemo(() => {
    if (!view.cites.length) return null;
    return { anchors: [...new Set(view.cites.map(placed).filter((a): a is string => a !== undefined))], missing: view.cites.filter((id) => placed(id) === undefined).map((id) => parts.partOf.get(id)!) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.cites, places, parts]);
  // The place someone picked, as long as it's one of this part's: an old link may name another.
  const isAt = view.at !== null && part !== null && (drawn.get(view.at)?.ids ?? []).some((id) => part.nodes.some((n) => n.id === id));
  const picked = part ? (isAt ? view.at : placed(part.id) ?? null) : null;
  /** Everything a picked row stands for, when that's more than one part. */
  const group = useMemo(() => {
    const row = isAt ? drawn.get(view.at!) : undefined;
    const found = row ? [...new Set(row.ids.map((id) => parts.partOf.get(id)).filter((p): p is Part => p !== undefined))] : [];
    return row && found.length > 1 ? { row, found } : null;
  }, [isAt, drawn, view.at, parts]);

  /** An example has no other version than the one that may have come with it. */
  const canCompare = address === 'private' || changes !== null;
  const tab = view.tab === 'changes' && !canCompare ? 'map' : view.tab;
  const mine = useMemo(() => ({ app, called, changed }), [app, called, changed]);
  const versions = useAgainst(project, { mine, first: other, ready: changes, wanted: tab === 'changes' });
  /** Another app dropped on an open map is held against it. */
  const compare = (name: string, find: () => Promise<InHand>) => { visit({ tab: 'changes', open: false }); versions.read(name, find); };
  const compareWith = (given: InHand) => { if (given.folder || given.found || given.files.length) compare(nameOf(given), async () => given); };
  const compareBeside = () => { if (beside) compare(`${title} ${beside.version}`, async () => ({ folder: null, files: [], found: await beside.take() })); };
  /** For a question about it. An example's comes with the page, and is only fetched once somebody wants to know. */
  const known = versions.against.is === 'known' ? versions.against : null;
  const changedIn = useCallback(async (): Promise<{ comparison: Comparison; open: 'before' | 'after' } | null> => {
    if (known || !changes) return known;
    const answer = await fetch(changes.file);
    if (!answer.ok) throw new Error();
    return { comparison: await answer.json() as Comparison, open: 'after' };
  }, [known, changes]);
  const since = known ? known.comparison[known.open === 'after' ? 'before' : 'after'].version : changes?.since ?? null;
  const questions = useMemo(() => [...anatomy.questions.slice(0, 1), ...(since ? [`What changed ${known?.open === 'before' ? 'in' : 'since'} ${since}?`] : []), ...anatomy.questions.slice(1)], [anatomy.questions, since, known?.open]);
  const over = useDrop(address === 'private' ? compareWith : null);
  const joined = useMemo(() => (picked && !around ? joinedTo(picked, lanes, anatomy.wires) : null), [picked, around, lanes, anatomy.wires]);

  // Focus. Pressing something can remove it or cover it, and then the keyboard has to be put somewhere that makes
  // sense: on what was opened, or back where it came from.
  const next = useRef<(() => Element | null | undefined) | null>(null);
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const focusOn = useCallback((find: () => Element | null | undefined) => { next.current = find; bump(); }, []);
  useEffect(() => {
    const find = next.current;
    next.current = null;
    const el = find?.();
    if (el instanceof HTMLElement) el.focus({ preventScroll: true });
  });
  // The question box may still be on its way when someone goes to it.
  const toTheBox = useRef(false);
  const theBox = () => {
    const box = document.getElementById('ask-question');
    toTheBox.current = box === null;
    return box;
  };
  useEffect(() => { if (asking && toTheBox.current) theBox()?.focus({ preventScroll: true }); }, [asking]);
  const cameFrom = useRef<HTMLElement | null>(null);
  const theMap = () => document.getElementById('view');
  const theOpened = () => panel.current?.querySelector('[data-focus]') ?? panel.current;

  /** Shows the panel. A keyboard goes along with it, and so does everyone on a small screen; a mouse leaves the focus alone. */
  const reveal = useCallback((keyboard: boolean, find: () => Element | null | undefined = theOpened) => {
    panel.current?.scrollTo({ top: 0 });
    const inside = panel.current?.contains(document.activeElement) ?? false;
    if (!inside && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) cameFrom.current = document.activeElement;
    if (inside || keyboard || narrow) focusOn(find);
  }, [narrow, focusOn]);
  const goBack = useCallback(() => {
    const from = cameFrom.current;
    focusOn(() => (from?.isConnected && !from.closest('[inert], [hidden]') ? from : theMap()));
  }, [focusOn]);
  /** Closing isn't a step of its own: Back goes to before the panel was opened. */
  const shut = useCallback(() => {
    visit({ open: false }, true);
    goBack();
  }, [visit, goBack]);
  // The browser's own Back can close it too.
  const wasCovered = useRef(covered);
  useEffect(() => {
    const now = document.activeElement;
    if (wasCovered.current && !covered && (now === null || now === document.body || aside.current?.contains(now))) goBack();
    wasCovered.current = covered;
  }, [covered, goBack]);
  /** What was picked on the map stays in sight: the panel opens on the other side. */
  const [isLeft, setIsLeft] = useState(false);
  useLayoutEffect(() => {
    if (!covered) return;
    const at = picked ? theMap()?.querySelector(anchorSelector(picked))?.getBoundingClientRect() : undefined;
    setIsLeft(at !== undefined && at.left + at.width / 2 > window.innerWidth / 2);
  }, [covered, picked]);

  /** What's marked was chosen somewhere else than on the map, so the map has to move to it. */
  const bring = useRef(true);
  const openPart = useCallback((id: string, keyboard = false) => {
    bring.current = true;
    visit((v) => ({ part: id, at: null, path: null, cites: v.cites.includes(id) ? v.cites : [], side: 'about', open: narrow, ...(v.around ? { around: id } : {}) }));
    if (!narrow) say(`Details of ${parts.partOf.get(id)?.name ?? 'this part'} are in the panel.`);
    reveal(keyboard);
  }, [visit, reveal, narrow, parts, say]);
  const pick = useCallback((ids: string[], anchor: string, keyboard: boolean) => {
    const id = ids[0]!;
    bring.current = false;
    // On the whole-app map, picking the picked thing again puts it down, unless the panel has to open for it.
    // Around a part, picking walks to it.
    visit((v) => (v.around ? { part: id, at: null, around: id, ...NOTHING_MARKED, side: 'about', open: narrow }
      : !narrow && v.part === id && picked === anchor && v.side === 'about' ? { part: null, at: null, ...NOTHING_MARKED }
        : { part: id, at: anchor === places.get(id) ? null : anchor, ...NOTHING_MARKED, side: 'about', open: narrow }));
    const again = !narrow && !view.around && view.part === id && picked === anchor && side === 'about';
    if (again) return;
    if (!narrow && !keyboard) say(`Details of ${parts.partOf.get(id)?.name ?? 'this part'} are in the panel.`);
    reveal(keyboard);
  }, [visit, reveal, narrow, picked, places, view.around, view.part, side, parts, say]);
  /** From the panel to another place on the map. */
  const goTo = useCallback((ids: string[], anchor: string) => {
    bring.current = true;
    visit({ part: ids[0]!, at: anchor === places.get(ids[0]!) ? null : anchor, ...NOTHING_MARKED, side: 'about', open: narrow });
    if (!narrow) say(`Details of ${parts.partOf.get(ids[0]!)?.name ?? 'this part'} are in the panel.`);
    reveal(true);
  }, [visit, reveal, narrow, places, parts, say]);
  // A name stands for one part, which opens, or for several, which the map marks together.
  const refs = useMemo<Refs>(() => {
    const ids = idCodec(ix);
    const isOne = (at: string[]) => new Set(at.map((id) => parts.partOf.get(id)?.id)).size === 1;
    const several = (at: string[]): Partial<View> => ({ tab: 'map', around: null, part: null, at: null, path: null, cites: at.slice(0, MAX_CITES) });
    return {
      open: (at) => { if (isOne(at)) openPart(at[0]!); else { bring.current = true; visit({ ...several(at), open: false }); say(`${count(new Set(at.map((id) => parts.partOf.get(id)?.id)).size, 'part')} marked on the map.`); showMap(); } },
      href: (at) => (address === 'private' ? null : searchFromView({ ...START, ...(isOne(at) ? { part: at[0]! } : several(at)) }, ids)),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ix, parts, openPart, visit, address, narrow, say]);
  /** On small screens the panel covers the map. Anything that changes the map has to bring it back into view. */
  const showMap = () => {
    if (!narrow) return;
    // Once it's drawn anew: a path's words come above the map, and a browser would keep the map where it was.
    focusOn(() => { const map = theMap(); map?.scrollIntoView({ block: 'start' }); return map; });
  };

  // Marks. An answer puts its parts on the map by itself only where nobody has looked at anything else since asking.
  const now = useRef(view);
  now.current = view;
  const whenAsked = useRef<View | null>(null);
  const [answered, setAnswered] = useState<string[] | null>(null);
  const start = useCallback(() => {
    if (answered && answered === now.current.cites) visit({ cites: [] }, true);
    setAnswered(null);
    whenAsked.current = { ...now.current, ...(answered === now.current.cites ? { cites: [] } : {}) };
  }, [visit, answered]);
  const mark = useCallback(({ cites, path }: Marks, arrived = false) => {
    if (arrived) {
      const was = whenAsked.current;
      const v = now.current;
      if (!was || v.tab !== 'map' || v.around || v.part !== was.part || v.path !== was.path || v.cites.join() !== was.cites.join()) return;
      visit({ cites, path }, true);
    } else {
      bring.current = true;
      visit({ tab: 'map', around: null, part: null, at: null, cites, path, ...(cites.length || path ? { open: false } : {}) });
      if (cites.length || path) showMap();
    }
    setAnswered(cites.length ? cites : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visit, narrow]);
  const ask = (text: string) => {
    visit({ side: 'ask', open: narrow });
    setEverAsked(true);
    setAsked((q) => ({ text, n: (q?.n ?? 0) + 1 }));
    reveal(true, theBox);
  };
  const turnTo = (s: Side) => {
    visit({ side: s });
    if (s === 'ask') setEverAsked(true);
    panel.current?.scrollTo({ top: 0 });
  };
  /** `typing`: from the keyboard, so a question can be typed at once. On a phone that would bring up its keyboard. */
  const openSide = (s: Side, typing = false) => {
    if (s === 'ask') setEverAsked(true);
    visit({ side: s, open: narrow });
    reveal(true, s === 'ask' && typing ? theBox : undefined);
  };
  if (side === 'ask' && !everAsked) setEverAsked(true);

  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return;
      if (covered) shut();
      else if (aside.current?.contains(document.activeElement)) goBack();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [covered, shut, goBack]);

  // A map can be several screens tall. What was just found, followed or marked is brought into view, unless some of it
  // is there already.
  const marked = cited?.anchors ?? (following ? spots(following) : picked ? [picked] : []);
  const markedKey = marked.join(' ');
  useEffect(() => {
    if (!marked.length || !bring.current || covered || tab !== 'map') return;
    bring.current = false;
    // On a small screen a followed path is told right above the map, which is where it starts.
    if (narrow && following) return;
    const found = marked.map((id) => theMap()?.querySelector(anchorSelector(id))).filter((el) => el !== null && el !== undefined);
    const inSight = (el: Element) => { const r = el.getBoundingClientRect(); return r.top > 60 && r.bottom < window.innerHeight - (narrow ? 70 : 0); };
    // A path is told from its start, so its first two places have to be there. Of things marked together one is enough.
    const first = [...new Set(found)].slice(0, 2);
    if (!found.length || (following && !cited ? first.every(inSight) : found.some(inSight))) return;
    const top = (following && !cited ? first : found).reduce((a, b) => (b.getBoundingClientRect().top < a.getBoundingClientRect().top ? b : a));
    top.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markedKey, covered, tab, narrow]);

  // Someone's own map takes the place of the page they were waiting on. Its name is the first thing to hear.
  useEffect(() => {
    if (address === 'private') document.querySelector<HTMLElement>('.bar__app h1')?.focus({ preventScroll: true });
  }, [address]);

  // Reading another version can take a minute, and whoever waits for it may be anywhere on the page by then.
  const { against } = versions;
  const wasComing = useRef(false);
  useEffect(() => {
    const isDone = wasComing.current && against.is !== 'coming';
    wasComing.current = against.is === 'coming';
    // An example's comparison comes by itself with the page, and nobody waited for it.
    if (!isDone || (against.is === 'known' && !against.told)) return;
    if (against.is === 'known') { const [from, to] = [against.comparison.before, against.comparison.after].map((r) => r.version ?? r.name); say(`Compared: from ${from} to ${to}.${tab === 'changes' ? '' : ' It’s under What changed.'}`); }
    if (tab === 'changes' && (document.activeElement === null || document.activeElement === document.body)) focusOn(() => theMap()?.querySelector('h2') ?? theMap());
  }, [against, tab, say, focusOn]);

  useEffect(() => {
    const later = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 1_000));
    const id = later(() => void loadRest().catch(() => { /* said when it's needed */ }));
    return () => (window.cancelIdleCallback ?? window.clearTimeout)(id);
  }, []);
  const copy = useCopy();
  const tools: Action[] = [
    { name: 'Show the whole map', run: () => { visit({ tab: 'map', around: null, part: null, at: null, ...NOTHING_MARKED }); focusOn(theMap); } },
    { name: 'List everything found', run: () => { visit({ tab: 'parts' }); focusOn(theMap); } },
    { name: 'Browse files', run: () => { visit({ tab: 'files' }); focusOn(theMap); } },
    { name: 'Blind spots: what couldn’t be read', run: () => { visit({ tab: 'limits' }); focusOn(theMap); } },
    ...(canCompare ? [{ name: changes ? `What changed since ${changes.since}` : 'Compare with another version', run: () => { visit({ tab: 'changes' }); focusOn(theMap); } }] : []),
    { name: 'About this app and its paths', run: () => { visit({ part: null, at: null, around: null, cites: [] }); openSide('about'); } },
    { name: 'Ask a question', run: () => openSide('ask', true) },
    { name: 'Notes and report', run: () => openSide('notes') },
    ...(part ? [{ name: `Show what’s around ${part.name}`, run: () => { visit({ tab: 'map', around: part.id, at: null, ...NOTHING_MARKED }); focusOn(theMap); } }] : []),
  ];
  const follow = (path: string | null) => {
    bring.current = true;
    visit({ tab: 'map', around: null, part: null, at: null, cites: [], path, ...(path ? { open: false } : {}) });
    if (path) showMap();
  };
  /** A button over the map that's gone once it's pressed. */
  const undo = (change: Partial<View>) => { visit(change); focusOn(theMap); };
  const close = () => {
    const from = picked;
    visit({ part: null, at: null, around: null, open: false });
    focusOn(() => (from && theMap()?.querySelector(anchorSelector(from))) || theMap());
  };
  const version = /^\d+(?:\.\d+)*$/u.test(project.analysis.engine.version) ? ` ${project.analysis.engine.version}` : '';
  /** Some of it REA had no room for, or couldn't name, and this site read. */
  const alsoOurs = useMemo(() => project.nodes.some((n) => n.origin.source === 'studio-heuristic' && /^(?:code-reading|first-look)$/u.test(n.origin.heuristic)), [project]);
  const kept = workspace.records.bookmarks.length + workspace.records.answers.length;
  const partial = project.analysis.coverage.status !== 'complete' || project.analysis.coverage.truncated;

  /** The first thing to do with an app whose earlier version is at hand. */
  const earlier = beside && versions.against.is === 'nothing' ? { version: beside.version, words: 'The version before it was in the same folder.', go: compareBeside }
    : changes && tab !== 'changes' ? { version: changes.since, words: 'This example comes with an earlier version to compare with.', go: () => { visit({ tab: 'changes', open: false }); showMap(); } } : null;
  const doMore = (earlier || more) && (
    <>
      {earlier && <div className="about__more"><p>{earlier.words}</p><button type="button" className="btn btn--small" onClick={earlier.go}>What changed since {earlier.version}?</button></div>}
      {more}
    </>
  );

  const steps = narrow && following && !around && !cited && <section className="map-steps" aria-label={`Following ${following.title}`}><Steps path={following} /></section>;

  return (
    <RefContext.Provider value={refs}><CodeContext.Provider value={code}>
    <div className="explorer">
      <button type="button" className="skip" onClick={() => { if (covered) visit({ open: false }, true); focusOn(theMap); }}>Skip to the map</button>
      <button type="button" className="skip" onClick={() => openSide('about')}>Skip to the details</button>
      <ExplorerHead title={title} within={within} version={ix.project.target.version} appKind={project.target.appKind} tools={<>
        <Finder ix={ix} parts={parts} lanes={anatomy.lanes} actions={tools} onPart={(id) => openPart(id, true)} />
        {address === 'link' && <button type="button" className="btn btn--small bar__share" onClick={() => copy.run(location.href, () => say('Link copied'))}>{copy.done ? 'Link copied' : 'Copy link'}</button>}
        {actions}
      </>} />
      {over && tab !== 'changes' && <div className="drop-here" aria-hidden="true"><p>Drop it to see what changed</p></div>}
      <div className="explorer__body">
        <main id="explorer-main" className="explorer__main" inert={covered}>
          <div className="explorer__intro"><AppIntro title={title} what={what} anatomy={anatomy} following={view.path} onFollow={follow} onMore={() => openSide('about')} /></div>
          <Tabs name="Views" panel="view" at={tab} onGo={(to) => visit({ tab: to })}
            tabs={TABS.filter(([id]) => id !== 'changes' || canCompare).map(([id, label]) => [id, id === 'limits' && partial ? <>{label} <span className="tabs__flag" title="Only part of this app could be read">partly read</span></> : label] as const)} />
          <div id="view" role="tabpanel" aria-labelledby={tabId('view', tab)} tabIndex={-1}>
            {tab === 'map' && (
              <>
                {around ? (
                  <p className="map-line"><button type="button" className="act" onClick={() => undo({ around: null })}>Whole app</button> <span aria-hidden="true">/</span> Around <span className="code">{around.part.name}</span></p>
                ) : cited ? (
                  <p className="map-line">{answered === view.cites ? 'Showing what the answer cites.' : `Showing ${count(new Set(view.cites.map((id) => parts.partOf.get(id)?.id)).size, 'part')} together.`} <button type="button" className="act" onClick={() => undo({ cites: [] })}>Show everything again</button></p>
                ) : following ? (
                  <p className="map-line">Following <span className={following.code ? 'code' : 'map-line__path'}>{following.title}</span>. <button type="button" className="act" onClick={() => undo({ path: null })}>Stop</button></p>
                ) : null}
                <div className="mapped">
                  {steps}
                  <Legend kind={project.target.appKind} />
                  <Mat key={around ? `around:${around.part.id}` : 'whole'} name={around ? `What’s around ${around.part.name}` : `Map of ${title}`} lanes={lanes} wires={around?.wires ?? anatomy.wires}
                    paths={around ? [] : anatomy.paths} picked={around ? null : picked} following={around ? null : following} cited={cited?.anchors ?? null} onPick={pick} />
                </div>
                {cited && cited.missing.length > 0 && (
                  <p className="map-line map-line--after">Not drawn on this map: {cited.missing.slice(0, 12).map((p, i) => <span key={p.id}>{i > 0 && ', '}<button type="button" className="act code" onClick={(e) => openPart(p.id, e.detail === 0)}>{p.name}</button></span>)}{cited.missing.length > 12 && ` and ${cited.missing.length - 12} more`}.</p>
                )}
              </>
            )}
            <Suspense fallback={<p className="muted">One moment…</p>}>
              {tab === 'parts' && <EverythingView ix={ix} parts={parts} lanes={anatomy.lanes} picked={view.part} onPart={openPart} />}
              {tab === 'files' && <FilesView ix={ix} picked={new Set(part?.nodes.map((n) => n.id))} onPart={openPart} onFile={onFile} />}
              {tab === 'changes' && (
                <ChangesView against={versions.against} over={over} beside={beside?.version ?? null} appKind={project.target.appKind} canPickFolders={canPickFolders} onOther={address === 'private' ? compareWith : null} onBeside={compareBeside}
                  onWhich={({ label, take }) => versions.read(label, take)} onSwap={versions.swap} onForget={() => { versions.forget(); focusOn(theMap); }} onPart={openPart} isHere={(id) => ix.byId.has(id)} />
              )}
              {tab === 'limits' && <LimitsView ix={ix} hearsay={hearsay} canMapFiles={onFile !== null} note={address === 'link' ? note : null} onPart={openPart} />}
            </Suspense>
          </div>
          <p className="credits">
            {note && (license ? <>{note.replace(/ [\w.-]+ license$/u, ' ')}<a href={license}>{/[\w.-]+ license$/u.exec(note)?.[0] ?? 'its license'}</a>. </> : <>{note}. </>)}
            {source && <>To check this map, <a href={source}>read the app’s source code</a>. </>}
            {hearsay ? <>The file says that {ix.reader === 'REA' ? <><a href={REA_REPO_URL}>REA</a>{version}</> : 'this site'} read the app. This page can’t check that: open the app itself to be sure. Drawn by <a href={REPO_URL}>REA for Web</a>.</>
              : ix.reader === 'REA' ? <>Read by <a href={REA_REPO_URL}>REA</a>{version}{alsoOurs && ' and by this site'}, {project.target.appKind === 'web' ? 'which opened the page once in Chrome and read its scripts' : 'without running the app'}. Drawn by <a href={REPO_URL}>REA for Web</a>.</>
              : <>Read and drawn by <a href={REPO_URL}>REA for Web</a> in a browser, without running the app. <a href={REA_REPO_URL}>REA</a>, the analyzer behind this site’s other maps, hasn’t seen it.</>} {onAnother ? <button type="button" className="act" onClick={onAnother}>{hearsay ? 'Open another map or app' : 'Map another app'}</button> : <>You can <a href="/upload">map an app of your own</a>.</>}
          </p>
        </main>

        <aside ref={aside} className={`panel${view.open ? ' is-open' : ''}${isLeft ? ' panel--left' : ''}`} aria-label="Details">
          <div className="panel__tabs">
            <Tabs name="Details, questions and notes" panel="panel" at={side} onGo={turnTo}
              tabs={[['about', part ? 'Details' : 'About'], ['ask', 'Ask'], ['notes', kept ? <>Notes <span className="muted num">{kept}</span></> : 'Notes']]} />
            <button type="button" className="btn btn--small panel__shut" onClick={shut}>Close</button>
          </div>
          <div className="panel__body" id="panel" role="tabpanel" aria-labelledby={tabId('panel', side)} tabIndex={-1} ref={panel}>
            {side === 'about' && (group ? <GroupDetails key={view.at} row={group.row} found={group.found} onPart={openPart} onClose={close} /> : part ? (
              <PartDetails key={`${part.id} ${picked}`} part={part} ix={ix} parts={parts} anatomy={anatomy} appKind={project.target.appKind} anchor={picked} joined={joined} around={aroundPart === part} onPart={openPart} onPlace={goTo}
                onAround={(on) => {
                  visit({ tab: 'map', around: on ? part.id : null, at: null, ...NOTHING_MARKED, open: false });
                  // The panel starts afresh with another map beside it, and the button that was pressed with it.
                  if (narrow) showMap(); else focusOn(() => panel.current?.querySelector('.part__actions button'));
                }} onClose={close} onFile={onFile}
                note={<NoteEditor key={part.id} workspace={workspace} part={part} />} />
            ) : <AboutApp title={title} what={what} anatomy={anatomy} following={view.path} onFollow={follow} onAsk={ask} elsewhere={address === 'link' ? WITH_PATHS : null} reader={ix.reader} more={doMore} />)}
            {everAsked && (
              <div hidden={side !== 'ask'}>
                {!asking ? <p className="muted">One moment…</p> : asking === 'failed' ? (
                  <div className="notice" role="alert"><p>{notHere('answers questions')}</p><button type="button" className="act" onClick={loadAsk}>Try again</button></div>
                ) : <asking.View ix={ix} parts={parts} anatomy={anatomy} title={title} workspace={workspace} isPrivate={address === 'private'} asked={asked} ready={questions} changes={changedIn}
                  marks={{ cites: view.cites, path: view.path }} mapInSight={!narrow && tab === 'map' && !view.around} onStart={start} onMark={mark} onNotes={() => openSide('notes')} />}
              </div>
            )}
            {side === 'notes' && <Suspense fallback={<p className="muted">One moment…</p>}><Notebook ix={ix} parts={parts} anatomy={anatomy} title={title} about={note} workspace={workspace} onPart={openPart} onCite={(cites) => mark({ cites: cites.slice(0, MAX_CITES), path: null })} /></Suspense>}
          </div>
        </aside>
        <div className="dock" inert={covered}>
          <button type="button" className="btn btn--main" onClick={() => openSide('ask')}>Ask</button>
          <button type="button" className="btn" onClick={() => openSide('about')}>{part ? 'Details' : 'About'}</button>
          <button type="button" className="btn" onClick={() => openSide('notes')}>Notes</button>
        </div>
      </div>
    </div>
    </CodeContext.Provider></RefContext.Provider>
  );
}

/** Answering questions takes a good part of this page's code, so it comes once the map is drawn. */
function useAskPanel() {
  const [panel, setPanel] = useState<{ View: ComponentType<AskProps> } | 'failed' | null>(null);
  const load = useCallback(() => {
    setPanel((p) => (p === 'failed' ? null : p));
    askPanel().then(({ AskPanel }) => setPanel({ View: AskPanel }), () => setPanel('failed'));
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 400);
    return () => clearTimeout(t);
  }, [load]);
  return { panel, load };
}

export function Legend({ kind }: { kind: AppKind }) {
  return (
    <ul className="legend" aria-label="How to read the map">
      <li className="legend__line"><span className="sample" /> Seen in the code</li>
      <li className="legend__line"><span className="sample sample--inferred" /> Worked out from the code</li>
      <li className="legend__line"><span className="sample sample--heuristic" /> This site’s own guess</li>
      {YELLOW[kind] && <li className="legend__line"><span className="sample legend__message" /> Yellow: {YELLOW[kind]}</li>}
      <li><span className="shape shape--gap" /> Hatched: couldn’t be read</li>
    </ul>
  );
}

/** The first look, drawn from data built ahead of time, while the full project loads. */
export function Preview({ anatomy, title, what = null, version, canCompare = false, children }: { anatomy: Pick<Anatomy, 'appKind' | 'lanes' | 'wires' | 'summary'>; title: string; what?: string | null; version: string | null; /** It comes with an earlier version. */ canCompare?: boolean; children?: ReactNode }) {
  const told = { ...anatomy, checks: [], paths: [], questions: [], installing: [] };
  return (
    <div className="explorer" aria-busy="true">
      <ExplorerHead title={title} version={version} appKind={anatomy.appKind} />
      <div className="explorer__body">
        <main className="explorer__main">
          <div className="explorer__intro"><AppIntro title={title} what={what} anatomy={told} following={null} /></div>
          <div className="tabs" aria-hidden="true">{TABS.filter(([id]) => id !== 'changes' || canCompare).map(([id, label]) => <span key={id} className="tabs__tab" aria-selected={id === 'map'}>{label}</span>)}</div>
          <div className="mapped"><Mat name={`Map of ${title}`} lanes={anatomy.lanes} wires={anatomy.wires} /></div>
          {children}
        </main>
        <aside className="panel" aria-label="Details">
          <div className="panel__body"><AboutApp title={title} what={what} anatomy={told} following={null} /></div>
        </aside>
      </div>
    </div>
  );
}
