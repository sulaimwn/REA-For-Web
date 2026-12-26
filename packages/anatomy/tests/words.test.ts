// The small tools behind the sentences, and how names are read.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { capital, count, idCodec, isNodeBuiltin, list, permissionMeaning, plainText, prepareAnatomy, ref, say, shortId, upTo } from '../src/index.js';
import { memberDoing } from '../src/members.js';
import { isRuntimeFunction } from '../src/parts.js';
import { groupByPurpose, importPurposes, memberPurpose } from '../src/purposes.js';

it('builds sentences', () => {
  const main = ref('main.js', ['a']);
  assert.deepEqual(say`It starts in ${main} and opens ${1204} windows.`, ['It starts in ', main, ' and opens 1,204 windows.']);
  assert.equal(plainText(list(['a', 'b', 'c'])), 'a, b and c');
  assert.equal(plainText(list(['a', 'b', 'c', 'd', 'e'], 4)), 'a, b, c, d and e', 'one more than the limit is shown, not counted');
  assert.equal(plainText(list(['a', 'b', 'c', 'd', 'e', 'f'], 4)), 'a, b, c, d and 2 more');
  assert.deepEqual([count(0, 'window'), count(1, 'window'), count(3, 'class', 'classes'), count(1200, 'file')], ['no windows', 'one window', 'three classes', '1,200 files']);
  assert.equal(capital('three messages'), 'Three messages');
});

it('gives nodes short ids that lead back, and keeps long ones where two would clash', () => {
  const hex = (start: string) => `jag_node_${start.padEnd(64, '0')}`;
  const app = 'f'.repeat(64);
  const ids = [hex('aaaaaaaa1'), hex('bbbbbbbb1'), hex('bbbbbbbb2'), `native-function:${app}:00401000`];
  const codec = idCodec({ byId: new Map(ids.map((id) => [id, {}])) } as never);
  assert.deepEqual(ids.map((id) => codec.short(id)), ['aaaaaaaa', ids[1], ids[2], '00401000']);
  for (const id of ids) {
    assert.equal(codec.full(codec.short(id)), id);
    assert.equal(codec.full(id), id);
  }
  assert.equal(codec.full('bbbbbbbb'), null, 'ambiguous');
  assert.equal(codec.full('nope'), null);
  assert.equal(shortId('plain'), 'plain');
});

it('knows Node.js’s own modules', () => {
  for (const name of ['fs', 'node:fs', 'fs/promises', 'node:child_process']) assert.ok(isNodeBuiltin(name), name);
  for (const name of ['', 'fs-extra', './fs', '@scope/fs']) assert.ok(!isNodeBuiltin(name), name);
});

it('says what code does by the function it calls', () => {
  assert.equal(memberDoing('fs', 'writeFileSync')?.does, 'writes a file');
  assert.equal(memberDoing('fs', 'promises.writeFile')?.does, 'writes a file');
  assert.equal(memberDoing('electron', 'app.quit')?.does, 'quits the app');
  assert.equal(memberDoing('child_process', 'spawn')?.does, 'starts another program');
  assert.equal(memberDoing('path', 'join'), null, 'nothing worth a sentence');
  assert.deepEqual(['session.defaultSession.cookies.get', 'session.defaultSession.cookies.set', 'session.defaultSession.clearCache', 'session.defaultSession.getUserAgent', 'session.defaultSession.setProxy'].map((m) => memberDoing('electron', m)?.does), ['reads cookies', 'changes cookies', 'clears data that web pages kept', 'reads web settings', 'changes web settings']);
  assert.ok(memberDoing('fs', 'writeFile')!.rank < memberDoing('fs', 'existsSync')!.rank);
});

describe('what borrowed code is for', () => {
  before(() => Promise.all([prepareAnatomy('native'), prepareAnatomy('dotnet'), prepareAnatomy('android')]));
  const imports = (names: string[], library = 'KERNEL32.dll') => names.map((entryPoint, i) => ({ id: `${library}:${entryPoint}:${i}`, kind: 'native-import', library, entryPoint }) as never);

  it('is judged by the whole list, because a C program carries its runtime along', () => {
    const list = imports(['CreateFileW', 'ReadFile', 'CloseHandle', 'EnterCriticalSection', 'RegSetValueExW']);
    const purposes = importPurposes(list);
    const of = (name: string) => [...purposes].find(([id]) => id.includes(`:${name}:`))![1];
    assert.equal(of('CreateFileW').purpose, 'files');
    assert.equal(of('RegSetValueExW').purpose, 'registry');
    assert.equal(of('CloseHandle').weak, true, 'closing a handle doesn’t make a program one that uses files');
    const groups = groupByPurpose(list, (n) => purposes.get((n as { id: string }).id));
    assert.equal(groups.find((g) => g.words.id === 'files')?.telling, true);
  });

  it('is sure for .NET when the class is known, and a guess from the name when it isn’t', () => {
    const member = (declaringType: string | null, name: string) => ({ id: name, kind: 'external-member', declaringType, name, parameterTypes: [], returnType: 'void' }) as never;
    const known = memberPurpose(member('System.IO.File', 'WriteAllText'));
    assert.deepEqual([known.purpose, known.sure], ['files', true]);
    const guessed = memberPurpose(member(null, 'WriteAllText'));
    assert.deepEqual([guessed.purpose, guessed.sure], ['files', false]);
  });

  it('is plain for permissions, with the ones for old phones marked', () => {
    assert.deepEqual([permissionMeaning('android.permission.CAMERA')!.label, permissionMeaning('android.permission.CAMERA')!.sensitive], ['camera', true]);
    assert.equal(permissionMeaning('android.permission.INTERNET')!.sensitive, false);
    assert.equal(permissionMeaning('com.example.OWN'), null);
    assert.equal(upTo(28), 'up to Android 9');
    assert.equal(upTo(99), 'up to Android API 99');
    assert.equal(upTo(null), null);
  });
});

it('tells the C runtime’s functions from the program’s own', () => {
  for (const name of ['__security_check_cookie', 'mainCRTStartup', '__scrt_common_main', '_start', 'frame_dummy', '___chkstk_ms']) assert.ok(isRuntimeFunction(name), name);
  for (const name of ['main_menu', 'save_note', 'FUN_00401000', 'lock_screen', 'start_server', 'initialize']) assert.ok(!isRuntimeFunction(name), name);
});
