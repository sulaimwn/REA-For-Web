'use client';

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

const SayContext = createContext<(text: string) => void>(() => undefined);

/** Says something to people who can't see that it happened: "Note saved". */
export const useSay = () => useContext(SayContext);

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
