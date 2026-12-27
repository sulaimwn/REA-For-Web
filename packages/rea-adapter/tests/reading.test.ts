// What the reader finds in an app's code against what the code does when it runs, with a stand-in for Electron that
// writes everything down. The same app is read four ways: as written, packed, packed small, and as CommonJS files.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { build, transform } from 'esbuild';
import ts from 'typescript';
import { readApp } from '../src/js/app.js';
import { Doing } from '../src/js/doing.js';
import type { Finder } from '../src/js/finder.js';

const SAMPLE = fileURLToPath(new URL('../../tests/samples/messages/', import.meta.url));
const SOURCES = ['main.js', 'preload.js', 'page.js', 'lib/ipc.js', 'lib/names.js'];
const STARTS = ['main.js', 'preload.js', 'page.js'];
type Files = Record<string, string>;

const pack = async (minify: boolean): Promise<Files> => Object.fromEntries(await Promise.all(STARTS.map(async (name) => {
  const { outputFiles } = await build({ entryPoints: [join(SAMPLE, name)], bundle: true, write: false, format: 'cjs', platform: 'node', external: ['electron'], minify, logLevel: 'silent' });
  return [name, outputFiles[0]!.text] as const;
})));
const read = async (files: Files): Promise<Finder> => {
  const found = await readApp({ read: async (f) => files[f] ?? null }, Object.keys(files));
  assert.ok(found, 'nothing was read');
  return found;
};
/** Everything found, one line each, without repeats. */
const lines = (f: Finder) => [...new Set(f.found.map(({ sink: s, text }) => `${s.what === 'message' ? `${s.side} ${s.operation}` : s.by} ${text}`))].sort();

/** Runs the packed app for real. */
async function run(files: Files): Promise<string[]> {
  const said = new Set<string>();
  const note = (what: string) => (name: unknown) => { said.add(`${what} ${String(name)}`); };
  const handlers: ((...args: unknown[]) => unknown)[] = [];
  const answers = (what: string) => (name: unknown, handler: (typeof handlers)[number]) => { note(what)(name); handlers.push(handler); };
  const contents = { send: note('main send') };
  const page: Record<string, unknown> = {};
  class BrowserWindow { webContents = contents; static getAllWindows() { return [new BrowserWindow()]; } }
  const electron = {
    BrowserWindow, shell: { trashItem() {} }, dialog: { showOpenDialog() {} },
    ipcMain: { handle: answers('main handle'), on: answers('main on'), once: answers('main on') },
    ipcRenderer: { invoke: note('renderer invoke'), send: note('renderer send'), sendSync: note('renderer send-sync'), on: note('renderer on') },
    contextBridge: { exposeInMainWorld: (key: string, value: unknown) => { page[key] = value; } },
  };
  const require = (name: string) => (name === 'electron' ? electron : name === 'node:path' ? { join: (...x: string[]) => x.join('/') } : { writeFile: async () => {} });
  const start = (code: string, more: object) => { runInNewContext(code, { require, module: { exports: {} }, exports: {}, __dirname: '/app', URL, console, ...more }); };
  start(files['main.js']!, {});
  start(files['preload.js']!, {});
  // Both ways round a choice that the reader can't settle.
  const localStorage = { getItem: (k: string) => { said.add(`localStorage.getItem ${k}`); return null; }, setItem: (k: string) => { said.add(`localStorage.setItem ${k}`); } };
  for (const hash of ['', '#load']) start(files['page.js']!, { window: page, location: { hash }, localStorage, fetch: (to: string | URL) => { said.add(`fetch ${String(to)}`); } });
  for (const h of handlers) await h({}, {});
  return [...said].sort();
}

describe('reading an app’s code', () => {
  let packed: Files;
  let small: Files;
  let truth: string[];
  before(async () => {
    [packed, small] = await Promise.all([pack(false), pack(true)]);
    truth = await run(packed);
  });

  it('has something to compare with', () => {
    assert.ok(truth.length >= 30, `${truth.length}`);
    assert.deepEqual(truth, truth.filter((l) => !l.includes('undefined') && !l.includes('never:sent')));
  });

  it('finds what the code says when it runs, as it was written', async () => {
    assert.deepEqual(lines(await read(Object.fromEntries(SOURCES.map((f) => [f, readFileSync(join(SAMPLE, f), 'utf8')])))), truth);
  });
  it('finds the same once it’s packed', async () => assert.deepEqual(lines(await read(packed)), truth));
  it('finds the same once it’s packed small', async () => assert.deepEqual(lines(await read(small)), truth));
  it('finds the same in CommonJS files', async () => {
    const files = Object.fromEntries(await Promise.all(SOURCES.map(async (f) => [f, (await transform(readFileSync(join(SAMPLE, f), 'utf8'), { format: 'cjs' })).code] as const)));
    assert.deepEqual(lines(await read(files)), truth);
  });

  it('says where a name is, how it gets to Electron and what answers it', async () => {
    const f = await read(packed);
    const one = (text: string, side: string) => f.found.find((m) => m.text === text && m.sink.what === 'message' && m.sink.side === side)!;
    const save = one('note:save', 'main');
    assert.equal(packed['main.js']!.split('\n')[save.at.start.line - 1]!.slice(save.at.start.column, save.at.end.column), 'answer(Names.Save, save)');
    assert.equal(save.helper?.name, 'answer');
    assert.equal(save.handler?.node['id'].name, 'save');
    assert.deepEqual(new Doing(f.values).of(save.handler!, new Map()).map((d) => [d.module, d.member, d.via.map((v) => v.name)]), [
      ['fs/promises', 'writeFile', ['keep']], ['electron', 'BrowserWindow.getAllWindows', ['tellAll']],
    ]);
    const trash = one('files:remove', 'main');
    assert.deepEqual(new Doing(f.values).of(trash.handler!, new Map()).map((d) => d.member), ['shell.trashItem']);
    // The page names it, so the call is the page's.
    assert.deepEqual([one('app:version', 'renderer').at.file, one('app:version', 'renderer').bridge], ['page.js', 'window.api.invoke']);
  });

  it('reads windows, bridges and the page’s calls to them', async () => {
    for (const files of [packed, small]) {
      const f = await read(files);
      assert.deepEqual(f.windows.map((w) => [w.settings, w.preload]), [[[['contextIsolation', true], ['sandbox', false]], './preload.js']]);
      assert.deepEqual(f.bridges.map((b) => [b.key, b.members]), [['api', ['list', 'invoke', 'on', 'save', 'window.minimize', 'window.max', 'window.min']]]);
      assert.deepEqual([...new Set(f.bridgeCalls.map((c) => c.member))].sort(), ['invoke', 'list', 'on', 'save', 'window.max', 'window.min', 'window.minimize']);
      assert.deepEqual(f.found.filter((m) => m.member === 'api.save').map((m) => m.text), ['note:save']);
      assert.deepEqual([...new Set(f.used.filter((u) => u.at.file === 'main.js' && u.module === 'electron').map((u) => u.feature))].sort(), ['BrowserWindow', 'dialog', 'ipcMain', 'shell']);
    }
  });
});

const js = (strings: TemplateStringsArray) => strings.raw.join('');
const messagesIn = async (files: Files) => (await read(files)).found.filter((f) => f.sink.what === 'message').map((f) => f.text).sort();

describe('ways of writing that real apps use', () => {
  it('follows TypeScript’s enums and default imports, as its compiler writes them', async () => {
    const compile = (code: string) => ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
    assert.deepEqual(await messagesIn({
      'names.js': compile(`export enum Channels { Save = 'save-note', Load = 'load-note' }`),
      'bus.js': compile(`import electron from 'electron'; export default { on: (name: string, run: () => void) => { electron.ipcMain.on(name, run); } };`),
      'main.js': compile(`import bus from './bus'; import { Channels } from './names'; import { ipcMain } from 'electron'; ipcMain.handle(Channels.Save, () => {}); bus.on(Channels.Load, () => {});`),
    }), ['load-note', 'save-note']);
  });

  it('follows webpack’s modules, and its loader in the first of them', async () => {
    assert.deepEqual(await messagesIn({ 'main.js': js`(()=>{var e={12:(e,t,n)=>{"use strict";Object.defineProperty(t,"__esModule",{value:!0}),t.send=void 0;const r=n(34);t.send=(e,...t)=>r.ipcRenderer.send(e,...t)},34:e=>{"use strict";e.exports=require("electron")},56:(e,t,n)=>{n.d(t,{Z:()=>r});const r={open:"dialog:open",close:"dialog:close"}}},t={};function n(r){var o=t[r];if(void 0!==o)return o.exports;var i=t[r]={exports:{}};return e[r](i,i.exports,n),i.exports}n.d=(e,t)=>{for(var r in t)Object.defineProperty(e,r,{enumerable:!0,get:t[r]})};(()=>{"use strict";var e=n(12),t=n(56),r=n(34);(0,e.send)(t.Z.open),(0,e.send)(t.Z.close),r.ipcRenderer.invoke("direct")})()})();` }), ['dialog:close', 'dialog:open', 'direct']);
  });

  it('tells what a handler does from what it only prepares', async () => {
    const f = await read({ 'main.js': js`
      const { ipcMain, Menu, shell, clipboard } = require('electron'); const fs = require('fs');
      const tools = { copy(text) { clipboard.writeText(text); } };
      ipcMain.on('menu', () => { Menu.buildFromTemplate([{ label: 'Help', click: () => shell.openExternal('https://example.com') }]); fs.readFile('a', (error, text) => tools.copy(text)); });` });
    assert.deepEqual(new Doing(f.values).of(f.found.find((m) => m.text === 'menu')!.handler!, new Map()).map((d) => d.member), ['Menu.buildFromTemplate', 'readFile', 'clipboard.writeText']);
  });

  it('knows whose `this` it is', async () => {
    assert.deepEqual(await messagesIn({ 'main.js': js`
      const { ipcMain, ipcRenderer } = require('electron');
      class Bus { say(n) { ipcRenderer.send(n); } one() { this.say('of the class'); } two() { return { say() {}, go() { this.say('of nobody'); } }; } three = () => this.say('of the class too'); static say(n) { ipcMain.on(n, () => {}); } static four() { this.say('of the static side'); } }
      const bus = { say: (n) => ipcRenderer.send(n), go() { this.say('of the object'); }, later() { setTimeout(function () { this.say('of somebody else'); }); } };` }), ['of the class', 'of the class too', 'of the object', 'of the static side']);
  });

  it('follows names into the files a packer split the app into', async () => {
    const main = js`(()=>{var e={7:(e,t,n)=>{var r=n(34);r.ipcMain.handle(n(5).f,()=>{});r.ipcMain.on(n(6).name,()=>{})},34:e=>{e.exports=require("electron")}},t={};function n(r){var o=t[r]={exports:{}};return e[r](o,o.exports,n),o.exports}n(7)})();`;
    const chunk = js`exports.ids=[53],exports.modules={5(e,t,n){"use strict";n.d(t,{go:()=>1},{f:"message-from-view",d:"desktop"})},6(e,t,n){n.d(t,{name:()=>r});const r="ready"}};`;
    assert.deepEqual(await messagesIn({ 'build/main.js': main, 'build/main-53.js': chunk }), ['message-from-view', 'ready']);
    // The same number in two of them, or in another folder, could be anything.
    assert.deepEqual(await messagesIn({ 'build/main.js': main, 'build/a.js': chunk, 'build/b.js': chunk }), []);
    assert.deepEqual(await messagesIn({ 'build/main.js': main, 'page/main-53.js': chunk }), []);
  });

  it('knows a module that a bundler hands through a helper, and a file in Node.js’s own wrapper', async () => {
    // Rolldown, which Vite 8 packs with, writes every import in two steps.
    const packed = js`let electron = require("electron"), all = e.a(electron, 1); electron = e.a(electron); let fs = require("node:fs"); fs = __toESM(fs); electron.ipcMain.handle("save", () => {}); all.default.ipcMain.handle("load", () => {});`;
    assert.deepEqual(await messagesIn({ 'main.js': packed }), ['load', 'save']);
    assert.deepEqual(await messagesIn({ 'main.js': `(function (exports, require, module, __filename, __dirname) { ${packed}\n})` }), ['load', 'save']);
    // Given something else, it is something else.
    const then = (again: string) => messagesIn({ 'main.js': `let e = require("electron"); ${again} const { ipcMain: m } = e; m.handle("save", () => {});` });
    assert.deepEqual([await then('e = around(e);'), await then('e = pretend();')], [['save'], []]);
  });

  it('opens bridges that functions put together and a loop exposes, guarded or not', async () => {
    const f = await read({ 'preload.js': js`
      const { contextBridge, ipcRenderer } = require('electron');
      const notes = { save(text) { return ipcRenderer.invoke('save', text); } }, windows = { hide() { ipcRenderer.send('hide'); } };
      const addNotes = (to) => { if (allowed()) { to['notes.app'] = to['notes.app'] || {}; to['notes.app'].Notes = notes; } };
      const addWindows = (to) => { to['notes.app'] = to['notes.app'] || {}; to['notes.app'].Windows = windows; };
      const all = {}; addNotes(all); addWindows(all);
      for (const [name, api] of Object.entries(all)) contextBridge.exposeInMainWorld(name, guarded(api));` });
    assert.deepEqual(f.bridges.map((b) => [b.key, [...b.members].sort(), b.open]), [['notes.app', ['Notes.save', 'Windows.hide'], false]]);
    assert.deepEqual(f.found.map((x) => [x.text, x.member]), [['save', 'notes.app.Notes.save'], ['hide', 'notes.app.Windows.hide']]);
  });

  it('shows what it knows of a bridge, and never says that’s all when it can’t be sure', async () => {
    const of = async (code: string) => (await read({ 'preload.js': `const { contextBridge } = require('electron'); ${code} contextBridge.exposeInMainWorld('api', api);` })).bridges.map((b) => [[...b.members].sort(), b.open]);
    assert.deepEqual(await of(`const api = { save() {}, load() {} };`), [[['load', 'save'], false]]);
    assert.deepEqual(await of(`const api = { save() {} }; for (const n of names()) api[n] = () => {};`), [[['save'], true]]);
    assert.deepEqual(await of(`const api = { save() {}, [name()]: () => {} };`), [[['save'], true]]);
    assert.deepEqual(await of(`const api = { ...theirs(), save() {} };`), [[['save'], true]]);
    assert.deepEqual(await of(`const api = make(); api.save = () => {};`), [[['save'], true]]);
    assert.deepEqual(await of(`const api = Object.assign({}, { save() {} }, { load() {} });`), [[['load', 'save'], false]]);
    assert.deepEqual(await of(`const api = {}; api.files = { open() {} }; api.files.close = () => {};`), [[['files.close', 'files.open'], false]]);
    assert.deepEqual(await of(`const api = make();`), [[[], true]]);
  });

  it('puts what several windows’ preload scripts expose under one name together', async () => {
    const f = await read({ 'a.js': js`require('electron').contextBridge.exposeInMainWorld('api', { save() {} });`, 'b.js': js`require('electron').contextBridge.exposeInMainWorld('api', { save() {}, print() {} });` });
    assert.deepEqual(f.bridges.map((b) => [b.key, [...b.members].sort(), b.open]), [['api', ['print', 'save'], false]]);
  });

  it('takes translations in a file called .js for data, and broken code for broken', async () => {
    const f = await read({ 'main.js': js`require('electron').ipcMain.on('x', () => {}); require('./de.js'); require('./odd.js');`, 'de.js': '{"hello":"Hallo","app":"https://notes.app/de"}', 'odd.js': 'const = https://' });
    assert.deepEqual(f.odd, ['odd.js']);
  });

  it('reads the one big file that says the most before a crowd of small ones that say little', async () => {
    const big = `${js`const { ipcMain } = require('electron');`}${Array.from({ length: 60 }, (_, i) => `ipcMain.handle('do-${i}', () => {});`).join('')}${'x();'.repeat(20_000)}`;
    const crowd = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`p${i}.js`, `// webContents\n${'y();'.repeat(1_000)}`]));
    const f = await readApp({ read: async (n) => ({ ...crowd, 'main.js': big })[n] ?? null }, [...Object.keys(crowd), 'main.js'], { room: 120_000 });
    assert.equal(f.found.length, 60);
    assert.ok(f.skipped.length > 0 && !f.skipped.includes('main.js'));
  });

  it('reads a file that doesn’t fit once, however many others import it', async () => {
    const reads = new Map<string, number>();
    const importers = Array.from({ length: 40 }, (_, i) => `p${i}.js`);
    await readApp({ read: async (f) => { reads.set(f, (reads.get(f) ?? 0) + 1); return f === 'big.js' ? `const { ipcRenderer } = require('electron');${'z();'.repeat(20_000)}` : `const { ipcRenderer } = require('electron'); require('./big.js');`; } }, ['big.js', ...importers], { room: 90_000 });
    // Looked through, and tried: once more than that would be once for every file that asks for it.
    assert.ok(reads.get('big.js')! <= 2, `${reads.get('big.js')} times`);
  });

  it('reads as much as there’s room for, and what matters most first', async () => {
    const small = `require('electron').ipcMain.on('small', () => {});`;
    const big = `${'x();'.repeat(30_000)}require('electron').ipcMain.on('big', () => {});`;
    const other = `localStorage.setItem('other', 1);${'y();'.repeat(20_000)}`;
    const texts = async (room: number) => (await readApp({ read: async (f) => ({ 'big.js': big, 'small.js': small, 'other.js': other })[f] ?? null }, ['other.js', 'big.js', 'small.js'], { room }))!.found.map((f) => f.text).sort();
    assert.deepEqual(await texts(1_000_000), ['big', 'other', 'small']);
    assert.deepEqual(await texts(180_000), ['big', 'small']);
    assert.deepEqual(await texts(100_000), ['small']);
    // What the app starts from goes before everything, however big.
    const start = await readApp({ read: async (f) => (f === 'main.js' ? big : `${small}${'z();'.repeat(9_000)}`) }, ['a.js', 'b.js', 'c.js', 'main.js'], { room: 180_000, starts: new Set(['main.js']) });
    assert.ok(start!.found.some((f) => f.text === 'big'));
  });

  it('leaves out what it can’t settle', async () => {
    assert.deepEqual(await messagesIn({ 'preload.js': js`
      const { ipcRenderer } = require('electron');
      let name = 'first'; name = 'second';
      ipcRenderer.send(name);
      ipcRenderer.send(pick());
      const send = (n) => ipcRenderer.send(n); send(process.argv[2]);
      const socket = { send(n) {} }; socket.send('not-a-message');
      function tell(to, n) { to.send(n); } tell(socket, 'nor-this');
      ipcRenderer.send('real');` }), ['real']);
  });

  it('knows the answers that belong to one window, and not a page’s own object of that name', async () => {
    assert.deepEqual(await messagesIn({ 'main.js': js`function open(contents) { contents.ipc.handle('for-this-window', () => 1); contents.mainFrame.ipc.on('for-its-frame', () => {}); }`, 'page.js': js`localStorage.setItem('a', 'b'); window.ipc.on('of-the-page', () => {}); window.ipc.handle('of-the-page-too', () => {});` }), ['for-its-frame', 'for-this-window']);
  });

  it('isn’t led astray by names every object has', async () => {
    assert.deepEqual(await messagesIn({ 'a.js': js`const e = require('electron'); e.ipcRenderer.constructor('x'); e.constructor.constructor('y'); e.ipcRenderer.toString('z'); e.ipcMain.on('ok', () => {});` }), ['ok']);
  });

  it('builds addresses as far as the code settles them, and only real ones', async () => {
    const f = await read({ 'main.js': js`
      const { net, shell } = require('electron'); const https = require('https'); const axios = require('axios');
      const host = 'https://api.example.com';
      fetch(host + '/users/' + id + '/notes'); net.request({ url: 'https://one.example.com/a' });
      https.request({ hostname: 'two.example.com', path: '/b', method: 'POST' }); axios.create({ baseURL: 'https://three.example.com' });
      shell.openExternal('https://help.example.com'); fetch('/relative'); fetch('https://' + anyHost + '/x'); new WebSocket('wss://live.example.com/feed');` });
    assert.deepEqual(f.found.map((x) => `${x.sink.what === 'address' && x.sink.by} ${x.text}`).sort(), [
      'WebSocket wss://live.example.com/feed', 'axios.create https://three.example.com', 'fetch https://api.example.com/users/…/notes', 'https.request https://two.example.com/b',
      'net.request https://one.example.com/a', 'shell.openExternal https://help.example.com',
    ]);
  });

  it('comes back from code that goes round in circles, or down without end', async () => {
    const deep = `require('electron').ipcMain.on(${'('.repeat(20_000)}'x'${')'.repeat(20_000)});`;
    const long = `const s = ${Array.from({ length: 20_000 }, () => `'a'`).join('+')}; require('electron').ipcMain.on(s, () => {});`;
    const f = await read({
      'a.js': js`const e = require('electron'); const a = { ...a, x: a.x }; const b = () => b(); class C extends C {} e.ipcMain.on(a.x, b); e.ipcMain.on(new C().y, b()); var loop = loop || (loop = {}); e.ipcMain.on(loop.z); e.ipcMain.on('still here', () => b());`,
      'b.js': js`import x from './c.js'; export default x; require('electron').ipcMain.on(x);`, 'c.js': js`import x from './b.js'; export default x; require('electron').ipcMain.on(x);`,
      'deep.js': deep, 'long.js': long,
    });
    assert.deepEqual(f.found.map((x) => x.text), ['still here']);
  });
});
