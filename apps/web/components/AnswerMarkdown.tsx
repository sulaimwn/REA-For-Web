'use client';

// Renders an Ask answer: paragraphs, lists, **bold**, `code`, and [text](node:id) links.
// Builds React elements (no HTML injection). Only node: links are clickable; other
// links render as their text, since answers come from a model.
import type { ReactNode } from 'react';
import { answerParts } from '@rea-studio/ask';

function inline(text: string, onNode: (id: string) => void, known: (id: string) => boolean): ReactNode[] {
  function render(parts: ReturnType<typeof answerParts>): ReactNode[] {
    return parts.map((part, i) => {
      if (part.type === 'strong') return <strong key={i}>{render(part.children)}</strong>;
      if (part.type === 'code') return <code key={i}>{part.text}</code>;
      if (part.type !== 'link' || part.nodeId === null) return part.text;
      const id = part.nodeId;
      return id && known(id) ? (
        <button key={i} type="button" className="link answer__node" onClick={() => onNode(id)}>
          {part.text}
        </button>
      ) : (
        <span key={i}>{part.text} <small className="answer__missing">(node not found)</small></span>
      );
    });
  }
  return render(answerParts(text));
}

export function AnswerMarkdown({ text, onNode, known }: { text: string; onNode: (id: string) => void; known: (id: string) => boolean }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const items = list.items.map((item, i) => <li key={i}>{inline(item, onNode, known)}</li>);
    blocks.push(list.ordered ? <ol key={blocks.length}>{items}</ol> : <ul key={blocks.length}>{items}</ul>);
    list = null;
  };
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      const ordered = Boolean(numbered);
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? numbered)?.[1] ?? '');
      continue;
    }
    flush();
    if (line.trim() === '') continue;
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    blocks.push(heading ? <h5 key={blocks.length}>{inline(heading[1] ?? '', onNode, known)}</h5> : <p key={blocks.length}>{inline(line, onNode, known)}</p>);
  }
  flush();
  return <div className="answer">{blocks}</div>;
}
