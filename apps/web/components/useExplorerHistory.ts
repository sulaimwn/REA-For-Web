import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { Focus } from '../lib/graph-view';
import type { ProjectIndex } from '../lib/project';

type View = { selectedId: string | null; focus: Focus };
const initial: View = { selectedId: null, focus: { mode: 'overview' } };

function fromUrl(ix: ProjectIndex): View {
  const params = new URLSearchParams(location.search);
  const node = params.get('node');
  const id = params.get('focus');
  // Bound layout work even for hand-crafted links.
  const ids = [...new Set(params.getAll('cite').filter(key => ix.byId.has(key)))].slice(0, 60);
  const focus: Focus = id && ix.byId.has(id) ? { mode: 'node', id }
    : ids.length ? { mode: 'set', ids, label: 'Nodes in the answer' } : { mode: 'overview' };
  return { selectedId: node && ix.byId.has(node) ? node : null, focus };
}

function viewUrl({ selectedId, focus }: View) {
  const url = new URL(location.href);
  for (const key of ['node', 'focus', 'cite']) url.searchParams.delete(key);
  if (selectedId) url.searchParams.set('node', selectedId);
  if (focus.mode === 'node') url.searchParams.set('focus', focus.id);
  if (focus.mode === 'set') for (const id of focus.ids) url.searchParams.append('cite', id);
  return url;
}

// Keep local file previews and embedded demos entirely in memory. On standalone
// pages, tag only entries created by this explorer so its arrows stay inside it.
export function useExplorerHistory(ix: ProjectIndex, sync: boolean) {
  const stack = useRef<View[]>([initial]);
  const cursor = useRef(0);
  const end = useRef(0);
  const [view, setView] = useState(initial);

  useLayoutEffect(() => {
    if (!sync) return;
    const path = location.pathname;
    function restore() {
      if (location.pathname !== path) return;
      const pos = history.state?.reaPosition;
      cursor.current = Number.isSafeInteger(pos) && pos >= 0 ? pos : 0;
      end.current = Math.max(cursor.current, end.current);
      const next = fromUrl(ix);
      stack.current = [next];
      setView(next);
    }
    restore();
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [ix, sync]);

  const visit = useCallback((update: (prev: View) => View) => {
    const pos = cursor.current;
    const prev = stack.current[sync ? 0 : pos]!;
    const next = update(prev);
    if (next.selectedId === prev.selectedId && JSON.stringify(next.focus) === JSON.stringify(prev.focus)) return;
    if (sync) {
      history.pushState({ reaPosition: pos + 1 }, '', viewUrl(next));
      stack.current = [next];
    } else {
      stack.current.splice(pos + 1, Infinity, next);
    }
    end.current = ++cursor.current;
    setView(next);
  }, [sync]);

  function move(delta: number) {
    const pos = cursor.current + delta;
    if (pos < 0 || pos > end.current) return;
    if (sync) history.go(delta);
    else {
      cursor.current = pos;
      setView(stack.current[pos]!);
    }
  }
  return { ...view, visit, move, canBack: cursor.current > 0, canForward: cursor.current < end.current };
}
