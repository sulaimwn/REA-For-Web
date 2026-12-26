import type { Anatomy, Part, PartIndex, ProjectIndex } from '@rea-studio/anatomy';
import { citedNodeIds } from '@rea-studio/ask/tools';
import { useEffect, useRef, useState } from 'react';
import { downloadReport, reportSections } from '../../lib/report';
import { useSay } from '../Say';
import type { Workspace } from '../useWorkspace';
import { Answer } from './Answer';

interface Props {
  ix: ProjectIndex;
  parts: PartIndex;
  anatomy: Anatomy;
  title: string;
  about: string | null;
  workspace: Workspace;
  onPart: (id: string) => void;
  onCite: (ids: string[]) => void;
}

/** Notes, kept answers, a report to take away, and apps opened before. All of it stays in this browser. */
export function Notebook({ ix, parts, anatomy, title, about, workspace, onPart, onCite }: Props) {
  const { records, change, recent, key, privateJob, remember, clearRecent } = workspace;
  const saved = recent.some((r) => r.key === key);
  const say = useSay();
  const heading = useRef<HTMLHeadingElement>(null);
  /** The button that was pressed goes with what it removed, so the focus goes to the top of the list. */
  const removed = (what: string) => { say(what); heading.current?.focus({ preventScroll: true }); };
  return (
    <div className="notebook">
      <h2 className="panel__title" tabIndex={-1} data-focus="" ref={heading}>Notes</h2>
      {workspace.error && <p role="alert" className="notice notice--bad">{workspace.error}</p>}
      <p className="muted small">{privateJob ? 'Kept in this browser tab only, until you close it.' : 'Kept in this browser, on this device.'}</p>

      {records.bookmarks.length === 0 && records.answers.length === 0 && <p>Pick a part and choose <strong>Add a note</strong>, or keep an answer from Ask. They collect here.</p>}
      {records.bookmarks.length > 0 && (
        <section className="panel__part" aria-label="Notes on parts">
          <ul className="notes">
            {records.bookmarks.map((b) => {
              const part = parts.partOf.get(b.id);
              return (
                <li key={b.id}>
                  {part ? <button type="button" className="act code" onClick={() => onPart(b.id)}>{part.name}</button> : <span className="muted">A part this version of the app doesn’t have</span>}
                  {b.note && <p className="notes__text">{b.note}</p>}
                  <button type="button" className="act small" onClick={() => { if (change((r) => ({ ...r, bookmarks: r.bookmarks.filter((x) => x.id !== b.id) }))) removed('Note removed'); }}>Remove</button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {records.answers.length > 0 && (
        <section className="panel__part">
          <h3>Kept answers</h3>
          {records.answers.map((a, i) => {
            const ids = citedNodeIds(a.answer, ix);
            return (
              <details key={`${a.question}-${i}`} className="kept">
                <summary>{a.question}</summary>
                <Answer text={a.answer} ix={ix} />
                <p className="muted small">{a.footnote}{a.truncated && ', cut short'}</p>
                <div className="row">
                  {ids.length > 0 && <button type="button" className="btn btn--small" onClick={() => onCite(ids)}>Show on the map</button>}
                  <button type="button" className="act small" onClick={() => { if (change((r) => ({ ...r, answers: r.answers.filter((x) => x.question !== a.question || x.answer !== a.answer) }))) removed('Answer deleted'); }}>Delete</button>
                </div>
              </details>
            );
          })}
        </section>
      )}

      <section className="panel__part">
        <h3>Take it with you</h3>
        <p>A report with the summary, what was found, what REA couldn’t see, your notes and kept answers. Check it for private names before you share it.</p>
        <div className="row">
          {(['md', 'html'] as const).map((format) => (
            <button key={format} type="button" className="btn btn--small" onClick={() => downloadReport(reportSections(ix, anatomy, title, records, about), format, title)}>{format === 'md' ? 'Markdown' : 'Web page'}</button>
          ))}
        </div>
      </section>

      <section className="panel__part">
        <h3>Apps you’ve opened</h3>
        {recent.length === 0 && <p>None listed. This list only fills when you ask it to.</p>}
        <ul className="recent">
          {recent.map((r) => <li key={r.key}>{r.key === key ? <span>{r.title} <span className="muted">this one</span></span> : <a href={r.path}>{r.title}</a>}{r.path === '/open' && r.key !== key && <span className="muted small"> choose its file again</span>}</li>)}
        </ul>
        <div className="row">
          <button type="button" className="btn btn--small" onClick={() => remember(!saved)}>{saved ? 'Take this app off the list' : 'Add this app to the list'}</button>
          {recent.length > 0 && <button type="button" className="act small" onClick={clearRecent}>Clear the list</button>}
        </div>
      </section>
    </div>
  );
}

/** Notes being written, so opening another part doesn't throw one away. */
const drafts = new Map<string, string>();

/** A note on one part, edited in place. The note may be on any of the part's nodes: they used to be separate things. */
export function NoteEditor({ workspace, part }: { workspace: Workspace; part: Part }) {
  const saved = workspace.records.bookmarks.find((b) => part.nodes.some((n) => n.id === b.id));
  const id = saved?.id ?? part.id;
  const key = `${workspace.key} ${part.id}`;
  const [draft, showDraft] = useState<string | null>(() => drafts.get(key) ?? null);
  const setDraft = (text: string | null) => {
    if (text === null) drafts.delete(key);
    else drafts.set(key, text);
    showDraft(text);
  };
  const say = useSay();
  const [failed, setFailed] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  /** The form goes away when it's done, so the focus goes to the button that opens it again. */
  const finished = useRef(false);
  useEffect(() => {
    if (draft === null && finished.current) button.current?.focus();
    finished.current = false;
  }, [draft]);
  const finish = () => {
    finished.current = true;
    setDraft(null);
  };
  if (draft === null) {
    return (
      <>
        <button ref={button} type="button" className="btn btn--small" onClick={() => setDraft(saved?.note ?? '')}>{saved ? 'Edit note' : 'Add a note'}</button>
        {saved && <p className="notes__text part__note">{saved.note || 'Marked, with no note.'}</p>}
      </>
    );
  }
  return (
    <form className="note-form" onSubmit={(e) => {
      e.preventDefault();
      const kept = workspace.change((r) => ({ ...r, bookmarks: [{ id, note: draft.trim() }, ...r.bookmarks.filter((b) => b.id !== id)] }));
      setFailed(!kept);
      if (!kept) return;
      say('Note saved');
      finish();
    }}>
      <label htmlFor="part-note">Your note</label>
      <textarea id="part-note" className="field" rows={3} maxLength={5000} value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
      <div className="row">
        <button type="submit" className="btn btn--main btn--small">Save note</button>
        <button type="button" className="act small" onClick={finish}>Cancel</button>
      </div>
      {failed && workspace.error && <p role="alert" className="notice notice--bad small">{workspace.error}</p>}
    </form>
  );
}
