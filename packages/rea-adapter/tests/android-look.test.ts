// First looks at Android apps, held against what REA finds in the same file, against what the samples' sources say, and
// against files made to be hard to read.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { StudioNode, StudioNodeKind, StudioProject } from '@rea-studio/schema';
import { toStudioProject } from '../src/index.js';
import { FEATURE_FUNCTIONS, featureOf, featureOfField, featureOfText } from '../src/look/android-features.js';
import { libraryOf } from '../src/look/android-libraries.js';
import { writtenIn } from '../src/look/android.js';
import { DexApp } from '../src/look/dex-app.js';
import { Dex, plainType } from '../src/look/dex.js';
import { lookAtApp } from '../src/look/index.js';
import { readXml, Resources } from '../src/look/resources.js';
import { Zip, type Source } from '../src/look/zip.js';

const at = (path: string) => new URL(`../../../../fixtures/${path}`, import.meta.url);
const bytes = (path: string) => new Uint8Array(readFileSync(at(`sample-apps/${path}`)));
const source = (b: Uint8Array): Source => ({ size: b.length, read: async (from, n) => b.slice(from, from + n) });
const look = async (b: Uint8Array) => lookAtApp(source(b), { name: 'app.apk', sha256: 'a'.repeat(64) });
const [TINY, NOTES, CUT, BUNDLE] = ['tiny-android/tiny-notes.apk', 'field-notes/field-notes.apk', 'field-notes/field-notes.cut.apk', 'field-notes/field-notes.aab'];
const ofKind = <K extends StudioNodeKind>(p: StudioProject, kind: K) => p.nodes.filter((n): n is Extract<StudioNode, { kind: K }> => n.kind === kind);
const short = (name: string) => name.split('.').pop()!;
const name = (n: StudioNode): string => {
  switch (n.kind) {
    case 'managed-method': return `${short(n.declaringType)}.${n.name}`;
    case 'external-member': return n.declaringType ? `${n.declaringType}.${n.name}` : n.name;
    case 'android-component': return short(n.className);
    case 'managed-type': return short(n.fullName);
    default: return n.label;
  }
};
const links = (p: StudioProject) => { const names = new Map(p.nodes.map((n) => [n.id, name(n)])); return new Map(p.edges.filter((e) => e.relation !== 'contains').map((e) => [`${names.get(e.source)} ${e.relation} ${names.get(e.target)}`, e])); };

describe('an Android app', () => {
  it('is all that REA says it is, and more', async () => {
    const rea = toStudioProject(JSON.parse(readFileSync(at('samples/tiny-android.rea-7.2.0.json'), 'utf8')), { reaVersion: '7.2.0', targetName: 'tiny-notes.apk' });
    const mine = (await look(bytes(TINY)))!;
    const plain = ({ className, componentType, exported, launcher, intentActions, authorities, permission, opens }: Extract<StudioNode, { kind: 'android-component' }>) => ({ className, componentType, exported, launcher, intentActions, authorities, permission, opens });
    assert.deepEqual(ofKind(mine, 'android-component').map(plain), ofKind(rea, 'android-component').map(plain));
    assert.deepEqual(ofKind(mine, 'android-permission').map((p) => [p.name, p.maxSdkVersion]), ofKind(rea, 'android-permission').map((p) => [p.name, p.maxSdkVersion]));
    const written = (p: StudioProject) => [...new Set(ofKind(p, 'managed-method').map(name).filter((n) => !n.endsWith('.<init>')))].sort();
    assert.deepEqual(written(mine), written(rea));
    const [ours, theirs] = [links(mine), links(rea)];
    assert.deepEqual([...theirs.keys()].filter((l) => !l.includes(' references ') && !ours.has(l)), [], 'every link but the ones between whole classes');
    // REA's Java shows a constant's name where the address was.
    assert.ok(ours.has('SyncService.push calls https://api.example.com/notes') && ![...theirs.keys()].some((l) => l.includes('https://')));
    assert.deepEqual([mine.target.name, mine.target.version, mine.target.madeWith, mine.target.about?.productName, mine.analysis.engine.package], [rea.target.name, rea.target.version, 'Java', 'TinyNotes', 'rea-for-web']);
    assert.deepEqual(ofKind(mine, 'storage')[0]!.tables, ['notes']);
    assert.deepEqual(ofKind(mine, 'bridge-api')[0]!.members, ofKind(rea, 'bridge-api')[0]!.members);
    const at1 = ours.get('MainActivity.onCreate invokes SyncService')!.evidence.location;
    assert.deepEqual(at1, { kind: 'source-range', file: 'MainActivity.java', start: { line: 19, column: 0 }, end: { line: 19, column: 0 } });
  });

  it('is read through its helper classes, its lambdas and its resources', async () => {
    const p = (await look(bytes(NOTES)))!;
    const all = links(p);
    for (const l of [
      'MainActivity.onCreate calls PhotoTaker.take', 'PhotoTaker.take calls PhotoTaker.open', 'PhotoTaker.open calls android.hardware.Camera.open', 'MainActivity.share calls Places.last', 'Places.last calls android.location.LocationManager.getLastKnownLocation',
      'MainActivity.onCreate invokes SettingsActivity', 'MainActivity.share invokes SyncService', 'MainActivity.onCreate references CAMERA', 'window.FieldNotes calls MainActivity.share', 'MainActivity.onCreate loads assets/help.html',
      'SettingsActivity.onCreate persists_to look', 'SettingsActivity.onCreate persists_to (name not read)', 'SettingsActivity.onCreate calls LookFragment.onResume', 'SyncService.onStartCommand calls https://sync.example.com/v1/', 'SyncService.onStartCommand calls WebSender.send',
      'FieldNotes.<clinit> loads libfieldnotes.so', 'FieldNotes.onCreate persists_to first-run', 'Weather.today calls GET /weather/{place}/today', 'NotesStore.<init> persists_to field-notes.db',
    ]) assert.ok(all.has(l), l);
    assert.ok(![...all.keys()].some((l) => l.includes('settings-')), 'a name that depends on the run isn’t one of the two it may be');
    assert.ok(!all.has('MainActivity.onCreate calls SettingsActivity.onCreate'), 'calling the class above isn’t calling its other heirs');
    assert.equal(all.get('MainActivity.onCreate calls PhotoTaker.take')!.evidence.state, 'observed');
    assert.equal(all.get('SettingsActivity.onCreate calls LookFragment.onResume')!.evidence.state, 'inferred', 'made there, and run by Android');
    assert.deepEqual(ofKind(p, 'bridge-api')[0]!.members, ['share'], 'only what’s marked for pages');
    assert.deepEqual(ofKind(p, 'storage').find((s) => s.name === 'field-notes.db')!.tables, ['notes', 'tags']);
    const [settings, sync] = ['SettingsActivity', 'SyncService'].map((n) => ofKind(p, 'android-component').find((c) => name(c) === n)!);
    assert.deepEqual([settings!.title, sync!.exported, p.target.about?.productName], ['Your settings', false, 'Field Notes 🌿']);
    assert.equal(ofKind(p, 'android-permission').find((x) => x.name.endsWith('LOCATION'))!.maxSdkVersion, 30);
    assert.deepEqual(ofKind(p, 'package').filter((l) => l.path === '').map((l) => [l.name, l.classes]), [['Adjust', 2], ['Retrofit', 1]]);
    assert.deepEqual(ofKind(p, 'managed-type').filter((t) => t.runsFirst).map((t) => [t.name, t.extends, t.sourceFile]), [['FieldNotes', 'android.app.Application', 'FieldNotes.java']]);
    assert.deepEqual([...new Set(ofKind(p, 'external-member').map((m) => m.feature))].sort(), ['camera', 'clipboard', 'location', 'network', 'tracking', 'vibration', 'web-pages'], 'libraries in the app count as well as Android itself');
    assert.ok(all.has('FieldNotes.onCreate calls Adjust'));
    // What has to happen first, for code that a button or a thread is given.
    assert.deepEqual(['MainActivity.onCreate calls PhotoTaker.take', 'MainActivity.onCreate invokes SettingsActivity', 'MainActivity.share invokes SyncService', 'SyncService.onStartCommand calls WebSender.send', 'PhotoTaker.take calls PhotoTaker.open'].map((l) => all.get(l)!.details.when ?? null), ['tap', 'long press', null, 'later', null]);
  });

  it('says as much once its names are cut', async () => {
    const [p, whole] = [(await look(bytes(CUT)))!, (await look(bytes(NOTES)))!];
    const of = (x: StudioProject, kind: StudioNodeKind) => x.nodes.filter((n) => n.kind === kind && n.label !== 'GET /weather/{place}/today' && !n.label.startsWith('com.adjust.')).map(name).sort(); // R8 drops what nothing calls, and calls that do nothing
    for (const kind of ['android-component', 'android-permission', 'external-member', 'endpoint', 'storage', 'bridge-api', 'file'] as const) assert.deepEqual(of(p, kind).filter((n) => n !== 'app.apk'), of(whole, kind).filter((n) => n !== 'app.apk'), kind);
    assert.ok(ofKind(p, 'managed-type').some((t) => t.renamed));
    const back = new Map(p.edges.filter((e) => e.relation === 'calls').map((e) => [e.target, e.source]));
    const camera = ofKind(p, 'external-member').find((m) => m.name === 'startPreview')!;
    assert.equal(name(p.nodes.find((n) => n.id === back.get(back.get(camera.id)!))!), 'MainActivity.onCreate');
    assert.equal(p.target.madeWith, undefined, 'nothing says which language it was');
  });

  it('is the same in the bundle that goes to Google Play', async () => {
    const [bundle, app] = await Promise.all([BUNDLE, NOTES].map(async (path) => (await look(bytes(path)))!));
    const plain = (p: StudioProject) => p.nodes.filter((n) => n.id !== 'apk').map((n) => JSON.stringify(n)).sort();
    assert.deepEqual(plain(bundle!), plain(app!));
    assert.deepEqual([...links(bundle!).keys()].sort(), [...links(app!).keys()].sort());
  });

  it('is told apart from the libraries inside it, and from the pieces a compiler makes', () => {
    for (const [name, library] of [['androidx.core.app.ActivityCompat', 'AndroidX'], ['androidx.room.RoomDatabase', 'Room'], ['com.google.android.gms.ads.AdView', 'AdMob'], ['com.google.android.gms.common.api.Api', 'Google Play services'], ['com.google.firebase.analytics.FirebaseAnalytics', 'Google Analytics'], ['okio.Buffer', 'OkHttp'], ['crc64abc.MainActivity', '.NET for Android'], ['com.example.androidx.Main', null], ['a', null]] as const) assert.equal(libraryOf(name), library, name);
    for (const [name, home] of [['a.Main$onCreate$1', 'a.Main'], ['a.Main$1', 'a.Main'], ['a.Main$Notes$2', 'a.Main$Notes'], ['a.Main$$ExternalSyntheticLambda0', 'a.Main'], ['a.-$$Lambda$Main$x1y', 'a.Main'], ['a.Main$Companion', 'a.Main'], ['a.$AutoValue_Note', 'a.$AutoValue_Note'], ['a.Main', 'a.Main'], ['b', 'b']] as const) assert.equal(writtenIn(name), home, name);
    assert.deepEqual([plainType('[[Lcom/x/Main$A;'), plainType('J'), plainType('[B')], ['com.x.Main$A[][]', 'long', 'byte[]']);
  });

  it('uses of the phone what its functions, lists and texts give away', () => {
    assert.deepEqual([featureOf('android.hardware.camera2.CameraManager', 'openCamera'), featureOf('android.hardware.camera2.CameraManager', 'getCameraIdList'), featureOf('com.example.MyService', 'startForeground'), featureOf('android.content.Context', 'getExternalFilesDir'), featureOf('android.content.pm.PackageManager', 'getPackagesForUid')], ['camera', null, 'stay-running', null, null], 'the app’s own folder, and who is calling, say nothing about the person');
    assert.deepEqual([featureOfField('android.provider.ContactsContract$Contacts', 'CONTENT_URI'), featureOfField('android.provider.ContactsContract$Contacts', 'DISPLAY_NAME')], ['contacts', null]);
    assert.deepEqual([featureOfText('content://sms/inbox')?.feature, featureOfText('android_id')?.feature, featureOfText('/system/xbin/su')?.feature, featureOfText('content://com.example.notes')], ['messages', 'phone-id', 'root-check', null]);
    assert.ok(FEATURE_FUNCTIONS.size > 150);
  });
});

describe('an Android app that lies about itself', () => {
  const dice = (seed: number) => () => { seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff; return seed; };
  const ODD = [0, 1, 0x7f, 0x80, 0xff];
  const spoil = (good: Uint8Array, random: () => number, i: number) => {
    const b = good.slice(0, i % 7 === 0 ? random() % good.length : good.length);
    for (let n = 0; n < 1 + (i % 9) && b.length; n++) b[random() % Math.min(b.length, i % 2 ? 1_024 : b.length)] = ODD[random() % ODD.length]!;
    return b;
  };

  it('in its code is read as far as it goes, and always comes to an end', async () => {
    const good = (await (await Zip.open(source(bytes(NOTES))))!.read('classes.dex'))!;
    const random = dice(7);
    let read = 0;
    const from = performance.now();
    for (let i = 0; i < 600; i++) {
      const dexes = Dex.all(spoil(good, random, i));
      if (!dexes.length) continue;
      try {
        const app = new DexApp(dexes, () => false);
        app.read({ telling: () => true, watches: [{ name: '<init>', take: () => {} }], onCall: () => {}, onText: () => {}, onField: () => {}, onNumber: () => {} });
        const types = [...app.classes()];
        const reach = app.reach(types.slice(0, 5));
        for (const t of types) for (const f of app.own(t)) { reach.from(f).forEach((r) => reach.way(f, r)); if (app.codeOf[f]) app.line({ fn: f, at: 0 }); }
        for (const t of types) { const at1 = app.place(t)!; at1.dex.marks(at1.row); at1.dex.startValues(at1.row); }
        read++;
      } catch (e) { assert.ok(e instanceof RangeError || e instanceof Error); }
    }
    assert.ok(read > 100, `${read} read`);
    assert.ok(performance.now() - from < 60_000);
  });

  it('in its manifest or its resources is no worse', async () => {
    const zip = (await Zip.open(source(bytes(NOTES))))!;
    const [xml, table] = [(await zip.read('AndroidManifest.xml'))!, (await zip.read('resources.arsc'))!];
    const random = dice(11);
    for (let i = 0; i < 600; i++) {
      readXml(spoil(xml, random, i));
      const r = Resources.open(spoil(table, random, i));
      for (const id of [0x7f010000, 0x7f020000, 0x7f020001, 0x7f0000ff, 0, 0xffffffff]) { r?.name(id); r?.settle(r.value(id) ?? undefined); }
    }
  });

  it('as a whole gives a map or none', async () => {
    const good = bytes(TINY);
    const random = dice(5);
    let read = 0;
    for (let i = 0; i < 300; i++) {
      const p = await look(spoil(good, random, i)).catch(() => null);
      if (!p) continue;
      read++;
      const ids = new Set(p.nodes.map((n) => n.id));
      assert.equal(ids.size, p.nodes.length, 'every id once');
      assert.ok(p.edges.every((e) => ids.has(e.source) && ids.has(e.target)), 'no loose ends');
    }
    assert.ok(read > 20, `${read} read`);
    for (const b of [new Uint8Array(), Uint8Array.of(0x50, 0x4b, 3, 4), new TextEncoder().encode(`PK${'x'.repeat(200)}`)]) assert.equal(await look(b), null);
  });
});
