'use client';

import { useEffect, useState } from 'react';

/** A command or an address to copy. Long ones wrap or scroll; what's copied is always the whole of it. */
export function CopyLine({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 2500);
    return () => clearTimeout(t);
  }, [done]);
  const tall = text.includes('\n');
  return (
    <div className={`copy${tall ? ' copy--tall' : ''}`}>
      {tall ? <pre tabIndex={0}><code>{text}</code></pre> : <code tabIndex={0}>{text}</code>}
      <button type="button" className="btn btn--small" aria-label={done ? `Copied ${label}` : `Copy ${label}`} onClick={() => void navigator.clipboard?.writeText(text).then(() => setDone(true), () => undefined)}>{done ? 'Copied' : 'Copy'}</button>
      <span className="sr-only" role="status">{done ? 'Copied' : ''}</span>
    </div>
  );
}
