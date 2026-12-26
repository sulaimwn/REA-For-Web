'use client';

import { useEffect, useState } from 'react';

/** A line to copy: a command or an address. */
export function CopyLine({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 2500);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <div className="copy">
      <code tabIndex={0}>{text}</code>
      <button type="button" className="btn btn--small" aria-label={`Copy ${label}`} onClick={() => void navigator.clipboard?.writeText(text).then(() => setDone(true), () => undefined)}>{done ? 'Copied' : 'Copy'}</button>
    </div>
  );
}
