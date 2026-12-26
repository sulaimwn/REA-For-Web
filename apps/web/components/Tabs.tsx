'use client';

import type { KeyboardEvent, ReactNode } from 'react';

interface Props<T extends string> {
  /** What the tabs switch between, for people who can't see them. */
  name: string;
  tabs: readonly (readonly [T, ReactNode])[];
  at: T;
  /** The id of the element whose contents change. It's labelled by `tabId`. */
  panel: string;
  onGo: (to: T) => void;
}

export const tabId = (panel: string, id: string) => `${panel}-tab-${id}`;

/** A row of tabs: one stop for the Tab key, with the arrow keys moving between them. */
export function Tabs<T extends string>({ name, tabs, at, panel, onGo }: Props<T>) {
  const press = (e: KeyboardEvent) => {
    const now = tabs.findIndex(([id]) => id === at);
    const to = { ArrowRight: now + 1, ArrowLeft: now - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length]![0];
    onGo(next);
    document.getElementById(tabId(panel, next))?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={name} onKeyDown={press}>
      {tabs.map(([id, label]) => (
        <button key={id} type="button" role="tab" id={tabId(panel, id)} className="tabs__tab" aria-selected={id === at} aria-controls={panel} tabIndex={id === at ? 0 : -1} onClick={() => onGo(id)}>{label}</button>
      ))}
    </div>
  );
}
