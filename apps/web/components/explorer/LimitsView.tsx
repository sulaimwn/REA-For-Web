import { displayName, nodesOf, pushTo, whereOf, type ProjectIndex } from '@rea-studio/anatomy';
import { useMemo } from 'react';
import { CATEGORY, engineWords, foundWords, notFound } from '../../lib/findings';
import { groupNotes, plainNote, reasonWords } from '../../lib/notes';

/** What REA couldn't see, so nobody mistakes a blank for a "no". */
export function LimitsView({ ix, note, onPart }: { ix: ProjectIndex; note: string | null; onPart: (id: string) => void }) {
  const { analysis: a, findings } = ix.project;
  const complete = a.coverage.status === 'complete' && !a.coverage.truncated;
  const gaps = nodesOf(ix, 'analysis-gap');
  const byReason = useMemo(() => {
    const groups = new Map<string, typeof gaps>();
    for (const g of gaps) pushTo(groups, reasonWords(g.failure?.message), g);
    return [...groups].sort((x, y) => y[1].length - x[1].length);
  }, [gaps]);
  const blanks = notFound(ix);
  return (
    <section className="limits" aria-label="What REA couldn’t see">
      <h2>{complete ? 'REA read all of this app that it knows how to read' : 'REA couldn’t read all of this app'}</h2>
      <p>REA reads an app’s files without running them. It can miss names that are put together while the app runs, code that’s scrambled or downloaded later, and anything on a server. If something isn’t here, that doesn’t mean the app doesn’t have it.</p>
      {a.filesWithAnalysisIssues > 0 && <p>{a.filesWithAnalysisIssues.toLocaleString('en-US')} files were read, but REA ran out of room before it could record how they’re joined to the rest.</p>}
      {note && <p className="notice">{note}.</p>}

      <h3>By kind</h3>
      <table className="table">
        <thead><tr><th scope="col">Looked for</th><th scope="col">Found</th><th scope="col">What to know</th></tr></thead>
        <tbody>
          {findings.filter((f) => f.status === 'found').map((f) => (
            <tr key={f.category}>
              <td>{CATEGORY[f.category]}</td>
              <td className="num">{foundWords(ix, f)}</td>
              <td>
                {f.unresolvedCount > 0 && !f.notes.some((n) => n.startsWith(`${f.unresolvedCount.toLocaleString('en-US')} `)) && <p>{f.unresolvedCount === 1 ? 'One was' : `${f.unresolvedCount.toLocaleString('en-US')} were`} seen but couldn’t be read.</p>}
                {f.notes.map((n) => <p key={n}>{plainNote(n)}</p>)}
                {f.coverage !== 'complete' && f.notes.length === 0 && f.unresolvedCount === 0 && <p>Only part of the app could be checked.</p>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {blanks && <p>{blanks}</p>}

      {gaps.length > 0 && (
        <>
          <h3>Parts REA couldn’t read <span className="muted num">{gaps.length.toLocaleString('en-US')}</span></h3>
          {byReason.map(([reason, list]) => (
            <details key={reason} className="limits__gap">
              <summary>{reason} <span className="muted num">{list.length.toLocaleString('en-US')}</span></summary>
              <ul>
                {list.slice(0, 200).map((g) => <li key={g.id}><button type="button" className="act code" onClick={() => onPart(g.id)}>{whereOf(g.evidence) ?? displayName(g)}</button></li>)}
                {list.length > 200 && <li className="muted">and {list.length - 200} more</li>}
              </ul>
            </details>
          ))}
        </>
      )}

      <details className="limits__gap">
        <summary>The analyzer’s own notes, word for word</summary>
        <ul className="bullets small">
          <li>Analyzed with {engineWords(a)}, operation <span className="code">{a.engine.operation}</span>.</li>
          {a.coverage.truncated && <li>Collection stopped early because it reached a limit.</li>}
          {a.coverage.limits.map((l) => <li key={l.name}><span className="code">{l.name}</span>: {l.value.toLocaleString('en-US')} {l.unit}</li>)}
          {groupNotes(a.limitations).map((g) => <li key={g.text}>{g.text}{g.count > 1 && <strong> ({(g.count - 1).toLocaleString('en-US')} more like this, about other files)</strong>}</li>)}
          {a.omitted.length > 0 && <li>Left out of this map: {a.omitted.join(', ').replaceAll('-', ' ')}.</li>}
        </ul>
      </details>
    </section>
  );
}
