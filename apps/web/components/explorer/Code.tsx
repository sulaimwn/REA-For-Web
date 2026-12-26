'use client';

import type { FindCode, Snippet, SourceRange } from '@rea-studio/anatomy';
import { createContext, Fragment, useContext, useState, type CSSProperties, type ReactNode } from 'react';

/** Set by the explorer. Finds the code behind a place, when the project keeps it. */
export const CodeContext = createContext<FindCode | null>(null);

/** Lines of the app's own code, with the place itself marked. Long lines wrap, because the panel is narrow. */
export function Code({ code }: { code: Snippet }) {
  // A place that runs over several lines gets a bar beside them. A highlighter over all of it would point at nothing.
  const hits = code.lines.flatMap((l, i) => (l.hit ? [i] : []));
  const [first, last] = [hits[0] ?? 0, hits.at(-1) ?? 0];
  const long = last > first;
  const beside = first > 0 || last < code.lines.length - 1;
  return (
    <pre className={`source${code.laid ? ' source--laid' : ''}`}><code>
      {code.lines.map((l, i) => (
        <span key={i} className={`source__line${long && beside && i >= first && i <= last ? ' is-place' : ''}`}>
          {!code.laid && <span className="source__number" aria-hidden="true">{l.number}</span>}
          <span style={{ '--in': indent(l) } as CSSProperties}>{breakable(flat(l.before))}{l.hit && !long ? <mark>{breakable(l.before.trim() ? l.hit : flat(l.hit))}</mark> : breakable(l.before.trim() ? l.hit : flat(l.hit))}{breakable((l.before + l.hit).trim() ? l.after : flat(l.after))}{code.cut && i === code.lines.length - 1 && !(l.after || l.hit).endsWith('…') && <span className="muted"> …</span>}{'\n'}</span>
        </span>
      ))}
    </code></pre>
  );
}

/** With the tabs at its start as two spaces each. A browser's own tab stops don't agree with how the rest of a wrapped line hangs. */
export const flat = (text: string): string => text.replace(/^[ \t]+/u, (space) => space.replaceAll('\t', '  '));
/** How far in a line starts, for the rest of it to hang under that when it's wrapped. A tab is as wide as two letters here. */
export const indentOf = (text: string): number => Math.min(12, /^[ \t]*/u.exec(text)![0].replaceAll('\t', '  ').length);
const indent = (l: Snippet['lines'][number]) => indentOf(l.before + l.hit + l.after);
/** Lets a long line break after an opening bracket or a comma, and before a dot, instead of inside a name. */
export const breakable = (code: string): ReactNode => code.split(/(?<=[([{,;])(?=\S)|(?=\.[A-Za-z_$])/u).map((bit, i) => <Fragment key={i}>{i > 0 && <span aria-hidden="true"><wbr /></span>}{bit}</Fragment>);

const WIDE = { lines: 12, around: 3 };

/**
 * Where something is in the app, and the code there. The rest of it is a press away. So is the packed code that runs, for
 * an app that ships what its authors wrote as well.
 */
export function CodeAt({ where, range, lines = 3 }: { where: string | null; range?: SourceRange | undefined; lines?: number }) {
  const find = useContext(CodeContext);
  const [wide, setWide] = useState(false);
  const [packed, setPacked] = useState(false);
  const written = find?.(range, { lines }) ?? null;
  const ships = written?.written ? find!(range, { lines, shipped: true }) : null;
  const shipped = packed && ships !== null;
  const brief = shipped ? ships : written;
  const all = brief && find!(range, { ...WIDE, shipped });
  const more = brief && all && (all.lines.length > brief.lines.length);
  return (
    <>
      {brief && <Code code={wide && all ? all : brief} />}
      {where && (
        <span className="place">
          <span className="code">{shipped ? `${range!.file}:${range!.start.line}` : where}</span>
          {brief?.laid && <span className="muted" title="The app’s code is packed into endless lines. Here it’s laid out for reading: only white space was added.">laid out for reading</span>}
          {more && <button type="button" className="act" aria-expanded={wide} onClick={() => setWide(!wide)}>{wide ? 'Show less' : 'Show more code'}<span className="sr-only"> of {where}</span></button>}
          {ships && <button type="button" className="act" onClick={() => setPacked(!packed)}>{shipped ? 'Show it as written' : 'Show it as it runs'}<span className="sr-only">: {where}</span></button>}
        </span>
      )}
    </>
  );
}
