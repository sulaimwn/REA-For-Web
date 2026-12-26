import type { ReactNode } from 'react';

export type StageId = 'check' | 'send' | 'wait' | 'read';
const STAGES: [StageId, string][] = [['check', 'Check the file, here in your browser'], ['send', 'Send it'], ['wait', 'Wait for its turn'], ['read', 'Take it apart']];

/** The way from a picked file to its map. The upload page and the job page show the same list, one after the other. */
export function Stages({ at, children }: { at: StageId | null; children?: ReactNode }) {
  const now = STAGES.findIndex(([id]) => id === at);
  return (
    <ol className="stages">
      {STAGES.map(([id, label], i) => (
        <li key={id} className={i < now ? 'is-done' : undefined} aria-current={i === now ? 'step' : undefined}>
          {label}{i < now && <span className="sr-only">, done</span>}
          {i === now && children && <div className="stages__now">{children}</div>}
        </li>
      ))}
    </ol>
  );
}
