// The maps that are open in this tab, each with its place in the browser's history: Back leads from one to where it was
// opened, and Forward to it again. They live as long as the tab does, whichever page of the site it goes to meanwhile.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Opened } from '../lib/open-app';
import { START, type View } from '../lib/view';
import { historyIndex, keepView, viewAt } from './useView';

export interface Shown {
  id: number;
  made: Opened;
  /** Of a map of one file: the map of the app that it's in, which file that is, and where in the history and on the page it was asked for. */
  within: { map: Shown; path: string; at: number; scroll: number } | null;
}

const maps = new Map<number, Shown>();
/** As many as anyone goes back to. The map of a big app takes a hundred megabytes. */
const KEPT = 8;
/** The history outlives a reload, and these maps don't. So no number may ever stand for two of them. */
let ids = Date.now();
const idHere = (): number | null => { const id: unknown = history.state?.reaMap; return typeof id === 'number' ? id : null; };

/** `onMove`: Back or Forward was pressed, so whatever was under way at the place before is over. */
export function useMaps(onMove: () => void) {
  /** The one in sight. Null where the page itself is. */
  const [shown, setShown] = useState<Shown | null>(null);
  /** There was a map here once, before the page was loaded anew. */
  const [isGone, setIsGone] = useState(false);
  const scroll = useRef<number | null>(null);

  /** One step on, to a map or to the page itself. It's never a step back: a browser only keeps so many, and counting back past them does nothing. */
  const go = useCallback((map: Shown | null, view: View = START) => {
    const at = historyIndex() + 1;
    history.pushState({ reaView: at, ...(map && { reaMap: map.id }) }, '');
    if (map) keepView(map.made.project, at, view);
    setIsGone(false);
    setShown(map);
  }, []);
  const open = useCallback((made: Opened, within: Pick<NonNullable<Shown['within']>, 'map' | 'path'> | null = null) => {
    const map: Shown = { id: ++ids, made, within: within && { ...within, at: historyIndex(), scroll: window.scrollY } };
    maps.set(map.id, map);
    const needed = new Set<number>();
    for (let m: Shown | undefined = map; m; m = m.within?.map) needed.add(m.id);
    for (const id of maps.keys()) { if (maps.size <= KEPT) break; if (!needed.has(id)) maps.delete(id); }
    // Two versions that came together are here to be compared.
    go(map, made.other ? { ...START, tab: 'changes' } : START);
    scroll.current = 0;
  }, [go]);
  /** From the map of a file to the app's, the way it was left. */
  const leave = useCallback((map: Shown) => {
    if (!map.within) return;
    go(map.within.map, viewAt(map.within.map.made.project, map.within.at));
    scroll.current = map.within.scroll;
  }, [go]);
  /** A map that was made before: of this app, or of this file in an app. */
  const known = useCallback((app: File, inside: { map: Shown; path: string } | null = null) =>
    [...maps.values()].find((m) => (inside ? m.within?.map.made === inside.map.made && m.within.path === inside.path : !m.within && m.made.app?.file === app)) ?? null, []);

  const moved = useRef(onMove);
  useEffect(() => { moved.current = onMove; });
  useEffect(() => {
    const look = () => {
      const id = idHere();
      const map = id === null ? null : maps.get(id) ?? null;
      setIsGone(id !== null && !map);
      setShown(map);
    };
    const move = () => { moved.current(); look(); };
    look();
    window.addEventListener('popstate', move);
    return () => window.removeEventListener('popstate', move);
  }, []);
  // Once the map is there. After Back and Forward the browser does this by itself.
  useEffect(() => {
    if (scroll.current === null) return;
    window.scrollTo(0, scroll.current);
    scroll.current = null;
  }, [shown]);

  return { shown, isGone, go, open, leave, known };
}
