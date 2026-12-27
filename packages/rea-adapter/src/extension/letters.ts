// The messages that the parts of a browser extension send each other. The browser gives them no names: a message is an
// object, and its authors put the name into one of its fields, `{ type: 'save' }` or `{ action: 'save' }`. One listener
// gets them all and looks at that field to see what to do. This finds the field, the names, and the code behind each.
import { children, isFunction, keyOf, type Js, type JsFile, type Scope } from '../js/scope.js';
import type { Value, Values } from '../js/values.js';
import type { Point, Range } from '../js/finder.js';

/** Which way it goes: to the extension's own background and pages, into a website's page, or over a line that stays open. */
export type Way = 'inside' | 'to-page' | 'line';
export interface Sent {
  name: string;
  way: Way;
  at: Range;
  /** The extension's own function that sends it, when the name is given to that. */
  helper: { name: string | null; at: Range } | null;
}
export interface Answered {
  name: string;
  at: Range;
  /** Where it listens, and whether that's to websites and other extensions as well. */
  listener: Range;
  isOpen: boolean;
  /** What's done then: a branch, a case or a function. */
  code: { nodes: Js[]; file: JsFile };
  /** Nothing shows how the message gets there: only the name is the same. */
  isGuess?: true;
}

/** Fields that hold a name when nothing else tells. Where a listener compares one of its own, that counts more. */
const FIELDS = ['type', 'action', 'command', 'cmd', 'method', 'message', 'msg', 'event', 'name', 'op', 'operation', 'request', 'requestType', 'kind', 'what', 'topic', 'id', 'greeting', 'subject', 'func', 'call'];
const isField = (key: string): boolean => FIELDS.includes(key) || /(?:^|_)op$|(?:Type|Action|Command|Method|Event)$/u.test(key);
/** `offscreen` in `target` says whom it's for, and not what it is. */
const NOT_NAMES = /^(?:target|sender|source|from|to|scope|status|state|dest\w*|origin|channel|context|direction|which|reason|storage|mode|path)$/iu;
/** `true` is no name, and neither is a whole sentence or an address. */
const isName = (text: string): boolean => text.length > 0 && text.length <= 80 && !/\s{2}|\n|^https?:|^[\d.]+$/u.test(text) && text.split(' ').length <= 6;

const API = /^(?:runtime|extension|tabs)$/u;
const SENDS = /^send(?:Message|Request)$/u;
const LISTENS = /^on(?:Message|Request|MessageExternal|RequestExternal)$/u;

const bare = (e: Js): Js => (e.type === 'ChainExpression' || e.type === 'ParenthesizedExpression' ? e['expression'] : e);
const DEPTH = 4;

type Path = readonly (string | number)[];
interface From { of: Js; index: number; path: Path }
/** A function that sends what it's given: all of it, or a name that it puts into a message. */
interface Hands { way: Way; index: number; path: Path; isName: boolean; last: Range }

/** `chrome.runtime.sendMessage`, as `['runtime', 'sendMessage']`. A bundle can hide where `browser` came from, but not what's asked of it. */
export function browserCall(callee: Js, scope: Scope, file: JsFile, values: Values): string[] | null {
  const value = values.of(callee, scope, file);
  // `browser.runtime` in Chrome is what a polyfill makes of `chrome.runtime`, and says the same.
  if (value?.t === 'page') return value.path[0] === 'chrome' || value.path[0] === 'browser' || value.path[0] === 'messenger' ? value.path.slice(1) : null;
  if (value !== null) return null;
  const steps: string[] = [];
  let e = bare(callee);
  for (; e.type === 'MemberExpression' && !e['computed'] && steps.length < 4; e = bare(e['object'])) steps.unshift(e['property'].name);
  const at = steps.findIndex((s, i) => API.test(s) && (SENDS.test(steps[i + 1] ?? '') || (LISTENS.test(steps[i + 1] ?? '') && steps[i + 2] === 'addListener')));
  return at < 0 ? null : steps.slice(at);
}

export class Letters {
  readonly sent: Sent[] = [];
  readonly answered: Answered[] = [];
  /** Messages whose name only running the code would tell. */
  unnamed = 0;
  private readonly fields = new Map<string, number>();
  private readonly hands = new Map<Js, Hands[]>();
  private readonly sending: { c: Js; scope: Scope; file: JsFile; way: Way; message: Js | undefined }[] = [];

  constructor(private readonly files: readonly JsFile[], private readonly values: Values) {}

  run(): this {
    // Listeners first: what they look at says which field has the names.
    for (const file of this.files) for (const { node, scope } of file.calls) this.call(node, scope, file);
    for (const s of this.sending) this.say(s.message, s.scope, s.file, s.way, s.c, null);
    let fresh = new Set(this.hands.keys());
    for (let round = 0; round < DEPTH && fresh.size; round++) {
      const before = new Map([...this.hands].map(([fn, h]) => [fn, h.length]));
      for (const file of this.files) for (const { node, scope } of file.calls) this.through(node, scope, file, fresh);
      fresh = new Set([...this.hands].filter(([fn, h]) => (before.get(fn) ?? 0) < h.length).map(([fn]) => fn));
    }
    this.byName();
    return this;
  }

  /** Bigger ones keep a list of what answers what, filled from many files: `on('save', save)`, `{ save, load }`. A name that somebody sends and that has a function there is taken for the same. */
  private byName(): void {
    const known = new Set(this.answered.map((a) => a.name));
    const lost = new Set(this.sent.map((s) => s.name).filter((name) => !known.has(name) && name.length > 4 && !/^[a-z]+$/u.test(name)));
    if (!lost.size) return;
    for (const file of this.files) {
      const add = (name: string, node: Js, value: Value) => { if (value.t === 'function') this.answered.push({ name, at: this.range(node, file), listener: this.range(node, file), isOpen: false, code: { nodes: [value.node], file: value.file }, isGuess: true }); };
      const tables = new Map<Js, Scope>();
      for (const { node: c, scope } of file.calls) {
        const args = c['arguments'] as Js[];
        for (const a of args) if (a.type === 'ObjectExpression') tables.set(a, scope);
        const [name, does] = [args[0] && this.values.of(args[0], scope, file), args[1] && this.values.of(args[1], scope, file)];
        const callee = bare(c['callee']);
        if (name?.t === 'text' && lost.has(name.text) && does && callee.type === 'MemberExpression' && !callee['computed'] && /^(?:on|add|set|register|handle|listen|subscribe|when|route)/iu.test(callee['property'].name)) add(name.text, c, does);
      }
      for (const [fn, self] of file.methods) if (self?.of === 'object' && isFunction(fn)) tables.set(self.node, self.scope);
      for (const b of file.root.names.values()) if (b.init?.type === 'ObjectExpression') tables.set(b.init, b.scope);
      for (const [table, scope] of tables) {
        const rows = (table['properties'] as Js[]).flatMap((p): [string, Js][] => { const key = p.type === 'Property' ? keyOf(p) : null; return key !== null && lost.has(key) ? [[key, p['value']]] : []; });
        // One could be anything. Two that are both sent are no accident.
        if (rows.length > 1) for (const [name, does] of rows) { const value = this.values.of(does, scope, file); if (value) add(name, does, value); }
      }
    }
  }

  private range(n: Js, file: JsFile): Range { return { file: file.path, start: file.place(n.start), end: file.place(n.end) }; }

  private call(c: Js, scope: Scope, file: JsFile): void {
    const callee = bare(c['callee']);
    if (callee.type !== 'MemberExpression' || callee['computed']) return;
    const args = c['arguments'] as Js[];
    const last: string = callee['property'].name;
    if (last === 'postMessage' && this.isLine(callee['object'], scope, file)) { this.sending.push({ c, scope, file, way: 'line', message: args[0] }); return; }
    if (last === 'addListener' && bare(callee['object']).type === 'MemberExpression' && bare(callee['object'])['property'].name === 'onMessage' && this.isLine(bare(callee['object'])['object'], scope, file)) { this.listen(args[0], c, scope, file, false); return; }
    if (!/^(?:sendMessage|sendRequest|addListener)$/u.test(last)) return;
    const path = browserCall(callee, scope, file, this.values);
    if (!path || !API.test(path[0]!)) return;
    if (SENDS.test(path[1] ?? '') && path.length === 2) {
      // `tabs.sendMessage(tab, message)`, and `runtime.sendMessage(extension, message)` where the first is somebody's id.
      const isTab = path[0] === 'tabs';
      const first = args[0] && this.values.of(args[0], scope, file);
      const message = isTab ? args[1] : args.length > 1 && (first?.t === 'text' ? /^[a-p]{32}$/u.test(first.text) || args[1]!.type === 'ObjectExpression' : args[1]!.type === 'ObjectExpression' && args[0]!.type !== 'ObjectExpression') ? args[1] : args[0];
      this.sending.push({ c, scope, file, way: isTab ? 'to-page' : 'inside', message });
    } else if (LISTENS.test(path[1] ?? '') && path[2] === 'addListener') this.listen(args[0], c, scope, file, /External$/u.test(path[1]!));
  }

  /** What `runtime.connect` gives back, and what a listener for lines is given. */
  private isLine(e: Js, scope: Scope, file: JsFile, depth = 0): boolean {
    e = bare(e);
    if (depth > 3) return false;
    if (e.type === 'CallExpression') { const callee = bare(e['callee']); const path = callee.type === 'MemberExpression' ? this.values.of(callee, scope, file) : null; return path?.t === 'page' && /^(?:chrome|browser)\.(?:runtime|tabs|extension)\.connect$/u.test(path.path.join('.')); }
    if (e.type === 'AssignmentExpression') return this.isLine(e['right'], scope, file, depth + 1);
    if (e.type !== 'Identifier') return false;
    const b = scope.find(e['name']);
    if (!b) return false;
    if (b.kind === 'param' && b.index === 0) {
      const given = file.calls.find((c) => (c.node['arguments'] as Js[]).includes(b.of!));
      const on = given && bare(given.node['callee']);
      return on?.type === 'MemberExpression' && on['property'].name === 'addListener' && /^onConnect(?:External)?$/u.test(bare(on['object'])['property']?.name ?? '');
    }
    return b.init !== null && !b.path.length && this.isLine(b.init, b.scope, file, depth + 1);
  }

  /** The parameter that an expression is, or is taken from. */
  private paramOf(e: Js | null | undefined, scope: Scope, depth = 0): From | null {
    if (!e || depth > 8) return null;
    e = bare(e);
    if (e.type === 'MemberExpression') {
      const key = e['computed'] ? (e['property'].type === 'Literal' ? String(e['property'].value) : null) : e['property'].name as string;
      const inner = key === null ? null : this.paramOf(e['object'], scope, depth + 1);
      return inner && { ...inner, path: [...inner.path, key!] };
    }
    // `message || {}`, `message ?? {}`, `message && message.type`
    if (e.type === 'LogicalExpression') return this.paramOf(e['operator'] === '&&' ? e['right'] : e['left'], scope, depth + 1);
    if (e.type !== 'Identifier') return null;
    const b = scope.find(e['name']);
    if (b?.kind === 'param' && !b.path.includes('…')) return { of: b.of!, index: b.index!, path: b.path };
    // `(...all) => { const [message, sender] = all; … }`
    if (b?.kind === 'param' && b.path.length === 1) return { of: b.of!, index: b.index!, path: b.path };
    if (b?.init && b.writes === 0 && (b.kind === 'const' || b.kind === 'let' || b.kind === 'var') && !b.path.includes('…')) {
      const from = this.paramOf(b.init, b.scope, depth + 1);
      const [first, ...rest] = b.path;
      return from && (from.path[0] === '…' && typeof first === 'number' ? { ...from, index: from.index + first, path: rest } : { ...from, path: [...from.path, ...b.path] });
    }
    return null;
  }

  private listen(e: Js | undefined, c: Js, scope: Scope, file: JsFile, isOpen: boolean): void {
    if (!e) return;
    const listener = this.range(c, file);
    const seen = new Set<Js>();
    const look = (value: Value | null, index: number, path: Path, depth: number) => {
      if (value?.t !== 'function' || seen.has(value.node) || depth > DEPTH) return;
      seen.add(value.node);
      this.branches(value.node, value.file, index, path, (name, field, code, n) => {
        if (field !== '' && NOT_NAMES.test(field)) return;
        if (field !== '') this.fields.set(field, (this.fields.get(field) ?? 0) + 1);
        if (isName(name)) this.answered.push({ name, at: this.range(n, value.file), listener, isOpen, code: { nodes: code, file: value.file } });
      }, (to, i, more) => look(to, i, more, depth + 1));
    };
    look(this.values.of(e, scope, file), 0, [], 0);
  }

  /** Everywhere in a listener that a field of the message is held against a text. `on`: another function that the message is handed to. */
  private branches(fn: Js, file: JsFile, index: number, base: Path, each: (name: string, field: string, code: Js[], at: Js) => void, on: (to: Value | null, index: number, path: Path) => void): void {
    /** The way from the message to what's looked at. Null for anything else. */
    const wayTo = (e: Js, scope: Scope): Path | null => { const p = this.paramOf(e, scope); return p && p.of === fn && p.index === index && base.every((step, i) => p.path[i] === step) ? p.path.slice(base.length) : null; };
    const fieldOf = (e: Js, scope: Scope): string | null => { const way = wayTo(e, scope); return way && way.length <= 2 ? String(way.at(-1) ?? '') : null; };
    const textsOf = (e: Js, scope: Scope): string[] => { const v = this.values.of(e, scope, file); return v?.t === 'text' ? [v.text] : v?.t === 'list' ? v.items.flatMap((x) => (x?.t === 'text' ? [x.text] : [])) : []; };
    /** What a condition compares, for `a || b` both. `isNot`: the code goes on where it's none of these. */
    const compared = (e: Js, scope: Scope): { names: string[]; field: string; isNot: boolean } | null => {
      e = bare(e);
      if (e.type === 'LogicalExpression') {
        const [one, other] = [compared(e['left'], scope), compared(e['right'], scope)];
        if (one && other && one.isNot === other.isNot && one.field === other.field && (e['operator'] === '||') !== one.isNot) return { ...one, names: [...one.names, ...other.names] };
        return e['operator'] === '&&' ? (one && !one.isNot ? one : other && !other.isNot ? other : null) : one?.isNot ? one : other?.isNot ? other : null;
      }
      if (e.type === 'BinaryExpression' && /^[!=]==?$/u.test(e['operator'])) for (const [a, b] of [[e['left'], e['right']], [e['right'], e['left']]] as [Js, Js][]) {
        const field = fieldOf(a, scope);
        const names = field === null ? [] : textsOf(b, scope);
        if (field !== null && names.length === 1) return { names, field, isNot: e['operator'][0] === '!' };
      }
      // `['save', 'load'].includes(message.type)`
      if (e.type === 'CallExpression' && bare(e['callee']).type === 'MemberExpression' && /^(?:includes|has)$/u.test(bare(e['callee'])['property'].name ?? '')) {
        const field = e['arguments'][0] ? fieldOf(e['arguments'][0], scope) : null;
        const names = field === null ? [] : textsOf(bare(e['callee'])['object'], scope);
        if (field !== null && names.length) return { names, field, isNot: false };
      }
      return null;
    };
    const todo: { n: Js; scope: Scope }[] = [{ n: fn, scope: file.inside.get(fn)! }];
    for (let steps = 0; todo.length && steps < 60_000; steps++) {
      const { n, scope: outer } = todo.pop()!;
      const scope = file.inside.get(n) ?? outer;
      if (n.type === 'IfStatement' || n.type === 'ConditionalExpression') {
        const is = compared(n['test'], scope);
        if (is) {
          const rest = is.isNot && !n['alternate'] ? restAfter(n, fn) : null;
          for (const name of is.names) each(name, is.field, is.isNot ? (n['alternate'] ? [n['alternate']] : rest ?? []) : [n['consequent']], n['test']);
        }
      } else if (n.type === 'LogicalExpression' && n['operator'] === '&&') {
        const is = compared(n['left'], scope);
        if (is && !is.isNot && bare(n['right']).type !== 'BinaryExpression') for (const name of is.names) each(name, is.field, [n['right']], n['left']);
      } else if (n.type === 'SwitchStatement') {
        const field = fieldOf(n['discriminant'], scope);
        const cases = n['cases'] as Js[];
        if (field !== null) for (const [i, one] of cases.entries()) for (const name of one['test'] ? textsOf(one['test'], scope) : []) {
          // Several names can share what comes after the last of them.
          const at = cases.findIndex((x, k) => k >= i && (x['consequent'] as Js[]).length > 0);
          each(name, field, at < 0 ? [] : cases[at]!['consequent'], one['test']);
        }
      } else if (n.type === 'MemberExpression' && n['computed']) {
        // `handlers[message.type](message)`
        const field = fieldOf(n['property'], scope);
        const table = field === null ? null : this.values.of(n['object'], scope, file);
        if (field !== null && table) for (const [name, does] of this.values.entriesOf(table)?.all.slice(0, 500) ?? []) if (does?.t === 'function') each(name, field, [does.node], n);
      } else if (n.type === 'CallExpression' || n.type === 'NewExpression') {
        for (const [i, a] of (n['arguments'] as Js[]).entries()) {
          const way = a.type === 'SpreadElement' ? null : wayTo(a, scope);
          if (way && way.length <= 1) on(this.values.of(n['callee'], scope, file), i, []);
        }
      }
      for (const c of children(n)) todo.push({ n: c, scope });
    }
  }

  /** The name in a message, as far as it's written. */
  private say(e: Js | undefined, scope: Scope, file: JsFile, way: Way, c: Js, helper: Sent['helper']): void {
    if (!e) return;
    const add = (name: string) => { if (isName(name)) this.sent.push({ name, way, at: this.range(c, file), helper }); };
    const e2 = bare(e);
    if (e2.type === 'ConditionalExpression') { this.say(e2['consequent'], scope, file, way, c, helper); this.say(e2['alternate'], scope, file, way, c, helper); return; }
    const value = this.values.of(e2, scope, file);
    if (value?.t === 'text') { add(value.text); return; }
    const at = this.nameIn(e2, scope, file);
    if (at) {
      const texts = this.textsOf(at.e, at.scope, file);
      if (texts.length) { texts.forEach(add); return; }
      const from = this.paramOf(at.e, at.scope);
      if (from) { this.hand(from.of, { way, index: from.index, path: from.path, isName: true, last: helper?.at ?? this.range(c, file) }); return; }
    }
    const known = value?.t === 'object' ? this.fieldsOf().map((f) => this.values.member(value, f)).find((v) => v?.t === 'text') : null;
    if (known?.t === 'text') { add(known.text); return; }
    // `{ from: 'popup', ...message }` is what it was given, with a little more.
    const spread = e2.type === 'ObjectExpression' ? (e2['properties'] as Js[]).flatMap((p) => (p.type === 'SpreadElement' ? this.paramOf(p['argument'], scope) ?? [] : []))[0] : undefined;
    const from = spread ?? this.paramOf(e2, scope);
    if (from) this.hand(from.of, { way, index: from.index, path: from.path, isName: false, last: helper?.at ?? this.range(c, file) }); else this.unnamed++;
  }
  private textsOf(e: Js, scope: Scope, file: JsFile): string[] {
    e = bare(e);
    if (e.type === 'ConditionalExpression') return [...this.textsOf(e['consequent'], scope, file), ...this.textsOf(e['alternate'], scope, file)];
    const v = this.values.of(e, scope, file);
    return v?.t === 'text' ? [v.text] : [];
  }
  private fieldsOf(): string[] { return [...new Set([...[...this.fields].sort((a, b) => b[1] - a[1]).map(([f]) => f), ...FIELDS])]; }
  /** The field of an object that has the name: one that listeners look at, or else one that's called like it. */
  private nameIn(e: Js, scope: Scope, file: JsFile, depth = 0): { e: Js; scope: Scope } | null {
    e = bare(e);
    if (e.type === 'Identifier' && depth < 3) { const b = scope.find(e['name']); return b?.init && b.kind !== 'param' && !b.path.length ? this.nameIn(b.init, b.scope, file, depth + 1) : null; }
    // `{ ...message, id }` and `Object.assign({ type: 'save' }, more)`
    if (e.type === 'CallExpression' && bare(e['callee']).type === 'MemberExpression' && bare(e['callee'])['property'].name === 'assign') { for (const a of e['arguments'] as Js[]) { const at = this.nameIn(a, scope, file, depth + 1); if (at) return at; } return null; }
    if (e.type !== 'ObjectExpression') return null;
    const own = new Map((e['properties'] as Js[]).flatMap((p): [string, Js][] => { const key = p.type === 'Property' ? keyOf(p) : null; return key === null ? [] : [[key, p['value']]]; }));
    for (const key of [...this.fieldsOf(), ...[...own.keys()].filter(isField)]) { const v = own.get(key); if (v) return { e: v, scope }; }
    for (const p of e['properties'] as Js[]) if (p.type === 'SpreadElement') { const at = this.nameIn(p['argument'], scope, file, depth + 1); if (at) return at; }
    return null;
  }

  private hand(fn: Js, h: Hands): void {
    const list = this.hands.get(fn) ?? [];
    if (!list.some((x) => x.index === h.index && x.way === h.way && x.isName === h.isName && x.path.join() === h.path.join())) this.hands.set(fn, [...list, h]);
  }
  /** A call to one of the extension's own functions that send what they're given. */
  private through(c: Js, scope: Scope, file: JsFile, fresh: ReadonlySet<Js>): void {
    if (c.type !== 'CallExpression') return;
    const target = this.values.of(c['callee'], scope, file);
    if (target?.t !== 'function' || !fresh.has(target.node)) return;
    const callee = bare(c['callee']);
    const name: string | null = target.node['id']?.name ?? (callee.type === 'Identifier' ? callee['name'] : callee.type === 'MemberExpression' && !callee['computed'] ? callee['property'].name : null);
    for (const h of this.hands.get(target.node) ?? []) {
      const arg = h.path.reduce<Js | undefined>((x, step) => (x && bare(x).type === 'ObjectExpression' ? (bare(x)['properties'] as Js[]).find((p) => p.type === 'Property' && keyOf(p) === step)?.['value'] : undefined), (c['arguments'] as Js[])[h.index]);
      if (!arg) continue;
      const helper = { name, at: h.last };
      if (!h.isName) { this.say(arg, scope, file, h.way, c, helper); continue; }
      const texts = this.textsOf(arg, scope, file);
      for (const text of texts) if (isName(text)) this.sent.push({ name: text, way: h.way, at: this.range(c, file), helper });
      const from = texts.length ? null : this.paramOf(arg, scope);
      if (from) this.hand(from.of, { ...h, index: from.index, path: from.path }); else if (!texts.length) this.unnamed++;
    }
  }
}

/** `if (message.type !== 'save') return;` leaves what comes after it for that one. */
function restAfter(n: Js, fn: Js): Js[] | null {
  const leaves = bare(n['consequent']).type === 'ReturnStatement' || (n['consequent'].type === 'BlockStatement' && n['consequent'].body.at(-1)?.type === 'ReturnStatement');
  if (!leaves) return null;
  for (const todo: Js[] = [fn]; todo.length;) {
    const at = todo.pop()!;
    const body: Js[] | undefined = at.type === 'BlockStatement' ? at['body'] : undefined;
    const i = body?.indexOf(n) ?? -1;
    if (body && i >= 0) return body.slice(i + 1);
    for (const c of children(at)) if (c.start <= n.start && c.end >= n.end) todo.push(c);
  }
  return null;
}
export { isFunction, type Point };
