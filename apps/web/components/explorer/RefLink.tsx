'use client';

import { createContext, useContext, type MouseEvent, type ReactNode } from 'react';

export interface Refs {
  /** An address that opens these parts, for a new tab or a bookmark. */
  href: (ids: string[]) => string;
  open: (ids: string[]) => void;
}
/** Set by the explorer. Without it, names are plain text. */
export const RefContext = createContext<Refs | null>(null);

/** A name in a sentence that opens its evidence. A real link, so long names wrap and Ctrl-click works. */
export function RefLink({ ids, code = false, children }: { ids: string[]; code?: boolean; children: ReactNode }) {
  const refs = useContext(RefContext);
  const cls = `ref${code ? ' code' : ''}`;
  if (!refs || ids.length === 0) return <span className={cls}>{children}</span>;
  const press = (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    refs.open(ids);
  };
  return <a className={cls} href={refs.href(ids)} onClick={press}>{children}</a>;
}
