import { useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { idCodec, type ProjectIndex } from '@rea-studio/anatomy';
import type { StudioProject } from '@rea-studio/schema';
import { besideAddress, fromBesideAddress, sameView, searchFromView, START, viewFromSearch, type View } from '../lib/view';

/** Private views of each map, by the browser's place in history. Another map can be opened from this one, and Back leads to it. */
const kept = new WeakMap<object, Map<number, View>>();
const viewsOf = (project: object) => { let views = kept.get(project); if (!views) kept.set(project, views = new Map()); return views; };
/** What a map showed at a place in the history. */
export const viewAt = (project: object, at: number): View => viewsOf(project).get(at) ?? START;
/** What it's going to show there. */
export const keepView = (project: object, at: number, view: View): void => { viewsOf(project).set(at, view); };

/** The browser's place in a private map's history. It outlives a reload; the views themselves don't. */
export function historyIndex(): number {
  const at: unknown = history.state?.reaView;
  return typeof at === 'number' ? at : 0;
}

/**
 * The explorer's view, kept in step with the browser's Back and Forward buttons.
 * - `link`: the address bar carries the view, so it can be shared and survives a reload.
 * - `private`: Back and Forward still work, but the address never changes. For files opened from this
 *   computer, whose part names shouldn't end up in browser history.
 */
export function useView(ix: ProjectIndex, mode: 'link' | 'private', project: StudioProject) {
  const ids = useMemo(() => idCodec(ix), [ix]);
  const [view, setView] = useState<View>(START);
  const now = useRef<View>(START);
  const views = useMemo(() => viewsOf(project), [project]);

  useLayoutEffect(() => {
    const path = location.pathname;
    const show = (v: View) => {
      now.current = v;
      setView(v);
    };
    const restore = () => {
      if (location.pathname !== path) return;
      show(mode === 'link' ? { ...viewFromSearch(location.search, ids), ...fromBesideAddress(history.state?.reaView) } : views.get(historyIndex()) ?? START);
    };
    restore();
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [ids, mode, views]);

  /** `quietly`: a change that Back shouldn't stop at. */
  const visit = useCallback((change: Partial<View> | ((v: View) => Partial<View>), quietly = false) => {
    const before = now.current;
    const next = { ...before, ...(typeof change === 'function' ? change(before) : change) };
    if (sameView(before, next)) return;
    now.current = next;
    // Which map it is, for a page that has several open.
    const { reaMap } = (history.state ?? {}) as { reaMap?: unknown };
    const save = (view: unknown, url?: string) => { const state = { reaView: view, ...(reaMap === undefined ? {} : { reaMap }) }; if (quietly) history.replaceState(state, '', url); else history.pushState(state, '', url); };
    if (mode === 'link') save(besideAddress(next), `${location.pathname}${searchFromView(next, ids, location.search)}${location.hash}`);
    else {
      const i = historyIndex() + (quietly ? 0 : 1);
      // A new step ends whatever came after this one. The same place may hold a view from before.
      if (!quietly) for (const k of [...views.keys()]) if (k >= i) views.delete(k);
      views.set(i, next);
      save(i);
    }
    setView(next);
  }, [ids, mode, views]);

  return { view, visit, ids };
}

function useMedia(query: string) {
  const watch = useCallback((changed: () => void) => {
    const list = window.matchMedia(query);
    list.addEventListener('change', changed);
    return () => list.removeEventListener('change', changed);
  }, [query]);
  return useSyncExternalStore(watch, () => window.matchMedia(query).matches, () => false);
}
/** Where the panel is a sheet over the page instead of a column beside the map. The same width as in explorer.css. */
export const useNarrow = () => useMedia('(max-width: 1200px)');
/** Where the map's lanes stack (mat.css), so a followed path reads better in words. */
