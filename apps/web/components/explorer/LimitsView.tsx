import { basename, capital, count, displayName, nodesOf, pushTo, readableName, whereOf, type ProjectIndex } from '@rea-studio/anatomy';
import { useMemo } from 'react';
import { categoryWords, engineWords, foundWords, notFound } from '../../lib/findings';
import { groupNotes, plainNote, reasonWords } from '../../lib/notes';

/** What couldn't be seen, so nobody mistakes a blank for a "no". */
export function LimitsView({ ix, note, hearsay = false, canMapFiles = false, onPart }: { ix: ProjectIndex; note: string | null; /** The app is at hand, so its files can have maps of their own. */ canMapFiles?: boolean; /** What the map says of itself can't be checked. */ hearsay?: boolean; onPart: (id: string, keyboard?: boolean) => void }) {
  const { analysis: a, findings } = ix.project;
  const complete = a.coverage.status === 'complete' && !a.coverage.truncated;
  const gaps = nodesOf(ix, 'analysis-gap');
  const byReason = useMemo(() => {
    const groups = new Map<string, typeof gaps>();
    for (const g of gaps) pushTo(groups, reasonWords(g.failure?.message), g);
    return [...groups].sort((x, y) => y[1].length - x[1].length);
  }, [gaps]);
  const blanks = notFound(ix);
  const odd = nodesOf(ix, 'file').filter((f) => f.analysisIssue?.category === 'syntax').length;
  const who = capital(ix.reader);
  /** Scripts next to the app's own code, such as those of the modules that Discord loads. Nobody looked into them. */
  const beside = (ix.project.around ?? []).filter((f) => !f.files && /\.[cm]?js$/iu.test(f.path) && !/(?:^|\/)node_modules\//u.test(f.path));
  /** Code for the phone's processor, which is in the app and not on the map. */
  const machine = ix.project.target.appKind === 'android' ? nodesOf(ix, 'file').filter((f) => /^lib\/.+\.so$/u.test(f.path)) : [];
  const heading = !complete ? `${who} couldn’t read all of this app` : machine.length ? `${who} read this app’s Android code, and not its machine code` : `${who} read all of this app that it knows how to read`;
  return (
    <section className="limits" aria-label="Blind spots">
      <h2>{hearsay ? `By this file’s own account, ${heading.replace(/^This/u, 'this')}` : heading}</h2>
      {machine.length > 0 && <p>{machine.slice(0, 6).map((f, i) => <span key={f.id}>{i > 0 && ', '}<button type="button" className="act code" onClick={(e) => onPart(f.id, e.detail === 0)}>{basename(f.path)}</button></span>)}{machine.length > 6 && ` and ${machine.length - 6} more`} {machine.length === 1 ? 'is code' : 'are code'} for the phone’s processor. {machine.some((f) => f.borrows) ? `Only the names of the functions ${machine.length === 1 ? 'it borrows' : 'they borrow'} from the system were read.` : `What ${machine.length === 1 ? 'it does' : 'they do'} is missing here.`} {canMapFiles ? <>To look into {machine.length === 1 ? 'it, press its name' : 'one, press its name'} and choose <strong>Map this file by itself</strong>.</> : <>To look into {machine.length === 1 ? 'it' : 'one'}, unzip the app, take the file out of its <span className="code">lib</span> folder and map it by itself.</>}</p>}
      {ix.reader === 'this site' && <p>This map was made in a browser, without REA.{(ix.project.target.appKind === 'electron' || ix.project.target.appKind === 'javascript') && ` The packages that the app ships with were left out. ${nodesOf(ix, 'native-addon').some((n) => n.borrows) ? 'Of compiled code, only the names of the functions it borrows from the system were read.' : 'So was compiled code.'}`}</p>}
      <p>{ix.project.target.appKind === 'web' ? `The page was opened once in Chrome, and ${who} read its scripts.` : `${who} reads an app’s files without running them.`} It can miss names that are put together while the app runs, code that’s scrambled or downloaded later, and anything on a server. If something isn’t here, that doesn’t mean the app doesn’t have it.</p>
      {beside.length > 0 && <p>{capital(count(beside.length, 'script'))} {beside.length === 1 ? 'lies' : 'lie'} in the rest of its folder, outside the app’s own code, and {beside.length === 1 ? 'wasn’t' : 'weren’t'} read: {beside.slice(0, 3).map((f, i) => <span key={f.path}>{i > 0 && ', '}<span className="code">{readableName(f.path)}</span></span>)}{beside.length > 3 && ` and ${(beside.length - 3).toLocaleString('en-US')} more`}.</p>}
      {a.filesWithAnalysisIssues > 0 && <p>{ix.reader === 'REA' ? `${capital(count(a.filesWithAnalysisIssues, 'file'))} ${a.filesWithAnalysisIssues === 1 ? 'was' : 'were'} read, but REA ran out of room before it could record how ${a.filesWithAnalysisIssues === 1 ? 'it’s' : 'they’re'} joined to the rest.`
        : [odd < a.filesWithAnalysisIssues && `There was no room left to read ${count(a.filesWithAnalysisIssues - odd, 'file')} of its own.`, odd > 0 && `${capital(count(odd, 'file'))} of its own couldn’t be read as JavaScript.`].filter(Boolean).join(' ')}</p>}
      {note && <p className="notice">{note}.</p>}

      <h3>By kind</h3>
      <table className="table">
        <thead><tr><th scope="col">Looked for</th><th scope="col">Found</th><th scope="col">What to know</th></tr></thead>
        <tbody>
          {findings.filter((f) => f.status === 'found').map((f) => (
            <tr key={f.category}>
              <td>{categoryWords(ix, f.category)}</td>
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
          <h3>Parts {ix.reader} couldn’t read <span className="muted num">{gaps.length.toLocaleString('en-US')}</span></h3>
          {byReason.map(([reason, list]) => (
            <details key={reason} className="limits__gap">
              <summary>{reason} <span className="muted num">{list.length.toLocaleString('en-US')}</span></summary>
              <ul>
                {list.slice(0, 200).map((g) => <li key={g.id}><button type="button" className="act code" onClick={(e) => onPart(g.id, e.detail === 0)}>{whereOf(g.evidence) ?? displayName(g)}</button></li>)}
                {list.length > 200 && <li className="muted">and {list.length - 200} more</li>}
              </ul>
            </details>
          ))}
        </>
      )}

      <details className="limits__gap">
        <summary>{ix.reader === 'REA' ? 'The analyzer’s own notes, word for word' : 'For the record'}</summary>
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
