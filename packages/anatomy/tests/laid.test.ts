// What changed in a packed script. The two builds are made here, by a real packer, from sources that differ in known ways.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { transform } from 'esbuild';
import { changesIn, editsInPacked } from '../src/laid.js';
import { unfoldAll } from '../src/unfold.js';

const piece = (name: string, body: string) => `export function ${name}(first, second) {\n  const list = first.filter((entry) => entry.${name} !== second);\n  ${body}\n  return list.length ? list : null;\n}\n`;
const NAMES = ['openNotes', 'saveNotes', 'closeWindow', 'readSettings', 'writeSettings', 'showAbout', 'printPage', 'findText'];
const source = (bodies: Record<string, string> = {}, order = NAMES) => order.map((n) => piece(n, bodies[n] ?? `send('${n}', { count: list.length, first });`)).join('');
const packed = async (code: string) => (await transform(`const send = (name, more) => globalThis.post(name, more);\n${code}`, { minify: true, format: 'esm' })).code;
const changes = (e: ReturnType<typeof editsInPacked>) => e!.hunks.flatMap((h) => h.lines.filter((l) => l.sign !== ' ').map((l) => l.sign + l.text.trim()));

describe('two builds of a packed script', () => {
  it('differ only where their sources do, whatever the packer called things', async () => {
    const [a, b] = [await packed(source()), await packed(`const before = globalThis.start?.(), other = [before];\nexport { other };\n${source({ closeWindow: `send('closeWindow', { count: list.length, first, quietly: true });` })}`)];
    const e = editsInPacked(a, b);
    assert.equal(e!.laid, true);
    const said = changes(e);
    assert.ok(said.some((l) => l.startsWith('+') && l.includes('quietly: !0')), said.join('\n'));
    // Everything else is one new list of names and what the file gives out.
    assert.ok(said.length <= 10, said.join('\n'));
    assert.ok(!said.some((l) => l.includes('"saveNotes"') && l.includes('send')), said.join('\n'));
  });

  it('are the same when parts of them only moved, or carry another mark of their build', async () => {
    const whole = 'globalThis.build = "8f3a74ef-799c-4c76-918a-4c1b5b114ed8";';
    const [a, b] = [await packed(whole + source()), await packed(whole.replace('8f3a74ef', 'f593fb89') + source({}, [...NAMES.slice(5), ...NAMES.slice(0, 5)]))];
    // Where a moved part begins and ends, a line or two may still show. What the parts do may not.
    assert.deepEqual(changes(editsInPacked(a, b)).filter((l) => /send|"|filter/u.test(l)), []);
  });

  it('are laid out only when they’re packed, and only when they’re scripts', () => {
    assert.equal(changesIn('a.js', 'one();\ntwo();', 'one();\n2;')!.laid, undefined);
    const [a, b] = ['x();'.repeat(900), `${'x();'.repeat(450)}save("notes");${'x();'.repeat(450)}`];
    const e = changesIn('lib/a.mjs', a, b)!;
    assert.deepEqual([e.laid, e.added, e.gone, changes(e)], [true, 1, 0, ['+save("notes");']]);
    assert.equal(changesIn('a.json', a, b), null);
    // A new file is new from its first line to its last.
    assert.deepEqual([changesIn('a.js', '', b)!.added, changesIn('a.js', '', b)!.gone], [901, 0]);
  });

  it('are too big to hold side by side from some size on', () => {
    assert.equal(editsInPacked('x();'.repeat(4_000_000), 'x();'), null);
  });
});

describe('a whole file laid out', () => {
  it('keeps every character but the space between them, also around quotes in patterns in templates', () => {
    const code = 'var a=`${n.replace(/[\\\\/:*?"<>|]/g,"")}.log`,b=`x${`y${"}"}`}`;if(a)/["\'`]/.test(b)&&c();function d(){return/`/g.test(a)/2}/* one\n two */d();';
    const lines = unfoldAll(code);
    assert.equal(lines.map((l) => l.text).join('').replace(/\s/gu, ''), code.replace(/\s/gu, ''));
    assert.deepEqual(lines.map((l) => l.text), ['var a = `${n.replace(/[\\\\/:*?"<>|]/g,"")}.log`,', '  b = `x${`y${"}"}`}`;', 'if (a) /["\'`]/.test(b) && c();', 'function d() { return /`/g.test(a) / 2 }', '/* one', ' two */', 'd();']);
  });
});
