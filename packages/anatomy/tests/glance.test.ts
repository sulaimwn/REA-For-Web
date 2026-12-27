// A line for each extension of a browser: how far it gets, and what else about it stands out.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { glanceAt, groupsOf, lineOf, toldOf, type Asks } from '../src/glance.js';

const asks = (more: Partial<Record<'permissions' | 'hosts' | 'later' | 'on', string[]>> & { generation?: number; isForFirefox?: boolean; scripts?: string[] }): Asks => ({
  name: 'Notes', version: '1.0', generation: more.generation ?? 3, isForFirefox: more.isForFirefox ?? false,
  content: more.on ? [{ scripts: more.scripts ?? ['a.js'], matches: more.on }] : [],
  permissions: (more.permissions ?? []).map((name) => ({ name, isOptional: false })),
  hosts: [...(more.hosts ?? []).map((name) => ({ name, isOptional: false })), ...(more.later ?? []).map((name) => ({ name, isOptional: true }))],
});
const line = (...given: Parameters<typeof glanceAt>) => { const { reach, reads, also, isOff } = glanceAt(...given); return [reach, reads, also.join(', '), ...(isOff ? ['off'] : [])]; };

it('says which websites an extension can read, however it got there', () => {
  assert.deepEqual(line(asks({ on: ['https://*/*', 'http://*/*'] })), ['every', 'Every website', '']);
  assert.deepEqual(line(asks({ hosts: ['<all_urls>'], on: ['https://example.com/*'] })), ['every', 'Every website', '']);
  assert.deepEqual(line(asks({ on: ['*://*.example.com/*', '*://www.example.com/*', 'https://example.org/a/*'] })), ['some', 'example.com and example.org', '']);
  assert.deepEqual(line(asks({ hosts: ['a', 'b', 'c', 'd'].map((x) => `https://${x}.net/*`) })), ['some', 'a.net, b.net and 2 more', '']);
  assert.deepEqual(line(asks({ permissions: ['activeTab', 'storage'] })), ['asked', 'The page you use it on', '']);
  assert.deepEqual(line(asks({ permissions: ['storage'] })), ['none', 'No website', '']);
});

it('takes a style for what it is, and files on the computer for no website', () => {
  assert.deepEqual(line(asks({ on: ['<all_urls>'], scripts: [] })), ['none', 'No website', '']);
  assert.deepEqual(line(asks({ hosts: ['file:///*'] })), ['none', 'No website', '']);
});

it('puts what was found in its code first, and leaves out what goes without saying', () => {
  assert.deepEqual(line(asks({ hosts: ['<all_urls>'], permissions: ['tabs', 'cookies', 'storage', 'webRequest'] }), ['keys', 'eval', 'passwords']), ['every', 'Every website', 'look for password fields, notice what you type, read cookies, watch what pages load']);
  assert.deepEqual(line(asks({ hosts: ['https://example.com/*'], permissions: ['tabs'], later: ['<all_urls>'] }), ['visits']), ['some', 'example.com', 'contact a server when you open a page, see which pages you open, ask to read every website']);
});

it('has a line for each, and the furthest come first', () => {
  const all = Object.entries({ none: asks({}), plain: asks({ hosts: ['<all_urls>'] }), far: asks({ hosts: ['<all_urls>'], permissions: ['cookies'] }), some: asks({ hosts: ['https://example.com/*'] }) }).map(([name, asked]) => ({ name, asks: asked }));
  assert.deepEqual(groupsOf(all).map((g) => [g.title, ...g.all.map((x) => x.name)]), [['Two can read and change every website you open', 'far', 'plain'], ['One can read and change some websites', 'some'], ['One can’t read any website', 'none']]);
  assert.deepEqual(lineOf(all[3]!.asks, undefined), { name: 'Notes', version: '1.0', on: 'On example.com.', can: null, more: [] });
  assert.deepEqual(lineOf(all[2]!.asks, ['keys', 'updates']), { name: 'Notes', version: '1.0', on: null, can: 'Can notice what you type and read cookies.', more: ['Its updates come from outside the store.'] });
  // A name that looks like another one shows what's hidden in it.
  assert.deepEqual(lineOf({ ...asks({ generation: 2 }), name: 'uBlo\u200bck', version: null }, null), { name: 'uBlo[U+200B]ck', version: '', on: null, can: null, more: ['Chrome no longer runs it.', 'Its code couldn’t be read.'] });
  assert.equal(toldOf([['keys'], ['keys', 'visits'], null, []]), 'Their code was read as well: two notice what you type and one can contact a server when you open a page.');
  assert.equal(toldOf([['eval'], undefined]), 'Their code was read as well, and nothing in it stands out.');
});

it('knows which ones a browser has stopped running', () => {
  assert.deepEqual(line(asks({ generation: 2 })), ['none', 'No website', '', 'off']);
  assert.deepEqual(line(asks({ generation: 2, isForFirefox: true })), ['none', 'No website', '']);
});
