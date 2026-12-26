// Android apps read by this site alone, drawn: our samples from their APKs, and a big app's troubles made small.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { lookAtApp } from '@rea-studio/rea-adapter/look';
import type { StudioProject } from '@rea-studio/schema';
import { plainText, purposeOf, type Anatomy } from '../src/index.js';
import { ANDROID_FEATURES, androidRole, LIBRARY_KINDS, nativeFileWords } from '../src/names/android-parts.js';
import { draw } from './apps.js';

const at = (path: string) => new URL(`../../../../${path}`, import.meta.url);
const look = async (path: string): Promise<StudioProject> => { const b = new Uint8Array(readFileSync(at(`fixtures/sample-apps/${path}`))); return (await lookAtApp({ size: b.length, read: async (from, n) => b.slice(from, from + n) }, { name: path.split('/').pop()!, sha256: 'a'.repeat(64) }))!; };
const said = (a: Anatomy) => a.summary.map(plainText).join('\n');
const cards = (a: Anatomy) => new Map(a.lanes.flatMap((l) => l.cards).map((c) => [c.title, c]));
const rows = (a: Anatomy, title: string) => cards(a).get(title)?.rows.map((r) => (r.detail ? `${r.label}: ${r.detail}` : r.label));
const wires = (a: Anatomy) => { const label = new Map(a.lanes.flatMap((l) => l.cards).flatMap((c) => [[c.id, c.title], ...c.rows.map((r) => [r.id, r.label])] as [string, string][])); return new Map(a.wires.map((w) => [`${label.get(w.from)} → ${label.get(w.to)}`, w.certainty])); };
const steps = (a: Anatomy, title: string) => a.paths.find((p) => p.title === title)?.steps.map((s) => `${plainText(s.text)}${s.where ? ` @${s.where}` : ''}`);

describe('an Android app read by this site', () => {
  it('says which screen’s code gets to the camera, by which functions, and what Android has to say about it', async () => {
    const { anatomy } = await draw(await look('field-notes/field-notes.apk'));
    assert.deepEqual(steps(anatomy, 'How it uses the camera'), ['After a tap, code in MainActivity.onCreate() calls PhotoTaker.take()', 'PhotoTaker.take() calls Camera.startPreview() @PhotoTaker.java:7', 'Android asks the user first: camera @AndroidManifest.xml'], 'not when the screen opens: the button’s code only runs once it’s pressed');
    assert.deepEqual(steps(anatomy, 'Opening the app'), ['FieldNotes runs before any screen does @AndroidManifest.xml', 'FieldNotes stores data in first-run @FieldNotes.java:14', 'FieldNotes calls Adjust, which measures how the app is used @FieldNotes.java:13', 'Tapping the icon opens MainActivity @AndroidManifest.xml', 'From there it can open or start SettingsActivity and SyncService']);
    // What people come for stands first, and what wasn't found is said as well.
    assert.match(said(anatomy), /^It has code that uses the camera, finds out where the phone is and uses the clipboard\.\nOn the Android side no code was found that uses the microphone or the contacts\.\nIt brings along code for ads and tracking: Adjust\.\nIt asks for three permissions\..*\nIts Android side is written in Java\. It also has machine code that no library known to this site brings: libfieldnotes\.so\.\nIt opens with MainActivity, which can lead to SettingsActivity and SyncService\.\nIt’s made of two screens, one part of a screen and one service\. One more part came with libraries\.\nAny other app can start one part of it: AdjustReceiver, for example to hear where the app was installed from\./u);
    assert.equal(steps(anatomy, 'How it uses the clipboard')!.at(-1), 'It takes no permission. Since Android 12, a short notice shows when an app reads what another one copied');
    assert.deepEqual(anatomy.paths.map((p) => p.title), ['Opening the app', 'How it uses the camera', 'How it finds out where the phone is', 'How it uses the clipboard']);
    assert.deepEqual(anatomy.phone.filter((u) => u.personal).map((u) => [u.id, u.standing, u.permissions.length, u.parts[0]!.split('.').at(-1)]), [['camera', 'can', 1, 'MainActivity'], ['location', 'can', 1, 'MainActivity'], ['clipboard', 'can', 0, 'SettingsActivity']]);
    assert.deepEqual(rows(anatomy, 'Two screens'), ['MainActivity: opens first', 'SettingsActivity: “Your settings”']);
    assert.deepEqual(rows(anatomy, 'Your data and sensors'), ['Camera', 'Location', 'Clipboard']);
    assert.deepEqual(rows(anatomy, 'Ads and tracking'), ['Adjust: measures how the app is used']);
    assert.ok(rows(anatomy, 'Stored data')!.includes('field-notes.db: database with two tables'));
    assert.equal(cards(anatomy).get('FieldNotes')!.note, 'runs before any screen, service or receiver');
    const lines = wires(anatomy);
    for (const [line, sure] of [['MainActivity → Camera', 'observed'], ['Camera → camera', 'inferred'], ['SettingsActivity → LookFragment', 'inferred'], ['MainActivity → NotesStore', 'observed'], ['FieldNotes → Adjust', 'observed'], ['SyncService → sync.example.com/v1/', 'observed']] as const) assert.equal(lines.get(line), sure, line);
    // The helper classes are in the path. On the map, a line leads straight from the screen.
    assert.ok(![...lines.keys()].some((l) => l.startsWith('PhotoTaker')));
  });

  it('is told by what it does when its names are cut', async () => {
    const { anatomy } = await draw(await look('field-notes/field-notes.cut.apk'));
    assert.doesNotMatch(said(anatomy), /written in/u);
    assert.match(said(anatomy), /^It has code that uses the camera, finds out where the phone is and uses the clipboard\.\n(?:.*\n)+It opens with MainActivity, which can lead to SyncService and SettingsActivity\./u);
    assert.ok(rows(anatomy, 'Two other classes')!.some((r) => r === '2 with cut names'));
    assert.equal(wires(anatomy).get('MainActivity → Camera'), 'inferred');
  });

  it('says less than it knows where the way is long or runs through a crossing', async () => {
    const p = await look('field-notes/field-notes.apk');
    const last = p.nodes.find((n) => n.id === 'code:com.reaforweb.fieldnotes.Places#last')!;
    // Eight functions between the page's `share` and the location.
    const chain = Array.from({ length: 8 }, (_, i) => ({ ...last, id: `far ${i}`, name: `step${i}`, label: `Places.step${i}` }));
    const share = 'code:com.reaforweb.fieldnotes.MainActivity#share';
    const old = p.edges.find((e) => e.source === share && e.target === last.id)!;
    const ids = [share, ...chain.map((c) => c.id), last.id];
    const far: StudioProject = { ...p, nodes: [...p.nodes, ...chain], edges: [...p.edges.filter((e) => e !== old), ...ids.slice(1).map((id, i) => ({ ...old, id: `way ${i}`, source: ids[i]!, target: id }))] };
    const { anatomy } = await draw(far);
    assert.deepEqual(steps(anatomy, 'How it finds out where the phone is')!.slice(0, 2), ['MainActivity gets there from MainActivity.share(), through eight more functions', 'Places.last() calls LocationManager.getLastKnownLocation() @Places.java:14']);
  });

  it('accuses an app of nothing that it can’t do, or only names', async () => {
    const p = await look('field-notes/field-notes.apk');
    const { anatomy, ix } = await draw({ ...p, nodes: p.nodes.map((n) => (n.kind === 'android-permission' ? { ...n, name: 'android.permission.VIBRATE' } : n)) });
    assert.match(said(anatomy), /^It has code that uses the clipboard\.\nThere’s also code in it that uses the camera and finds out where the phone is, but the app doesn’t ask for the permission that takes, so Android won’t let it\.\nOn the Android side no code was found that uses the microphone or the contacts\./u, 'nothing with a row on the map is said to be missing');
    assert.deepEqual(rows(anatomy, 'Your data and sensors'), ['Camera: not without a permission', 'Location: not without a permission', 'Clipboard']);
    assert.match(purposeOf(ix, p.nodes.find((n) => n.label === 'android.hardware.Camera.open')!)!, /This one doesn’t ask for the permission that takes, so Android refuses it\./u);
    // The calendar's address, for a tap on a date to open the calendar's own app.
    const place: StudioProject['nodes'][number] = { ...p.nodes.find((n) => n.kind === 'external-member')!, id: 'use:calendar', label: 'android.provider.CalendarContract.CONTENT_URI', kind: 'external-member', declaringType: 'android.provider.CalendarContract', name: 'CONTENT_URI', parameterTypes: [], returnType: null, feature: 'calendar' };
    const link = p.edges.find((e) => e.target === 'use:android.content.ClipboardManager.getPrimaryClip')!;
    const naming = (relation: 'references' | 'calls') => ({ ...p, nodes: [...p.nodes, place], edges: [...p.edges, { ...link, id: 'names', target: place.id, relation }] });
    const named = await draw(naming('references'));
    assert.doesNotMatch(said(named.anatomy), /calendar/u);
    assert.ok(rows(named.anatomy, 'Your data and sensors')!.includes('Calendar: only named'));
    assert.match(purposeOf(named.ix, place)!, /The code names it, and wasn’t seen reading it\. Without a permission, an app can only hand such an address to another one/u);
    assert.ok(rows((await draw(naming('calls'))).anatomy, 'Your data and sensors')!.includes('Calendar: not without a permission'));
  });

  it('says of each function whether Android asks, not of the whole group it belongs to', async () => {
    const p = await look('field-notes/field-notes.apk');
    const old = p.nodes.find((n) => n.label === 'android.hardware.Camera.startPreview')!;
    const told = async (declaringType: string, name: string, feature: string) => (await draw({ ...p, nodes: p.nodes.map((n) => (n === old ? { ...old, kind: 'external-member', declaringType, name, parameterTypes: [], returnType: null, feature } as typeof old : n.kind === 'android-permission' && n.name.endsWith('CAMERA') ? { ...n, name: 'android.permission.READ_PHONE_STATE' } : n)) })).anatomy.paths.find((x) => x.id === `use:${feature}`)!.steps.at(-1)!;
    assert.equal(plainText((await told('android.provider.Settings.Secure', 'ANDROID_ID', 'phone-id')).text), 'It takes no permission, so Android doesn’t ask the user');
    assert.equal(plainText((await told('android.telephony.TelephonyManager', 'getImei', 'phone-id')).text), 'Android asks the user first: phone status and identity');
    assert.equal(plainText((await told('android.accounts.AccountManager', 'getAuthToken', 'accounts')).text), 'The user is asked before the app gets into an account for the first time');
    assert.equal(plainText((await told('android.media.projection.MediaProjection', 'createVirtualDisplay', 'screen-recording')).text), 'Android asks the user before a recording starts');
  });

  it('says little of what it didn’t find when the app’s own code is somewhere else', async () => {
    const p = await look('field-notes/field-notes.apk');
    const { anatomy } = await draw({ ...p, target: { ...p.target, madeWith: 'Unity' }, nodes: p.nodes.filter((n) => !(n.kind === 'external-member' && n.feature === 'microphone')) });
    assert.match(said(anatomy), /\nOn the Android side no code was found that uses /u);
  });

  it('tells what a part listens for and hands over as that, and only what’s sure when it wakes for several things', async () => {
    const p = await look('field-notes/field-notes.apk');
    const member = p.nodes.find((n) => n.kind === 'external-member')!;
    const make = (name: string, feature: string): StudioProject['nodes'][number] => ({ ...member, id: `${feature}:${name}`, label: name, kind: 'external-member', declaringType: null, name, parameterTypes: [], returnType: null, feature }) as typeof member;
    const main = p.nodes.find((n) => n.kind === 'managed-method' && n.declaringType.endsWith('.MainActivity') && n.name === 'onCreate')!;
    const link = p.edges.find((e) => e.source === main.id && e.relation === 'calls')!;
    const to = (target: string) => ({ ...link, id: `x ${target}`, target, details: {} });
    const own = p.nodes.filter((n) => n.kind !== 'external-member' && n.kind !== 'storage' && n.kind !== 'endpoint' && !(n.kind === 'package' && n.id.startsWith('library')));
    const kept = new Set(own.map((n) => n.id));
    const { anatomy } = await draw({ ...p, nodes: [...own, make('android.intent.action.SCREEN_OFF', 'events'), make('android.intent.action.DIAL', 'handoffs')], edges: [...p.edges.filter((e) => kept.has(e.source) && kept.has(e.target) && e.relation !== 'invokes'), to('events:android.intent.action.SCREEN_OFF'), to('handoffs:android.intent.action.DIAL')] });
    const steps = anatomy.paths.find((x) => x.title === 'Opening the app')!.steps.map((s) => plainText(s.text)).join('\n');
    assert.match(steps, /starts to listen for when /u);
    assert.match(steps, /asks another app to /u);
    assert.doesNotMatch(steps, /connects with/u);

    const other = p.nodes.find((n) => n.kind === 'android-component' && n.componentType === 'receiver')!;
    const waker = { ...other, id: 'part:boot', label: 'BootReceiver', className: 'com.reaforweb.fieldnotes.BootReceiver' } as Extract<typeof other, { kind: 'android-component' }>;
    const opened = p.nodes.find((n) => n.kind === 'android-component' && n.componentType === 'service')!;
    const starts = async (intentActions: string[]) => {
      const method: StudioProject['nodes'][number] = { ...main, id: 'waker', declaringType: waker.className, name: 'onReceive', label: 'onReceive' } as typeof main;
      const drawn = await draw({ ...p, nodes: [...p.nodes, { ...waker, intentActions }, method], edges: [...p.edges, { ...link, id: 'has', source: waker.id, target: 'waker', relation: 'contains', details: {} }, { ...link, id: 'starts', source: 'waker', target: opened.id, relation: 'invokes', details: {} }] });
      return drawn.anatomy.paths.find((x) => x.id.startsWith('wake:') && x.id.endsWith('part:boot'))?.steps.map((s) => plainText(s.text)).slice(1, 2)[0];
    };
    assert.match((await starts(['android.intent.action.BOOT_COMPLETED']))!, /starts SyncService$/u);
    assert.match((await starts(['android.intent.action.BOOT_COMPLETED', 'android.intent.action.USER_INITIALIZE']))!, /^From there it can start SyncService$/u, 'which of the two it does that for isn’t known');
  });

  it('counts what wakes several parts at once as one path, and many ways in from pages as one card', async () => {
    const p = await look('field-notes/field-notes.apk');
    const boot = (n: StudioProject['nodes'][number]) => (n.kind === 'android-component' && !n.launcher && n.componentType !== 'activity' ? { ...n, intentActions: ['android.intent.action.BOOT_COMPLETED'] } : n);
    const bridge = p.nodes.find((n) => n.kind === 'bridge-api')!;
    const { anatomy } = await draw({ ...p, nodes: [...p.nodes.map(boot), ...[1, 2, 3].map((i) => ({ ...bridge, id: `bridge ${i}`, apiKey: `Page${i}` }) as typeof bridge)] });
    assert.deepEqual(steps(anatomy, 'When the phone starts'), ['The system wakes SyncService and AdjustReceiver @AndroidManifest.xml', 'SyncService mentions https://sync.example.com/v1/ @SyncService.java:12']);
    assert.equal(anatomy.paths.filter((x) => x.title === 'When the phone starts').length, 1);
    assert.deepEqual(rows(anatomy, 'Open to web pages'), ['window.FieldNotes: one function', 'window.Page1: one function', 'window.Page2: one function', 'window.Page3: one function']);
  });

  it('owns up when the app’s own code is somewhere else', async () => {
    const p = await look('field-notes/field-notes.apk');
    const { anatomy } = await draw({ ...p, target: { ...p.target, madeWith: 'Flutter' } });
    assert.match(said(anatomy), /^It was made with Flutter\. Its own code is compiled Dart code in libapp\.so\. It isn’t on this map: what’s here is the Android side of it\./u);
  });

  it('has words for every feature and library that the reader knows', async () => {
    const source = (file: string) => readFileSync(at(`packages/rea-adapter/src/look/${file}`), 'utf8');
    const features = source('android-features.ts');
    const known = new Set([...features.matchAll(/^([a-z][a-z-]+)$/gmu), ...features.matchAll(/^([a-z][a-z-]+): android\./gmu), ...features.matchAll(/^ {2}\['([a-z-]+)', \//gmu)].map((m) => m[1]!));
    assert.ok(known.size > 50);
    assert.deepEqual([...known].filter((f) => !ANDROID_FEATURES[f]), []);
    assert.deepEqual(Object.keys(ANDROID_FEATURES).filter((f) => !known.has(f)), []);
    const libraries = new Set([...source('android-libraries.ts').matchAll(/^([^:\n/]+): [\w$]/gmu)].map((m) => m[1]!));
    assert.deepEqual(Object.values(LIBRARY_KINDS).flatMap((k) => k.names.split('|')).filter((n) => !libraries.has(n)), []);
    const { ix, project } = await draw(await look('field-notes/field-notes.apk'));
    const words = (label: string) => purposeOf(ix, project.nodes.find((n) => n.label === label)!);
    assert.deepEqual([words('android.hardware.Camera.open'), words('Adjust'), words('Retrofit')], ['An app calls it when it uses the camera.', 'It’s a tracker: an app has it when it measures how it’s used.', null]);
    assert.deepEqual([nativeFileWords('libflutter.so'), nativeFileWords('libfieldnotes.so'), nativeFileWords('libsqlcipher.so')], ['Flutter', null, 'an encrypted database']);
    assert.deepEqual(['androidx.fragment.app.Fragment', 'androidx.preference.PreferenceFragmentCompat', 'com.google.android.material.bottomsheet.BottomSheetDialogFragment', 'androidx.work.CoroutineWorker', 'androidx.recyclerview.widget.RecyclerView', 'java.lang.Object', null].map((b) => androidRole(b)?.many ?? null), ['parts of screens', 'parts of screens', 'pop-ups', 'kinds of planned work', 'controls of its own', null, null]);
  });
});
