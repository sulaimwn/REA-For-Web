// Reads an answer’s Markdown into plain data, and finds the parts it cites. No React here.
// The renderer and the citation list walk the same tree, so they can't disagree. Answers come from a model that has
// read untrusted text: raw HTML stays text, images become their alt text, and only node: links are links.
export type AnswerInline =
  | { type: 'text' | 'code'; text: string }
  | { type: 'strong' | 'em'; children: AnswerInline[] }
  /** `children` is empty for a bare `node:id`: show the node's own name. */
  | { type: 'node'; id: string; children: AnswerInline[] };
export type AnswerBlock =
  | { type: 'paragraph'; children: AnswerInline[] }
  | { type: 'heading'; level: number; children: AnswerInline[] }
  | { type: 'code'; text: string }
  | { type: 'quote'; blocks: AnswerBlock[] }
  | { type: 'list'; ordered: boolean; start: number; items: AnswerBlock[][] }
  | { type: 'table'; head: AnswerInline[][]; rows: AnswerInline[][][] };

/** An id as it's written in a link. This site's own readers make ids of names, and those hold spaces, commas and brackets. */
export const writeId = (id: string): string => id.replace(/[^\w.:-]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
export const readId = (written: string): string => written.replace(/%([\da-f]{4})/gu, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));

/** How far ahead to look for the end of a link or emphasis. Keeps odd input linear; real labels and ids are far shorter. */
const REACH = 600;

/** Index just past the bracket that closes the one at `from`, or -1. Counts nesting, so `[id].js` and `Foo_(bar)` survive. */
function closing(text: string, from: number, open: string, close: string): number {
  const stop = Math.min(text.length, from + REACH);
  for (let i = from, depth = 0; i < stop && text[i] !== '\n'; i++) {
    if (text[i] === '\\') { i++; continue; }
    if (text[i] === open) depth++;
    else if (text[i] === close && --depth === 0) return i + 1;
  }
  return -1;
}
const WORD = /[\p{L}\p{N}_]/u;

/** `inLink`: a link's label is its text, whatever it looks like. Node.js's own modules are called `node:fs`. */
export function parseInline(text: string, inLink = false): AnswerInline[] {
  const out: AnswerInline[] = [];
  let plain = '';
  const push = (part?: AnswerInline) => { if (plain) out.push({ type: 'text', text: plain }); plain = ''; if (part) out.push(part); };
  for (let i = 0; i < text.length;) {
    const c = text[i]!;
    if (c === '\\' && /[\\`*_[\](){}#+\-.!|>~]/u.test(text[i + 1] ?? '')) { plain += text[i + 1]; i += 2; continue; }
    if (c === '`') {
      let n = i + 1; while (text[n] === '`') n++;
      const run = text.slice(i, n);
      const end = text.slice(n, n + REACH).indexOf(run) + n;
      if (end >= n) { push({ type: 'code', text: text.slice(i + run.length, end).trim() }); i = end + run.length; continue; }
    }
    if (!inLink && (c === '[' || (c === '!' && text[i + 1] === '['))) {
      const at = c === '!' ? i + 1 : i;
      const label = closing(text, at, '[', ']');
      const end = label > 0 && text[label] === '(' ? closing(text, label, '(', ')') : -1;
      if (end > 0) {
        const inner = text.slice(at + 1, label - 1);
        const id = /^\s*<?node:([^\s,>"']+)/u.exec(text.slice(label + 1, end - 1))?.[1];
        if (id && c === '[') push({ type: 'node', id: readId(id), children: parseInline(inner, true) });
        else { push(); out.push(...parseInline(inner)); }
        i = end; continue;
      }
    }
    if (c === '*' || c === '_') {
      const mark = text[i + 1] === c ? c + c : c;
      const before = text[i - 1] ?? ' '; const after = text[i + mark.length] ?? ' ';
      if (!/\s/u.test(after) && !(c === '_' && WORD.test(before))) {
        const near = text.slice(0, i + mark.length + REACH);
        let end = i + mark.length;
        for (;;) {
          end = near.indexOf(mark, end + 1);
          if (end < 0) break;
          const tail = text[end + mark.length] ?? ' ';
          if (!/\s/u.test(text[end - 1]!) && !(mark.length === 1 && (tail === c || text[end - 1] === c)) && !(c === '_' && WORD.test(tail))) break;
        }
        if (end > 0) { push({ type: mark.length === 2 ? 'strong' : 'em', children: parseInline(text.slice(i + mark.length, end), inLink) }); i = end + mark.length; continue; }
      }
    }
    if (!inLink && c === 'n' && text.startsWith('node:', i) && !WORD.test(text[i - 1] ?? ' ')) {
      const id = /^[\w:.%\-]*\w/u.exec(text.slice(i + 5))?.[0];
      // A model's short ids, and real ones, which are long. `node:fs` in a sentence is only a name.
      if (id && (/^n\d+$/u.test(id) || /[:_]/u.test(id) || id.length > 20)) { push({ type: 'node', id: readId(id), children: [] }); i += 5 + id.length; continue; }
    }
    plain += c; i++;
  }
  push();
  return out;
}

const ITEM = /^(\s*)([-*+•]|\d{1,3}[.)])\s+(.*)$/u;
const RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/u;
const DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/u;
const cells = (line: string) => line.trim().replace(/^\||\|$/gu, '').split(/(?<!\\)\|/u).map((c) => parseInline(c.trim()));
const indent = (line: string) => /^\s*/u.exec(line)![0].length;

export function parseAnswer(text: string): AnswerBlock[] {
  return blocks(text.replaceAll('\r', '').replaceAll('\t', '    ').split('\n'), 0);
}

function blocks(lines: string[], depth: number): AnswerBlock[] {
  const out: AnswerBlock[] = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i]!;
    if (!line.trim() || RULE.test(line)) { i++; continue; }
    const fence = /^\s*(`{3,}|~{3,})/u.exec(line)?.[1];
    if (fence) {
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i]!.trim().startsWith(fence); i++) body.push(lines[i]!);
      i++;
      const cut = Math.min(...body.filter((l) => l.trim()).map(indent), 99);
      out.push({ type: 'code', text: body.map((l) => l.slice(cut)).join('\n') });
      continue;
    }
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*$/u.exec(line);
    if (heading) { out.push({ type: 'heading', level: heading[1]!.length, children: parseInline(heading[2]!) }); i++; continue; }
    if (line.includes('|') && DELIMITER.test(lines[i + 1] ?? '') && lines[i + 1]!.includes('-')) {
      const head = cells(line); const rows: AnswerInline[][][] = [];
      for (i += 2; i < lines.length && lines[i]!.includes('|') && lines[i]!.trim(); i++) rows.push(cells(lines[i]!));
      out.push({ type: 'table', head, rows });
      continue;
    }
    if (/^\s*>/u.test(line)) {
      const body: string[] = [];
      for (; i < lines.length && /^\s*>/u.test(lines[i]!); i++) body.push(lines[i]!.replace(/^\s*>\s?/u, ''));
      out.push({ type: 'quote', blocks: depth < 6 ? blocks(body, depth + 1) : [{ type: 'paragraph', children: parseInline(body.join(' ')) }] });
      continue;
    }
    const first = ITEM.exec(line);
    if (first && depth < 6) {
      const at = first[1]!.length; const ordered = /\d/u.test(first[2]!);
      const items: string[][] = [];
      while (i < lines.length) {
        const item = ITEM.exec(lines[i]!);
        if (!item || item[1]!.length > at + 1 || item[1]!.length < at || /\d/u.test(item[2]!) !== ordered) break;
        const body = [item[3]!];
        // Deeper lines and unmarked continuation lines belong to this item; a blank line does only if the item goes on after it.
        for (i++; i < lines.length; i++) {
          const next = lines[i]!;
          if (!next.trim()) { const rest = lines.slice(i).find((l) => l.trim()); if (rest !== undefined && indent(rest) > at + 1) { body.push(''); continue; } break; }
          if (indent(next) > at + 1) body.push(next);
          else if (body.at(-1)!.trim() && !ITEM.test(next) && !/^\s*(?:#{1,6}\s|>|`{3}|~{3}|\|)/u.test(next)) body.push(next.trim());
          else break;
        }
        while (i < lines.length && !lines[i]!.trim()) i++;
        const cut = Math.min(...body.slice(1).filter((l) => l.trim() && indent(l)).map(indent), 99);
        items.push([body[0]!, ...body.slice(1).map((l) => l.slice(Math.min(cut, indent(l))))]);
      }
      out.push({ type: 'list', ordered, start: ordered ? Number.parseInt(first[2]!, 10) : 1, items: items.map((b) => blocks(b, depth + 1)) });
      continue;
    }
    const para = [line.trim()];
    for (i++; i < lines.length && lines[i]!.trim() && !ITEM.test(lines[i]!) && !/^\s*(?:#{1,6}\s|>|`{3}|~{3})/u.test(lines[i]!) && !RULE.test(lines[i]!) && !(lines[i]!.includes('|') && DELIMITER.test(lines[i + 1] ?? '')); i++) para.push(lines[i]!.trim());
    out.push({ type: 'paragraph', children: parseInline(para.join(' ')) });
  }
  return out;
}

/** While an answer streams in, hide a link that is only half written: `see [main.js](node:n` shows as `see main.js`. */
export const settle = (partial: string) => partial.replace(/\[([^\]\n]*)(?:\](?:\([^)\n]*)?)?$/u, '$1').replace(/(?:\*\*|`|_)$/u, '');

/** Node ids an answer links to, in order of first mention, kept only if the project has them. */
export function citedNodeIds(answer: string, graph: { byId: { has(id: string): boolean } }): string[] {
  const ids = new Set<string>();
  const inline = (parts: AnswerInline[]): void => { for (const p of parts) { if (p.type === 'node' && graph.byId.has(p.id)) ids.add(p.id); if ('children' in p) inline(p.children); } };
  const walk = (list: AnswerBlock[]): void => { for (const b of list) {
    if ('children' in b) inline(b.children);
    else if (b.type === 'quote') walk(b.blocks);
    else if (b.type === 'list') b.items.forEach(walk);
    else if (b.type === 'table') { b.head.forEach(inline); b.rows.flat().forEach(inline); }
  } };
  walk(parseAnswer(answer));
  return [...ids];
}
