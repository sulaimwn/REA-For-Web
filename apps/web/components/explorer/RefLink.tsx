'use client';

import { createContext, useContext, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';

export interface Refs {
  /** An address that opens these parts, for a new tab or a bookmark. Null for someone's own app, which has none. */
  href: (ids: string[]) => string | null;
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
  const href = refs.href(ids);
  // Still an <a>: a button is a box, and a long name in it couldn't go on in the next line of a sentence.
  if (href === null) return <a className={cls} role="link" tabIndex={0} onClick={() => refs.open(ids)} onKeyDown={(e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); refs.open(ids); } }}>{children}</a>;
  return <a className={cls} href={href} onClick={press}>{children}</a>;
}
