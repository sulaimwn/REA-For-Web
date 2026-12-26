// An answer from Ask, as headings, lists, tables and links to parts. Builds elements, never HTML, because the text
// comes from a model that has read an app we don't trust. Only links to parts are links.
import { displayName, type ProjectIndex } from '@rea-studio/anatomy';
import { parseAnswer, type AnswerBlock, type AnswerInline } from '@rea-studio/ask/answer';
import { Fragment, type ReactNode } from 'react';
import { RefLink } from './RefLink';

export function Answer({ text, ix }: { text: string; ix: Pick<ProjectIndex, 'byId'> }) {
  const inline = (parts: AnswerInline[]): ReactNode => parts.map((p, i) => {
    switch (p.type) {
      case 'text': return <Fragment key={i}>{p.text}</Fragment>;
      case 'code': return <code key={i}>{p.text}</code>;
      case 'strong': return <strong key={i}>{inline(p.children)}</strong>;
      case 'em': return <em key={i}>{inline(p.children)}</em>;
      case 'node': {
        const node = ix.byId.get(p.id);
        const label = p.children.length ? inline(p.children) : node ? displayName(node) : p.id;
        // "main.js" is a name from the code; "one window" is just words.
        const words = p.children.every((c) => c.type === 'text' && /\s/u.test(c.text)) && p.children.length > 0;
        return node ? <RefLink key={i} ids={[p.id]} code={!words}>{label}</RefLink>
          : <span key={i}>{label} <span className="answer__lost small">(not in this app)</span></span>;
      }
    }
  });
  const block = (b: AnswerBlock, i: number): ReactNode => {
    switch (b.type) {
      case 'paragraph': return <p key={i}>{inline(b.children)}</p>;
      case 'heading': return <h4 key={i}>{inline(b.children)}</h4>;
      case 'code': return <pre key={i}><code>{b.text}</code></pre>;
      case 'quote': return <blockquote key={i}>{b.blocks.map(block)}</blockquote>;
      case 'list': {
        const items = b.items.map((item, n) => <li key={n}>{item.length === 1 && item[0]?.type === 'paragraph' ? inline(item[0].children) : item.map((x, k) => (x.type === 'paragraph' ? <Fragment key={k}>{inline(x.children)}</Fragment> : block(x, k)))}</li>);
        return b.ordered ? <ol key={i} start={b.start}>{items}</ol> : <ul key={i}>{items}</ul>;
      }
      case 'table': return (
        <div key={i} style={{ overflowX: 'auto' }}>
          <table><thead><tr>{b.head.map((c, n) => <th key={n} scope="col">{inline(c)}</th>)}</tr></thead>
            <tbody>{b.rows.map((r, n) => <tr key={n}>{r.map((c, k) => <td key={k}>{inline(c)}</td>)}</tr>)}</tbody></table>
        </div>
      );
    }
  };
  return <div className="answer">{parseAnswer(text).map(block)}</div>;
}
