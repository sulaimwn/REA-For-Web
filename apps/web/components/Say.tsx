'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

const SayContext = createContext<(text: string) => void>(() => undefined);

/** Says something to people who can't see that it happened: "Note saved". */
export const useSay = () => useContext(SayContext);

/** For buttons that show more of a list: says how much came, and takes a keyboard on to the first of it. A mouse stays where it is. */
export function useMore(): (e: { detail: number }, came: string, first: () => Element | null | undefined) => void {
  const say = useSay();
  const next = useRef<(() => Element | null | undefined) | null>(null);
  useEffect(() => {
    const find = next.current;
    next.current = null;
    const el = find?.();
    if (el instanceof HTMLElement) el.focus();
  });
  return (e, came, first) => { say(came); if (e.detail === 0) next.current = first; };
}

export function Announcer({ children }: { children: ReactNode }) {
  const [said, setSaid] = useState('');
  const later = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Emptied first, or saying the same thing twice would change nothing and stay silent.
  const say = useCallback((text: string) => {
    clearTimeout(later.current);
    setSaid('');
    later.current = setTimeout(() => setSaid(text), 60);
  }, []);
  return (
    <SayContext.Provider value={say}>
      {children}
      <p className="sr-only" role="status">{said}</p>
    </SayContext.Provider>
  );
}
