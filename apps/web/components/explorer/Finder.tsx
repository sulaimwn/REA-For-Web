import { isUnlikelyEndpoint, type Lane, type Part, type PartIndex, type ProjectIndex } from '@rea-studio/anatomy';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { findParts, indexParts, listable } from '../../lib/find';
import { Shape } from '../Shape';

export interface Action { name: string; run: () => void }
const SHOWN = 40;

/** Jump to any part or action from the keyboard: Ctrl K, or ⌘ K on a Mac. */
export function Finder({ ix, parts, lanes, actions, onPart }: { ix: ProjectIndex; parts: PartIndex; lanes: readonly Lane[]; actions: Action[]; onPart: (id: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const [mac, setMac] = useState(false);
  const index = useMemo(() => (open ? indexParts(listable(parts), ix, lanes) : []), [open, parts, ix, lanes]);
  const found = useMemo(() => findParts(index, query), [index, query]);
  const q = query.trim().toLowerCase();
  const options: ({ part: Part } | { action: Action })[] = [
    ...actions.filter((a) => !q || a.name.toLowerCase().includes(q)).map((action) => ({ action })),
    ...found.slice(0, SHOWN).map((part) => ({ part })),
  ];
  // A typed name nearly always means a part, so parts come first once something matches.
  if (q) options.sort((a, b) => Number('action' in a) - Number('action' in b));

  function show() {
    setQuery('');
    setAt(0);
    setOpen(true);
    dialog.current?.showModal();
  }
  useEffect(() => setMac(/Mac|iPhone|iPad/u.test(navigator.platform)), []);
  useLayoutEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      if (dialog.current?.open) dialog.current.close();
      else show();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);
  useEffect(() => {
    if (open) document.getElementById(`${list}-${at}`)?.scrollIntoView({ block: 'nearest' });
  }, [at, list, open]);
  function choose(i: number) {
    const option = options[i];
    if (!option) return;
    dialog.current?.close();
    if ('part' in option) onPart(option.part.id);
    else option.action.run();
  }
  return (
    <>
      <button type="button" className="finder-open" onClick={show} aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="7" cy="7" r="4.7" /><path d="m10.600 10.600 3.700 3.700" /></svg>
        <span>Find a part</span>
        <kbd>{mac ? '⌘K' : 'Ctrl K'}</kbd>
      </button>
      <dialog ref={dialog} className="finder" aria-label="Find a part" onClose={() => setOpen(false)} onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}>
        <div className="finder__head">
          <input role="combobox" aria-label="Find a part or action" placeholder="Name, file or action" autoComplete="off" spellCheck={false}
            aria-controls={list} aria-expanded={open} aria-autocomplete="list" aria-activedescendant={options[at] ? `${list}-${at}` : undefined}
            value={query} onChange={(e) => { setQuery(e.target.value); setAt(0); }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter') { e.preventDefault(); choose(at); }
              if (options.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                e.preventDefault();
                setAt((at + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
              }
            }} />
          <button type="button" className="btn btn--small" onClick={() => dialog.current?.close()}>Close</button>
        </div>
        <ul role="listbox" id={list} aria-label="Matches" className="finder__list">
          {options.map((o, i) => (
            <li key={'part' in o ? o.part.id : o.action.name} id={`${list}-${i}`} role="option" aria-selected={i === at} onPointerMove={() => setAt(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(i)}>
              {'part' in o ? (
                <><Shape family={o.part.family} /><span className="finder__name code">{o.part.name}</span><span className="finder__type">{o.part.type}{isUnlikelyEndpoint(o.part.nodes[0]!) && ', unlikely'}{o.part.where && <span className="code"> {o.part.where}</span>}</span></>
              ) : <span className="finder__action">{o.action.name}</span>}
            </li>
          ))}
        </ul>
        <p className="finder__foot" role="status">{options.length === 0 ? 'Nothing matches. Try fewer words, or part of a file name.' : found.length > SHOWN ? `The first ${SHOWN} of ${found.length.toLocaleString('en-US')}. Everything lists them all.` : 'Arrow keys to move, Enter to open'}</p>
      </dialog>
    </>
  );
}
