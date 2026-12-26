// What the code of an Android app really does, where it's easy to say something else. Every case was found by holding a
// map against the app's instructions, and is made small here.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { StudioNode, StudioNodeKind, StudioProject } from '@rea-studio/schema';
import { lookAtApp } from '../src/look/index.js';
import { LAUNCHER, part, smallApp, SmallDex, waitsFor, zipOf, type Element, type SmallClass } from './helpers/small-app.js';

const ID = 'com.example.small';
const read = async (bytes: Buffer): Promise<StudioProject> => (await lookAtApp({ size: bytes.length, read: async (at, n) => new Uint8Array(bytes.subarray(at, at + n)) }, { name: 'app.apk', sha256: 'a'.repeat(64) }))!;
const look = (classes: SmallClass[], parts: Element[] = [], permissions: string[] = []) => read(smallApp({ parts: [part('activity', '.Main', { exported: true }, LAUNCHER), ...parts], permissions, dexes: [new SmallDex().add(...classes)] }));
const ofKind = <K extends StudioNodeKind>(p: StudioProject, kind: K) => p.nodes.filter((n): n is Extract<StudioNode, { kind: K }> => n.kind === kind);
const labels = (p: StudioProject) => new Map(p.nodes.map((n) => [n.id, n.kind === 'managed-method' ? `${n.declaringType.split('.').pop()}.${n.name}` : n.kind === 'external-member' ? `${n.declaringType!.split('.').pop()}.${n.name.split('.').pop()}` : n.kind === 'android-component' ? n.className.split('.').pop()! : n.label]));
const links = (p: StudioProject) => { const l = labels(p); return new Map(p.edges.filter((e) => e.relation !== 'contains').map((e) => [`${l.get(e.source)} ${e.relation} ${l.get(e.target)}`, e])); };
const screen = (name: string, ...methods: SmallClass['methods'] & object[]): SmallClass => ({ name: `${ID}.${name}`, base: 'android.app.Activity', methods });
const LISTENER = 'android.view.View$OnClickListener';
const click = ['void', 'android.view.View'];
const setListener = ['void', LISTENER];

describe('a class that Android’s build tool made of several', () => {
  // Three buttons on three screens. Their code is one class now, and a number says which button it is.
  const merged: SmallClass = {
    name: 'a.b', does: [LISTENER], numbers: ['c'], methods: [
      { name: '<init>', proto: ['void', 'int'], code: (c) => c.call('direct', 'java.lang.Object.<init>', ['void'], 10).put(11, 10, 'a.b.c').end() },
      { name: 'onClick', proto: click, code: (c) => c.get(0, 10, 'a.b.c').choose(0, 'photo', 'place').call('virtual', 'android.content.ClipboardManager.getPrimaryClip', ['android.content.ClipData'], 0).end()
        .label('photo').call('static', 'android.hardware.Camera.open', ['android.hardware.Camera']).end()
        .label('place').call('virtual', 'android.location.LocationManager.getLastKnownLocation', ['android.location.Location', 'java.lang.String'], 0, 1).end() },
    ],
  };
  const shows = (name: string, number: number) => screen(name, { name: 'onCreate', code: (c) => c.number(1, number).make(0, 'a.b').call('direct', 'a.b.<init>', ['void', 'int'], 0, 1).call('virtual', 'android.view.View.setOnClickListener', setListener, 2, 0).end() });

  it('is followed as the one it stands for', async () => {
    const p = await look([merged, shows('Main', 0), shows('Map', 1), shows('Paste', 5)], [part('activity', '.Map'), part('activity', '.Paste')]);
    const all = links(p);
    const reaches = (from: string) => { const start = p.edges.filter((e) => labels(p).get(e.source) === `${from}.onCreate`).map((e) => e.target); return p.edges.filter((e) => start.includes(e.source)).map((e) => labels(p).get(e.target)); };
    assert.deepEqual([reaches('Main'), reaches('Map'), reaches('Paste')], [['Camera.open'], ['LocationManager.getLastKnownLocation'], ['ClipboardManager.getPrimaryClip']], 'the map screen takes no photo');
    assert.equal(all.get('Main.onCreate calls b.onClick')!.details.when, 'tap');
    assert.equal(ofKind(p, 'managed-method').filter((m) => m.name === 'onClick').length, 3);
  });
});

describe('a call through an interface', () => {
  it('doesn’t seem to call the piece of code that somebody else handed over', async () => {
    // The recorder checks the space with a callback of its own. The check is also done by the screen, which records nothing.
    const p = await look([
      { name: `${ID}.Done`, isInterface: true, methods: [{ name: 'done' }] },
      { name: `${ID}.Recorder$1`, does: [`${ID}.Done`], methods: [{ name: 'done', code: (c) => c.call('static', `${ID}.Recorder.start`).end() }] },
      { name: `${ID}.Recorder`, methods: [{ name: 'start', isStatic: true, code: (c) => c.call('virtual', 'android.media.MediaRecorder.setAudioSource', ['void', 'int'], 0, 1).end() }, { name: 'check', isStatic: true, code: (c) => c.make(0, `${ID}.Recorder$1`).call('static', `${ID}.Space.check`, ['void', `${ID}.Done`], 0).end() }] },
      { name: `${ID}.Space`, methods: [{ name: 'check', isStatic: true, proto: ['void', `${ID}.Done`], code: (c) => c.call('interface', `${ID}.Done.done`, ['void'], 0).end() }] },
      screen('Main', { name: 'onCreate', code: (c) => c.number(0, 0).call('static', `${ID}.Space.check`, ['void', `${ID}.Done`], 0).end() }, { name: 'record', code: (c) => c.call('static', `${ID}.Recorder.check`).end() }),
    ]);
    const all = links(p);
    assert.ok(!all.has('Space.check calls Recorder.start') && !all.has('Space.check calls Recorder.check'));
    assert.ok(all.has('Main.record calls Recorder.check') && all.has('Recorder.check calls Recorder.start'));
  });
});

describe('naming a part of the app', () => {
  it('to switch it off isn’t opening it, and one for a notification waits for a tap', async () => {
    const name = ['void', 'android.content.Context', 'java.lang.Class'];
    const p = await look([
      screen('Main', { name: 'onCreate', code: (c) => c.make(0, 'android.content.ComponentName').classOf(1, `${ID}.Hidden`).call('direct', 'android.content.ComponentName.<init>', name, 0, 2, 1).call('virtual', 'android.content.pm.PackageManager.setComponentEnabledSetting', ['void', 'android.content.ComponentName', 'int', 'int'], 3, 0, 1, 1).end() },
        { name: 'onResume', code: (c) => c.make(0, 'android.content.Intent').classOf(1, `${ID}.Late`).call('direct', 'android.content.Intent.<init>', name, 0, 2, 1).call('static', 'android.app.PendingIntent.getActivity', ['android.app.PendingIntent', 'android.content.Context', 'int', 'android.content.Intent', 'int'], 2, 3, 0, 3).end() }),
      screen('Hidden'), screen('Late'),
    ], [part('activity', '.Hidden'), part('activity', '.Late')]);
    const opens = [...links(p)].filter(([l]) => l.includes(' invokes ')).map(([l, e]) => [l, e.details.when]);
    assert.deepEqual(opens, [['Main.onResume invokes Late', 'notification']]);
  });
});

describe('what an app does with others while it runs', () => {
  it('is read from the events it listens for and the requests it makes', async () => {
    const filter = 'android.content.IntentFilter';
    const p = await look([screen('Main',
      { name: 'onCreate', code: (c) => c.text(0, 'android.intent.action.SCREEN_OFF').call('virtual', `${filter}.addAction`, ['void', 'java.lang.String'], 1, 0).text(0, `${ID}.OWN`).call('virtual', `${filter}.addAction`, ['void', 'java.lang.String'], 1, 0).call('virtual', 'android.content.Context.registerReceiver', ['android.content.Intent', 'android.content.BroadcastReceiver', filter], 2, 3, 1).end() },
      { name: 'filterAlone', code: (c) => c.text(0, 'android.intent.action.SCREEN_ON').call('virtual', `${filter}.addAction`, ['void', 'java.lang.String'], 1, 0).end() },
      { name: 'share', code: (c) => c.text(0, 'android.intent.action.SEND').make(1, 'android.content.Intent').call('direct', 'android.content.Intent.<init>', ['void', 'java.lang.String'], 1, 0).call('virtual', 'android.app.Activity.startActivity', ['void', 'android.content.Intent'], 2, 1).end() },
      { name: 'dial', code: (c) => c.text(0, 'android.intent.action.CALL').make(1, 'android.content.Intent').call('direct', 'android.content.Intent.<init>', ['void', 'java.lang.String', 'android.net.Uri'], 1, 0, 3).call('virtual', 'android.app.Activity.startActivity', ['void', 'android.content.Intent'], 2, 1).end() },
    )]);
    const of = (feature: string) => ofKind(p, 'external-member').filter((m) => m.feature === feature).map((m) => m.name);
    assert.deepEqual([of('events'), of('handoffs'), of('calls')], [['android.intent.action.SCREEN_OFF'], ['android.intent.action.SEND'], ['ACTION_CALL']], 'its own events, and filters that nothing listens with, say nothing');
  });
});

describe('a database', () => {
  it('goes by the name that whoever opens it gives, and two without a name aren’t one', async () => {
    const helper = 'android.database.sqlite.SQLiteOpenHelper';
    const open = ['void', 'android.content.Context', 'java.lang.String', 'android.database.sqlite.SQLiteDatabase$CursorFactory', 'int'];
    const store = (name: string, table: string): SmallClass => ({ name: `${ID}.${name}`, base: helper, methods: [
      { name: '<init>', proto: ['void', 'android.content.Context', 'java.lang.String'], code: (c) => c.number(0, 0).call('direct', `${helper}.<init>`, open, 9, 10, 11, 0, 0).end() },
      { name: 'onCreate', code: (c) => c.text(0, `CREATE TABLE ${table} (x)`).end() }] });
    const make = (c: Parameters<NonNullable<NonNullable<SmallClass['methods']>[number]['code']>>[0], name: string, file: string | null) => (file ? c.text(0, file) : c.result(0)).make(1, `${ID}.${name}`).call('direct', `${ID}.${name}.<init>`, ['void', 'android.content.Context', 'java.lang.String'], 1, 9, 0);
    const p = await look([store('Notes', 'notes'), store('Logs', 'logs'), store('Tags', 'tags'), screen('Main', { name: 'onCreate', code: (c) => { make(c, 'Notes', 'notes.db'); make(c, 'Notes', 'work.db'); make(c, 'Logs', null); make(c, 'Tags', null); return c.end(); } })]);
    assert.deepEqual(ofKind(p, 'storage').map((s) => [s.name, s.tables]).sort(), [[null, ['logs']], [null, ['tags']], ['notes.db', ['notes']], ['work.db', ['notes']]].sort());
  });
});

describe('what no way was found to', () => {
  it('is still on the map, with the class that has it', async () => {
    const p = await look([screen('Main'), { name: 'x.y', methods: [{ name: 'z', isStatic: true, code: (c) => c.call('virtual', 'android.media.MediaRecorder.setAudioSource', ['void', 'int'], 0, 1).end() }] }]);
    assert.ok(links(p).has('y.z calls MediaRecorder.setAudioSource'));
  });
});

describe('functions of one class that share a name', () => {
  it('are told apart by what they take', async () => {
    const p = await look([
      { name: 'q.r', methods: [{ name: 'm', isStatic: true, code: (c) => c.end() }, { name: 'm', isStatic: true, proto: ['void', 'int'], code: (c) => c.call('static', 'android.hardware.Camera.open', ['android.hardware.Camera']).end() }] },
      screen('Main', { name: 'onCreate', code: (c) => c.call('static', 'q.r.m').end() }), screen('Photo', { name: 'onCreate', code: (c) => c.call('static', 'q.r.m', ['void', 'int'], 0).end() }),
    ], [part('activity', '.Photo')]);
    const camera = p.edges.find((e) => labels(p).get(e.target) === 'Camera.open')!.source;
    assert.deepEqual(p.edges.filter((e) => e.target === camera && e.relation === 'calls').map((e) => labels(p).get(e.source)), ['Photo.onCreate']);
  });
});

describe('an alias', () => {
  it('is a door of its own, with its own lock and name', async () => {
    const p = await look([screen('Main'), screen('Upload')], [
      part('activity', '.Upload', { exported: false, label: 'Uploads' }),
      part('activity-alias', '.Share', { targetActivity: '.Upload', exported: true, label: 'Save to Small' }, waitsFor('android.intent.action.SEND')),
    ]);
    const upload = ofKind(p, 'android-component').find((c) => c.className.endsWith('Upload'))!;
    assert.deepEqual([upload.exported, upload.title, upload.intentActions], [false, 'Uploads', []]);
    assert.deepEqual(upload.aliases, [{ name: 'Share', title: 'Save to Small', exported: true, permission: null, launcher: false, intentActions: ['android.intent.action.SEND'], opens: [] }]);
  });
});

describe('an app in several parts', () => {
  it('is read as the one it makes', async () => {
    const inner = (parts: Element[], classes: SmallClass[], more: Parameters<typeof zipOf>[0] = []) => smallApp({ parts, dexes: classes.length ? [new SmallDex().add(...classes)] : [], more });
    const base = inner([part('activity', '.Main', {}, LAUNCHER)], [screen('Main', { name: 'onCreate', code: (c) => c.call('static', `${ID}.camera.Photo.take`).end() })]);
    const camera = inner([part('activity', '.camera.Photo')], [screen('camera.Photo', { name: 'take', isStatic: true, code: (c) => c.call('static', 'android.hardware.Camera.open', ['android.hardware.Camera']).end() })]);
    const machine = inner([], [], [{ name: 'lib/arm64-v8a/libsmall.so', data: Buffer.from('x') }]);
    for (const isStored of [true, false]) {
      const p = await read(zipOf([{ name: 'split_camera.apk', data: camera, isStored }, { name: 'base.apk', data: base, isStored }, { name: 'split_config.arm64_v8a.apk', data: machine, isStored }, { name: 'split_config.xxhdpi.apk', data: inner([], [], [{ name: 'res/x.png', data: Buffer.from('x') }]), isStored }]));
      assert.ok(links(p).has('Photo.take calls Camera.open'), 'the code of a feature');
      assert.deepEqual(ofKind(p, 'android-component').map((c) => c.className).sort(), [`${ID}.Main`, `${ID}.camera.Photo`]);
      assert.ok(p.nodes.some((n) => n.id === 'file:lib/arm64-v8a/libsmall.so'));
      assert.ok(p.analysis.limitations.some((l) => l === 'The app came in 3 parts, which were read as one: base.apk, split_camera.apk, split_config.arm64_v8a.apk.'));
      assert.ok(p.contents!.some((f) => f.path === 'split_camera.apk/classes.dex'));
    }
  });
});

describe('Kotlin’s functions of a class rather than of an object', () => {
  const made = ['android.content.Intent', 'android.content.Context'];
  const intentFor = (type: string) => (c: import('./helpers/small-app.js').Code) => c.make(0, 'android.content.Intent').classOf(1, type).call('direct', 'android.content.Intent.<init>', ['void', 'android.content.Context', 'java.lang.Class'], 0, 11, 1).end();
  /** What Kotlin makes of `companion object { … }`: a class of its own, and one of it that the class makes when it's first used. */
  const withCompanion = (name: string, called: string, methods: SmallClass['methods'] & object[]): SmallClass[] => [
    { name: `${ID}.${name}`, base: 'android.app.Activity', methods: [{ name: '<clinit>', isStatic: true, code: (c) => c.make(0, `${ID}.${name}$${called}`).call('direct', `${ID}.${name}$${called}.<init>`, ['void'], 0).end() }] },
    { name: `${ID}.${name}$${called}`, methods: [{ name: '<init>', code: (c) => c.call('direct', 'java.lang.Object.<init>', ['void'], 11).end() }, ...methods] },
  ];

  it('are the class’s own, and not its set-up’s', async () => {
    const p = await look([
      ...withCompanion('Notes', 'Companion', [{ name: 'takePhoto', code: (c) => c.call('static', 'android.hardware.Camera.open', ['android.hardware.Camera']).end() }]),
      ...withCompanion('State', 'CREATOR', [{ name: 'fromActivity', code: (c) => c.call('virtual', 'android.content.ClipboardManager.getPrimaryClip', ['android.content.ClipData'], 0).end() }]),
      screen('Main', { name: 'onCreate', code: (c) => c.fixed(0, `${ID}.Notes.Companion`, `${ID}.Notes$Companion`).call('virtual', `${ID}.Notes$Companion.takePhoto`, ['void'], 0).call('virtual', `${ID}.State$CREATOR.fromActivity`, ['void'], 0).end() }),
    ]);
    const all = [...links(p).keys()];
    for (const l of ['Main.onCreate calls Notes.takePhoto', 'Notes.takePhoto calls Camera.open', 'Main.onCreate calls State.fromActivity', 'State.fromActivity calls ClipboardManager.getPrimaryClip']) assert.ok(all.includes(l), l);
    assert.deepEqual(all.filter((l) => l.includes('<clinit>')), [], 'no code calls a set-up, and it does nothing itself');
  });

  it('or Java’s, that make the request to open their own class, open it for whoever calls them', async () => {
    const p = await look([
      ...withCompanion('Settings', 'Companion', [{ name: 'newIntent', proto: made, code: intentFor(`${ID}.Settings`) }]),
      { name: `${ID}.Sync`, base: 'android.app.Service', methods: [{ name: 'request', isStatic: true, proto: made, code: intentFor(`${ID}.Sync`) }, { name: 'start', isStatic: true, proto: ['void', 'android.content.Context'], code: (c) => c.call('static', `${ID}.Sync.request`, made, 11).result(0).call('virtual', 'android.content.Context.startService', ['android.content.ComponentName', 'android.content.Intent'], 11, 0).end() }] },
      screen('Main', { name: 'onCreate', code: (c) => c.call('virtual', `${ID}.Settings$Companion.newIntent`, made, 0, 11).result(1).call('virtual', 'android.app.Activity.startActivity', ['void', 'android.content.Intent'], 11, 1).call('static', `${ID}.Sync.start`, ['void', 'android.content.Context'], 11).end() }),
    ], [part('activity', '.Settings'), part('service', '.Sync')]);
    const opens = [...links(p)].filter(([l]) => l.includes(' invokes ')).map(([l, e]) => `${l} by ${e.details.mechanism}`).sort();
    assert.deepEqual(opens, ['Main.onCreate invokes Settings by newIntent', 'Main.onCreate invokes Sync by start']);
  });
});

describe('a table', () => {
  it('that a helper makes is in the database of whoever hands that over', async () => {
    const db = 'android.database.sqlite.SQLiteDatabase', make = ['void', db];
    const p = await look([
      { name: `${ID}.Db`, base: 'android.database.sqlite.SQLiteOpenHelper', methods: [
        { name: '<init>', code: (c) => c.text(0, 'notes.db').number(1, 0).number(2, 1).call('direct', 'android.database.sqlite.SQLiteOpenHelper.<init>', ['void', 'android.content.Context', 'java.lang.String', 'android.database.sqlite.SQLiteDatabase$CursorFactory', 'int'], 11, 1, 0, 1, 2).end() },
        { name: 'onCreate', proto: make, code: (c) => c.text(0, 'CREATE TABLE notes (id INTEGER)').call('virtual', `${db}.execSQL`, ['void', 'java.lang.String'], 11, 0).call('static', `${ID}.Settings.createTable`, make, 11).end() },
      ] },
      { name: `${ID}.Settings`, methods: [{ name: 'createTable', isStatic: true, proto: make, code: (c) => c.text(0, 'CREATE TABLE settings (name TEXT)').call('virtual', `${db}.execSQL`, ['void', 'java.lang.String'], 11, 0).end() }] },
      screen('Main', { name: 'onCreate', code: (c) => c.make(0, `${ID}.Db`).call('direct', `${ID}.Db.<init>`, ['void'], 0).call('virtual', `${ID}.Db.getWritableDatabase`, [db], 0).end() }),
    ]);
    assert.deepEqual(ofKind(p, 'storage').map((s) => [s.name, [...s.tables ?? []].sort()]), [['notes.db', ['notes', 'settings']]]);
  });
});
