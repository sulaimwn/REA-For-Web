import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { idCodec, type ProjectIndex } from '@rea-studio/anatomy';
import { sameView, searchFromView, START, viewFromSearch, type View } from '../lib/view';

/**
 * The explorer's view, kept in step with the browser's Back and Forward buttons.
 * - `link`: the address bar carries the view, so it can be shared and survives a reload.
 * - `private`: Back and Forward still work, but the address never changes. For files opened from this
 *   computer, whose part names shouldn't end up in browser history.
 */
export function useView(ix: ProjectIndex, mode: 'link' | 'private') {
  const ids = useMemo(() => idCodec(ix), [ix]);
  const [view, setView] = useState<View>(START);
  const now = useRef<View>(START);
  const stack = useRef<View[]>([START]);

  useLayoutEffect(() => {
    const path = location.pathname;
    const show = (v: View) => {
      now.current = v;
      setView(v);
    };
    const restore = () => {
      if (location.pathname !== path) return;
      if (mode === 'link') show(viewFromSearch(location.search, ids));
      else {
        const at: unknown = history.state?.reaView;
        show(stack.current[typeof at === 'number' ? at : 0] ?? START);
      }
    };
    if (mode === 'link') restore();
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [ids, mode]);

  /** `quietly`: a change the visitor didn't ask for, so Back shouldn't stop at it. */
  const visit = useCallback((change: Partial<View> | ((v: View) => Partial<View>), quietly = false) => {
    const before = now.current;
    const next = { ...before, ...(typeof change === 'function' ? change(before) : change) };
    if (sameView(before, next)) return;
    now.current = next;
    if (mode === 'link') {
      const url = `${location.pathname}${searchFromView(next, ids, location.search)}${location.hash}`;
      if (quietly) history.replaceState(null, '', url);
      else history.pushState(null, '', url);
    } else {
      const at: unknown = history.state?.reaView;
      const i = (typeof at === 'number' ? at : 0) + (quietly ? 0 : 1);
      stack.current.splice(i, Infinity, next);
      if (quietly) history.replaceState({ reaView: i }, '');
      else history.pushState({ reaView: i }, '');
    }
    setView(next);
  }, [ids, mode]);

  return { view, visit, ids };
}
