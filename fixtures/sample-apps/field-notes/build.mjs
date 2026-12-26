// Builds field-notes.apk, field-notes.cut.apk with its names cut, and field-notes.aab for Google Play, without Gradle. Needs the Android SDK (build-tools
// 36.0.0, platform android-36) and a JDK: node build.mjs [path to the JDK]. The apps are only ever read. They aren't
// signed, so no phone would install them.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const sdk = process.env.ANDROID_HOME ?? join(process.env.LOCALAPPDATA ?? process.env.HOME, 'Android/Sdk');
const jdk = process.argv[2] ?? process.env.JAVA_HOME ?? 'C:/Program Files/Android/Android Studio/jbr';
const [tools, platform] = [join(sdk, 'build-tools/36.0.0'), join(sdk, 'platforms/android-36/android.jar')];
const out = join(here, 'out');
const run = (tool, ...args) => execFileSync(tool, args, { cwd: here, stdio: ['ignore', 'inherit', 'inherit'] });
const files = (folder, end) => readdirSync(join(here, folder), { recursive: true }).map((f) => join(here, folder, String(f))).filter((f) => f.endsWith(end) && statSync(f).isFile());
rmSync(out, { recursive: true, force: true });
for (const d of ['gen', 'classes', 'plain', 'cut', 'lib/arm64-v8a']) mkdirSync(join(out, d), { recursive: true });
// Only a name: what's in it is no machine code.
writeFileSync(join(out, 'lib/arm64-v8a/libfieldnotes.so'), 'not really a library');

run(join(tools, 'aapt2'), 'compile', '--dir', 'res', '-o', 'out/res.zip');
run(join(tools, 'aapt2'), 'link', '-o', 'out/base.apk', '-I', platform, '--manifest', 'AndroidManifest.xml', '-A', 'assets', '--java', 'out/gen', '--min-sdk-version', '24', '--target-sdk-version', '36', 'out/res.zip');
run(join(tools, 'aapt2'), 'link', '--proto-format', '-o', 'out/proto.apk', '-I', platform, '--manifest', 'AndroidManifest.xml', '--min-sdk-version', '24', '--target-sdk-version', '36', 'out/res.zip');
run(join(jdk, 'bin/javac'), '--release', '11', '-Xlint:-options', '-classpath', platform, '-d', 'out/classes', ...files('src', '.java'), ...files('out/gen', '.java'));
const java = (main, ...args) => run(join(jdk, 'bin/java'), '-cp', join(tools, 'lib/d8.jar'), main, ...args);
java('com.android.tools.r8.D8', '--release', '--min-api', '24', '--lib', platform, '--output', 'out/plain', ...files('out/classes', '.class'));
writeFileSync(join(out, 'rules.txt'), `-keep class com.reaforweb.fieldnotes.FieldNotes { <init>(); }
-keep class * extends android.app.Activity { <init>(); }
-keep class * extends android.app.Service { <init>(); }
-keep class * extends android.app.Fragment { <init>(); }
-keep class * extends android.content.BroadcastReceiver { <init>(); }
-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }
-keepattributes RuntimeVisibleAnnotations
-repackageclasses ''
`);
java('com.android.tools.r8.R8', '--release', '--min-api', '24', '--lib', platform, '--pg-conf', 'out/rules.txt', '--output', 'out/cut', ...files('out/classes', '.class'));

// A ZIP with every file packed the same way each time, so that the same sources give the same app.
const { deflateRawSync, inflateRawSync, crc32 } = await import('node:zlib');
const { readFileSync } = await import('node:fs');
function unzip(bytes) {
  const all = [];
  let at = bytes.readUInt32LE(bytes.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1')) + 16);
  while (bytes.readUInt32LE(at) === 0x02014b50) {
    const [method, packed, name, extra, note, from] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 20), bytes.readUInt16LE(at + 28), bytes.readUInt16LE(at + 30), bytes.readUInt16LE(at + 32), bytes.readUInt32LE(at + 42)];
    const start = from + 30 + bytes.readUInt16LE(from + 26) + bytes.readUInt16LE(from + 28);
    const body = bytes.subarray(start, start + packed);
    all.push([bytes.toString('utf8', at + 46, at + 46 + name), method ? inflateRawSync(body) : body]);
    at += 46 + name + extra + note;
  }
  return all;
}
function zip(entries) {
  const parts = [], list = [];
  let at = 0;
  for (const [name, body] of entries.sort(([a], [b]) => (a < b ? -1 : 1))) {
    const [packed, title] = [deflateRawSync(body, { level: 9 }), Buffer.from(name)];
    const head = Buffer.alloc(30);
    [[0x04034b50, 0], [crc32(body), 14], [packed.length, 18], [body.length, 22]].forEach(([n, p]) => head.writeUInt32LE(n, p));
    [[20, 4], [8, 8], [0x21, 12], [title.length, 26]].forEach(([n, p]) => head.writeUInt16LE(n, p));
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20, 4);
    head.copy(entry, 6, 4, 30);
    entry.writeUInt32LE(at, 42);
    parts.push(head, title, packed);
    list.push(entry, title);
    at += 30 + title.length + packed.length;
  }
  const names = Buffer.concat(list), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  [[entries.length, 8], [entries.length, 10]].forEach(([n, p]) => end.writeUInt16LE(n, p));
  [[names.length, 12], [at, 16]].forEach(([n, p]) => end.writeUInt32LE(n, p));
  return Buffer.concat([...parts, names, end]);
}
const base = unzip(readFileSync(join(out, 'base.apk')));
const native = ['lib/arm64-v8a/libfieldnotes.so', readFileSync(join(out, 'lib/arm64-v8a/libfieldnotes.so'))];
for (const [folder, file] of [['plain', 'field-notes.apk'], ['cut', 'field-notes.cut.apk']]) writeFileSync(join(here, file), zip([...base, native, ['classes.dex', readFileSync(join(out, folder, 'classes.dex'))]]));
// A bundle keeps the same things in other places, and its manifest and texts in another format.
const proto = new Map(unzip(readFileSync(join(out, 'proto.apk'))));
writeFileSync(join(here, 'field-notes.aab'), zip([
  ['BundleConfig.pb', Buffer.from([10, 0])], ['base/manifest/AndroidManifest.xml', proto.get('AndroidManifest.xml')], ['base/resources.pb', proto.get('resources.pb')], ['base/dex/classes.dex', readFileSync(join(out, 'plain/classes.dex'))],
  ...base.filter(([name]) => name.startsWith('assets/')).map(([name, body]) => [`base/${name}`, body]), [`base/${native[0]}`, native[1]],
]));
rmSync(out, { recursive: true, force: true });
