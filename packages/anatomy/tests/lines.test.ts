// Changed lines have to rebuild the new text from the old one, whatever was edited.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { editsBetween, isPacked, linesOf, patchText, type Edited } from '../src/lines.js';

/** The old text with these edits made. Stumbles over any line or number that isn't right. */
function made(before: string, { hunks }: Edited): string[] {
  const old = linesOf(before);
  const out: string[] = [];
  let i = 0;
  for (const h of hunks) {
    while (i < h.before - 1) out.push(old[i++]!);
    assert.equal(out.length, h.after - 1, 'where it starts in the new text');
    for (const l of h.lines) {
      if (l.sign !== '+') assert.equal(old[i++], l.text);
      if (l.sign !== '-') out.push(l.text);
    }
  }
  return [...out, ...old.slice(i)];
}
const told = (e: Edited) => e.hunks.map((h) => `@${h.before},${h.after}\n${h.lines.map((l) => `${l.sign}${l.text}`).join('\n')}`).join('\n');

describe('changed lines', () => {
  it('come with a few around them, and close ones together', () => {
    const text = (change: (lines: string[]) => void) => { const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`); change(lines); return `${lines.join('\n')}\n`; };
    const e = editsBetween(text(() => {}), text((l) => { l.splice(20, 1); l[8] = 'nine'; l.splice(4, 0, 'new'); }));
    assert.deepEqual([e.added, e.gone, e.more], [2, 2, 0]);
    assert.equal(told(e), '@2,2\n line 2\n line 3\n line 4\n+new\n line 5\n line 6\n line 7\n line 8\n-line 9\n+nine\n line 10\n line 11\n line 12\n@18,19\n line 18\n line 19\n line 20\n-line 21\n line 22\n line 23\n line 24');
  });

  it('rebuild the new text, whatever was done to the old one', () => {
    let seed = 7;
    const any = (n: number) => { seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff; return seed % n; };
    for (let round = 0; round < 300; round++) {
      // From texts of a few lines over and over to texts where each is there once.
      const kinds = 2 + any(50);
      const old = Array.from({ length: any(60) }, () => `l${any(kinds)}`);
      const now = [...old];
      for (let k = any(12); k > 0; k--) now.splice(any(now.length + 1), any(3), ...Array.from({ length: any(4) }, () => `l${any(kinds)}`));
      const e = editsBetween(old.join('\n'), now.join('\n'));
      assert.deepEqual(made(old.join('\n'), e), now, `round ${round}`);
      assert.equal(e.added - e.gone, now.length - old.length);
    }
  });

  it('of a file that only one version has are all of it', () => {
    assert.equal(told(editsBetween('', 'a\nb\n')), '@1,1\n+a\n+b');
    assert.equal(told(editsBetween('a\nb', '')), '@1,1\n-a\n-b');
    assert.deepEqual(editsBetween('a\r\nb\r\n', 'a\nb'), { added: 0, gone: 0, hunks: [], more: 0 }, 'the way lines end is no change to them');
  });

  it('can be told the way git does', () => {
    assert.equal(patchText('a.ts', 'a.ts', editsBetween('one\ntwo\nthree', 'one\n2\nthree\nfour')), '--- a.ts\n+++ a.ts\n@@ -1,3 +1,4 @@\n one\n-two\n+2\n three\n+four\n');
    assert.equal(patchText(null, 'a.ts', editsBetween('', 'one')), '--- /dev/null\n+++ a.ts\n@@ -0,0 +1,1 @@\n+one\n');
  });

  it('stop where nobody would read on, and say so', () => {
    const e = editsBetween('', Array.from({ length: 9_000 }, (_, i) => `${i}`).join('\n'));
    assert.deepEqual([e.added, e.hunks.length, e.hunks[0]!.lines.length, e.more], [9_000, 1, 3_000, 1]);
    const far = (mark: string) => Array.from({ length: 40_000 }, (_, i) => (i % 20 ? `${i}` : `${mark}${i}`)).join('\n');
    const many = editsBetween(far('a'), far('b'));
    assert.deepEqual([many.added, many.gone, many.hunks.length + many.more], [2_000, 2_000, 2_000]);
    assert.ok(many.hunks.length < 800);
    assert.equal(editsBetween('', 'x'.repeat(5_000)).hunks[0]!.lines[0]!.text.length, 401);
    // Of two long lines that differ far in, the parts that differ.
    const long = (word: string) => `${'a, '.repeat(400)}${word}${', b'.repeat(400)}`;
    const [gone, added] = editsBetween(long('old'), long('new')).hunks[0]!.lines.map((l) => l.text);
    assert.ok(gone!.startsWith('…') && gone!.includes('old') && gone!.endsWith('…') && added!.includes('new') && added!.length <= 402, `${gone}\n${added}`);
    assert.deepEqual(editsBetween(long('old'), long('new'), { wide: Infinity }).hunks[0]!.lines.map((l) => l.text), [long('old'), long('new')]);
  });

  it('aren’t looked for in packed code', () => {
    assert.ok(isPacked('x();'.repeat(1_000)));
    assert.ok(isPacked(`${'a\n'.repeat(500)}${'x'.repeat(30_000)}`));
    assert.ok(!isPacked('const a = 1;\n'.repeat(1_000)) && !isPacked('x'.repeat(300)));
  });
});
