// What the manifest says about when a permission is asked for, who may use a component, and which links and files it
// opens. Binary Eye 1.75.5 is a real app; the short manifests below it are plain Android XML for cases it doesn't have.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { StudioNode } from '@rea-studio/schema';
import { manifestComponents, permissionLimits } from '../src/android-manifest.js';
import { toStudioProject } from '../src/index.js';

const samples = new URL('../../../../fixtures/samples/', import.meta.url);
const load = (name: string) => JSON.parse(readFileSync(new URL(name, samples), 'utf8')) as { inspect_android_package: { normalized_result: { manifest: { text?: string } } } };
const of = <K extends StudioNode['kind']>(raw: unknown, kind: K) =>
  toStudioProject(raw, { reaVersion: '7.2.0' }).nodes.filter((n): n is Extract<StudioNode, { kind: K }> => n.kind === kind);

describe('Binary Eye’s manifest', () => {
  const raw = load('binaryeye-1.75.5.rea-6.4.0.json');

  it('says until which Android version a permission is asked for', () => {
    const limits = of(raw, 'android-permission').filter((p) => p.maxSdkVersion !== null).map((p) => [p.label, p.maxSdkVersion]);
    assert.deepEqual(limits, [['ACCESS_FINE_LOCATION', 28], ['BLUETOOTH', 30], ['BLUETOOTH_ADMIN', 30], ['WRITE_EXTERNAL_STORAGE', 28]]);
    assert.equal(of(raw, 'android-permission').find((p) => p.label === 'CAMERA')?.maxSdkVersion, null);
  });

  it('says which permission a caller needs', () => {
    const needed = of(raw, 'android-component').filter((c) => c.permission !== null).map((c) => [c.label, c.permission]);
    assert.deepEqual(needed, [['ScanTileService', 'android.permission.BIND_QUICK_SETTINGS_TILE'], ['ProfileInstallReceiver', 'android.permission.DUMP']]);
  });

  it('says which links and files a screen opens', () => {
    const opens = of(raw, 'android-component').filter((c) => c.opens?.length).map((c) => [c.label, c.opens]);
    assert.deepEqual(opens, [
      ['CameraActivity', ['text/*', 'market://details', 'http://markusfisch.de', 'https://markusfisch.de', 'binaryeye://scan']],
      ['PickActivity', ['image/*']],
      ['EncodeActivity', ['http://markusfisch.de', 'https://markusfisch.de', 'binaryeye://encode']],
    ]);
  });

  it('claims nothing without the manifest', () => {
    const without = load('tiny-android.rea-7.2.0.json');
    assert.ok(of(without, 'android-permission').every((p) => p.maxSdkVersion === null));
    delete without.inspect_android_package.normalized_result.manifest.text;
    assert.ok(of(without, 'android-permission').length > 0);
    assert.ok(of(without, 'android-permission').every((p) => !('maxSdkVersion' in p)));
  });
});

describe('manifests with less common entries', () => {
  const component = (xml: string) => {
    const [first, ...others] = manifestComponents(xml, 'com.example');
    assert.ok(first && others.length === 0);
    return first;
  };
  const activity = (filters: string) => component(`<activity android:name=".A">${filters}</activity>`);

  it('takes the application’s permission where a component has none, and an empty one as none', () => {
    const app = (inner: string) => component(`<application android:label="x" android:permission="com.example.USE">${inner}</application>`).permission;
    assert.equal(app('<service android:name=".S"/>'), 'com.example.USE');
    assert.equal(app('<service android:name=".S" android:permission="com.example.OWN"/>'), 'com.example.OWN');
    assert.equal(app('<service android:name=".S" android:permission=""/>'), null);
    assert.equal(component('<service android:name=".S"/>').permission, null);
  });

  it('names no single permission for a provider that asks for different ones to read and to write', () => {
    const provider = (attrs: string) => component(`<provider android:name=".P" ${attrs}/>`);
    assert.equal(provider('android:permission="a.ALL"').permission, 'a.ALL');
    assert.equal(provider('android:readPermission="a.R" android:writePermission="a.R"').permission, 'a.R');
    assert.ok(!('permission' in provider('android:readPermission="a.R" android:writePermission="a.W"')));
    assert.ok(!('permission' in provider('android:readPermission="a.R"')), 'anyone can write');
  });

  it('adds what an alias opens to its screen, but not its permission', () => {
    const c = component(`
      <activity android:name=".A" android:permission="a.OWN"/>
      <activity-alias android:name=".B" android:targetActivity=".A" android:permission="a.ALIAS"><intent-filter><data android:mimeType="image/*"/></intent-filter></activity-alias>`);
    assert.deepEqual([c.permission, c.opens], ['a.OWN', ['image/*']]);
  });

  it('combines the schemes and hosts of one filter, and only of one filter', () => {
    const filter = '<intent-filter><data android:scheme="http"/><data android:scheme="https"/><data android:host="a.example" android:port="8080" android:pathPrefix="/x"/></intent-filter>';
    assert.deepEqual(activity(filter).opens, ['http://a.example:8080', 'https://a.example:8080']);
    assert.deepEqual(activity(`${filter}<intent-filter><data android:scheme="tel"/></intent-filter>`).opens, ['http://a.example:8080', 'https://a.example:8080', 'tel:']);
    assert.deepEqual(activity('<intent-filter><data android:host="a.example"/></intent-filter>').opens, [], 'a host alone opens nothing');
    assert.deepEqual(activity('<intent-filter/><intent-filter><data android:mimeType="text/plain"/><database/></intent-filter>').opens, ['text/plain']);
  });

  it('leaves out what the app only asks other apps about', () => {
    const xml = '<queries><intent><action android:name="android.intent.action.VIEW"/><data android:scheme="https"/></intent><provider android:authorities="x"/></queries><activity android:name=".A"/>';
    assert.deepEqual(component(xml).opens, []);
  });

  it('gives a permission no limit when it is also listed without one', () => {
    const limits = (xml: string) => Object.fromEntries(permissionLimits(xml));
    assert.deepEqual(limits('<uses-permission android:name="a.X" android:maxSdkVersion="28"/>'), { 'a.X': 28 });
    assert.deepEqual(limits('<uses-permission android:name="a.X" android:maxSdkVersion="28"/><uses-permission-sdk-23 android:name="a.X"/>'), { 'a.X': null });
    assert.deepEqual(limits('<uses-permission android:name="a.X" android:maxSdkVersion="28"/><uses-permission android:name="a.X" android:maxSdkVersion="30"/>'), { 'a.X': 30 });
    assert.deepEqual(limits('<uses-permission android:name="a.X" android:maxSdkVersion="@integer/max"/>'), { 'a.X': null });
    assert.deepEqual(limits('<uses-permission-group android:name="a.X" android:maxSdkVersion="28"/>'), {});
  });

  it('stays small and fast on a manifest made to be large', () => {
    const many = (n: number, make: (i: number) => string) => Array.from({ length: n }, (_, i) => make(i)).join('');
    const combined = activity(`<intent-filter>${many(2000, (i) => `<data android:scheme="s${i}" android:host="h${i}.example"/>`)}</intent-filter>`);
    assert.equal(combined.opens.length, 200);
    const aliases = many(1500, (i) => `<activity-alias android:name=".B${i}" android:targetActivity=".A"><intent-filter><data android:mimeType="t/${i}"/></intent-filter></activity-alias>`);
    assert.equal(component(`<activity android:name=".A"/>${aliases}`).opens.length, 200);
    const start = performance.now();
    assert.deepEqual(activity(many(100_000, () => '<intent-filter/>')).opens, []);
    assert.ok(performance.now() - start < 5000);
  });
});
