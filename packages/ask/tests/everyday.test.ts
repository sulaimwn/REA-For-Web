// Questions in everyday words, and the promise behind every ready-made answer: each name in it opens something on the map.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { StudioProject } from '@rea-studio/schema';
import { asarFiles, firstLook } from '@rea-studio/rea-adapter/first-look';
import { lookAtApp } from '@rea-studio/rea-adapter/look';
import { parseAnswer, readId, writeId, type AnswerBlock, type AnswerInline } from '../src/answer.js';
import { directAnswer } from '../src/direct.js';
import { idsFor, type AppIndex } from '../src/tools.js';
import { app, project } from './apps.js';

const samples = new URL('../../../../fixtures/', import.meta.url);
const look = async (path: string): Promise<StudioProject> => {
  const bytes = readFileSync(new URL(`sample-apps/${path}`, samples));
  const about = { name: path.split('/').pop()!, sha256: 'a'.repeat(64) };
  const read = async (at: number, n: number) => new Uint8Array(bytes.subarray(at, at + n));
  const made = path.endsWith('.asar') ? await firstLook(await asarFiles(async (at, n) => (at + n > bytes.length ? null : read(at, n))), { ...about, format: 'asar' }) : await lookAtApp({ size: bytes.length, read }, about);
  assert.ok(made, path);
  return made;
};
const nodesIn = (answer: string): string[] => {
  const ids: string[] = [];
  const inline = (list: AnswerInline[]): void => { for (const x of list) { if (x.type === 'node') ids.push(x.id); if ('children' in x) inline(x.children); } };
  const walk = (list: AnswerBlock[]): void => { for (const b of list) { if (b.type === 'quote') walk(b.blocks); else if (b.type === 'list') b.items.forEach(walk); else if (b.type === 'table') { b.head.forEach(inline); b.rows.flat().forEach(inline); } else if (b.type !== 'code') inline(b.children); } };
  walk(parseAnswer(answer));
  return ids;
};
const plain = (a: AppIndex, question: string) => { const answer = directAnswer(a, question)?.answer ?? null; return answer && answer.replace(/\[([^\]]*)\]\(node:[^)]*\)/gu, '$1'); };

describe('every name in a ready-made answer', () => {
  it('opens something, on the examples and on maps made in the browser', async () => {
    const maps: [string, StudioProject][] = [];
    for (const file of readdirSync(new URL('samples/', samples))) {
      if (file.endsWith('.studio.json')) maps.push([file, JSON.parse(readFileSync(new URL(`samples/${file}`, samples), 'utf8')) as StudioProject]);
      else if (/^(?:tiny-\w+(?:\.asar)?\.rea-7\.2\.0|binaryeye.*|jq.*windows.*|vscode.*|caprine.*)\.json$/u.test(file)) maps.push([file, project(file)]);
    }
    for (const path of ['tiny-electron.asar', 'tiny-android/tiny-notes.apk', 'field-notes/field-notes.apk', 'field-notes/field-notes.cut.apk', 'tiny-dotnet/TinyNotes.exe', 'tiny-native/tiny-notes.exe']) maps.push([path, await look(path)]);
    assert.ok(maps.length >= 14);
    let seen = 0;
    for (const [name, made] of maps) {
      const a = await app(made);
      for (const question of a.anatomy.questions) {
        const answer = directAnswer(a, question);
        assert.ok(answer, `${name}: “${question}” would go to a model`);
        for (const id of nodesIn(answer.answer)) { seen++; assert.ok(a.ix.byId.has(id), `${name}: “${question}” names ${id}, which is nowhere on the map`); }
      }
      // The same through the short ids that a model gets.
      const ids = idsFor(a);
      for (const n of made.nodes) {
        const answer = ids.restore(`See [this](node:${ids.short(n.id)}) and node:${ids.short(n.id)}.`);
        assert.deepEqual(nodesIn(answer), [n.id, n.id], `${name}: ${n.id}`);
        assert.ok(ids.shorten(answer).startsWith(`See [this](node:${ids.short(n.id)})`));
      }
    }
    assert.ok(seen > 300, String(seen));
  });

  it('is written so that no letter of an id can end the link', () => {
    for (const id of ['read:setting:local-storage dateFormat', 'library:System.IO.File.WriteAllText(string, string)', 'code:a#<init>', 'address:GET /weather/{place}/today', '100%0041 “quoted” 🌿', "it's_*here*"]) {
      assert.match(writeId(id), /^[\w.:%-]+$/u);
      assert.equal(readId(writeId(id)), id);
      assert.deepEqual(nodesIn(`**[name](node:${writeId(id)})**, node:${writeId(id)}`), [id, id]);
    }
    assert.equal(writeId('jag_node_00aa'), 'jag_node_00aa', 'REA’s own ids stay as they are');
  });
});

describe('an everyday question about an Android app', () => {
  it('is answered from the map', async () => {
    const a = await app(await look('field-notes/field-notes.apk'));
    assert.match(plain(a, 'Does it have trackers?')!, /^It brings along a library for ads or tracking:\n\n- Adjust measures how the app is used\. Called by FieldNotes\.onCreate/u);
    for (const question of ['What does it do with my camera?', 'when does it use the camera', 'How it uses the camera']) {
      assert.match(plain(a, question)!, /After a tap, code in MainActivity\.onCreate\(\) calls PhotoTaker\.take\(\)\.\n2\. PhotoTaker\.take\(\) calls Camera\.\w+\(\)/u, question);
      assert.equal(directAnswer(a, question)!.path, 'use:camera');
    }
    assert.match(plain(a, 'Can it read my contacts?')!, /no code was found that uses the contacts\./u);
    assert.match(plain(a, 'Does it listen to me?')!, /no code was found that uses the microphone\./u);
    assert.match(plain(a, 'Does it send my data to anyone?')!, /sync\.example\.com/u);
    assert.match(plain(a, 'What permissions does it ask for?')!, /- camera: MainActivity uses the camera\n- precise location, up to Android 11: MainActivity finds out where the phone is/u);
    assert.match(plain(a, 'What does it store?')!, /field-notes\.db: opened by/u);
    for (const deeper of ['Is it safe?', 'Why does it use the camera?', 'What does PhotoTaker.take() do with the camera?', 'Compare its camera code with the location code', 'Tell me everything about how the camera screen is laid out, which buttons it has and what each of them does']) assert.equal(directAnswer(a, deeper), null, deeper);
  });

  it('says so when Android wouldn’t let it, or nothing is there', async () => {
    const made = await look('field-notes/field-notes.apk');
    made.nodes = made.nodes.filter((n) => n.kind !== 'android-permission' && n.id !== 'library:Adjust');
    const ids = new Set(made.nodes.map((n) => n.id));
    made.edges = made.edges.filter((e) => ids.has(e.source) && ids.has(e.target));
    const a = await app(made);
    assert.match(plain(a, 'Does it use my camera?')!, /there’s code for it, .*, but the app doesn’t ask for the permission that takes, so Android refuses it\./u);
    assert.match(plain(a, 'Are there ads?')!, /^No library for ads or tracking was found in it, going by the names this site knows\./u);
  });
});

it('a .NET method’s network use counts, though the compiler keeps its code in a class of its own', async () => {
  for (const made of [project('tiny-dotnet.rea-7.2.0.json'), await look('tiny-dotnet/TinyNotes.exe')]) {
    const answer = plain(await app(made), 'Which of its methods touch files or the network?')!;
    assert.match(answer, /\*\*Network:\*\* Sync\.PushAsync calls /u);
    assert.doesNotMatch(answer, /MoveNext|d__/u);
  }
});

it('what installing it does is answered from the installer’s own instructions', async () => {
  const made = await look('tiny-electron.asar');
  assert.equal(directAnswer(await app(made), 'What does the installer do?'), null, 'an app that came without one leaves that to the model');
  const run = { act: 'registry' as const, key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', name: 'Notes', value: '"$INSTDIR\\Notes.exe" --hidden' };
  const a = await app({ ...made, installer: { file: 'Notes-Setup-1.0.0.exe', rights: 'user', acts: [run] } });
  assert.ok(a.anatomy.questions.includes('What does installing it do to the computer?'));
  for (const question of ['What does installing it do to the computer?', 'Does it start by itself?', 'does it start with windows', 'What does the installer do?']) {
    assert.match(plain(a, question)!, /^Besides copying its files:\n\n- \*\*It starts by itself\.\*\* Whenever somebody signs in, the system starts Notes\.exe\.\n\nThis goes by the instructions in Notes-Setup-1\.0\.0\.exe\./u, question);
  }
  assert.match(plain(await app({ ...made, installer: { file: 'Notes.exe', rights: null, acts: [{ act: 'shortcut', at: 'Notes.lnk', to: 'Notes.exe' }] } }), 'Is there anything it installs?')!, /^Its installer copies the app’s files and makes its shortcuts\./u);
});

it('what an editor’s extension can do is answered from its code, since nothing holds it back', async () => {
  const { readdirSync, readFileSync, statSync } = await import('node:fs');
  const { editorLook } = await import('@rea-studio/rea-adapter/editor');
  const root = new URL('../../../../fixtures/sample-apps/tiny-editor-extension/', import.meta.url);
  const files = readdirSync(root, { recursive: true }).map((p) => String(p).replaceAll('\\', '/')).filter((p) => statSync(new URL(p, root)).isFile());
  const a = await app((await editorLook({ list: () => files.map((path) => ({ path, bytes: 1, beside: false })), read: async (p) => (files.includes(p) ? readFileSync(new URL(p, root), 'utf8') : null) }, { name: 'x', sha256: 'x', format: 'directory' }))!);
  assert.ok(a.anatomy.questions.includes('What can it do with my computer?'));
  for (const question of ['What can it do with my computer?', 'what can this extension do', 'Can it read my files?', 'does it see what I type', 'What permissions does it have?', 'does it run other programs', 'Is there any telemetry?']) {
    const answer = plain(a, question)!;
    assert.match(answer, /^- An extension of this editor is a program with all of your rights. .*\n- It can start other programs\. extension\.js and clean\.js start git and rm\. /u, question);
    assert.match(answer, /\n- What you do in the editor can make it contact a server\. When you save a file, extension\.js can get to code that makes a web request to notes\.example\.net\/api\/notes\. /u);
  }
  assert.match(plain(a, 'Which servers does it contact?')!, /notes\.example\.net/u);
});

it('what an extension sees of websites, and what its permissions are for, is answered from its manifest and its code', async () => {
  const { readdirSync, readFileSync, statSync } = await import('node:fs');
  const { extensionLook } = await import('@rea-studio/rea-adapter/extension');
  const root = new URL('../../../../fixtures/sample-apps/tiny-extension/', import.meta.url);
  const files = readdirSync(root, { recursive: true }).map((p) => String(p).replaceAll('\\', '/')).filter((p) => statSync(new URL(p, root)).isFile());
  const made = await extensionLook({ list: () => files.map((path) => ({ path, bytes: 1, beside: false })), read: async (p) => (files.includes(p) ? readFileSync(new URL(p, root), 'utf8') : null) }, { name: 'x', sha256: 'x', format: 'directory' });
  const a = await app(made!);
  for (const question of ['What can it see of the websites I visit?', 'Can it read my passwords?', 'does it watch what I type', 'Does it track me?', 'which websites does it run on']) {
    const answer = plain(a, question)!;
    assert.match(answer, /^- mark\.js runs in the pages of example\.com and example\.org\. .*\n- It may put scripts into example\.com and notes\.example\.net .*\n- In those pages, mark\.js listens for keys\.\n- Without being in a page, it can see your browsing history \(history\) and the cookies /u, question);
    assert.match(answer, /lists what it may see, and what was found in its code\./u);
  }
  const permissions = plain(a, 'What permissions does it have?')!;
  assert.match(permissions, /^- cookies: It can read and change the cookies .* background\.js uses it\.\n- history: .* No code was found that uses it\.\n/u);
  assert.match(permissions, /- notifications, which it asks for later, if at all: /u);
  assert.equal(directAnswer(a, 'Is it safe to install?'), null, 'a judgement is left to the model');
  assert.equal(directAnswer(a, 'What happens when it sends notes:save?')!.path, a.anatomy.paths.find((p) => p.title === 'notes:save')!.id);
});
