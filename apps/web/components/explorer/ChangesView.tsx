import { changesText, type ChangedItem, type ChangedSection, type Comparison, type ProjectIndex } from '@rea-studio/anatomy';
import { useRef, useState } from 'react';
import { pickedFolder, type InHand } from '../../lib/dropped';
import { Name } from '../Name';
import { useMore, useSay } from '../Say';

/** `reading`: how much of the other version is read, or null before that's known. */
export type Against = { is: 'nothing'; problem?: string } | { is: 'reading'; name: string; share: number | null } | { is: 'known'; comparison: Comparison; /** Which side is the map that's open. */ open: 'before' | 'after' };

interface Props {
  ix: ProjectIndex;
  against: Against;
  over: boolean;
  /** An earlier version that lay beside this one in the folder it came from. */
  beside: string | null;
  onOther: (given: InHand) => void;
  onBeside: () => void;
  onStop: () => void;
  onSwap: () => void;
  onForget: () => void;
  onPart: (id: string) => void;
}

const release = (r: Comparison['before'], title: string) => r.version ?? title;

/** Two versions of the app held side by side. Until there's a second one, a place to put it. */
export function ChangesView({ ix, against, over, beside, onOther, onBeside, onStop, onSwap, onForget, onPart }: Props) {
  const say = useSay();
  const file = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  if (against.is === 'reading') return (
    <section className="changes" aria-label="What changed">
      <h2>Reading the other version</h2>
      <p className="upload__name code">{against.name}</p>
      <p role="status">Your browser is reading it, right here. Nothing is uploaded.</p>
      <progress className="meter" {...(against.share === null ? {} : { value: against.share })} max={1} aria-label="Code read" />
      <div className="go"><button type="button" className="btn" onClick={onStop}>Stop</button></div>
    </section>
  );
  if (against.is === 'nothing') return (
    <section className="changes" aria-label="What changed">
      <h2>What did an update change?</h2>
      <p>Give this page another version of the same app, older or newer. It says what one can do that the other can’t: new permissions, servers, libraries, settings and more. Your browser reads that one too, and nothing is sent.</p>
      {against.problem && <p className="notice notice--bad" role="alert">{against.problem}</p>}
      {beside && <p><button type="button" className="btn btn--main" onClick={onBeside}>Compare with {beside}</button> <span className="muted">It’s in the same folder.</span></p>}
      <label className={`drop drop--small${over ? ' is-over' : ''}`}>
        <input ref={file} type="file" onChange={(e) => { onOther({ folder: null, files: [...e.target.files ?? []] }); e.target.value = ''; }} />
        <span className="drop__title">Drop another version here</span>
        <span className="drop__hint">The app, its folder, or a map of it that you saved. Or click to pick a file.</span>
      </label>
      <p className="upload__folder"><button type="button" className="btn btn--small" onClick={() => folder.current?.click()}>Pick a folder</button>
        <input ref={folder} type="file" hidden {...{ webkitdirectory: '' }} onChange={(e) => { const f = pickedFolder(e.target.files ?? []); if (f) onOther({ folder: f, files: [] }); e.target.value = ''; }} /></p>
      <p className="muted small">Many apps on Windows keep the version before the last update in a folder of its own, beside the new one: <span className="code">app-1.2.3</span> next to <span className="code">app-1.3.0</span>. To have something to compare after the next update, save this map now.</p>
    </section>
  );
  const { comparison: c, open } = against;
  const { title } = { title: ix.project.target.name };
  /** Where an item of this side can be looked at: only the open map is here. */
  const at = (ids: string[], side: 'before' | 'after') => (side === open ? ids.find((id) => ix.byId.has(id)) ?? null : null);
  return (
    <section className="changes" aria-label="What changed">
      <h2>{c.isSame ? 'This is the very same file' : <>From <span className="num">{release(c.before, 'the other one')}</span> to <span className="num">{release(c.after, title)}</span></>}</h2>
      {c.isSame ? <p>Nothing can have changed.</p> : (
        <>
          {c.told.map((t) => <p key={t}>{t}</p>)}
          {c.notes.map((n) => <p key={n} className="notice small">{n}</p>)}
          <div className="row changes__do">
            <button type="button" className="btn btn--small" onClick={() => void navigator.clipboard?.writeText(changesText(c)).then(() => say('Copied'))}>Copy as text</button>
            <button type="button" className="btn btn--small" onClick={onSwap}>Swap old and new</button>
            <button type="button" className="btn btn--small" onClick={onForget}>Compare with another</button>
          </div>
          {c.sections.map((s) => <Kind key={s.id} section={s} at={at} onPart={onPart} />)}
          <p className="muted small">{c.shared.toLocaleString('en-US')} other things are the same in both. Things that go by no name, such as functions in a release build, can’t be held against each other.</p>
        </>
      )}
    </section>
  );
}

const SHOWN = 10;

function Kind({ section: { title, added, gone, changed }, at, onPart }: { section: ChangedSection; at: (ids: string[], side: 'before' | 'after') => string | null; onPart: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const more = useMore();
  const rows: { sign: 'new' | 'gone' | 'changed'; item: ChangedItem; id: string | null; from?: string; to?: string }[] = [
    ...added.map((item) => ({ sign: 'new' as const, item, id: at(item.ids, 'after') })),
    ...gone.map((item) => ({ sign: 'gone' as const, item, id: at(item.ids, 'before') })),
    ...changed.map((item) => ({ sign: 'changed' as const, item, id: at(item.ids, 'after') ?? at(item.was, 'before'), from: item.from, to: item.to })),
  ];
  const shown = all || rows.length <= SHOWN + 2 ? rows : rows.slice(0, SHOWN);
  return (
    <div className="changes__kind">
      <h3>{title} <span className="muted num">{[added.length && `+${added.length.toLocaleString('en-US')}`, gone.length && `−${gone.length.toLocaleString('en-US')}`, changed.length && `${changed.length.toLocaleString('en-US')} changed`].filter(Boolean).join(' ')}</span></h3>
      <ul ref={list}>
        {shown.map(({ sign, item, id, from, to }, i) => {
          const name = <span className={item.code ? 'code' : undefined}>{item.code ? <Name>{item.label}</Name> : item.label}</span>;
          return (
            <li key={`${sign} ${i} ${item.label}`} className={`change change--${sign}`}>
              <span className="sr-only">{{ new: 'New: ', gone: 'Gone: ', changed: 'Changed: ' }[sign]}</span>
              {id ? <button type="button" className="act" onClick={() => onPart(id)}>{name}</button> : name}
              {from !== undefined ? <span className="change__note">{from} <span aria-hidden="true">→</span><span className="sr-only"> became </span> {to}</span> : item.note && <span className="change__note">{item.note}</span>}
            </li>
          );
        })}
      </ul>
      {shown.length < rows.length && <button type="button" className="act small" onClick={(e) => { more(e, `${rows.length - shown.length} more shown`, () => list.current?.children[shown.length]?.querySelector('button')); setAll(true); }}>Show all {rows.length.toLocaleString('en-US')}</button>}
    </div>
  );
}
