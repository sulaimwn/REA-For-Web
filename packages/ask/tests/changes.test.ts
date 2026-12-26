// "What changed?" is answered from a comparison, or not at all: a single map can't know.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Comparison, Item, Release, Section } from '@rea-studio/anatomy/compare';
import { parseAnswer } from '../src/answer.js';
import { changesAnswer } from '../src/changes.js';
import { asksWhatChanged } from '../src/everyday.js';

describe('a question about changes', () => {
  it('is known by its words', () => {
    for (const q of ['What changed since 3.5.5?', 'what’s new?', 'What is new in version 3.6.3?', 'What’s different?', 'What did this update change?', 'what does the latest release bring', 'Show me what has been added', 'Which messages are new since 3.5.5?', 'Any differences between 3.5.5 and 3.6.3?', 'release notes', 'So what are the changes?', 'Is there a changelog?'])
      assert.ok(asksWhatChanged(q), q);
  });
  it('isn’t every question with such a word', () => {
    for (const q of ['What happens when the settings change?', 'What does window-state-changed do?', 'Which servers does it mention, and from which code?', 'What changed when I clicked save?', 'What is new BrowserWindow for?', 'How do I add a new note?', 'What does it store, and which code writes it?', 'Which file handles notes:save?', 'What does it do with files and the network?'])
      assert.ok(!asksWhatChanged(q), q);
  });
});

describe('what changed', () => {
  const release = (version: string): Release => ({ name: 'notes', version, reader: 'this site', made: '3', isPart: false });
  const item = (label: string, ids: string[] = [], code = true): Item => ({ label, ids, code, note: null });
  const section = (id: string, title: string, s: Partial<Section>): Section => ({ id, title, added: [], gone: [], changed: [], ...s });
  const c: Comparison = { before: release('1.0.0'), after: release('1.1.0'), isSame: false, isOneApp: true, isCut: false, tooMany: [], shared: 9, sections: [
    section('messages', 'Messages between page and app', { added: Array.from({ length: 7 }, (_, i) => item(`share:${i}`, [`m${i}`])), gone: [item('export-all', ['old'])] }),
    section('libraries', 'Libraries and packages', { changed: [{ ...item('left*pad', ['p'], false), from: '1.0.0', to: '1.3.0', was: ['p1'] }] }),
  ] };

  it('comes from the comparison, and names lead to the open map only', () => {
    const answer = changesAnswer(c, 'after', (id) => id.startsWith('m') && id !== 'm1');
    assert.match(answer, /^From 1\.0\.0 to 1\.1\.0\./u);
    assert.match(answer, /\*\*Messages between page and app\.\*\* 7 new: \[share:0\]\(node:m0\), `share:1`, \[share:2\]\(node:m2\), .*, and two more\. 1 gone: `export-all`/u);
    // An app's own words can't write any Markdown of theirs.
    assert.match(answer, /1 changed: left\\\*pad \(1\.0\.0 → 1\.3\.0\)/u);
    assert.doesNotMatch(answer, /undefined|\[object/u);
    assert.ok(parseAnswer(answer).length >= 3);
    // With the older one open, only what's gone can be looked at.
    const older = changesAnswer(c, 'before', () => true);
    assert.match(older, /1 gone: \[export-all\]\(node:old\)/u);
    assert.doesNotMatch(older, /node:m0/u);
  });
});
