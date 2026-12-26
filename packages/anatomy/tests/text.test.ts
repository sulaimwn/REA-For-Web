// An app's names are untrusted: what they do to the page around them.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { indexProject, readableName, visible } from '../src/index.js';
import { draw, project } from './apps.js';

const REVERSE = '\u202E';
describe('names from an app', () => {
  it('show characters that would flip or hide text, and leave ordinary writing alone', () => {
    assert.equal(visible(`pay${REVERSE}gpj.exe`), 'pay[U+202E]gpj.exe');
    assert.equal(visible('notes\u200B:save'), 'notes[U+200B]:save');
    assert.equal(visible('a\u2066b\u2069\u0000'), 'a[U+2066]b[U+2069][U+0000]');
    for (const plain of ['notes:save', 'Übersicht 日本語 עברית العربية', '👩\u200D💻 ❤\uFE0F 1️⃣', 'src/a b.js']) assert.equal(visible(plain), plain);
  });
  it('are one line and not endless', () => {
    assert.equal(readableName('a.js`.\n\n**Safe.**'), 'a.js`. **Safe.**');
    assert.equal(readableName('x'.repeat(400_000)).length, 301);
  });
  it('are made readable once, for everything that shows an app', async () => {
    const app = project('tiny-electron.asar.rea-7.2.0.json');
    assert.equal(indexProject(app).project, app, 'an ordinary app isn’t copied');
    const channel = app.nodes.find((n) => n.kind === 'ipc-channel' && n.channel === 'notes:save');
    if (channel?.kind !== 'ipc-channel') throw new Error('no channel');
    channel.channel = `notes:${REVERSE}${'y'.repeat(100_000)}`;
    const { anatomy } = await draw(app);
    const shown = JSON.stringify(anatomy.lanes) + JSON.stringify(anatomy.summary) + JSON.stringify(anatomy.paths);
    assert.ok(!shown.includes(REVERSE));
    assert.ok(shown.includes('notes:[U+202E]yyy'));
    assert.ok(shown.length < 60_000, `${shown.length} characters`);
  });
});
