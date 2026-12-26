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
    assert.deepEqual(steps(anatomy, 'How it uses the camera'), ['MainActivity.onCreate() calls PhotoTaker.take()', 'PhotoTaker.take() calls Camera.startPreview() @PhotoTaker.java:7', 'Android asks the user first: camera @AndroidManifest.xml']);
    assert.deepEqual(steps(anatomy, 'Opening the app'), ['Tapping the icon opens MainActivity @AndroidManifest.xml', 'From there it can open or start SettingsActivity and SyncService']);
    assert.match(said(anatomy), /^It’s written in Java\.\nIt opens with MainActivity, which can lead to SettingsActivity and SyncService\.\nIt’s made of two screens, one part of a screen and one service\.\nIt has code that uses the camera, finds out where the phone is and uses the clipboard\.\nIt brings along code for ads and tracking: Adjust\./u);
    assert.deepEqual(rows(anatomy, 'Two screens'), ['MainActivity: opens first', 'SettingsActivity: “Your settings”']);
    assert.deepEqual(rows(anatomy, 'Your data and sensors'), ['Camera', 'Location', 'Clipboard']);
    assert.deepEqual(rows(anatomy, 'Ads and tracking'), ['Adjust: measures how the app is used']);
    assert.ok(rows(anatomy, 'Stored data')!.includes('field-notes.db: database with two tables'));
    assert.equal(cards(anatomy).get('FieldNotes')!.note, 'runs first, before any part of the app does');
    const lines = wires(anatomy);
    for (const [line, sure] of [['MainActivity → Camera', 'observed'], ['Camera → camera', 'inferred'], ['SettingsActivity → LookFragment', 'inferred'], ['MainActivity → NotesStore', 'observed'], ['SyncService → sync.example.com/v1/', 'observed']] as const) assert.equal(lines.get(line), sure, line);
    // The helper classes are in the path. On the map, a line leads straight from the screen.
    assert.ok(![...lines.keys()].some((l) => l.startsWith('PhotoTaker')));
  });

  it('is told by what it does when its names are cut', async () => {
    const { anatomy } = await draw(await look('field-notes/field-notes.cut.apk'));
    assert.doesNotMatch(said(anatomy), /written in/u);
    assert.match(said(anatomy), /It opens with MainActivity, which can lead to SyncService and SettingsActivity\.\n.*\nIt has code that uses the camera, finds out where the phone is and uses the clipboard\./u);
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

  it('owns up when the app’s own code is somewhere else', async () => {
    const p = await look('field-notes/field-notes.apk');
    const { anatomy } = await draw({ ...p, target: { ...p.target, madeWith: 'Flutter' } });
    assert.match(said(anatomy), /^It was made with Flutter\. Its own code is compiled Dart code in libapp\.so, which isn’t on this map: what’s here is the Android side of it\./u);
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
    assert.deepEqual([words('android.hardware.Camera.open'), words('Adjust'), words('Retrofit')], ['An app calls it when it uses the camera.', 'An app has it when it measures how the app is used.', null]);
    assert.deepEqual([nativeFileWords('libflutter.so'), nativeFileWords('libfieldnotes.so'), nativeFileWords('libsqlcipher.so')], ['Flutter', null, 'an encrypted database']);
    assert.deepEqual(['androidx.fragment.app.Fragment', 'androidx.preference.PreferenceFragmentCompat', 'com.google.android.material.bottomsheet.BottomSheetDialogFragment', 'androidx.work.CoroutineWorker', 'androidx.recyclerview.widget.RecyclerView', 'java.lang.Object', null].map((b) => androidRole(b)?.many ?? null), ['parts of screens', 'parts of screens', 'pop-ups', 'kinds of planned work', 'controls of its own', null, null]);
  });
});
