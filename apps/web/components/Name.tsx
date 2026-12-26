import { Fragment } from 'react';

const BREAKS = /(?<=[/\\\-_:?=&#,])|(?=\.[A-Za-z])|(?<=[a-z0-9])(?=[A-Z])/u;

/** Up to this many characters a name stays in one piece, and goes to the next line as a whole: `crash.html`, `save-guid`. */
const SHORT = 14;

/** A name from code that, when it's too long for its line, breaks where a person would: after a slash or dash, and before a dot or capital. */
export function Name({ children }: { children: string }) {
  if (children.length <= SHORT) return <span className="whole">{children}</span>;
  // Hidden from screen readers, which would read a break as a space: "window .notes Api".
  return children.split(BREAKS).map((piece, i) => <Fragment key={i}>{i > 0 && <span aria-hidden="true"><wbr /></span>}{piece}</Fragment>);
}
