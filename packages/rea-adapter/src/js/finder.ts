// What an Electron app's code says to the world around it, where a reader can't see it at a glance.
//
// `ipcRenderer.invoke('save-note')` names its message on the spot. Many apps write `invoke('save-note')` instead, with
// a function of their own in between that hands the name on, or offer their page one bridge function for every message,
// or register a table of them in a loop. This finds the functions that hand a text on to such a call, and then every
// call that gives them one, through as many of them as there are. Saved settings and web addresses go the same way.
import { children, isFunction, type Binding, type Js, type JsFile, type Scope } from './scope.js';
import { givenTo } from './doing.js';
import { bare, called, messageCall, sinkKey, sinkOf, type Runs, type Sink } from './sinks.js';
import { returned, Values, type Modules, type Value } from './values.js';

export interface Point { line: number; column: number }
export interface Range { file: string; start: Point; end: Point }
/** A function of the app's, somewhere in its code. `also`: what a function that made it was given, which is what runs in the end: `debounce(() => { … })`. */
export interface Code { node: Js; file: JsFile; also?: Code[]; /** For a whole file: other code asks for it, and it isn't started by itself. */ isAsked?: true }

/** One message, setting or address named somewhere in the code. */
export interface Found {
  sink: Sink;
  text: string;
  /** The call that names it. */
  at: Range;
  /** The app's own function that call goes to, when it isn't the last one, and the last call inside it. */
  helper: { name: string | null; at: Range } | null;
  /** What the page calls to send it: `window.api.invoke`. */
  bridge: string | null;
  /** The function of a bridge that the call is written in: `api.save`. */
  member: string | null;
  /** The function that's run when the message arrives. */
  handler: Code | null;
  /** Found by its name alone, next to a function: how that gets to what calls it couldn't be followed. */
  isKept?: true;
}
/** Something outside is asked to run a function whenever something happens: `workspace.onDidSaveTextDocument`. */
export interface Awaited { name: string; at: Range; handler: Code | null }
/** The last call inside such a function: REA lists it as a message whose name it can't read. */
export interface Helper { at: Range; names: number; unnamed: number }
/** `new BrowserWindow({ … })`, with the settings that are written out. */
export interface OpenedWindow { at: Range; settings: [name: string, on: boolean][]; preload: string | null }
/** The first place where a file uses something from outside: `{ module: 'electron', feature: 'shell' }`. */
export interface Used { module: string; feature: string; at: Range }
/** `win.loadFile('index.html')`: a page of the app's own that a window is told to show. */
export interface ShownPage { at: Range; path: string; by: 'loadFile' | 'loadURL' }
/** What a preload script puts under `window`. */
export interface Bridge { key: string; at: Range; members: string[]; /** Null when the code puts it together in a way this can't follow. */ value: Value | null; /** There may be more in it than `members`. */ open: boolean }
/** A web address that's written in the code. Nothing says that it's asked. */
export interface NamedAddress { value: string; at: Range }
/** The page calls a function of a bridge. */
export interface BridgeCall { key: string; member: string; at: Range }

type Way = readonly (string | number)[];
/** A function that hands one of its parameters to a call that leads out of the app. */
interface Hands {
  sink: Sink;
  /** Which parameter, and the way into it: `send({ channel })`. */
  index: number;
  path: Way;
  /** What it puts around the text: `app-${name}`. */
  before: string;
  after: string;
  /** The parameter that holds the function to run, when it registers one. */
  listener: { index: number; path: Way } | null;
  /** The parameter that has to be a window's contents: `send(win.webContents, 'x')`. */
  contents: number | null;
  /** The call is inside a function that this one gives back: `const save = message('save')`. */
  later: boolean;
  last: Code;
}
/** A text that comes in through a parameter, with the fixed text put around it. */
interface Given { of: Js; index: number; path: Way; before: string; after: string }
/** `app-` in front of `save`, and not twice: `name.startsWith('app-') ? name : \`app-${name}\`` is how many write it. */
const around = (before: string, text: string, after: string) => `${before && text.startsWith(before) ? '' : before}${text}${after}`;
type Give = (e: Js | undefined) => Js | undefined;
type Call = JsFile['calls'][number];

/** The most of the app's own functions a text is followed through. */
const ROUNDS = 6;
const LONGEST_TEXT = 300;
const ADDRESS = /^(?:https?|wss?):\/\/(?:[\w-]+\.)*[\w-]+(?::\d+)?(?:[/?#]|$)/iu;
/** The computer itself, where a server runs while an app is being made. */
const LOCAL = /^\w+:\/\/(?:localhost|127\.|0\.0\.0\.0|\[::1\])/iu;
/** The window settings that say something about safety or how the page runs. */
export const WINDOW_SETTINGS = [
  'contextIsolation', 'nodeIntegration', 'nodeIntegrationInWorker', 'nodeIntegrationInSubFrames', 'sandbox', 'webSecurity', 'allowRunningInsecureContent', 'webviewTag',
  'javascript', 'devTools', 'backgroundThrottling', 'spellcheck', 'enableRemoteModule', 'experimentalFeatures', 'offscreen',
];

export class Finder {
  readonly values: Values;
  readonly found: Found[] = [];
  readonly helpers = new Map<string, Helper>();
  readonly windows: OpenedWindow[] = [];
  readonly pages: ShownPage[] = [];
  /** Files worth reading that weren't: there was no room for them. */
  skipped: string[] = [];
  /** Files that aren't JavaScript as this knows it. */
  odd: string[] = [];
  /** Addresses written in the app's own scripts, those of files that weren't read any further included. */
  named: NamedAddress[] = [];
  readonly used: Used[] = [];
  /** What each file loads by name, each name once. */
  readonly loads: { specifier: string; at: Range }[] = [];
  readonly bridges: Bridge[] = [];
  readonly bridgeCalls: BridgeCall[] = [];
  /** Added by readers of kinds of apps that have them. */
  readonly events: Awaited[] = [];
  /** Where it starts a program, and nothing in the code says which. */
  readonly unnamed: { by: string; at: Range }[] = [];
  /** The last call inside a function that's given a program's name or command line. */
  private readonly starters = new Map<string, { by: string; at: Range }>();
  private isInEditor = false;
  private readonly hands = new Map<Js, Hands[]>();
  /** The functions of the bridges, each with the name the page calls it by. For one that a call made, that call. */
  private readonly members = new Map<Js, string>();
  /** Addresses that a function finishes with what it's given. */
  private readonly unfinished = new Set<Found>();
  /** For every function handed to a call: that call. */
  private readonly givenTo = new Map<JsFile, Map<Js, { node: Js; scope: Scope }>>();

  /** `known`: names under `window` that are bridges, for scripts whose preload script isn't here. */
  constructor(readonly files: JsFile[], modules: Modules, private readonly known: ReadonlySet<string> = new Set()) {
    this.values = new Values(modules);
  }

  run(): this {
    this.isInEditor = this.files.some((f) => f.loads.some((l) => l.specifier === 'vscode'));
    for (const file of this.files) {
      const all = new Map<Js, { node: Js; scope: Scope }>();
      for (const { node, scope } of file.calls) for (const a of node['arguments'] as Js[]) if (isFunction(a)) all.set(a, { node, scope });
      this.givenTo.set(file, all);
    }
    for (const file of this.files) for (const { node, scope } of file.calls) this.exposed(node, scope, file);
    for (const file of this.files) {
      const seen = new Set<string>();
      const named = new Set<string>();
      for (const { specifier, node } of file.loads) if (!named.has(specifier)) { named.add(specifier); this.loads.push({ specifier, at: this.range(node, file) }); }
      for (const c of file.calls) { this.direct(c.node, c.scope, file); this.outside(c.node, c.scope, file, seen); }
    }
    // Each round finds functions that hand their text on to ones already found.
    let fresh = new Set(this.hands.keys());
    for (let round = 0; round < ROUNDS && fresh.size; round++) {
      const before = new Map([...this.hands].map(([fn, h]) => [fn, h.length]));
      for (const file of this.files) for (const c of file.calls) this.through(c, file, fresh);
      fresh = new Set([...this.hands].filter(([fn, h]) => (before.get(fn) ?? 0) < h.length).map(([fn]) => fn));
    }
    for (const file of this.files) for (const c of file.calls) this.through(c, file, null);
    for (const [key, starter] of this.starters) { const h = this.helpers.get(key); if (!h || h.names === 0 || h.unnamed > 0) this.unnamed.push(starter); }
    // `https://api.example.com/…`, once every call that finishes it is known, says nothing more.
    keepIf(this.found, (f) => { const h = this.unfinished.has(f) ? this.helpers.get(placeKey(f.at)) : undefined; return !h || h.names === 0 || h.unnamed > 0; });
    return this;
  }

  private range(n: Js, file: JsFile): Range { return { file: file.path, start: file.place(n.start), end: file.place(n.end) }; }

  /** What a call does, by what's called. */
  private sinkAt(callee: Js, isNew: boolean, scope: Scope, file: JsFile): Sink | null {
    const value = this.values.of(callee, scope, file);
    const known = sinkOf(value, isNew);
    if (known || isNew || callee.type !== 'MemberExpression' || callee['computed'] || value?.t === 'page') return known;
    // Which terminal that is can't always be followed: `window.terminals.find(…) ?? window.createTerminal()`.
    if (this.isInEditor && callee['property'].name === 'sendText' && value?.t !== 'function') return { what: 'program', by: 'terminal.sendText' };
    // A bundle can hide where `ipcRenderer` came from, but not its name. And `webContents` is never imported.
    const object: Js = bare(callee['object']);
    return object.type === 'MemberExpression' && !object['computed'] ? messageCall(object['property'].name, callee['property'].name) : null;
  }

  /** The parameter an expression is, or is taken from. Only when it's never given anything else. */
  private paramOf(e: Js | null | undefined, scope: Scope): { of: Js; index: number; path: Way } | null {
    if (e?.type === 'MemberExpression' && !e['computed']) {
      const inner = this.paramOf(e['object'], scope);
      return inner && { ...inner, path: [...inner.path, e['property'].name] };
    }
    // `(...args) => ipcRenderer.invoke(...args)`: the name is the first of them.
    if (e?.type === 'SpreadElement' && e['argument'].type === 'Identifier') {
      const all = scope.find(e['argument'].name);
      return all?.kind === 'param' && all.writes === 0 && all.path.length === 1 && all.path[0] === '…' ? { of: all.of!, index: all.index!, path: [] } : null;
    }
    if (e?.type !== 'Identifier') return null;
    const b = scope.find(e['name']);
    if (b?.kind === 'param' && b.writes === 0 && !b.path.includes('…')) return { of: b.of!, index: b.index!, path: b.path };
    // `const { channel } = options`
    if (b && b.writes === 0 && b.init && (b.kind === 'const' || b.kind === 'let' || b.kind === 'var') && !b.path.includes('…')) {
      const from = this.paramOf(b.init, b.scope);
      return from && { ...from, path: [...from.path, ...b.path] };
    }
    return null;
  }
  /** A text made from a parameter: the parameter alone, or with fixed text around it. */
  private textFrom(e: Js | undefined, scope: Scope, file: JsFile, depth = 0): Given | null {
    // Nobody puts a name together from more pieces than that.
    if (!e || depth > 60) return null;
    const alone = this.paramOf(e, scope);
    if (alone) return { ...alone, before: '', after: '' };
    if (e.type === 'ConditionalExpression') {
      const [one, other] = [this.textFrom(e['consequent'], scope, file, depth + 1), this.textFrom(e['alternate'], scope, file, depth + 1)];
      return one && other && one.of === other.of && one.index === other.index ? (one.before.length + one.after.length > other.before.length + other.after.length ? one : other) : null;
    }
    // `send(withPrefix(name))`, where that function only puts something around it.
    const made = e.type === 'CallExpression' ? this.values.of(e['callee'], scope, file) : null;
    const text = made?.t === 'function' ? returned(made.node) : null;
    if (made?.t === 'function' && text) {
      const inside = this.textFrom(text, made.file.inside.get(made.node)!, made.file, depth + 1);
      const outer = inside?.of === made.node && !inside.path.length ? this.textFrom(e['arguments'][inside.index], scope, file, depth + 1) : null;
      return outer && { ...outer, before: inside!.before + outer.before, after: outer.after + inside!.after };
    }
    let given: Given | null = null;
    let before = '';
    for (const p of piecesOf(e)) {
      const fixed = typeof p === 'string' ? p : textOf(this.values.of(p, scope, file));
      if (fixed !== null) {
        if (given) given.after += fixed; else before += fixed;
        continue;
      }
      const inner: Given | null = given ? null : this.textFrom(p as Js, scope, file, depth + 1);
      if (!inner) return null;
      given = { ...inner, before: before + inner.before };
    }
    return given;
  }
  /** The first parameter of the same function anywhere in an expression: `wrap(listener)`. */
  private paramIn(e: Js | undefined, scope: Scope, of: Js, file: JsFile): Hands['listener'] {
    if (!e) return null;
    const direct = this.paramOf(e, scope);
    if (direct?.of === of) return { index: direct.index, path: direct.path };
    const inner = isFunction(e) ? file.inside.get(e)! : scope;
    for (const c of children(e)) { const found = this.paramIn(c, inner, of, file); if (found) return found; }
    return null;
  }

  private hand(fn: Js, h: Hands): void {
    const list = this.hands.get(fn) ?? [];
    if (list.some((x) => x.index === h.index && x.before === h.before && x.after === h.after && sinkKey(x.sink) === sinkKey(h.sink) && x.path.join() === h.path.join())) return;
    this.hands.set(fn, [...list, h]);
  }

  /** The texts an expression can stand for. */
  private texts(e: Js | undefined, scope: Scope, file: JsFile): string[] {
    if (!e) return [];
    if (e.type === 'ConditionalExpression') return [...this.texts(e['consequent'], scope, file), ...this.texts(e['alternate'], scope, file)];
    const text = textOf(this.values.of(e, scope, file));
    return text === null ? [] : [text];
  }

  /** Each address that an expression may stand for: `beta ? 'https://beta.example.com' : 'https://example.com'` is two. */
  private addressesOf(e: Js | undefined, scope: Scope, file: JsFile, by: string, depth = 0): string[] {
    if (e?.type === 'Identifier' && depth < 4) { const b = scope.find(e['name']); if (b?.init && b.writes === 0 && !b.path.length && b.kind !== 'param' && b.kind !== 'loop' && b.init.type === 'ConditionalExpression') return this.addressesOf(b.init, b.scope, file, by, depth + 1); }
    if (e?.type === 'ConditionalExpression' && depth < 4) return [...new Set([...this.addressesOf(e['consequent'], scope, file, by, depth + 1), ...this.addressesOf(e['alternate'], scope, file, by, depth + 1)])];
    const text = this.address(e, scope, file, by);
    return text === null ? [] : [text];
  }
  /** An address as far as the code settles it: `https://api.example.com/users/…`. */
  private address(e: Js | undefined, scope: Scope, file: JsFile, by: string, depth = 0): string | null {
    if (!e || depth > 6) return null;
    const next = (x: Js | undefined) => this.address(x, scope, file, by, depth + 1);
    const known = this.values.of(e, scope, file);
    if (known?.t === 'text') return known.text;
    // `axios.create({ baseURL: … })`, `https.request({ hostname: …, path: … })`
    if (known?.t === 'object') {
      for (const key of ['url', 'baseURL', 'uri', 'prefixUrl']) { const text = textOf(this.values.member(known, key)); if (text !== null) return text; }
      const host = textOf(this.values.member(known, 'hostname')) ?? textOf(this.values.member(known, 'host'));
      return host && `${/^https?\b/u.exec(by)?.[0] ?? 'https'}://${host}${textOf(this.values.member(known, 'path')) ?? '/…'}`;
    }
    // `new URL('/v1', 'https://api.example.com')`, and `.href` or `.toString()` on one.
    if (e.type === 'NewExpression' && e['callee'].type === 'Identifier' && e['callee'].name === 'URL') {
      const [path, base] = [next(e['arguments'][0]), next(e['arguments'][1])];
      if (!base) return path;
      try { return new URL(path ?? '/…', base).href.replaceAll('%E2%80%A6', '…'); } catch { return null; }
    }
    if (e.type === 'CallExpression' && e['callee'].type === 'MemberExpression' && e['callee'].property.name === 'toString') return next(e['callee'].object);
    if (e.type === 'MemberExpression' && !e['computed'] && e['property'].name === 'href') return next(e['object']);
    if (e.type === 'Identifier') {
      const b = scope.find(e['name']);
      return b && b.init && b.writes === 0 && !b.path.length && b.kind !== 'param' && b.kind !== 'loop' ? this.address(b.init, b.scope, file, by, depth + 1) : null;
    }
    if (e.type === 'LogicalExpression' && e['operator'] !== '&&') return next(e['left']) ?? next(e['right']);
    if (e.type === 'ConditionalExpression') { const both = [next(e['consequent']), next(e['alternate'])].filter((x) => x !== null); return both.find((x) => !LOCAL.test(x)) ?? both[0] ?? null; }
    const pieces = piecesOf(e);
    return pieces.length ? pieces.map((p) => (typeof p === 'string' ? p : next(p) || '…')).join('').replace(/…+/gu, '…') : null;
  }

  private add(sink: Sink, text: string, c: Js, scope: Scope, file: JsFile, more: Partial<Found> = {}): void {
    if (!text || text.length > LONGEST_TEXT || (sink.what === 'address' && !ADDRESS.test(text))) return;
    let member = this.members.get(c) ?? null;
    for (let s: Scope | null = scope; s && member === null; s = s.parent) member = (s.fn && this.members.get(s.fn)) ?? null;
    this.found.push({ sink, text, at: this.range(c, file), helper: null, bridge: null, member, handler: null, ...more });
  }

  /** What's behind an expression that's handed over to be run. */
  functionAt(e: Js | undefined, scope: Scope, file: JsFile): Code | null {
    if (!e) return null;
    const value = this.values.of(e, scope, file);
    if (value?.t === 'function') { const also = value.by && value.byIn ? givenTo(value.by, this.values, value.byIn) : []; return { node: value.node, file: value.file, ...(also.length ? { also } : {}) }; }
    // `guarded(async () => { … })`: the function that's given is what runs in the end.
    if (e.type === 'CallExpression') for (const a of e['arguments'] as Js[]) { const inner = this.functionAt(a, scope, file); if (inner) return inner; }
    return null;
  }

  /** Which program a call starts isn't always the first thing it's given. Null when it starts none. */
  private starts(sink: Runs, args: Js[], scope: Scope, file: JsFile): { sink: Runs; args: Js[] } | null {
    // Typed into a terminal, and left for somebody to press Enter.
    if (sink.by === 'terminal.sendText') { const enter = args[1] ? this.values.of(args[1], scope, file) : null; return enter?.t === 'flag' && !enter.on ? null : { sink, args }; }
    // With a list next to it, it's the program alone and no command line.
    if (sink.by === 'ShellExecution' && args[1]?.type === 'ArrayExpression') return { sink: { ...sink, by: 'ProcessExecution' }, args };
    // With a shell around it, it's a whole command line.
    if (!/\bexec(?:Sync)?$/u.test(sink.by) && args.some((a) => { const shell = a?.type === 'ObjectExpression' ? this.values.member(this.values.of(a, scope, file), 'shell') : null; return shell?.t === 'text' || (shell?.t === 'flag' && shell.on); })) return { sink: { ...sink, by: `${sink.by} in a shell` }, args };
    if (sink.by !== 'window.createTerminal') return { sink, args };
    const own = args[0]?.type === 'ObjectExpression' ? (args[0]['properties'] as Js[]).find((p) => p.type === 'Property' && (p['key'].name ?? p['key'].value) === 'shellPath')?.['value'] as Js | undefined : args[1];
    return own ? { sink, args: [own] } : null;
  }
  /** A call that leads out: it says its text on the spot, or hands on one it was given. */
  private direct(c: Js, scope: Scope, file: JsFile): void {
    const isNew = c.type === 'NewExpression';
    const { callee, args: all } = called(c);
    const found = this.sinkAt(callee, isNew, scope, file);
    const run = found?.what === 'program' ? this.starts(found, all, scope, file) : null;
    if (found?.what === 'program' && !run) return;
    const [sink, args] = run ? [run.sink, run.args] : [found, all];
    if (sink) {
      const registers = sink.what === 'message' && (sink.operation === 'on' || sink.operation === 'handle');
      if (sink.what !== 'address' && this.rows(args[0], scope, file, (text, at) => { for (const one of namesIn(sink, text)) this.add(sink, one, c, scope, file, { handler: registers ? at(args[1]) : null }); })) return;
      const from = this.textFrom(args[0], scope, file);
      if (from) {
        const listener = !registers ? null : args[0]!.type === 'SpreadElement' ? { index: from.index + 1, path: [] } : this.paramIn(args[1], scope, from.of, file);
        this.hand(from.of, { sink, index: from.index, path: from.path, before: from.before, after: from.after, listener, contents: null, later: scope.fn !== from.of && !isCalledHere(from.of, scope, file), last: { node: c, file } });
        // Whatever it's called with, this much of the address is certain.
        if (sink.what === 'address' && ADDRESS.test(from.before)) { this.add(sink, `${from.before}…${from.after}`, c, scope, file); this.unfinished.add(this.found.at(-1)!); }
        if (sink.what === 'program') {
          const names = namesIn(sink, `${from.before}…${from.after}`);
          for (const name of names) this.add(sink, name, c, scope, file);
          if (!names.length) this.starters.set(placeKey(this.range(c, file)), { by: sink.by, at: this.range(c, file) });
        }
      } else if (sink.what === 'program') {
        const texts = this.addressesOf(args[0], scope, file, 'program');
        const names = new Set(texts.flatMap((text) => namesIn(sink, text)));
        for (const name of names) this.add(sink, name, c, scope, file);
        // `cd folder` starts nothing. A line that begins with something unknown does.
        if (!texts.length || texts.some((text) => text.trimStart().startsWith('…'))) this.unnamed.push({ by: sink.by, at: this.range(c, file) });
      } else if (sink.what === 'address') {
        for (const text of this.addressesOf(args[0], scope, file, sink.by)) this.add(sink, text, c, scope, file);
      } else for (const text of this.texts(args[0], scope, file)) this.add(sink, text, c, scope, file, { handler: registers ? this.functionAt(args[1], scope, file) : null });
      return;
    }
    // `function send(contents, name, …rest) { contents.send(name, …rest) }`: what it sends to is known where it's called.
    if (!isNew && callee.type === 'MemberExpression' && !callee['computed'] && callee['property'].name === 'send') {
      const [to, from] = [this.paramOf(callee['object'], scope), this.textFrom(args[0], scope, file)];
      if (to && from && to.of === from.of && !to.path.length) this.hand(from.of, { sink: messageCall('webContents', 'send')!, index: from.index, path: from.path, before: from.before, after: from.after, listener: null, contents: to.index, later: scope.fn !== from.of, last: { node: c, file } });
    }
  }

  /**
   * `for (const [name, run] of Object.entries(handlers)) ipcMain.handle(name, run)`, and the same with `forEach`: calls
   * back with every name in the table and a way to the function on its row.
   */
  private rows(e: Js | undefined, scope: Scope, file: JsFile, each: (text: string, at: (x: Js | undefined) => Code | null) => void): boolean {
    return this.table(e, scope, file, (text, on) => each(text, (x) => { const value = on(x); return value?.t === 'function' ? { node: value.node, file: value.file } : this.functionAt(x, scope, file); }));
  }
  /** The same, with a way to whatever is on the row. */
  private table(e: Js | undefined, scope: Scope, file: JsFile, each: (text: string, on: (x: Js | undefined) => Value | null) => void): boolean {
    if (e?.type !== 'Identifier' && e?.type !== 'MemberExpression') return false;
    const way: string[] = [];
    let base: Js = e;
    while (base.type === 'MemberExpression' && !base['computed']) { way.unshift(base['property'].name); base = base['object']; }
    const b = base.type === 'Identifier' ? scope.find(base['name']) : null;
    const rows = b && this.tableOf(b, file);
    if (!rows) return false;
    const pick = (row: Value | null, path: Way) => path.reduce<Value | null>((v, step) => (typeof step === 'number' ? (v?.t === 'list' ? v.items[step] ?? null : null) : this.values.member(v, step)), row);
    let any = false;
    for (const row of rows) {
      const text = textOf(pick(row, [...b.path, ...way]));
      if (text === null) continue;
      any = true;
      each(text, (x) => {
        const to = x?.type === 'Identifier' ? scope.find(x['name']) : null;
        return to && sameLoop(to, b) ? pick(row, to.path) : x?.type === 'MemberExpression' && x['computed'] ? this.values.member(this.values.of(x['object'], scope, file), text) : null;
      });
    }
    return any;
  }
  private tableOf(b: Binding, file: JsFile): (Value | null)[] | null {
    if (b.kind === 'loop') { const all = this.values.of(b.init, b.scope, file); return all?.t === 'list' ? all.items : null; }
    if (b.kind !== 'param' || b.index !== 0) return null;
    const call = this.givenTo.get(file)?.get(b.of!) ?? null;
    if (!call || !/^(?:forEach|map|flatMap)$/u.test(call.node['callee'].property?.name ?? '')) return null;
    const all = this.values.of(call.node['callee'].object, call.scope, file);
    return all?.t === 'list' ? all.items : null;
  }

  /** `contextBridge.exposeInMainWorld('api', { … })`, and the same for every entry of a table. */
  private exposed(c: Js, scope: Scope, file: JsFile): void {
    if (c.type !== 'CallExpression' || c['callee'].type !== 'MemberExpression' || c['callee'].computed) return;
    const method: string = c['callee'].property.name;
    if (method !== 'exposeInMainWorld' && method !== 'exposeInIsolatedWorld') return;
    const args: Js[] = method === 'exposeInMainWorld' ? c['arguments'] : c['arguments'].slice(1);
    const key = textOf(this.values.of(args[0], scope, file));
    const plain = (x: Js | undefined) => this.values.of(x, scope, file);
    if (key !== null) this.expose(key, this.insideOf(args[1], plain), c, file);
    else this.table(args[0], scope, file, (name, on) => this.expose(name, this.insideOf(args[1], (x) => on(x) ?? plain(x)), c, file));
  }
  /** `expose('api', guarded(api))`: whatever that does to them, the functions are those of `api`. */
  private insideOf(x: Js | undefined, of: (x: Js | undefined) => Value | null): Value | null {
    const value = of(x);
    if (x?.type !== 'CallExpression' || value?.t === 'function' || this.values.entriesOf(value)?.all.length) return value;
    return (x['arguments'] as Js[]).map((a) => this.insideOf(a, of)).find((v) => v?.t === 'function' || this.values.entriesOf(v)?.all.length) ?? value;
  }
  private expose(key: string, value: Value | null, c: Js, file: JsFile): void {
    const members: string[] = [];
    let open = value === null;
    const walk = (v: Value | null, name: string, depth: number) => {
      if (v?.t === 'function') { const code = v.by ?? v.node; if (!this.members.has(code)) this.members.set(code, name ? `${key}.${name}` : key); if (name) members.push(name); return; }
      // `process.env.HOME` is a value. Nearly everything else that's handed over whole is a function.
      if (v?.t === 'outside' && name && v.module !== 'process') members.push(name);
      const inside = depth < 4 && members.length < 4_000 ? this.values.entriesOf(v) : null;
      open ||= inside?.more ?? false;
      for (const [k, inner] of inside?.all ?? []) walk(inner, name ? `${name}.${k}` : k, depth + 1);
    };
    walk(value, '', 0);
    const known = this.bridges.find((b) => b.key === key);
    if (!known) { this.bridges.push({ key, at: this.range(c, file), members, value, open }); return; }
    // Another window's preload script may put more under the same name.
    const before = known.value;
    known.open ||= open;
    if (value === null) return;
    known.members.push(...members.filter((m) => !known.members.includes(m)));
    known.value = before === null ? value : { t: 'object', get: (name) => this.values.member(before, name) ?? this.values.member(value, name), entries: () => { const [one, other] = [this.values.entriesOf(before), this.values.entriesOf(value)]; return { all: [...new Map([...other?.all ?? [], ...one?.all ?? []])], more: one === null || other === null || one.more || other.more }; } };
  }

  /** The file a window is told to show, the many ways that's written: a path, a `file:` address, `url.format({ pathname })`. */
  private pageAt(e: Js | undefined, scope: Scope, file: JsFile, depth = 0): string | null {
    if (!e || depth > 4) return null;
    const next = (x: Js | undefined) => this.pageAt(x, scope, file, depth + 1);
    const known = this.values.of(e, scope, file);
    if (known?.t === 'text') return known.text;
    if (e.type === 'MemberExpression' && !e['computed'] && e['property'].name === 'href') return next(e['object']);
    if (e.type !== 'CallExpression') return null;
    if (e['callee'].type === 'MemberExpression' && e['callee'].property.name === 'toString') return next(e['callee'].object);
    const does = this.values.of(e['callee'], scope, file);
    if (does?.t !== 'outside' || does.module !== 'url') return null;
    const [first] = e['arguments'] as Js[];
    return does.path.at(-1) === 'pathToFileURL' ? next(first) : does.path.at(-1) === 'format' ? textOf(this.values.member(this.values.of(first, scope, file), 'pathname')) : null;
  }

  /** Windows it opens, the pages in them, and what it uses of Electron and Node.js. */
  private outside(c: Js, scope: Scope, file: JsFile, seen: Set<string>): void {
    const { callee, args } = called(c);
    if (c.type === 'CallExpression' && callee.type === 'MemberExpression' && !callee['computed'] && /^load(?:File|URL)$/u.test(callee['property'].name)) {
      const path = this.pageAt(args[0], scope, file);
      if (path !== null && path.length <= LONGEST_TEXT && /\.html?(?:[?#]|$)/iu.test(path) && !/^(?!file:)[a-z][\w+.-]+:/iu.test(path)) this.pages.push({ at: this.range(c, file), path, by: callee['property'].name });
    }
    const value = this.values.of(callee, scope, file);
    if (value?.t === 'page') {
      const [key, ...way] = value.path;
      if (c.type === 'CallExpression' && key !== undefined && way.length && (this.known.has(key) || this.bridges.some((b) => b.key === key))) this.bridgeCalls.push({ key, member: way.join('.'), at: this.range(c, file) });
      return;
    }
    if (value?.t !== 'outside') return;
    const feature = value.path[0] ?? '';
    const key = `${value.module} ${feature}`;
    if (!seen.has(key)) { seen.add(key); this.used.push({ module: value.module, feature, at: this.range(c, file) }); }
    if (c.type !== 'NewExpression' || value.module !== 'electron' || value.made || value.path.join() !== 'BrowserWindow') return;
    const preferences = this.values.member(this.values.of(args[0], scope, file), 'webPreferences');
    const settings = WINDOW_SETTINGS.flatMap((name): [string, boolean][] => { const v = this.values.member(preferences, name); return v?.t === 'flag' ? [[name, v.on]] : []; });
    this.windows.push({ at: this.range(c, file), settings, preload: textOf(this.values.member(preferences, 'preload')) });
  }

  /** A call to one of the app's functions that hand a text on. `fresh`: only look for more such functions, through these. */
  private through({ node: c, scope, parent, used }: Call, file: JsFile, fresh: ReadonlySet<Js> | null): void {
    if (c.type !== 'CallExpression') return;
    const { callee, args } = called(c);
    let target = this.values.of(callee, scope, file);
    let bridge: string | null = null;
    if (target?.t === 'page') {
      const [key, ...way] = target.path;
      const on = this.bridges.find((b) => b.key === key)?.value;
      if (!on) return;
      bridge = `window.${target.path.join('.')}`;
      target = way.reduce<Value | null>((v, step) => this.values.member(v, step), on);
      if (target?.t === 'outside' && !fresh) {
        // `exposeInMainWorld('ipc', { send: ipcRenderer.send })`
        const sink = sinkOf(target, false);
        if (sink?.what === 'message') for (const text of this.texts(args[0], scope, file)) this.add(sink, text, c, scope, file, { bridge, handler: this.functionAt(args[1], scope, file) });
        return;
      }
    }
    if (target?.t !== 'function') return;
    const hands = this.hands.get(target.node);
    if (!hands || (fresh && !fresh.has(target.node))) return;
    for (const h of hands) {
      const given = (index: number, path: Way): Js | undefined => path.reduce<Js | undefined>((x, step) => (x?.type === 'ObjectExpression' ? (x['properties'] as Js[]).find((p) => p.type === 'Property' && (p['key'].name ?? p['key'].value) === step)?.['value'] : undefined), args[index]);
      const arg = given(h.index, h.path);
      if (!arg) {
        // `register(new Restart())`, where `register` takes the name from its `id` and runs its `execute`.
        if (fresh || !h.path.length || h.contents !== null || h.later || h.sink.what === 'address') continue;
        const at = ({ index, path }: { index: number; path: Way }) => path.reduce<Value | null>((v, step) => (typeof step === 'number' ? null : this.values.member(v, step)), this.values.of(args[index], scope, file));
        const [text, runs] = [textOf(at(h)), h.listener && at(h.listener)];
        if (text !== null) for (const one of namesIn(h.sink, around(h.before, text, h.after))) this.add(h.sink, one, c, scope, file, { helper: { name: nameOf(target.node, callee), at: this.range(h.last.node, h.last.file) }, bridge, handler: runs?.t === 'function' ? { node: runs.node, file: runs.file } : null });
        continue;
      }
      if (h.contents !== null) {
        const to = args[h.contents] && bare(args[h.contents]!);
        const name = to?.type === 'MemberExpression' && !to['computed'] ? to['property'].name : null;
        if (name !== 'webContents' && name !== 'sender') continue;
      }
      const isRow = h.sink.what !== 'address' && this.rows(arg, scope, file, () => {});
      const from = isRow ? null : this.textFrom(arg, scope, file);
      if (fresh) {
        if (from && from.of !== target.node) this.hand(from.of, { ...h, index: from.index, path: from.path, before: h.before + from.before, after: from.after + h.after, listener: h.listener && this.paramIn(given(h.listener.index, h.listener.path), scope, from.of, file), contents: null, later: h.later || scope.fn !== from.of });
        continue;
      }
      if (from && this.hands.has(from.of)) continue;
      // `const move = message('move-to-trash')` sends nothing until `move` is called. In code nobody uses, it never is.
      if (h.later && (!used || isUnread(parent, scope))) continue;
      const helper = { name: nameOf(target.node, callee), at: this.range(h.last.node, h.last.file) };
      const key = placeKey(helper.at);
      const count = this.helpers.get(key) ?? { at: helper.at, names: 0, unnamed: 0 };
      this.helpers.set(key, count);
      const listener = h.listener ? given(h.listener.index, h.listener.path) : undefined;
      const add = (text: string, handler: Code | null) => { count.names++; for (const one of namesIn(h.sink, around(h.before, text, h.after))) this.add(h.sink, one, c, scope, file, { helper, bridge, handler }); };
      if (h.sink.what === 'address') {
        const text = this.address(arg, scope, file, h.sink.by);
        if (text === null) count.unnamed++; else add(text, null);
        continue;
      }
      if (h.sink.what === 'program' && !isRow) {
        const texts = this.addressesOf(arg, scope, file, 'program').filter((text) => namesIn(h.sink, around(h.before, text, h.after)).length);
        if (!texts.length) count.unnamed++;
        for (const text of texts) add(text, null);
        continue;
      }
      if (isRow) { this.rows(arg, scope, file, (text, at) => add(text, at(listener))); continue; }
      const texts = this.texts(arg, scope, file);
      if (!texts.length) count.unnamed++;
      for (const text of texts) add(text, this.functionAt(listener, scope, file));
    }
  }
}

/** Leaves only these in a list, however long it is. Handing a hundred thousand things to one call is more than JavaScript allows. */
export function keepIf<T>(list: T[], is: (x: T) => boolean): void { let n = 0; for (const x of list) if (is(x)) list[n++] = x; list.length = n; }
const placeKey = (r: Range) => `${r.file}:${r.start.line}:${r.start.column}`;
/** What shells do by themselves, without starting anything. */
const BUILT_IN = /^(?:alias|break|case|cd|chcp|cls|command|compgen|continue|copy|del|dir|done|echo|esac|exit|export|false|fi|for|function|help|in|md|move|n|pause|popd|printf|pushd|rd|ren|return|set|source|start|test|title|true|type|unset|y)$/iu;
/** PowerShell's own: `Get-Command`. Programs with a name in two parts are written small: `docker-compose`. */
const CMDLET = /^[A-Z][A-Za-z]+-[A-Z]\w+$/u;
/** Words in front of a command that only say how, where or whether it runs. */
const BEFORE = /^(?:sudo|env|exec|call|then|do|else|elif|if|while|until|not|!|&|\{|\(+)$/iu;
/** Where what a command prints goes: `2>&1`, `&> log.txt`. The `&` in there parts no commands. */
const ELSEWHERE = /\d*[<>]&\s*[\d-]*|&>{1,2}/gu;
/** The words of a command line, and what stands between two commands. What's between quotes belongs to the word it's in. */
const WORDS = /(?:[^\s"'|;&]|"(?:[^"\\]|\\.)*"|'[^']*')+|&&|\|\|?|[;&\n]/gu;
/** The programs by name: `git` of `git -C … status`, `where` of `C:\\Windows\\System32\\where.exe`. `…` stands for what's only known while it runs. `by`: the function that's given the text. */
export function programsIn(text: string, by: string): string[] {
  // Only a shell takes a whole line with several commands. The others are given a program, whose path may have blanks in it.
  const isLine = /\bexec(?:Sync|aCommand)?$| in a shell$|\bcommand(?:Sync)?$|\bsendText$|\bShellExecution$/u.test(by);
  const commands: string[][] = [[]];
  if (!isLine) commands[0]!.push(text.trim()); else for (const [word] of text.slice(0, 2_000).replace(ELSEWHERE, ' ').matchAll(WORDS)) if (/^(?:&&?|\|\|?|;|\n)$/u.test(word)) commands.push([]); else commands.at(-1)!.push(word.replace(/["']/gu, ''));
  return commands.flatMap((words) => {
    // What stands behind `sudo` is what's started.
    const name = words.find((w) => !BEFORE.test(w) && !/^[\w.]+=/u.test(w))?.split(/[\\/]/u).at(-1)?.replace(/\.(?:exe|cmd|bat|com)$/iu, '') ?? '';
    return /^(?!\d+$)\w[\w.+-]{0,60}$/u.test(name) && !(isLine && (BUILT_IN.test(name) || CMDLET.test(name))) ? [name] : [];
  });
}
/** What a sink is given comes down to: its text, or the programs in it. */
const namesIn = (sink: Sink, text: string): string[] => (sink.what === 'program' ? [...new Set(programsIn(text, sink.by))] : [text]);
const textOf = (v: Value | null): string | null => (v?.t === 'text' ? v.text : null);
const sameLoop = (a: Binding, b: Binding): boolean => a.kind === b.kind && (a.kind === 'loop' ? a.init === b.init : a.of === b.of && a.index === b.index);

/** What a text is put together from: `app-${name}`, `'app-' + name`, `'app-'.concat(name)`. */
function piecesOf(e: Js): (Js | string)[] {
  if (e.type === 'TemplateLiteral') return (e['quasis'] as Js[]).flatMap((q, i): (Js | string)[] => [q['value'].cooked as string, ...(e['expressions'][i] ? [e['expressions'][i] as Js] : [])]);
  if (e.type === 'BinaryExpression' && e['operator'] === '+') return [e['left'], e['right']];
  return e.type === 'CallExpression' && e['callee'].type === 'MemberExpression' && !e['callee'].computed && e['callee'].property.name === 'concat' ? [e['callee'].object, ...e['arguments']] : [];
}

/** The function runs its inner one itself: `(() => { … })()`. */
const isCalledHere = (fn: Js, scope: Scope, file: JsFile): boolean => {
  for (let s: Scope | null = scope; s && s.fn && s.fn !== fn; s = s.parent) if (file.calls.some((c) => c.node['callee'] === s!.fn)) return true;
  return false;
};
/** What a call gives back is kept under a name that's never read. */
function isUnread(parent: Js | null, scope: Scope): boolean {
  if (parent?.type !== 'VariableDeclarator' || parent['id'].type !== 'Identifier') return false;
  const b = scope.find(parent['id'].name);
  return b !== null && b.reads <= 0;
}
const nameOf = (fn: Js, callee: Js): string | null => fn['id']?.name ?? (callee.type === 'Identifier' ? callee['name'] : callee.type === 'MemberExpression' && !callee['computed'] ? callee['property'].name : null);
