import { bridgeFunctions, isGuess, capital, count, isUnlikelyEndpoint, ownerWords, purposeOf, TYPE_MEANING, whereOf, type Anatomy, type Card, type Part, type PartIndex, type PartLink, type ProjectIndex, type Row, type SourceRange } from '@rea-studio/anatomy';
import type { Evidence } from '@rea-studio/schema';
import { useContext, useState, type ReactNode } from 'react';
import { factsOf } from '../../lib/facts';
import { spots } from '../../lib/trace';
import { Name } from '../Name';
import { Shape } from '../Shape';
import { FollowItem, Steps } from './AboutApp';
import { CodeAt, CodeContext } from './Code';

interface Props {
  part: Part;
  ix: ProjectIndex;
  parts: PartIndex;
  anatomy: Pick<Anatomy, 'paths' | 'places'>;
  appKind: string;
  /** The place on the map that was picked. A bridge has a row for each of its functions. */
  anchor?: string | null;
  around: boolean;
  onPart: (id: string) => void;
  onAround: (on: boolean) => void;
  onClose: () => void;
  /** Note taking, when this view can save. */
  note?: ReactNode;
}

/** One part: what it is, where it sits in the flow, what it's joined to, and how anyone knows. */
export function PartDetails({ part, ix, parts, anatomy, appKind, anchor = null, around, onPart, onAround, onClose, note }: Props) {
  const facts = factsOf(part, appKind, ix.reader);
  const ids = new Set(part.nodes.map((n) => n.id));
  const through = anatomy.paths.filter((p) => p.steps.some((s) => s.ids.some((id) => ids.has(id))));
  // One function of a bridge: its own path rather than everyone's.
  const member = anchor?.includes('#') ? anchor.slice(anchor.indexOf('#') + 1) : null;
  const own = member ? through.filter((p) => spots(p).includes(anchor!)) : [];
  const paths = own.length ? own : through;
  // A row for all functions of one topic: `clipboard`.
  const topic = member?.endsWith('.') ? member : null;
  const functions = topic ? part.nodes.flatMap((n) => (n.kind === 'bridge-api' ? bridgeFunctions(n) : [])).filter((f) => f.startsWith(topic)) : [];
  // Without REA everything was read by this site, and only a guess is worth a word.
  const guess = part.nodes.find((n) => (ix.reader === 'REA' ? n.origin.source !== 'rea' : isGuess(n)))?.origin;
  const ours = part.nodes.every((n) => n.origin.source !== 'rea');
  const into = parts.incoming.get(part.id) ?? [];
  const out = parts.outgoing.get(part.id) ?? [];
  const evidence = part.nodes.flatMap((n) => n.evidence);
  const meaning = TYPE_MEANING[part.type];
  const purpose = part.nodes.map((n) => purposeOf(ix, n)).find((x) => x !== null);
  const owner = ownerWords(ix, part);
  const find = useContext(CodeContext);
  const follows = !topic && paths.length > 0 && paths.length <= 3;
  // A file's record covers the whole file, which says nothing that its name doesn't.
  const wholeFile = part.nodes.some((n) => n.kind === 'file' || n.kind === 'module' || n.kind === 'bundle-chunk');
  const read = wholeFile || follows || !find ? [] : distinct(evidence.flatMap((e) => (e.location?.kind === 'source-range' && find(e.location) ? [e.location] : [])));
  return (
    <article className="part" aria-label={part.name}>
      <div className="part__kind">
        <Shape family={part.family} />
        <span>{part.type}{owner && `, ${owner}`}</span>
        <button type="button" className="act part__close" onClick={onClose}>Close</button>
      </div>
      <h2 className="part__name code" tabIndex={-1} data-focus=""><Name>{topic ? `${part.name}.${topic.slice(0, -1)}` : own.length ? `${part.name}.${member}()` : part.name}</Name></h2>
      {part.where && <p className="part__where code"><Name>{part.where}</Name></p>}
      {(meaning || purpose) && <p className="part__meaning">{[meaning, purpose].filter(Boolean).join(' ')}</p>}
      {guess?.source === 'studio-heuristic' && (guess.heuristic === 'code-reading'
        ? <p className="part__meaning">{guess.basis} <span className="muted">This site read that in the app’s code. REA didn’t list it.</span></p>
        : <p className="notice small">This is this site’s own guess{ix.reader === 'REA' && ', not something REA reported'}. {guess.basis}</p>)}
      <div className="part__actions">
        {(into.length > 0 || out.length > 0) && (
          <button type="button" className="btn btn--small" onClick={() => onAround(!around)}>{around ? 'Back to the whole app' : 'Show what’s around it'}</button>
        )}
        {note}
      </div>

      {topic && <Functions key={topic} names={functions} of={part.id} paths={anatomy.paths} />}

      {read.length > 0 && !topic && (
        <section className="panel__part">
          <h3>In the code</h3>
          <ul className="places">{read.slice(0, 3).map((at) => <li key={placeKey(at)}><CodeAt where={`${at.file}:${at.start.line}`} range={at} lines={9} /></li>)}</ul>
        </section>
      )}

      {follows && (
        <section className="panel__part">
          <h3>{paths.length === 1 ? 'Where it fits' : 'The paths through it'}</h3>
          {paths.map((p) => <Steps key={p.id} path={p} here={ids} />)}
        </section>
      )}

      {(into.length > 0 || out.length > 0) && (
        <section className="panel__part">
          <h3>What it’s joined to</h3>
          <Links links={into} side="from" parts={parts} onPart={onPart} />
          <Links links={out} side="to" parts={parts} onPart={onPart} />
        </section>
      )}

      {facts.length > 0 && (
        <section className="panel__part">
          <h3>{ours ? 'What this site read' : 'What REA recorded'}</h3>
          <dl className="facts">
            {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{/[/.:\\]\S/u.test(v) ? <Name>{v}</Name> : v}</dd></div>)}
          </dl>
        </section>
      )}

      <section className="panel__part">
        <h3>{ours ? 'How this site knows' : 'How REA knows'}</h3>
        <EvidenceList key={part.id} records={evidence} />
      </section>
    </article>
  );
}

/** The functions of a bridge that are about one thing. Each opens to what happens when the page calls it. */
function Functions({ names, of, paths }: { names: string[]; of: string; paths: Anatomy['paths'] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="panel__part">
      <h3>{capital(count(names.length, 'function'))}</h3>
      <ul className="follow">
        {names.map((name) => {
          const path = paths.find((p) => p.id === `${of}#${name}`);
          return path ? <FollowItem key={name} path={{ ...path, title: `${name}()` }} open={open === name} onToggle={() => setOpen(open === name ? null : name)} />
            : <li key={name} className="follow__item follow__item--alone code">{name}()</li>;
        })}
      </ul>
    </section>
  );
}

/** A row that stands for several parts, such as "start a part by its name": all of them, to pick from. */
export function GroupDetails({ row, found, onPart, onClose }: { row: Row | Card; found: Part[]; onPart: (id: string) => void; onClose: () => void }) {
  const [shown, setShown] = useState(60);
  const name = 'label' in row ? row.label : row.title;
  return (
    <article className="part" aria-label={name}>
      <div className="part__kind">
        <span>{capital(count(found.length, 'part'))} on one row</span>
        <button type="button" className="act part__close" onClick={onClose}>Close</button>
      </div>
      <h2 className={`part__name${row.code ? ' code' : ''}`} tabIndex={-1} data-focus="">{row.code ? <Name>{name}</Name> : name}</h2>
      <div className="links">
        <ul>
          {found.slice(0, shown).map((p) => (
            <li key={p.id}>
              <button type="button" className="links__item" onClick={() => onPart(p.id)}>
                <Shape family={p.family} />
                <span className="links__name code"><Name>{p.name}</Name></span>
                <span className="links__type">{p.type}{p.where && <> in <span className="code"><Name>{p.where}</Name></span></>}</span>
              </button>
            </li>
          ))}
        </ul>
        {found.length > shown && <button type="button" className="act small" onClick={() => setShown(shown + 200)}>Show {Math.min(200, found.length - shown)} more</button>}
      </div>
    </article>
  );
}

const placeKey = (at: SourceRange) => `${at.file}:${at.start.line}:${at.start.column}`;
/** One of several records that start at the same place: the longest, which shows the most. */
function distinct(places: SourceRange[]): SourceRange[] {
  const by = new Map<string, SourceRange>();
  for (const at of places) {
    const line = `${at.file}:${at.start.line}`;
    const known = by.get(line);
    if (!known || at.end.line > known.end.line || (at.end.line === known.end.line && at.start.column < known.start.column)) by.set(line, at);
  }
  return [...by.values()];
}

const SHOWN = 6;

function Links({ links, side, parts, onPart }: { links: PartLink[]; side: 'from' | 'to'; parts: PartIndex; onPart: (id: string) => void }) {
  const groups = new Map<string, PartLink[]>();
  for (const l of links) {
    const words = side === 'from' ? l.passive : l.verb;
    groups.set(words, [...(groups.get(words) ?? []), l]);
  }
  return [...groups].map(([words, group]) => <LinkGroup key={words} words={words} group={group} side={side} parts={parts} onPart={onPart} />);
}

function LinkGroup({ words, group, side, parts, onPart }: { words: string; group: PartLink[]; side: 'from' | 'to'; parts: PartIndex; onPart: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const others = group.map((link) => ({ link, other: parts.partOf.get(link[side])! }))
    .sort((a, b) => Number(isUnlikelyEndpoint(a.other.nodes[0]!)) - Number(isUnlikelyEndpoint(b.other.nodes[0]!)) || Number(a.other.owner !== null) - Number(b.other.owner !== null) || a.other.name.localeCompare(b.other.name));
  // Strings that only look like addresses stay out of the way until someone asks for them.
  const likely = others.filter((o) => !isUnlikelyEndpoint(o.other.nodes[0]!));
  const shown = all ? others.slice(0, 300) : likely.slice(0, SHOWN);
  return (
    <div className="links">
      <h4>{words[0]!.toUpperCase() + words.slice(1)}{group.length > SHOWN && <span className="muted"> {group.length.toLocaleString('en-US')}</span>}</h4>
      <ul>
        {shown.map(({ link, other }) => {
          const at = link.edges.map((e) => whereOf(e.evidence)).find((w) => w !== null && /:\d+$/u.test(w));
          return (
            <li key={other.id}>
              <button type="button" className="links__item" onClick={() => onPart(other.id)}>
                <span className={`sample sample--${link.certainty}`} aria-hidden="true" />
                <span className="links__name code"><Name>{other.name}</Name></span>
                <span className="links__type">{other.type}{link.edges.length > 1 && ` ×${link.edges.length}`}{isUnlikelyEndpoint(other.nodes[0]!) && ', unlikely'}{link.certainty === 'heuristic' && ', this site’s guess'}{link.certainty === 'inferred' && <span className="sr-only">, worked out from the code</span>}</span>
                {at && <span className="links__where code">{at.slice(at.lastIndexOf('/') + 1)}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {(others.length > SHOWN || likely.length < others.length) && (
        <button type="button" className="act small" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : likely.length === others.length ? `Show all ${others.length.toLocaleString('en-US')}` : `Show all ${others.length.toLocaleString('en-US')}, ${(others.length - likely.length).toLocaleString('en-US')} of them probably not addresses`}
        </button>
      )}
      {all && others.length > 300 && <p className="muted small">Showing the first 300. Search under Everything for the rest.</p>}
    </div>
  );
}

const STATE: Record<Evidence['state'], string> = { observed: 'Seen in the app', inferred: 'Worked out from the app', unavailable: 'Not available' };
const CONFIDENCE: Record<Evidence['confidence'], string> = { exact: 'exact', high: 'high confidence', medium: 'medium confidence', low: 'low confidence', unknown: 'confidence not graded' };

function EvidenceList({ records }: { records: Evidence[] }) {
  const [shown, setShown] = useState(3);
  if (records.length === 0) return <p className="muted">There’s no record of where this was found.</p>;
  return (
    <>
      <ul className="evidence">
        {records.slice(0, shown).map((e, i) => {
          const loc = e.location;
          return (
            <li key={i} className="evidence__item">
              <p>{STATE[e.state]}{loc && <> at <span className="code"><Name>{loc.kind === 'source-range' ? `${loc.file}:${loc.start.line}` : loc.file}</Name></span></>}{loc?.kind === 'source-range' && loc.original && <>, written in <span className="code"><Name>{`${loc.original.file}:${loc.original.start.line}`}</Name></span></>}</p>
              <p className="muted small">{CONFIDENCE[e.confidence]}, {e.authority === 'studio-heuristic' ? 'worked out by this site' : e.extractor === 'first-look' ? 'found by this site' : <>from <span className="code">{e.extractor}</span></>}</p>
              {e.limitations.length > 0 && (
                <details className="small">
                  <summary>{e.limitations.length === 1 ? 'One caveat' : `${e.limitations.length} caveats`}</summary>
                  <ul className="bullets">{e.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
                </details>
              )}
            </li>
          );
        })}
      </ul>
      {shown < records.length && <button type="button" className="act small" onClick={() => setShown(shown + 20)}>Show {records.length - shown > 20 ? `20 more of ${(records.length - shown).toLocaleString('en-US')}` : `${records.length - shown} more`}</button>}
    </>
  );
}
