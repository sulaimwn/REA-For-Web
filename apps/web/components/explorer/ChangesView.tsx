import { changesText, changeWords, doubtsAbout, tellChanges, type Comparison, type Item, type Release, type Section, type TextAt } from '@rea-studio/anatomy/compare';
import type { Edited, Hunk } from '@rea-studio/anatomy/lines';
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { pickedFolder, type InHand } from '../../lib/dropped';
import type { FindEdits } from '../../lib/read-lines';
import { visible } from '@rea-studio/anatomy';
import { Name } from '../Name';
import { useMore, useSay } from '../Say';
import { breakable, indentOf } from './Code';
import type { Against } from './useAgainst';

interface Props {
  against: Against;
  /** Something is being held over the page. */
  over: boolean;
  /** An earlier version that lay beside this one in the folder it came from. */
  beside: string | null;
  /** Null on an example's page, which has nothing but what came with it. */
  onOther: ((given: InHand) => void) | null;
  onBeside: () => void;
  onSwap: () => void;
  /** Stops the reading, or puts the other version away again. */
  onForget: () => void;
  onPart: (id: string) => void;
  /** Whether a part is on the map that's open. */
  isHere: (id: string) => boolean;
}

/** Two versions of the app held side by side. Until there's a second one, a place to put it. */
export function ChangesView({ against, over, beside, onOther, onBeside, onSwap, onForget, onPart, isHere }: Props) {
  return (
    <section className="changes" aria-label="What changed">
      {against.is === 'known' ? <Known comparison={against.comparison} open={against.open} edits={against.edits} onSwap={onSwap} onForget={onOther && onForget} onPart={onPart} isHere={isHere} />
        : against.is === 'coming' ? (
          <>
            <h2>{against.name === null ? 'What changed' : 'Reading the other version'}</h2>
            {against.name === null ? <p role="status">One moment…</p> : (
              <>
                <p className="upload__name code">{against.name}</p>
                <p role="status">Your browser is reading it, right here. Nothing is uploaded.</p>
                <progress className="meter" {...(against.share === null ? {} : { value: against.share })} max={1} aria-label="Code read" />
                <div className="go"><button type="button" className="btn" onClick={onForget}>Stop</button></div>
              </>
            )}
          </>
        ) : <Asking problem={against.problem} over={over} beside={beside} onOther={onOther} onBeside={onBeside} />}
    </section>
  );
}

function Asking({ problem, over, beside, onOther, onBeside }: { problem: string | undefined } & Pick<Props, 'over' | 'beside' | 'onOther' | 'onBeside'>) {
  const folder = useRef<HTMLInputElement>(null);
  return (
    <>
      <h2>What did an update change?</h2>
      {problem && <p className="notice notice--bad" role="alert">{problem}</p>}
      {onOther && (
        <>
          <p>Bring another version of this app, older or newer. You’ll see what one of them has and the other doesn’t: permissions, servers, libraries, settings, messages, files. Your browser reads that one as well, and nothing is uploaded.</p>
          {beside && <p className="changes__beside"><button type="button" className="btn btn--main" onClick={onBeside}>Compare with {beside}</button> <span className="muted">It was in the same folder.</span></p>}
          <label className={`drop drop--small${over ? ' is-over' : ''}`}>
            <input type="file" onChange={(e) => { onOther({ folder: null, files: [...e.target.files ?? []] }); e.target.value = ''; }} />
            <span className="drop__title">Drop the other version here</span>
            <span className="drop__hint">The app, or a map of it that you saved. Or click to pick a file.</span>
          </label>
          <p className="upload__folder">
            <button type="button" className="btn btn--small" onClick={() => folder.current?.click()}>Pick a folder</button>
            <span className="muted small">For a desktop app, its whole folder is best.</span>
            <input ref={folder} type="file" hidden {...{ webkitdirectory: '' }} onChange={(e) => { const picked = pickedFolder(e.target.files ?? []); if (picked) onOther({ folder: picked, files: [] }); e.target.value = ''; }} />
          </p>
          <h3>Where to get an older version</h3>
          <p>Many apps on Windows keep the version before the last update: look for a folder such as <span className="code">app-1.2.3</span> beside the newest one. Otherwise, save this map now, and bring it back after the next update.</p>
        </>
      )}
    </>
  );
}

const named = (r: Release, other: Release) => (r.version && r.version !== other.version ? r.version : r.name);

function Known({ comparison: c, open, edits, onSwap, onForget, onPart, isHere }: { comparison: Comparison; open: 'before' | 'after'; edits: FindEdits | null; onForget: (() => void) | null } & Pick<Props, 'onSwap' | 'onPart' | 'isHere'>) {
  const say = useSay();
  const [told, doubts] = useMemo(() => [tellChanges(c), doubtsAbout(c)], [c]);
  // Only the parts of the map that's open can be looked at.
  const partOf = (ids: readonly string[], side: 'before' | 'after') => (side === open ? ids.find(isHere) ?? null : null);
  return (
    <>
      <h2>{c.isSame ? 'The same file twice' : <>From <span className="num">{named(c.before, c.after)}</span> to <span className="num">{named(c.after, c.before)}</span></>}</h2>
      {told.map((t) => <p key={t}>{t}</p>)}
      {c.note && <p className="notice small">{c.note}</p>}
      {doubts.map((n) => <p key={n} className="notice small">{n}</p>)}
      <div className="row changes__do">
        {!c.isSame && <button type="button" className="btn btn--small" onClick={() => void navigator.clipboard?.writeText(changesText(c)).then(() => say('Copied'))}>Copy as text</button>}
        {!c.isSame && onForget && <button type="button" className="btn btn--small" onClick={onSwap}>Swap old and new</button>}
        {onForget && <button type="button" className="btn btn--small" onClick={onForget}>Compare with another</button>}
      </div>
      {c.sections.length > 2 && <Overview sections={c.sections} />}
      {c.sections.map((s) => <Kind key={`${s.id} ${c.before.version}`} section={s} partOf={partOf} edits={edits} onPart={onPart} />)}
      {!c.isSame && c.shared > 0 && <p className="muted small changes__rest">{c.shared.toLocaleString('en-US')} more things are in both versions.</p>}
    </>
  );
}

const headingOf = (id: string) => `changed-${id}`;

/** How much there is of everything, and the way to it. */
function Overview({ sections }: { sections: readonly Section[] }) {
  const go = (id: string) => { const heading = document.getElementById(headingOf(id)); heading?.scrollIntoView({ block: 'start' }); heading?.focus({ preventScroll: true }); };
  const cell = (n: number, side: string) => <td className={n ? `num changes__n change--${side}` : 'num'}>{n > 0 && n.toLocaleString('en-US')}</td>;
  return (
    <table className="changes__table">
      <thead><tr><th scope="col"><span className="sr-only">Kind</span></th><th scope="col">New</th><th scope="col">Gone</th><th scope="col">Changed</th></tr></thead>
      <tbody>
        {sections.map((s) => (
          <tr key={s.id}><th scope="row"><button type="button" className="act" onClick={() => go(s.id)}>{s.title}</button></th>{cell(s.added.length, 'added')}{cell(s.gone.length, 'gone')}{cell(s.changed.length, 'changed')}</tr>
        ))}
      </tbody>
    </table>
  );
}

/** Of a long list: how many are shown at first, and how many of each side at the least. */
const SHOWN = { all: 12, each: 4 };
function firstOf(rows: readonly Row[]): Row[] {
  if (rows.length <= SHOWN.all + 2) return [...rows];
  const sides = (Object.keys(SIGNS) as Row['side'][]).map((side) => rows.filter((r) => r.side === side));
  let left = SHOWN.all - sides.reduce((n, s) => n + Math.min(s.length, SHOWN.each), 0);
  return sides.flatMap((s) => { const more = Math.min(left, Math.max(0, s.length - SHOWN.each)); left -= more; return s.slice(0, SHOWN.each + more); });
}
const SIGNS = { added: 'New: ', gone: 'Gone: ', changed: 'Changed: ' } as const;
/** `lines`: where the file's text is in each version, when it has some to look at. */
type Row = { side: keyof typeof SIGNS; item: Item; id: string | null; words: string | null; lines: readonly [before: TextAt | null, after: TextAt | null] | null };

function Kind({ section: { id: kind, title, added, gone, changed }, partOf, edits, onPart }: { section: Section; partOf: (ids: readonly string[], side: 'before' | 'after') => string | null; edits: FindEdits | null; onPart: (id: string) => void }) {
  const [all, setAll] = useState(false);
  /** The files whose lines are shown. */
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const turn = (label: string) => setOpen((now) => { const next = new Set(now); if (!next.delete(label)) next.add(label); return next; });
  const list = useRef<HTMLUListElement>(null);
  const more = useMore();
  const rows: Row[] = [
    ...added.map((item): Row => ({ side: 'added', item, id: partOf(item.ids, 'after'), words: item.note, lines: item.text ? [null, item.text] : null })),
    ...gone.map((item): Row => ({ side: 'gone', item, id: partOf(item.ids, 'before'), words: item.note, lines: item.text ? [item.text, null] : null })),
    ...changed.map((item): Row => ({ side: 'changed', item, id: partOf(item.ids, 'after') ?? partOf(item.was, 'before'), words: changeWords(item), lines: item.text && item.wasText ? [item.wasText, item.text] : null })),
  ];
  const shown = all ? rows : firstOf(rows);
  const counts = [added.length && `${added.length.toLocaleString('en-US')} new`, gone.length && `${gone.length.toLocaleString('en-US')} gone`, changed.length && `${changed.length.toLocaleString('en-US')} changed`].filter(Boolean).join(', ');
  return (
    <div className="changes__kind">
      <h3 id={headingOf(kind)} tabIndex={-1}>{title} <span className="muted num">{counts}</span></h3>
      <ul ref={list}>
        {shown.map(({ side, item, id, words, lines }) => {
          const name = <span className={item.code ? 'code' : undefined}>{item.code ? <Name>{item.label}</Name> : item.label}</span>;
          return (
            <li key={`${side} ${item.label}`} className={`change change--${side}`}>
              <span className="sr-only">{SIGNS[side]}</span>
              {id ? <button type="button" className="act" onClick={() => onPart(id)}>{name}</button> : name}
              {words && <span className="change__note">{words}</span>}
              {lines && edits && <button type="button" className="act change__lines" aria-expanded={open.has(item.label)} onClick={() => turn(item.label)}>{open.has(item.label) ? 'Hide lines' : 'Show lines'}<span className="sr-only"> of {item.label}</span></button>}
              {lines && edits && open.has(item.label) && <Edits before={lines[0]} after={lines[1]} find={edits} />}
            </li>
          );
        })}
      </ul>
      {shown.length < rows.length && <button type="button" className="act small" onClick={(e) => { more(e, `${rows.length - shown.length} more shown`, () => list.current?.querySelector('button')); setAll(true); }}>Show all {rows.length.toLocaleString('en-US')}</button>}
    </div>
  );
}

const LINES = 90;

/** The lines of one file that changed, with a few around them. */
function Edits({ before, after, find }: { before: TextAt | null; after: TextAt | null; find: FindEdits }) {
  const [found, setFound] = useState<Edited | 'packed' | Error | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let on = true;
    find(before, after).then((edited) => { if (on) setFound(edited); }, (e: Error) => { if (on) setFound(e); });
    return () => { on = false; };
  }, [before, after, find]);
  if (!found) return <p className="edits muted small" role="status">One moment…</p>;
  if (found === 'packed') return <p className="edits muted small">This file is packed into a few endless lines, and too big to be laid out here. There’s nothing to hold side by side.</p>;
  if (found instanceof Error) return <p className="edits small" role="alert">{found.message}</p>;
  const total = found.hunks.reduce((n, h) => n + h.lines.length, 0);
  const n = (count: number, what: string) => `${count.toLocaleString('en-US')} ${what}`;
  // Up to a point, and never just a few less than all.
  let left = all || total <= LINES + 20 ? Infinity : LINES;
  const shown = found.hunks.flatMap((h): Hunk[] => { const lines = h.lines.slice(0, left); left -= lines.length; return lines.length ? [{ ...h, lines }] : []; });
  return (
    <div className="edits">
      <p className="muted small">{found.added + found.gone === 0 ? (found.laid ? 'Only names and marks that its build tools made up are different.' : 'Its lines are the same. Only how they end, or a mark at the start of the file, is different.') : [found.added && n(found.added, found.added === 1 ? 'line added' : 'lines added'), found.gone && n(found.gone, 'removed')].filter(Boolean).join(', ')}{found.laid && found.added + found.gone > 0 && '. The file is packed into a few endless lines, so this is its code laid out. Short names that its build tools made up may differ without being marked.'}</p>
      {shown.length > 0 && (
        <pre className={`source${found.laid ? ' source--laid' : ''}`}><code>
          {shown.map((h, k) => {
            let [a, b] = [h.before, h.after];
            return (
              <Fragment key={k}>
                {k > 0 && <span className="edits__gap" aria-hidden="true">⋯</span>}
                {h.lines.map(({ sign, text }, i) => {
                  const number = sign === '-' ? a : b;
                  if (sign !== '+') a++;
                  if (sign !== '-') b++;
                  const Text = sign === '+' ? 'ins' : sign === '-' ? 'del' : 'span';
                  return (
                    <span key={i} className={`source__line${sign === '+' ? ' is-new' : sign === '-' ? ' is-gone' : ''}`}>
                      {!found.laid && <span className="source__number" aria-hidden="true">{number}</span>}<span className="edits__sign" aria-hidden="true">{sign === '-' ? '−' : sign}</span>
                      <Text style={{ '--in': indentOf(text) } as CSSProperties}>{breakable(visible(text))}{'\n'}</Text>
                    </span>
                  );
                })}
              </Fragment>
            );
          })}
        </code></pre>
      )}
      {left <= 0 && <button type="button" className="act small" onClick={() => setAll(true)}>Show {n(total - LINES, 'more lines')}</button>}
      {found.more > 0 && (all || left > 0) && <p className="muted small">There’s more than this page can show of it.</p>}
    </div>
  );
}
