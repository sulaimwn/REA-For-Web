// Looking up the app's own code behind a place.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CodeExcerpt } from '@rea-studio/schema';
import { codeIn, codeText, type SourceRange } from '../src/index.js';

const at = (file: string, line: number, column: number, endLine: number, endColumn: number): SourceRange => ({ kind: 'source-range', file, start: { line, column }, end: { line: endLine, column: endColumn } });
const excerpt = (file: string, line: number, text: string, rest: Partial<CodeExcerpt> = {}): CodeExcerpt => ({ file, line, column: 0, text, ...rest });

const SAVE = ['function saveNote(note) {', '  const notes = listNotes();', '  notes.push(note);', '  fs.writeFileSync(file(), JSON.stringify(notes));', '  return notes.length;', '}'].join('\n');

describe('code behind a place', () => {
  const find = codeIn({ excerpts: [excerpt('store.js', 15, SAVE), excerpt('store.js', 40, 'last();')] });

  it('marks the place in its line, without the indentation', () => {
    assert.deepEqual(find(at('store.js', 18, 2, 18, 18)), {
      file: 'store.js', line: 18, cut: false, lines: [{ number: 18, before: '', hit: 'fs.writeFileSync', after: '(file(), JSON.stringify(notes));' }],
    });
  });

  it('shows the lines around it when asked, with the indentation they share removed', () => {
    const wide = find(at('store.js', 18, 2, 18, 18), { around: 1 })!;
    assert.deepEqual(wide.lines.map((l) => l.number), [17, 18, 19]);
    assert.deepEqual(wide.lines.map((l) => l.hit), ['', 'fs.writeFileSync', '']);
    assert.equal(codeText(wide), 'notes.push(note);\nfs.writeFileSync(file(), JSON.stringify(notes));\nreturn notes.length;');
    assert.equal(codeText(find(at('store.js', 15, 0, 20, 1), { lines: 2 })!), 'function saveNote(note) {\n  const notes = listNotes();');
  });

  it('says when a place goes on past what is shown', () => {
    const whole = at('store.js', 15, 0, 20, 1);
    assert.equal(find(whole, { lines: 3 })!.cut, true);
    assert.equal(find(whole, { lines: 6 })!.cut, false);
    assert.deepEqual(find(whole, { lines: 6 })!.lines.map((l) => l.hit), SAVE.split('\n'));
    assert.equal(find(at('store.js', 40, 0, 99, 0))!.cut, true, 'and when the rest wasn’t kept');
  });

  it('marks a place to its end, also where that’s among the lines that come after what was asked for', () => {
    // Four lines of the place at the most, and two after them: that's all six of its lines.
    const wide = find(at('store.js', 15, 0, 20, 1), { lines: 4, around: 2 })!;
    assert.deepEqual([wide.lines.map((l) => l.hit), wide.cut], [SAVE.split('\n'), false]);
    const short = find(at('store.js', 15, 0, 18, 3), { lines: 2, around: 3 })!;
    assert.deepEqual(short.lines.slice(-3).map((l) => [l.before, l.hit, l.after]), [['', '  notes.push(note);', ''], ['', '  f', 's.writeFileSync(file(), JSON.stringify(notes));'], ['  return notes.length;', '', '']].map((l) => l));
  });

  it('shows a stretch of a line that’s too long, with dots where it’s cut', () => {
    const min = codeIn({ excerpts: [excerpt('main.js', 2, 'x=1;ipcMain.handle("save",s);y=2', { column: 5_000, cut: true })] });
    assert.deepEqual(min(at('main.js', 2, 5_004, 2, 5_028)), {
      file: 'main.js', line: 2, laid: true, cut: false, lines: [{ number: null, before: '', hit: 'ipcMain.handle("save", s)', after: ';' }],
    });
    // As it is, where it can't be laid out.
    const odd = codeIn({ excerpts: [excerpt('main.js', 2, 'x=1)};y=2', { column: 5_000, cut: true })] });
    assert.deepEqual(odd(at('main.js', 2, 5_003, 2, 5_005)), { file: 'main.js', line: 2, cut: false, lines: [{ number: null, before: '…x=1', hit: ')}', after: ';y=2…' }] });
    assert.equal(min(at('main.js', 2, 4_000, 2, 4_010)), null, 'nothing for a place outside it');
  });

  it('has nothing for places that weren’t kept, and never throws', () => {
    for (const range of [null, undefined, at('store.js', 1, 0, 1, 5), at('store.js', 21, 0, 21, 5), at('other.js', 15, 0, 15, 5), at('store.js', 18, 900, 18, 901), at('store.js', -1, -1, -1, -1)]) assert.equal(find(range), null);
    assert.equal(codeIn({})(at('store.js', 15, 0, 15, 5)), null);
    assert.ok(find(at('store.js', 18, 2, 17, 0)), 'an end before its start still shows the line');
  });
});

it('shows characters that would make a comment look like code', () => {
  const line = '/*\u202E } \u2066if (note.shared)\u2069 \u2066 ask first */ send();';
  const shown = codeIn({ excerpts: [excerpt('a.js', 1, line)] })(at('a.js', 1, line.indexOf('send'), 1, line.indexOf('send') + 6))!;
  assert.equal(shown.lines[0]!.before, '/*[U+202E] } [U+2066]if (note.shared)[U+2069] [U+2066] ask first */ ');
  assert.equal(shown.lines[0]!.hit, 'send()');
});
