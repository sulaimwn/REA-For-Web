import type { ProjectGraph } from './graph.js';

type InlinePart =
  | { type: 'text' | 'code'; text: string }
  | { type: 'strong'; children: InlinePart[] }
  | { type: 'link'; text: string; nodeId: string | null };

// Keep extraction and rendering in sync. Inline code is literal, and bold
// text can contain a citation. Never turn arbitrary model URLs into links.
const INLINE = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\[([^\[\]\n]+)\]\(([^)\s]+)\)/gu;

export function answerParts(text: string): InlinePart[] {
  const parts: InlinePart[] = [];
  let start = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > start) parts.push({ type: 'text', text: text.slice(start, match.index) });
    const [, code, bold, label, href] = match;
    if (code) parts.push({ type: 'code', text: code });
    else if (bold) parts.push({ type: 'strong', children: answerParts(bold) });
    else if (label && href) parts.push({ type: 'link', text: label, nodeId: href.startsWith('node:') ? href.slice(5) : null });
    start = match.index + match[0].length;
  }
  if (start < text.length) parts.push({ type: 'text', text: text.slice(start) });
  return parts;
}

/** Node ids linked from an answer, kept only if they exist in the project. */
export function citedNodeIds(answer: string, graph: Pick<ProjectGraph, 'byId'>): string[] {
  const ids = new Set<string>();
  function collect(parts: InlinePart[]) {
    for (const part of parts) {
      if (part.type === 'strong') collect(part.children);
      if (part.type === 'link' && part.nodeId && graph.byId.has(part.nodeId)) ids.add(part.nodeId);
    }
  }
  collect(answerParts(answer));
  return [...ids];
}
