// A line for each extension of a browser: how far it gets, and what else about it stands out.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { glanceAt, groupsOf, isQuiet, kindOf, lineOf, quietWords, toldOf, type Asks, type EditorAsks, type PackageAsks } from '../src/glance.js';

const asks = (more: Partial<Record<'permissions' | 'hosts' | 'later' | 'on', string[]>> & { generation?: number; isForFirefox?: boolean; scripts?: string[] }): Asks => ({
  name: 'Notes', version: '1.0', generation: more.generation ?? 3, isForFirefox: more.isForFirefox ?? false,
  content: more.on ? [{ scripts: more.scripts ?? ['a.js'], matches: more.on }] : [],
  permissions: (more.permissions ?? []).map((name) => ({ name, isOptional: false })),
  hosts: [...(more.hosts ?? []).map((name) => ({ name, isOptional: false })), ...(more.later ?? []).map((name) => ({ name, isOptional: true }))],
});
const line = (asked: Parameters<typeof glanceAt>[0], seen: string[] = []) => { const { reach, on, also, more } = glanceAt(asked, seen.map((id) => ({ id }))); return [reach, on, also.join(', '), ...more]; };
const theirs = (more: Partial<EditorAsks>): EditorAsks => ({ name: 'Notes', version: '1.0', starts: [], main: 'main.js', browser: null, brings: [], ...more });

it('says which websites an extension can read, however it got there', () => {
  assert.deepEqual(line(asks({ on: ['https://*/*', 'http://*/*'] })), ['every', null, '']);
  assert.deepEqual(line(asks({ hosts: ['<all_urls>'], on: ['https://example.com/*'] })), ['every', null, '']);
  assert.deepEqual(line(asks({ on: ['*://*.example.com/*', '*://www.example.com/*', 'https://example.org/a/*'] })), ['some', 'On example.com and example.org.', '']);
  assert.deepEqual(line(asks({ hosts: ['a', 'b', 'c', 'd'].map((x) => `https://${x}.net/*`) })), ['some', 'On a.net, b.net and 2 more.', '']);
  assert.deepEqual(line(asks({ permissions: ['activeTab', 'storage'] })), ['asked', null, '']);
  assert.deepEqual(line(asks({ permissions: ['storage'] })), ['none', null, '']);
});

it('takes a style for what it is, and files on the computer for no website', () => {
  assert.deepEqual(line(asks({ on: ['<all_urls>'], scripts: [] })), ['none', null, '']);
  assert.deepEqual(line(asks({ hosts: ['file:///*'] })), ['none', null, '']);
});

it('puts what was found in its code first, and leaves out what goes without saying', () => {
  assert.deepEqual(line(asks({ hosts: ['<all_urls>'], permissions: ['tabs', 'cookies', 'storage', 'webRequest'] }), ['keys', 'eval', 'passwords']), ['every', null, 'look for password fields, notice what you type, read cookies, watch what pages load']);
  assert.deepEqual(line(asks({ hosts: ['https://example.com/*'], permissions: ['tabs'], later: ['<all_urls>'] }), ['visits']), ['some', 'On example.com.', 'contact a server when you open a page, see which pages you open, ask to read every website']);
});

it('has a line for each, and the furthest come first', () => {
  const all = Object.entries({ none: asks({}), plain: asks({ hosts: ['<all_urls>'] }), far: asks({ hosts: ['<all_urls>'], permissions: ['cookies'] }), some: asks({ hosts: ['https://example.com/*'] }) }).map(([name, asked]) => ({ name, asks: asked }));
  assert.deepEqual(groupsOf(all).map((g) => [g.title, ...g.all.map((x) => x.name)]), [['Two can read and change every website you open', 'far', 'plain'], ['One can read and change some websites', 'some'], ['One can’t read any website', 'none']]);
  assert.deepEqual(lineOf(all[3]!.asks, undefined), { name: 'Notes', version: '1.0', on: 'On example.com.', can: null, plain: null, more: [] });
  assert.equal(lineOf(all[3]!.asks, []).plain, 'Nothing else stands out.');
  assert.deepEqual(lineOf(all[2]!.asks, [{ id: 'keys' }, { id: 'updates' }]), { name: 'Notes', version: '1.0', on: null, can: 'Can notice what you type and read cookies.', plain: null, more: ['Its updates come from outside the store.'] });
  // A name that looks like another one shows what's hidden in it.
  assert.deepEqual(lineOf({ ...asks({ generation: 2 }), name: 'uBlo\u200bck', version: null }, null), { name: 'uBlo[U+200B]ck', version: '', on: null, can: null, plain: null, more: ['Chrome no longer runs it.', 'Its code couldn’t be read.'] });
  const seen = (...ids: string[]) => ids.map((id) => ({ id }));
  assert.equal(toldOf([seen('keys'), seen('keys', 'visits'), null, []], 'browser'), 'Their code was read as well: two notice what you type and one can contact a server when you open a page.');
  assert.equal(toldOf([seen('eval'), undefined], 'browser'), 'Their code was read as well, and nothing in it stands out.');
});

it('knows which ones a browser has stopped running', () => {
  assert.deepEqual(line(asks({ generation: 2 })), ['none', null, '', 'Chrome no longer runs it.']);
  assert.deepEqual(line(asks({ generation: 2, isForFirefox: true })), ['none', null, '']);
});

it('says when an editor’s extension runs, and what its code can do then', () => {
  const all = Object.entries({ needed: theirs({ starts: ['onLanguage:python'] }), always: theirs({ starts: ['onStartupFinished', 'onUri'] }), colors: theirs({ main: null, brings: [{ kind: 'themes', names: ['Day', 'Night'] }, { kind: 'unheard-of', names: ['x'] }] }), web: theirs({ main: null, browser: 'web.js' }) }).map(([name, asked]) => ({ name, asks: asked }));
  assert.deepEqual(groupsOf(all).map((g) => [g.title, ...g.all.map((x) => x.name)]), [['One starts with the editor', 'always'], ['Two start when they’re needed', 'needed', 'web'], ['One has no code that runs', 'colors']]);
  assert.deepEqual(lineOf(all[2]!.asks, []), { name: 'Notes', version: '1.0', on: 'Brings two color themes.', can: null, plain: null, more: [] });
  assert.deepEqual(lineOf(all[0]!.asks, [{ id: 'compiled', fact: 'It brings compiled programs along.' }]), { name: 'Notes', version: '1.0', on: null, can: null, plain: null, more: ['It brings compiled programs along.'] });
  assert.equal(lineOf(all[1]!.asks, [{ id: 'programs', short: 'start other programs (git)' }, { id: 'always', short: 'run whenever the editor does' }, { id: 'http' }]).can, 'Can start other programs (git).');
  // Too big to read, or not there at all: that nothing stands out would be more than anybody knows.
  assert.deepEqual(['plain', 'more'].map((k) => lineOf(all[1]!.asks, [{ id: 'unread', fact: 'Its main code is too big to be read here.' }])[k as 'plain']), [null, ['Its main code is too big to be read here.']]);
  assert.deepEqual(lineOf(all[1]!.asks, [{ id: 'lost', fact: 'The file that the editor would run isn’t in it.' }]).plain, null);
  assert.deepEqual([lineOf(all[1]!.asks, null).plain, lineOf(all[1]!.asks, null).more], [null, ['Its code couldn’t be read.']]);
  assert.equal(toldOf([[{ id: 'programs' }], [{ id: 'programs' }, { id: 'keys' }]], 'editor'), 'Their code was read as well: two can start other programs and one sees what you type.');
  assert.deepEqual([kindOf(all[0]!.asks), kindOf(asks({}))], ['editor', 'browser']);
});

it('puts packages that have something run when they’re installed first, and the many that do nothing special into one line', () => {
  const pack = (name: string, ...installs: string[]): PackageAsks => ({ name, version: '1.0.0', installs: installs.map((command) => ({ command })) });
  const [plain, build] = [pack('a'), pack('b', 'node install.js')];
  assert.deepEqual([kindOf(plain), groupsOf([{ asks: plain }, { asks: build }]).map((g) => [g.title, g.all.length])], ['package', [['One runs something when it’s installed', 1], ['One runs only when something uses it', 1]]]);
  assert.equal(lineOf(build, undefined).on, 'When it’s installed it runs node install.js.');
  // Once its code is read, that says what the script does.
  const seen = [{ id: 'installs', fact: 'When it’s installed it runs node install.js, and that starts npm.' }, { id: 'programs', short: 'start other programs (npm)' }];
  assert.deepEqual([lineOf(build, seen).on, lineOf(build, seen).can, lineOf(build, seen).more], [seen[0]!.fact, 'Can start other programs (npm).', []]);
  const compiled = [{ id: 'compiled', fact: 'It brings compiled programs along.' }];
  assert.deepEqual([isQuiet(plain, []), isQuiet(plain, compiled), isQuiet(plain, undefined), isQuiet(plain, null), isQuiet(plain, seen), isQuiet(build, [])], [true, true, false, false, false, false]);
  assert.deepEqual([quietWords([[], compiled, []], 5), quietWords([[], []], 2), quietWords([[]], 2), quietWords([], 2)], ['Nothing stands out in the other 3, but one brings compiled programs along.', 'Nothing stands out in any of them.', 'Nothing stands out in the other one.', null]);
  assert.equal(toldOf([[{ id: 'downloads' }], [{ id: 'environment' }, { id: 'eval' }]], 'package'), 'Their code was read as well: one can download a script and run it, one collects all environment variables and one runs text as code.');
});
