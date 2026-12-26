// Which of two versions came first, and what to call them. Told the wrong way round, everything new would be gone.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { inOrder, namesOf, whyThisOrder } from '../lib/versions.ts';

const app = (version, called = null, changed = null, name = 'notes') => ({ name, version, called, changed });
const order = (a, b) => { const { order: o, by } = inOrder(a, b); return [Math.sign(o), by]; };

describe('the order of two versions', () => {
  it('goes by the numbers they say themselves', () => {
    assert.deepEqual(order(app('1.10.0', 'a', 1), app('1.9.0', 'b', 2)), [1, 'version']);
    assert.deepEqual(order(app('2.0.0-beta.2'), app('2.0.0')), [-1, 'version']);
  });

  it('or by the numbers in their names', () => {
    for (const [older, newer] of [['notes-1.0.0.asar', 'notes-1.1.0.asar'], ['app-1.9.0', 'app-1.10.0'], ['notes-1041.apk', 'notes-1042.apk'], ['Notes 1.9 (x64).exe', 'Notes 1.10 (x64).exe'], ['notes-x64-9.dll', 'Notes-x64-10.dll']])
      assert.deepEqual([order(app('1.0.0', older), app('1.0.0', newer)), order(app(null, newer), app(null, older))], [[-1, 'called'], [1, 'called']], older);
    // 64 in one name and nothing in the other is no version.
    assert.deepEqual(order(app(null, 'notes-x64.exe'), app(null, 'notes.exe')), [0, null]);
  });

  it('or by when they were last changed, and says so', () => {
    assert.deepEqual(order(app('1.0.0', 'old.asar', 2_000), app('1.0.0', 'new.asar', 3_000)), [-1, 'changed']);
    assert.deepEqual(order(app('1.0.0', 'app.asar'), app('1.0.0', 'app.asar', 3_000)), [0, null]);
    assert.equal(whyThisOrder('version', '1.0.0'), null);
    assert.match(whyThisOrder('changed', '1.0.0'), /^Both say they’re version 1\.0\.0\. The one that was changed last .* swap them\.$/u);
    assert.match(whyThisOrder(null, null), /^They don’t say which version they are\. The one that’s open /u);
  });

  it('calls them by whatever tells them apart', () => {
    assert.deepEqual(namesOf(app('1.0.0'), app('1.1.0'), 'after'), ['1.0.0', '1.1.0']);
    assert.deepEqual(namesOf(app('1.0.0'), app('1.0.0', null, null, 'painter'), 'after'), ['notes', 'painter']);
    assert.deepEqual(namesOf(app('1.0.0', 'old.asar'), app('1.0.0', 'new.asar'), 'after'), ['old.asar', 'new.asar']);
    assert.deepEqual(namesOf(app('1.0.0', 'app.asar'), app('1.0.0', 'app.asar'), 'before'), ['the one that’s open', 'the other one']);
  });
});
