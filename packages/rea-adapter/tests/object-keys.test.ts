// Which values of an exported object are under their own name, told by the room in front of them. This is about columns
// only, so the code is written out here, with « » around each thing REA gives the place of. What REA gives for whole
// apps is in handler-reach.test.ts.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Export } from '../src/app-code.js';
import { entriesOf, type Value, type Writing } from '../src/object-keys.js';

/** What a marked piece of code is, the way REA tells: a function without a name of its own is called after its key. */
function kindOf(text: string, before: string): Pick<Value<string>, 'kind' | 'name'> {
  if (text.startsWith('require(')) return { kind: 'module', name: null };
  if (/^(?:async )?\w+\(\) \{/u.test(text)) return { kind: 'method', name: /(\w+)\(/u.exec(text)![1]! };
  if (/^(?:async )?(?:\(\)|function)/u.test(text)) return { kind: 'function', name: /(\w+): ?$/u.exec(before)?.[1] ?? null };
  if (/^\w+$/u.test(text)) return { kind: 'name', name: text };
  return /^[\w.]+$/u.test(text) ? { kind: 'member', name: text.split('.').at(-1)! } : { kind: 'other', name: null };
}

type About = Partial<Export> & { head?: string; isStyleKnown?: boolean };
function parse(marked: string, { head = 'module.exports', isStyleKnown = true, ...about }: About = {}): [Export, Writing, Value<string>[]] {
  const values: Value<string>[] = [];
  const at = { line: 1, column: 0 };
  let plain = '';
  let open: { start: { line: number; column: number }; from: number } | null = null;
  const indent = /^ */u.exec(marked)![0].length;
  for (const c of marked) {
    if (c === '«') open = { start: { ...at }, from: plain.length };
    else if (c === '»') {
      const what = plain.slice(open!.from);
      values.push({ what, at: { file: 'a.js', start: open!.start, end: { ...at } }, ...kindOf(what, plain.slice(0, open!.from)) });
    } else {
      plain += c;
      if (c === '\n') Object.assign(at, { line: at.line + 1, column: 0 });
      else at.column++;
    }
  }
  return [{ name: 'default', localName: null, isModule: false, at: { file: 'a.js', start: { line: 1, column: indent }, end: { ...at } }, ...about }, { head: head.length, isTight: isStyleKnown ? !marked.includes(' {') : undefined }, values];
}
function entries(marked: string, about?: About) {
  const found = entriesOf(...parse(marked, about));
  return { ...found, named: Object.fromEntries([...found.named].map(([name, { what }]) => [name, what])) };
}
const named = (marked: string, about?: About) => entries(marked, about).named;

describe('values under their own name in an exported object', () => {
  const both = { save: 'save', list: 'list' };

  it('sees names on their own, however the code is laid out', () => {
    for (const code of [
      'module.exports = { «save», «list» }',
      'module.exports={«save»,«list»}',
      'module.exports = {\n  «save»,\n  «list»,\n}',
      'module.exports = {\n    «save»,\n    «list»\n}',
      'module.exports = {\n\t«save»,\n\t«list»,\n}',
      'module.exports = {\n  «save», «list»,\n}',
      '  module.exports = {\n    «save»,\n    «list»,\n  }',
    ]) assert.deepEqual(named(code), both, code);
  });

  it('sees names under themselves', () => {
    for (const code of [
      'module.exports = { save: «save», list: «list» }',
      'module.exports={save:«save»,list:«list»}',
      'module.exports = {\n  save: «save»,\n  list: «list»\n}',
      'module.exports = {\n\tsave: «save»,\n\t«list»,\n}',
    ]) assert.deepEqual(named(code), both, code);
    assert.deepEqual(named('module.exports = {\n  dir: «path.dir»,\n  «save»,\n}'), { dir: 'path.dir', save: 'save' });
  });

  it('leaves out names under another key', () => {
    for (const code of [
      'module.exports = { get: «cached», rawGet: «get» }',
      'module.exports={get:«cached»,rawGet:«get»}',
      'module.exports = {\n  get: «cached»,\n  rawGet: «get»,\n}',
      'module.exports = {\n  save: «remove»,\n  remove: «save»,\n}',
      'module.exports = { remove: «save» }',
      'module.exports={remove:«save»}',
    ]) assert.deepEqual(named(code), {}, code);
    assert.deepEqual(named('module.exports = { remove: «save», «reconnect» }'), { reconnect: 'reconnect' });
    assert.deepEqual(named('module.exports = {\n  «list»,\n  save: «later(save)»,\n  saveNow: «save»,\n}'), { list: 'list' });
  });

  it('doesn’t choose when a value without a name may be the one', () => {
    // \`save\` is under a key of four letters, and so is the call.
    assert.deepEqual(named('module.exports = {\n  save: «later(list)»,\n  keep: «save»,\n}'), {});
    const e = entries('module.exports = {\n  save: «later(list)»,\n  «list»,\n}');
    assert.deepEqual([e.hiddenUnder('save'), e.hiddenUnder('remove')], [0, null]);
  });

  it('needs to know whether the code is written without spaces, since the same columns can mean two things', () => {
    const spaced = "module.exports = { ...«require('./a')», save: «remove» }";
    const tight = "module.exports={abcde:«require('./a')»,remove:«remove»}";
    assert.deepEqual([named(spaced), entries(spaced).spread.length], [{}, 1]);
    assert.deepEqual([named(tight), entries(tight).spread.length], [{ remove: 'remove' }, 0]);
    const unknown = { isStyleKnown: false };
    assert.deepEqual([named(spaced, unknown), named(tight, unknown)], [{}, {}]);
    // What needs no key is sure either way.
    assert.deepEqual([named('module.exports = { «save» }', unknown), named('module.exports={«save»}', unknown)], [{ save: 'save' }, { save: 'save' }]);
  });

  it('keeps methods and functions, and takes the ones of the object itself over those further in', () => {
    assert.deepEqual(named('module.exports = {\n  «save() {}»,\n  «async list() {}»,\n}'), { save: 'save() {}', list: 'async list() {}' });
    assert.deepEqual(named('module.exports = { save: «() => 1», list: «function () {}» }'), { save: '() => 1', list: 'function () {}' });
    assert.deepEqual(named('module.exports = {\n  get: «cached»,\n  save: «() => 1»,\n}'), { save: '() => 1' });
    assert.deepEqual(named('module.exports = {\n  files: {\n    «save() { files; }»,\n  },\n  «save() { all; }»,\n}'), { save: 'save() { all; }' });
    assert.deepEqual(named('module.exports = {\n  files: {\n    save: «() => 1»,\n  },\n  save: «() => 2»,\n}'), { save: '() => 2' });
    assert.deepEqual(named('module.exports = { files: { «save() {}» } }'), {});
  });

  it('knows how each kind of export starts', () => {
    assert.deepEqual(named('exports.notes = { «save» }', { name: 'notes', head: 'exports.notes' }), { save: 'save' });
    assert.deepEqual(named('export default { «save» };', { isModule: true, head: 'export default' }), { save: 'save' });
    assert.deepEqual(named('export default{«save»}', { isModule: true, head: 'export default' }), { save: 'save' });
    // REA leaves \`export\` out of the place, so that the lines below start further to the left than the first one.
    assert.deepEqual(named('       const notes = {\n  «save»,\n};', { name: 'notes', localName: 'notes', isModule: true, head: 'const notes' }), { save: 'save' });
  });

  it('tells \`...require()\` from a module under a key', () => {
    assert.deepEqual(entries("module.exports = { ...«require('./a')», ...«require('./b')», «save» }").spread, ["require('./a')", "require('./b')"]);
    assert.deepEqual(entries("module.exports = {\n  ...«require('./a')»,\n  ...«require('./b')»,\n}").spread, ["require('./a')", "require('./b')"]);
    const index = entries("module.exports = { notes: «require('./notes')», files: «require('./files')» }");
    assert.deepEqual([index.spread, index.hiddenUnder('notes')], [[], 0]);
  });

  it('knows what comes before a name, since the last one wins', () => {
    const before = (code: string, name: string) => entriesOf(...parse(code)).named.get(name)?.spreadBefore;
    assert.equal(before("module.exports = { «save», ...«require('./a')» }", 'save'), 0);
    assert.equal(before("module.exports = { ...«require('./a')», «save» }", 'save'), 1);
    assert.equal(entries("module.exports = { ...«require('./a')», save: «remove» }").hiddenUnder('save'), 1);
  });
});
