import { useEffect, useState } from 'react';

export interface SavedAnswer {
  question: string;
  answer: string;
  footnote: string;
  truncated: boolean;
  toolCalls: number;
}
export interface Records {
  bookmarks: { id: string; note: string }[];
  answers: SavedAnswer[];
}
interface Recent { key: string; title: string; path: string; time: number }

const empty: Records = { bookmarks: [], answers: [] };
const prefix = 'rea:workspace:1:';
const historyKey = prefix + 'recent';

function readRecords(store: Storage, key: string): Records {
  const raw = store.getItem(key);
  if (!raw) return empty;
  const { bookmarks, answers } = JSON.parse(raw);
  if (!Array.isArray(bookmarks) || !bookmarks.every(b => typeof b?.id === 'string' && typeof b.note === 'string') ||
      !Array.isArray(answers) || !answers.every(a => typeof a?.question === 'string' && typeof a.answer === 'string' &&
        typeof a.footnote === 'string' && typeof a.truncated === 'boolean' && Number.isFinite(a.toolCalls))) {
    throw new Error('Invalid saved workspace');
  }
  return { bookmarks, answers };
}

function readRecent(store: Storage): Recent[] {
  const list = JSON.parse(store.getItem(historyKey) ?? '[]');
  return Array.isArray(list) ? list.filter(r => typeof r?.key === 'string' && typeof r.title === 'string'
    && Number.isFinite(r.time) && /^\/(open|explore\/[a-z0-9-]+|jobs\/[a-zA-Z0-9-]+)$/.test(r.path)) : [];
}

export function useWorkspace(projectId: string, title: string, enabled: boolean) {
  const [records, setRecords] = useState(empty);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [error, setError] = useState('');
  const [path] = useState(() => typeof window === 'undefined' ? '' : location.pathname);
  const privateJob = path.startsWith('/jobs/');
  const key = prefix + JSON.stringify([path, projectId]);
  const storage = () => privateJob ? sessionStorage : localStorage;

  useEffect(() => {
    if (!enabled) return;
    function refresh() {
      try {
        setRecords(readRecords(storage(), key));
        setRecent(readRecent(storage()));
        setError('');
      } catch { setError('Saved work is unavailable. Check browser storage settings.'); }
    }
    refresh();
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [key, enabled]);

  function change(update: (current: Records) => Records) {
    try {
      const store = storage();
      const next = update(readRecords(store, key));
      if (!next.bookmarks.length && !next.answers.length) store.removeItem(key);
      else store.setItem(key, JSON.stringify(next));
      setRecords(next);
      setError('');
      return true;
    } catch {
      setError('Changes could not be saved. Check browser storage or free up space.');
      return false;
    }
  }

  function remember(add: boolean) {
    try {
      const store = storage();
      const next = readRecent(store).filter(r => r.key !== key);
      if (add) next.unshift({ key, title, path, time: Date.now() });
      store.setItem(historyKey, JSON.stringify(next.slice(0, 12)));
      setRecent(next.slice(0, 12));
      setError('');
    } catch { setError('Could not update recent projects. Check browser storage.'); }
  }

  function clearRecent() {
    try {
      storage().removeItem(historyKey);
      setRecent([]);
      setError('');
    } catch { setError('Could not clear recent projects.'); }
  }

  return { records, change, recent, remember, clearRecent, key, error, privateJob };
}

export type Workspace = ReturnType<typeof useWorkspace>;
