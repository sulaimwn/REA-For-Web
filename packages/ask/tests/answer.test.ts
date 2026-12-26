// Reading an answer: what a model wrote becomes text, lists, code and links to parts, and never anything else.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { citedNodeIds, parseAnswer, settle, type AnswerBlock, type AnswerInline } from '../src/answer.js';
import { ShortIds } from '../src/brief.js';

const line = (parts: AnswerInline[]): string => parts.map((p) => {
  switch (p.type) {
    case 'text': return p.text;
    case 'code': return `\`${p.text}\``;
    case 'node': return `<${line(p.children) || '?'}|${p.id}>`;
    case 'strong': return `B(${line(p.children)})`;
    case 'em': return `I(${line(p.children)})`;
  }
  return '';
}).join('');
const tree = (blocks: AnswerBlock[]): string => blocks.map((b) => {
  switch (b.type) {
    case 'list': return `${b.ordered ? `ol${b.start}` : 'ul'}[${b.items.map(tree).join(' / ')}]`;
    case 'code': return `pre{${b.text}}`;
    case 'table': return `table{${b.head.map(line).join(',')}|${b.rows.map((r) => r.map(line).join(',')).join(';')}}`;
    case 'quote': return `q(${tree(b.blocks)})`;
    case 'heading': return `h${b.level} ${line(b.children)}`;
    case 'paragraph': return line(b.children);
  }
}).join(' ¶ ');

describe('reading an answer', () => {
  const cases: [markdown: string, want: string][] = [
    ['| Part | Does |\n|---|---|\n| [main.js](node:n1) | starts the app |', 'table{Part,Does|<main.js|n1>,starts the app}'],
    ['It runs:\n```js\nconst a = 1;\n- not a list\n```\nDone.', 'It runs: ¶ pre{const a = 1;\n- not a list} ¶ Done.'],
    ['- Main process\n  - [main.js](node:n1) opens the window\n  - reads files\n- Renderer', 'ul[Main process ¶ ul[<main.js|n1> opens the window / reads files] / Renderer]'],
    ['1. Click save\n   - the page calls [save](node:n1)\n2. The main process writes the file\n3. Done', 'ol1[Click save ¶ ul[the page calls <save|n1>] / The main process writes the file / Done]'],
    ['1. First\n\n2. Second\n\n3. Third', 'ol1[First / Second / Third]'],
    ['1. A\n- sub\n2. B', 'ol1[A] ¶ ul[sub] ¶ ol2[B]'],
    ['- The page calls save\n  and waits for the reply\n- Then it redraws', 'ul[The page calls save and waits for the reply / Then it redraws]'],
    ['1. Step\n\n   ```\n   code\n   ```\n2. Next', 'ol1[Step ¶ pre{code} / Next]'],
    ['This is *probably* the store, and _maybe_ more.', 'This is I(probably) the store, and I(maybe) more.'],
    ['Uses my_snake_case and 2 * 3 * 4.', 'Uses my_snake_case and 2 * 3 * 4.'],
    ['**[Save](node:n1)** via [`notes:save`](node:n2)', 'B(<Save|n1>) via <`notes:save`|n2>'],
    ['See [docs](https://en.wikipedia.org/wiki/Foo_(bar)) for more.', 'See docs for more.'],
    ['Look at [pages/[id].js](node:n1).', 'Look at <pages/[id].js|n1>.'],
    ['[main.js](node:n1 "main process")', '<main.js|n1>'],
    ['[path](node:external-module:node:path)', '<path|external-module:node:path>'],
    ['Handled by node:n1 and (node:n2).', 'Handled by <?|n1> and (<?|n2>).'],
    ['`[literal](node:n1)` and orphan](node:n2)', '`[literal](node:n1)` and orphan](<?|n2>)'],
    ['![x](https://evil.example/?leak=1) <script>alert(1)</script>', 'x <script>alert(1)</script>'],
    ['## How it works\nText\nmore', 'h2 How it works ¶ Text more'],
    ['---\n> quoted', 'q(quoted)'],
    ['a \\* b', 'a * b'],
  ];
  for (const [markdown, want] of cases) it(JSON.stringify(markdown).slice(0, 70), () => assert.equal(tree(parseAnswer(markdown)), want));

  it('leaves out half-written marks while an answer is still arriving', () => {
    assert.equal(settle('see [main.js](node:n'), 'see main.js');
    assert.equal(settle('see [main'), 'see main');
    assert.equal(settle('done [a](node:n1) and **'), 'done [a](node:n1) and ');
  });

  it('survives anything, quickly', () => {
    const bits = ['[', ']', '(', ')', '*', '**', '_', '`', '```', '\n', '\n\n', '- ', '1. ', '|', '|---|', '> ', '# ', 'node:n1', ' ', 'a', '\\', '![', '  '];
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const started = performance.now();
    for (let i = 0; i < 5_000; i++) {
      const text = Array.from({ length: 1 + Math.floor(random() * 40) }, () => bits[Math.floor(random() * bits.length)]).join('');
      parseAnswer(text);
      settle(text);
    }
    for (const text of ['**[a](node:n1)** `x` _y_ *z '.repeat(4_000), '['.repeat(20_000), '*'.repeat(20_000), '- '.repeat(5_000)]) parseAnswer(text);
    assert.ok(performance.now() - started < 10_000);
  });
});

it('cites the parts an answer links, once each, in order, and only real ones', () => {
  const byId = new Map([['save', {}], ['list', {}]]);
  const answer = ['`[literal](node:list)` first', '**[Save](node:save)** [Save again](node:save) [Unknown](node:missing)', '[Docs](https://example.org) [List](node:list)'].join('\n');
  assert.deepEqual(citedNodeIds(answer, { byId } as never), ['save', 'list']);
});

it('translates ids both ways, and mends a wrong one only from an exact name', () => {
  const names: Record<string, string> = { 'notes:list': 'real-list' };
  const ids = new ShortIds((id) => id.startsWith('real-'), (name) => names[name] ?? null);
  assert.equal(ids.short('real-save'), 'n1');
  assert.equal(ids.short('real-save'), 'n1');
  assert.equal(ids.full('node:n1'), 'real-save');
  assert.equal(ids.full('real-other'), 'real-other');
  assert.equal(ids.full('n9'), null);
  assert.equal(ids.restore('[Saving](node:n1), [`notes:list`](node:garbled), [Something else](node:n99)'), '[Saving](node:real-save), [`notes:list`](node:real-list), [Something else](node:n99)');
  assert.equal(ids.shorten('[Saving](node:real-save)'), '[Saving](node:n1)');
});
