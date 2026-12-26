import type { Sentence } from '@rea-studio/anatomy';
import type { ReactNode } from 'react';
import { Name } from '../Name';
import { RefLink } from './RefLink';

/** A sentence from the anatomy. Names in it open their evidence. */
export function Words({ text }: { text: Sentence }): ReactNode {
  return text.map((p, i) => (typeof p === 'string' ? p : <RefLink key={i} ids={p.ids} code={p.code}>{p.code ? <Name>{p.text}</Name> : p.text}</RefLink>));
}
