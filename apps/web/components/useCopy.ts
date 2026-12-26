import { useEffect, useState } from 'react';

/** Copies a text, and says for a moment that it did. `done` is what the button shows by then. */
export function useCopy() {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 2500);
    return () => clearTimeout(t);
  }, [done]);
  return { done, run: (text: string, then: () => void) => void navigator.clipboard?.writeText(text).then(() => { setDone(true); then(); }, () => undefined) };
}
