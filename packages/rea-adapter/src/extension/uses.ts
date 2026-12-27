// What an extension's scripts ask of the browser and of the pages they're put into, call by call: `chrome.tabs.query`,
// `fetch`, a listener for keys. And which more of its own files it loads while it runs.
import type { Finder, Range } from '../js/finder.js';
import type { Js, JsFile, Scope } from '../js/scope.js';
import { sinkOf } from '../js/sinks.js';
import type { Value, Values } from '../js/values.js';
import { browserCall } from './letters.js';

/** `browser`: a function that only extensions have. `page`: one that every website has. `program` and `extension`: who it talks to on the computer, by name. */
export interface Asks { of: 'browser' | 'page' | 'program' | 'extension'; member: string; at: Range }
export interface Stored { name: string; area: string; at: Range }
/** The browser is asked to run a function whenever something happens. */
export interface Listens { event: string; at: Range; code: { node: Js; file: JsFile } | null }
/** A file of its own that a script puts somewhere: into a website, or on the screen. */
export interface Brought { path: string; as: 'website' | 'page'; by: string; at: Range }

const bare = (e: Js): Js => (e.type === 'ChainExpression' ? e['expression'] : e);
/** Extensions go by 32 letters from a to p, or by an address in Firefox. */
const EXTENSION = /^(?:[a-p]{32}|[\w.-]+@[\w.-]+|\{[\da-f-]{36}\})$/iu;
const AREAS = /^(?:local|sync|session|managed)$/u;
/** What a page is listened to for, when that says something about the person in front of it. */
const EVENTS = /^(?:key(?:down|up|press)|input|copy|cut|paste|submit|(?:before)?input|message)$/u;
/** Functions that every page has, and that say what a script is after. */
const PAGE = /^(?:navigator\.(?:clipboard\.(?:readText|read|writeText|write)|geolocation\.\w+|mediaDevices\.\w+|sendBeacon)|document\.execCommand|eval|Function|fetch|indexedDB\.open)$/u;

export class Uses {
  readonly asks: Asks[] = [];
  readonly stored: Stored[] = [];
  readonly brought: Brought[] = [];
  readonly listens: Listens[] = [];
  constructor(private readonly finder: Finder) {}

  private range(n: Js, file: JsFile): Range { return { file: file.path, start: file.place(n.start), end: file.place(n.end) }; }

  run(): this {
    const { values } = this.finder;
    for (const file of this.finder.files) {
      const seen = new Set<string>();
      const add = (of: Asks['of'], member: string, node: Js) => { const key = `${of} ${member}`; if (seen.has(key)) return; seen.add(key); this.asks.push({ of, member, at: this.range(node, file) }); };
      for (const { node: c, scope } of file.calls) {
        const callee = bare(c['callee']);
        const args = c['arguments'] as Js[];
        const value = values.of(callee, scope, file);
        const path = browserCall(callee, scope, file, values);
        if (path) this.browser(path, c, args, scope, file, add);
        else if (value?.t === 'page' && value.path.length) {
          const name = value.path.join('.');
          // `Function('return this')()` is how packed code gets at the page. What it runs is written right there.
          const isWritten = /^(?:eval|Function)$/u.test(name) && args.length > 0 && args.every((a) => values.of(a, scope, file)?.t === 'text');
          if (isWritten) continue;
          if (PAGE.test(name)) add('page', name, c);
          else if (name === 'XMLHttpRequest' || name === 'WebSocket' || name === 'EventSource') add('page', name, c);
        }
        if (callee.type === 'MemberExpression' && !callee['computed'] && callee['property'].name === 'addEventListener') {
          const event = values.of(args[0], scope, file);
          if (event?.t === 'text' && EVENTS.test(event.text)) add('page', `on ${event.text}`, c);
        }
        this.puts(callee, c, args, scope, file);
      }
      // These are read rather than called.
      for (const [pattern, member] of [[/\bdocument\.cookie\b/gu, 'document.cookie'], [/\[type=\\?["']?password|type\s*={2,3}\s*["']password["']|["']password["']\s*={2,3}\s*\w+\.type/giu, 'password fields']] as const) {
        const at = pattern.exec(file.code);
        if (at) add('page', member, { start: at.index, end: at.index + at[0].length } as Js);
      }
    }
    return this;
  }

  private texts(v: Value | null): string[] { return v?.t === 'text' ? [v.text] : v?.t === 'list' ? v.items.flatMap((x) => (x?.t === 'text' ? [x.text] : [])) : []; }
  private browser(path: string[], c: Js, args: Js[], scope: Scope, file: JsFile, add: (of: Asks['of'], member: string, node: Js) => void): void {
    const { values } = this.finder;
    const given = (i: number) => (args[i] ? values.of(args[i], scope, file) : null);
    // `tabs.onUpdated.addListener`: what counts is what it waits for.
    const member = path.filter((p) => p !== 'addListener' && p !== 'removeListener').join('.');
    if (path.length < 2 || path.at(-1) === 'removeListener' || path.at(-1) === 'hasListener') return;
    if (path[0] === 'storage' && AREAS.test(path[1] ?? '') && /^(?:get|set|remove)$/u.test(path[2] ?? '')) {
      const keys = given(0);
      const names = keys?.t === 'object' ? values.entriesOf(keys)?.all.map(([k]) => k) ?? [] : this.texts(keys);
      for (const name of names.slice(0, 60)) if (name.length <= 120) this.stored.push({ name, area: path[1]!, at: this.range(c, file) });
      add('browser', `storage.${path[1]}`, c);
      return;
    }
    add('browser', member, c);
    if (path.at(-1) === 'addListener' && !/^(?:runtime|extension)\.on(?:Message|Connect|Request|Suspend)/u.test(member)) { const code = given(0); this.listens.push({ event: member, at: this.range(c, file), code: code?.t === 'function' ? { node: code.node, file: code.file } : null }); }
    const [first] = this.texts(given(0));
    if (/^runtime\.(?:connectNative|sendNativeMessage)$/u.test(member)) add('program', first ?? 'a program', c);
    if (/^runtime\.(?:sendMessage|connect)$/u.test(member) && first && EXTENSION.test(first)) add('extension', first, c);
    const inside = (key: string) => this.texts(values.member(given(member.startsWith('tabs.') && args.length > 1 && given(0)?.t !== 'object' ? 1 : 0), key));
    const bring = (as: Brought['as'], paths: string[]) => { for (const p of paths) { const own = this.own(p); if (own) this.brought.push({ path: own, as, by: member, at: this.range(c, file) }); } };
    if (/^(?:scripting|tabs)\.executeScript$/u.test(member)) bring('website', [...inside('files'), ...inside('file')]);
    if (member === 'scripting.registerContentScripts') { const all = given(0); if (all?.t === 'list') bring('website', all.items.flatMap((x) => this.texts(values.member(x, 'js')))); }
    if (/^(?:offscreen\.createDocument|windows\.create|tabs\.create|tabs\.update|sidePanel\.setOptions|action\.setPopup)$/u.test(member)) bring('page', [...inside('url'), ...inside('path'), ...inside('popup')]);
  }
  /** `script.src = chrome.runtime.getURL('page.js')` and `import(chrome.runtime.getURL('content.js'))`: the file goes to where this runs. */
  private puts(callee: Js, c: Js, args: Js[], scope: Scope, file: JsFile): void {
    const path = this.finder.values.of(callee, scope, file);
    if (path?.t !== 'page' || !/^(?:chrome|browser)\.(?:runtime|extension)\.getURL$/u.test(path.path.join('.'))) return;
    const [first] = this.texts(args[0] ? this.finder.values.of(args[0], scope, file) : null);
    const own = first === undefined ? null : this.own(first);
    if (own && /\.(?:[cm]?js|html?)$/iu.test(own)) this.brought.push({ path: own, as: /\.html?$/iu.test(own) ? 'page' : 'website', by: 'runtime.getURL', at: this.range(c, file) });
  }
  /** A path in the extension. Null for an address of somebody else's. */
  private own(path: string): string | null { return /^(?!chrome-extension:|moz-extension:)[a-z][\w+.-]*:/iu.test(path) ? null : path.replace(/^(?:chrome|moz)-extension:\/\/[^/]*\//iu, '').replace(/[?#].*$/su, '').replace(/^\/+|^\.\//u, '') || null; }
}

/** What a call leads to outside of the extension's own code, for whoever follows what an answer does. */
export const outsideOf = (values: Values) => (callee: Js, scope: Scope, file: JsFile): { module: string; member: string } | null => {
  const path = browserCall(callee, scope, file, values);
  // Messages have a place of their own on the map.
  if (path) return path.length < 2 || /^(?:runtime|extension)$/u.test(path[0]!) || path[1] === 'sendMessage' || /Listener$/u.test(path.at(-1)!) || path[0] === 'i18n' ? null : { module: 'browser', member: path[0] === 'storage' && path.length > 2 ? `storage.${path[1]}.${path[2]}` : path.join('.') };
  const value = values.of(callee, scope, file);
  return value?.t === 'page' && sinkOf(value, false)?.what === 'address' ? { module: 'page', member: value.path.join('.') } : null;
};
