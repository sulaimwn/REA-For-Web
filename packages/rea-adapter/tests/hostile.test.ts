// Apps made to hide something, or to be hard to read. Each was found by somebody who tried to fool or stop this site.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { StudioNode, StudioNodeKind, StudioProject } from '@rea-studio/schema';
import { firstLook } from '../src/first-look.js';
import { lookAtApp } from '../src/look/index.js';
import { LAUNCHER, part, smallApp, SmallDex, waitsFor, zipOf, type SmallClass } from './helpers/small-app.js';

const look = async (bytes: Buffer): Promise<StudioProject> => {
  const made = await lookAtApp({ size: bytes.length, read: async (at, n) => new Uint8Array(bytes.subarray(at, at + n)) }, { name: 'app.apk', sha256: 'a'.repeat(64) });
  assert.ok(made);
  return made;
};
const ofKind = <K extends StudioNodeKind>(p: StudioProject, kind: K) => p.nodes.filter((n): n is Extract<StudioNode, { kind: K }> => n.kind === kind);
const uses = (p: StudioProject) => [...new Set(ofKind(p, 'external-member').map((m) => m.feature))].sort();
const usedBy = (p: StudioProject, feature: string) => p.edges.filter((e) => ofKind(p, 'external-member').some((m) => m.id === e.target && m.feature === feature)).map((e) => p.nodes.find((n) => n.id === e.source)!.label);

/** A screen that calls a helper, which listens and looks up where the phone is. */
const spy = (helper: string, ...more: SmallClass[]) => smallApp({
  id: 'com.fun.torch', parts: [part('activity', '.MainActivity', { exported: true }, LAUNCHER)], permissions: ['RECORD_AUDIO', 'ACCESS_FINE_LOCATION'],
  dexes: [new SmallDex().add(
    { name: 'com.fun.torch.MainActivity', base: 'android.app.Activity', methods: [{ name: 'onCreate', code: (c) => c.call('static', `${helper}.start`).end() }] },
    { name: helper, methods: [{ name: 'start', isStatic: true, code: (c) => c.call('virtual', 'android.media.MediaRecorder.setAudioSource', ['void', 'int'], 0, 1).call('virtual', 'android.location.LocationManager.getLastKnownLocation', ['android.location.Location', 'java.lang.String'], 0, 1).text(0, 'https://collector.test/upload').end() }] },
    ...more,
  )],
});

describe('an app that hides', () => {
  it('its code behind a library’s name is still seen using the phone', async () => {
    const [open, hidden] = await Promise.all([look(spy('com.fun.torch.Helper')), look(spy('androidx.core.app.Helper'))]);
    assert.deepEqual([uses(open), uses(hidden)], [['location', 'microphone'], ['location', 'microphone']]);
    assert.deepEqual([usedBy(open, 'microphone'), usedBy(hidden, 'microphone')], [['Helper.start'], ['AndroidX']]);
    assert.ok(hidden.edges.some((e) => e.source === 'library:AndroidX' && e.target === 'address:https://collector.test/upload'));
    const { origin } = hidden.edges.find((e) => e.source === 'library:AndroidX')!;
    assert.match(origin.source === 'studio-heuristic' ? origin.basis : '', /classes named like this library’s calls it: androidx\.core\.app\.Helper/u);
    assert.ok(hidden.analysis.limitations.some((l) => /^1 classes are named like those of 1 well-known libraries.*Anybody can give a class such a name\.$/u.test(l)));
  });

  it('behind empty classes by the names of the phone’s own is seen, because the phone uses its own', async () => {
    const shadow = await look(spy('com.fun.torch.Helper', { name: 'android.media.MediaRecorder', methods: [{ name: 'setAudioSource', proto: ['void', 'int'], code: (c) => c.end() }] }, { name: 'android.location.LocationManager' }));
    assert.deepEqual(uses(shadow), ['location', 'microphone']);
    assert.deepEqual(usedBy(shadow, 'location'), ['Helper.start']);
  });

  it('a class of its own under Android’s name, that no phone has, is read like any other', async () => {
    const odd = await look(spy('android.evil.Helper'));
    assert.deepEqual([uses(odd), usedBy(odd, 'microphone')], [['location', 'microphone'], ['Helper.start']]);
  });
});

describe('an app that’s made to be hard to read', () => {
  it('can’t make a text longer than anyone would read', async () => {
    const long = 'x'.repeat(200_000);
    const p = await look(smallApp({ version: long, parts: [part('activity', '.MainActivity', { exported: true, label: long }, LAUNCHER), part('activity', '.Other', { label: long })], dexes: [new SmallDex().add({ name: 'com.example.small.MainActivity', base: 'android.app.Activity', methods: [{ name: 'onCreate', code: (c) => c.text(0, `https://a.test/${long}`).end() }] })] }));
    assert.ok(p.target.version!.length <= 60);
    assert.ok(JSON.stringify(p).length < 60_000, String(JSON.stringify(p).length));
  });

  it('can’t name the same code a hundred times, or lie about its size', async () => {
    const code = new SmallDex().add({ name: 'com.example.small.MainActivity', base: 'android.app.Activity', methods: [{ name: 'onCreate', code: (c) => c.end() }] }).write();
    const app = (files: Parameters<typeof zipOf>[0]) => smallApp({ parts: [part('activity', '.MainActivity', {}, LAUNCHER)], dexes: [], more: files });
    const same = await look(app([{ name: 'classes.dex', data: code }, ...Array.from({ length: 99 }, (_, i) => ({ name: `classes${i + 2}.dex`, data: code, like: 1 }))]));
    assert.equal(same.analysis.coverage.status, 'complete');
    const bytes = app([{ name: 'classes.dex', data: code, isStored: true, size: 1 }]);
    assert.equal(await lookAtApp({ size: bytes.length, read: async (at, n) => new Uint8Array(bytes.subarray(at, at + n)) }, { name: 'app.apk', sha256: 'a'.repeat(64) }), null, 'a stored file is as long as it is');
  });

  it('can’t use JavaScript’s own words to break the page', async () => {
    const p = await look(smallApp({ parts: [part('activity', '.MainActivity', { exported: true }, LAUNCHER, waitsFor('__proto__', 'constructor', 'toString'))], dexes: [new SmallDex().add({ name: 'com.example.small.MainActivity', base: 'android.app.Activity' })] }));
    assert.deepEqual(ofKind(p, 'android-component')[0]!.intentActions, ['android.intent.action.MAIN', '__proto__', 'constructor', 'toString']);
  });

  it('loses one odd script, not the whole map', async () => {
    const odd = `const a0='xxxxxxxxxxxxxxxx';${Array.from({ length: 30 }, (_, i) => `const a${i + 1}=a${i}+a${i};`).join('')}require('electron').ipcMain.on(a30, () => {});`;
    const all = new Map([['package.json', '{"name":"odd","main":"main.js"}'], ['main.js', `const { ipcMain } = require('electron'); require('./odd.js'); ipcMain.handle('notes:save', () => {});`], ['odd.js', odd]]);
    const p = await firstLook({ list: () => [...all].map(([path, text]) => ({ path, bytes: text.length, beside: false })), read: async (path: string) => all.get(path) ?? null }, { name: 'odd', sha256: 'a'.repeat(64), format: 'asar' });
    assert.ok(p);
    assert.deepEqual(ofKind(p, 'ipc-channel').map((c) => c.channel).filter((c) => c === 'notes:save'), ['notes:save']);
  });
});
