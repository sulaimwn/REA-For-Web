// Where an app's space goes, by the names and sizes of its files alone.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { StudioProject } from '@rea-studio/schema';
import { sizeText, spaceOf } from '../src/space.js';
import { plainText } from '../src/index.js';
import { draw, project } from './apps.js';

const MB = 1_048_576;
const files = (all: Record<string, number>) => Object.entries(all).map(([path, mb]) => ({ path, bytes: mb * MB }));
const target = (appKind: StudioProject['target']['appKind']): StudioProject['target'] => ({ name: 'notes', version: '1.0.0', sha256: 'a'.repeat(64), format: 'asar', appKind });
const said = (p: Parameters<typeof spaceOf>[0]) => spaceOf(p)?.shares.map((s) => [s.id, s.bytes / MB, s.files, s.most.map((m) => m.name)]);

describe('where the space goes', () => {
  const contents = files({ 'main.js': 2, 'page/app.js': 6, 'page/style.css': 1, 'node_modules/react/index.js': 3, 'node_modules/@scope/ui/index.js': 9, 'node_modules/@scope/ui/ui.node': 1, 'page/img/logo.png': 5, 'page/app.js.map': 4 });
  const around = files({ 'Notes.exe': 180, 'resources.pak': 6, 'locales/de.pak': 1, 'ffmpeg.dll': 3, 'dxcompiler.dll': 25, 'resources/tools/bin/git.exe': 30, 'resources/tools/bin/rg.exe': 10, 'modules/voice-1/voice.dll': 8, 'readme.txt': 0.1 });

  it('tells Electron from what the app’s makers wrote, and names the biggest things in each share', () => {
    assert.deepEqual(said({ target: target('electron'), contents, around }), [
      ['engine', 215, 5, []], ['programs', 48, 3, ['tools', 'voice']], ['packages', 13, 3, ['@scope/ui', 'react']], ['scripts', 9, 3, ['page', 'main.js']], ['media', 5, 1, ['page']], ['maps', 4, 1, ['page']], ['rest', 0.1, 1, ['readme.txt']],
    ]);
  });

  it('knows Electron in a Mac app and on Linux, and a big program that comes along from it', () => {
    const only = (all: Record<string, number>) => said({ target: target('electron'), contents: files({ 'main.js': 10 }), around: files(all) })!.find(([id]) => id === 'engine')?.slice(1, 3);
    assert.deepEqual(only({ 'MacOS/Notes': 1, 'Frameworks/Electron Framework.framework/Versions/A/Electron Framework': 170, 'Frameworks/Electron Framework.framework/Versions/A/Resources/de.lproj/locale.pak': 1, 'Frameworks/Notes Helper (GPU).app/Contents/MacOS/Notes Helper (GPU)': 1 }), [172, 3]);
    // VS Code's program lies above, and the rest of Electron with the release that it belongs to.
    assert.deepEqual(only({ 'Code.exe': 200, '2a59476c9b/icudtl.dat': 10, '2a59476c9b/locales/de.pak': 1, '2a59476c9b/ffmpeg.dll': 3, 'bin/code-tunnel.exe': 20 }), [214, 4]);
    assert.deepEqual(only({ notes: 175, 'libffmpeg.so': 3, 'chrome-sandbox': 1, 'v8_context_snapshot.bin': 1, 'resources/server/server': 90 }), [180, 4]);
  });

  it('sorts an Android app by what Android calls its parts', () => {
    assert.deepEqual(said({ target: target('android'), contents: files({ 'classes.dex': 8, 'classes2.dex': 2, 'lib/arm64-v8a/libnotes.so': 20, 'lib/x86_64/libnotes.so': 22, 'res/drawable/a.png': 3, 'resources.arsc': 4, 'assets/fonts/a.ttf': 2, 'META-INF/CERT.RSA': 0.1 }) }),
      [['programs', 42, 2, ['libnotes.so']], ['code', 10, 2, ['classes.dex', 'classes2.dex']], ['resources', 7, 2, ['texts and tables', 'pictures and layouts']], ['assets', 2, 1, ['fonts']], ['rest', 0.1, 1, ['META-INF']]]);
  });

  it('says nothing when it isn’t known what was shipped', () => {
    assert.equal(spaceOf({ target: target('electron') }), null);
    assert.equal(spaceOf({ target: target('electron'), contents: [] }), null);
    assert.equal(spaceOf({ target: target('native'), contents }), null);
  });

  it('is in the summary only when the whole folder was read', async () => {
    const base = project('tiny-electron.asar.rea-7.2.0.json');
    const line = async (p: StudioProject) => (await draw(p)).anatomy.summary.map(plainText).find((s) => s.startsWith('It takes up'));
    assert.equal(await line({ ...base, contents }), undefined);
    assert.equal(await line({ ...base, contents, around }), 'It takes up 294 MB. Electron itself is 215 MB of that, and its own scripts and pages are 9.0 MB.');
  });

  it('writes sizes the way people say them', () => {
    assert.deepEqual([0, 900, 14_000, 9.62 * MB, 719.4 * MB].map(sizeText), ['1 KB', '1 KB', '14 KB', '9.6 MB', '719 MB']);
  });
});
