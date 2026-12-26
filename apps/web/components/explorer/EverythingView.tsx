import { isUnlikelyEndpoint, ownerWords, type Lane, type Part, type PartIndex, type ProjectIndex } from '@rea-studio/anatomy';
import { useDeferredValue, useMemo, useRef } from 'react';
import { findParts, indexParts, listable } from '../../lib/find';
import { Name } from '../Name';
import { useMore } from '../Say';
import { Shape } from '../Shape';
import { useKept } from '../useKept';

const PAGE = 60;

/** Every part REA found, searchable. Nothing is left out: packages and unlikely addresses are a tick away. */
export function EverythingView({ ix, parts, lanes, picked, onPart }: { ix: ProjectIndex; parts: PartIndex; lanes: readonly Lane[]; picked: string | null; onPart: (id: string, keyboard?: boolean) => void }) {
  const all = useMemo(() => listable(parts), [parts]);
  const index = useMemo(() => indexParts(all, ix, lanes), [all, ix, lanes]);
  // Whoever looks at something in the list and comes back goes on where they were.
  const [query, setQuery] = useKept(ix.project, 'list query', () => '');
  const [type, setType] = useKept(ix.project, 'list type', () => '');
  const [others, setOthers] = useKept(ix.project, 'list others', () => false);
  const [shown, setShown] = useKept(ix.project, 'list shown', () => PAGE);
  const search = useDeferredValue(query);
  const rows = useRef<HTMLTableSectionElement>(null);
  const more = useMore();

  const found = useMemo(() => (search.trim() ? findParts(index, search) : all), [index, all, search]);
  const minor = (p: Part) => p.owner !== null || isUnlikelyEndpoint(p.nodes[0]!);
  // Searching looks everywhere. Browsing starts with the app's own parts.
  const wide = others || search.trim() !== '';
  const pool = wide ? found : found.filter((p) => !minor(p));
  const types = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of pool) n.set(p.type, (n.get(p.type) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]);
  }, [pool]);
  const list = type ? pool.filter((p) => p.type === type) : pool;
  const left = all.filter(minor).length;
  const links = (p: Part) => (parts.incoming.get(p.id)?.length ?? 0) + (parts.outgoing.get(p.id)?.length ?? 0);
  const reset = () => setShown(PAGE);
  return (
    <section className="everything" aria-label="Everything found">
      <div className="everything__bar">
        <input className="field" type="search" placeholder="Name, file or id" aria-label="Search everything" value={query} onChange={(e) => { setQuery(e.target.value); reset(); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && list[0]) onPart(list[0].id, true); }} />
        <select className="field" aria-label="Kind" value={type} onChange={(e) => { setType(e.target.value); reset(); }}>
          <option value="">All kinds</option>
          {types.map(([t, n]) => <option key={t} value={t}>{t} ({n.toLocaleString('en-US')})</option>)}
          {type && !types.some(([t]) => t === type) && <option value={type}>{type} (0)</option>}
        </select>
        {left > 0 && !search.trim() && (
          <label className="tick"><input type="checkbox" checked={others} onChange={(e) => { setOthers(e.target.checked); reset(); }} /> Include packages, start-up code and unlikely addresses ({left.toLocaleString('en-US')})</label>
        )}
      </div>
      <p className="muted small" role="status">{list.length.toLocaleString('en-US')} {list.length === 1 ? 'part' : 'parts'}{search.trim() && ` for “${search.trim()}”`}</p>
      {list.length === 0 ? (
        <p className="everything__none">{found.length > 0 ? <>Nothing of this kind matches. <button type="button" className="act" onClick={() => setType('')}>Show all {found.length} matches</button></> : 'Nothing matches. Try fewer words, or part of a file name.'}</p>
      ) : (
        <table className="table">
          <thead><tr><th scope="col">Name</th><th scope="col">What it is</th><th scope="col" className="table__where">Where</th><th scope="col" className="table__num">Links</th></tr></thead>
          <tbody ref={rows}>
            {list.slice(0, shown).map((p) => [p, picked !== null && p.nodes.some((n) => n.id === picked)] as const).map(([p, here]) => (
              <tr key={p.id} className={here ? 'is-picked' : undefined}>
                <td><button type="button" className="table__name code" aria-current={here || undefined} onClick={(e) => onPart(p.id, e.detail === 0)}><Name>{p.name}</Name></button></td>
                <td><span className="table__type"><Shape family={p.family} />{p.type}{isUnlikelyEndpoint(p.nodes[0]!) && <span className="muted">, unlikely</span>}</span></td>
                <td className="table__where code"><Name>{p.where ?? ''}</Name>{p.owner && <span className="table__owner"> {ownerWords(ix, p)}</span>}</td>
                <td className="table__num num">{links(p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {shown < list.length && <button type="button" className="btn" onClick={(e) => { more(e, `${Math.min(PAGE * 3, list.length - shown)} more shown`, () => rows.current?.children[shown]?.querySelector('button')); setShown(shown + PAGE * 3); }}>Show {Math.min(PAGE * 3, list.length - shown).toLocaleString('en-US')} more</button>}
    </section>
  );
}
