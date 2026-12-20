import { useEffect, useLayoutEffect, useId, useMemo, useRef, useState } from 'react';
import { indexSearch, searchNodes } from '../lib/node-search';
import { displayName, KIND_META, type ProjectIndex } from '../lib/project';
import { KindGlyph } from './KindGlyph';

interface Props {
  ix: ProjectIndex;
  actions: Record<string, () => void>;
  onSelect: (id: string) => void;
}

export function CommandPalette({ ix, actions, onSelect }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const index = useMemo(() => open ? indexSearch(ix.project.nodes) : [], [ix, open]);
  const matches = useMemo(() => searchNodes(index, query), [index, query]);
  const commands = Object.keys(actions).filter(name => name.toLowerCase().includes(query.trim().toLowerCase()));
  const options = [
    ...commands.map(name => ({ name, run: actions[name]!, node: null })),
    ...matches.slice(0, 30).map(node => ({ name: displayName(node), run: () => onSelect(node.id), node })),
  ];
  function show() {
    setQuery('');
    setActive(0);
    setOpen(true);
    dialog.current?.showModal();
  }
  useLayoutEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (dialog.current?.open) dialog.current.close();
        else show();
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  useEffect(() => {
    if (open) document.getElementById(list + active)?.scrollIntoView({ block: 'nearest' });
  }, [list, active, open, query]);
  function choose(i: number) {
    const option = options[i];
    if (!option) return;
    dialog.current?.close();
    option.run();
  }

  return <>
    <button type="button" className="tool" onClick={show} aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k">
      Commands <kbd>Ctrl / ⌘ K</kbd>
    </button>
    <dialog className="palette" aria-label="Commands" ref={dialog} onClose={() => setOpen(false)}>
      <div className="palette-head">
        <input role="combobox" aria-label="Find a command or node" placeholder="Find a command or node…"
          aria-controls={list} aria-expanded={open} aria-autocomplete="list" autoComplete="off"
          aria-activedescendant={options[active] ? list + active : undefined}
          value={query} onChange={e => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') choose(active);
            if (options.length && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
              e.preventDefault();
              setActive((active + (e.key === 'ArrowUp' ? -1 : 1) + options.length) % options.length);
            }
          }} />
        <button type="button" className="tool" onClick={() => dialog.current?.close()}>Close</button>
      </div>
      <div role="listbox" id={list} aria-label="Commands and nodes">
        {options.map(({ name, node }, i) => (
          <div key={node?.id ?? name} id={list + i} role="option" aria-selected={active === i}
            onMouseDown={e => e.preventDefault()} onClick={() => choose(i)}>
            {node ? <KindGlyph kind={node.kind} /> : <span aria-hidden="true">›</span>}
            <span>{name}</span>
            <small>{node ? KIND_META[node.kind].label : 'Command'}</small>
          </div>
        ))}
      </div>
      <footer>{!options.length ? 'No matches. Try another name or file.' : matches.length > 30
        ? 'First 30 nodes shown. Use sidebar search for all results.' : '↑ ↓  Navigate · Enter  Open · Esc  Close'}</footer>
    </dialog>
  </>;
}
