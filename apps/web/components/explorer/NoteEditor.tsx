import type { Part } from '@rea-studio/anatomy';
import { useEffect, useRef, useState } from 'react';
import { useSay } from '../Say';
import type { Workspace } from '../useWorkspace';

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
