// What a function of the app does with things from outside its own code: which of Electron's, Node.js's or a package's
// functions it calls, itself or through the app's other functions.
import { pushTo } from '../push.js';
import type { Js, JsFile, Scope } from './scope.js';
import { isFunction } from './scope.js';
import type { Range } from './finder.js';
import { bare, called, sinkOf, tellsOnWhatWasMade } from './sinks.js';
import type { Value, Values } from './values.js';

export interface Outside {
  module: string;
  /** `shell.openExternal`, `writeFile`. Empty for the module itself. */
  member: string;
  at: Range;
  via: Through[];
}
/** Functions that something else runs, with their files. Setting one up doesn't run it. */
export type Skip = ReadonlyMap<Js, JsFile>;
/** One of the app's own functions on the way: where it's written, and where it's called. */
export interface Through { name: string | null; file: string; line: number; calledAt: Range }

const MAX_LEVELS = 5;
/** For a whole file: whoever wants to hide something in what runs at once only has to put enough functions in between. */
const MAX_LEVELS_IN_FILE = 20;
const MAX_FUNCTIONS = 400;
const MAX_FOUND = 40;
/** For a whole file, which has the place of many functions. */
const MAX_FOUND_IN_FILE = 200;
/** Functions that give back another one. Handing them one runs nothing yet. */
const ONLY_WRAPS = /^(?:promisify|callbackify|deprecate|inherits|wrap|debounce|throttle|once|memoize|memo|bind|curry|partial|negate|lazy)$/iu;
/** Functions that only put away what they're given, or take it away again. */
const ONLY_KEEPS = /^(?:push|unshift|add|set|includes|indexOf|removeListener|removeAllListeners|removeEventListener|off|has|delete)$/u;
/** What compilers make of `async` runs the function at once, whatever becomes of the promise. */
const RUNS_AT_ONCE = /^(?:__awaiter|__async|_?asyncToGenerator|__generator|co)$/u;
/** These run what they're given, and soon. Of any other function that isn't known, whoever wants to say what a file does on its own accord can't be sure. */
const RUNS_SOON = /^(?:setTimeout|setInterval|setImmediate|queueMicrotask|nextTick|then|catch|finally|forEach|map)$/u;
/** Asks whether the file was started by itself, and not loaded by other code. */
const IS_MAIN = /\brequire\s*\.\s*main\b|\bimport\s*\.\s*meta\s*\.\s*main\b|\bprocess\s*\.\s*argv\s*\[\s*1\s*\]|\bmodule\s*\.\s*parent\b/u;

export class Doing {
  /** Calls by where they start, to find the ones inside a function quickly. */
  private readonly starts = new Map<JsFile, number[]>();
  /** `more`: tells what else counts as outside, by what's called. */
  constructor(private readonly values: Values, private readonly more: (callee: Js, scope: Scope, file: JsFile, call: Js) => Pick<Outside, 'module' | 'member'> | null = () => null) {}

  private *callsIn(fn: Js, file: JsFile): Generator<JsFile['calls'][number]> {
    let starts = this.starts.get(file);
    if (!starts) this.starts.set(file, starts = file.calls.map((c) => c.node.start));
    let low = 0;
    let high = starts.length;
    while (low < high) { const middle = (low + high) >> 1; if (starts[middle]! < fn.start) low = middle + 1; else high = middle; }
    for (let i = low; i < file.calls.length && starts[i]! < fn.end; i++) if (!this.isLater(file.calls[i]!.scope, fn, file)) yield file.calls[i]!;
  }
  /** `{ label: 'Help', click: () => shell.openExternal(url) }` opens nothing yet. A callback that's handed over by itself may run any moment. */
  private isLater(scope: Scope, fn: Js, file: JsFile): boolean {
    for (let s: Scope | null = scope; s?.fn && s.fn !== fn && s.fn.start >= fn.start && s.fn.end <= fn.end; s = s.parent) if (file.methods.get(s.fn)?.of === 'object') return true;
    return false;
  }

  /**
   * What runs as soon as a file is loaded: the calls outside of any function, and those in functions that are called on the
   * spot or handed to something that runs them. `here`: those functions. `isAsked`: other code asks for the file, so what it
   * only does when it's started by itself doesn't count, and neither does what waits for something to happen.
   */
  atLoad(file: JsFile, isAsked = false): { calls: JsFile['calls']; here: ReadonlySet<Js> } {
    const loading = isAsked ? this.asking : this.loading;
    const known = loading.get(file);
    if (known) return known;
    const here = new Set<Js>();
    const alone = isAsked ? onlyAlone(file) : [];
    const isHere = (scope: Scope): boolean => { for (let s: Scope | null = scope; s; s = s.parent) if (s.fn && !here.has(s.fn)) return false; return true; };
    // A call comes before what's in the functions that it's given, so it's settled by then whether those run.
    const calls = file.calls.filter((c) => {
      if (!isHere(c.scope) || alone.some((x) => c.node.start >= x.start && c.node.end <= x.end)) return false;
      const callee = bare(c.node['callee']);
      // `(() => { … })()`, `(function () { … }).call(this)`
      const on = callee.type === 'MemberExpression' ? bare(callee['object']) : callee;
      if (isFunction(on)) here.add(on);
      if (this.runsWhatItsGiven(c, file, isAsked)) for (const a of c.node['arguments'] as Js[]) if (isFunction(a)) here.add(a);
      return true;
    });
    const all = { calls, here };
    loading.set(file, all);
    return all;
  }
  private readonly loading = new Map<JsFile, { calls: JsFile['calls']; here: ReadonlySet<Js> }>();
  private readonly asking = new Map<JsFile, { calls: JsFile['calls']; here: ReadonlySet<Js> }>();
  /** `get(url, (answer) => { … })` runs it sooner or later. `const send = debounce(() => { … })` only makes another function of it. */
  private runsWhatItsGiven({ node, scope, parent, used }: JsFile['calls'][number], file: JsFile, isAsked = false): boolean {
    const callee = bare(node['callee']);
    if (isAsked && this.answersSoon(callee, scope, file)) return true;
    const name: string = callee.type === 'MemberExpression' && !callee['computed'] ? callee['property'].name : callee.type === 'Identifier' ? callee['name'] : '';
    if (ONLY_KEEPS.test(name)) return false;
    // `retry(async () => { … }).catch(…)`: what has a `catch` is under way.
    const isPromise = parent?.type === 'MemberExpression' && !parent['computed'] && /^(?:then|catch|finally)$/u.test(parent['property'].name);
    if (!used || isPromise || parent?.type === 'AwaitExpression' || (node.type === 'NewExpression' && name === 'Promise') || RUNS_AT_ONCE.test(name)) return !isAsked || isPromise || RUNS_SOON.test(name) || RUNS_AT_ONCE.test(name) || name === 'Promise' || parent?.type === 'AwaitExpression';
    if (ONLY_WRAPS.test(name)) return false;
    const target = this.values.of(callee, scope, file);
    return isAsked ? RUNS_SOON.test(name) : target?.t === 'outside' || (target?.t !== 'function' && callee.type === 'MemberExpression');
  }

  /** Node.js's own functions that take a function for when they're done: `fs.readFile('x', (e, text) => { … })`. */
  private answersSoon(callee: Js, scope: Scope, file: JsFile): boolean {
    const v = this.values.of(callee, scope, file);
    return v?.t === 'outside' && !v.made && /^(?:fs|https?|child_process|dns|zlib|crypto)$/u.test(v.module) && !/^(?:create\w*Server|watch\w*)$/u.test(v.path.at(-1) ?? '');
  }

  /** The files that are loaded together with this one, itself first: what it imports, and what it asks for outside of functions that may never run. */
  loadedWith(first: JsFile, resolve: (from: JsFile, specifier: string) => JsFile | null, isAsked = false): JsFile[] {
    const all = new Set([first]);
    for (const f of all) {
      const { calls, here } = this.atLoad(f, isAsked);
      const now = new Set(calls.map((c) => c.node));
      const later = [...f.inside.keys()].filter((n) => isFunction(n) && !here.has(n));
      for (const { specifier, node } of f.loads) {
        const isNow = node.type === 'CallExpression' ? now.has(node) : node.type !== 'ImportExpression' || !later.some((fn) => fn.start < node.start && node.end <= fn.end);
        const to = isNow && /^\.{0,2}\//u.test(specifier) ? resolve(f, specifier) : null;
        if (to) all.add(to);
      }
    }
    return [...all];
  }

  /** The functions of this file to skip that are in this one, in the order of the code. There can be thousands, and every function on the way asks for them. */
  private inside(skip: Skip, fn: Js, file: JsFile): Js[] {
    let sorted = this.sorted.get(skip);
    if (!sorted) {
      this.sorted.set(skip, sorted = new Map());
      for (const [node, of] of skip) if (node !== of.top) pushTo(sorted, of, node);
      for (const list of sorted.values()) list.sort((a, b) => a.start - b.start);
    }
    const all = sorted.get(file) ?? [];
    let [low, high] = [0, all.length];
    while (low < high) { const middle = (low + high) >> 1; if (all[middle]!.start <= fn.start) low = middle + 1; else high = middle; }
    const found: Js[] = [];
    for (let i = low; i < all.length && all[i]!.start < fn.end; i++) if (all[i]!.end <= fn.end) found.push(all[i]!);
    return found;
  }
  private readonly sorted = new WeakMap<Skip, Map<JsFile, Js[]>>();

  /**
   * `start`: a function, or a whole file for what runs once that's loaded. `skip`: functions that answer other messages.
   * `isCut`: there was more than this follows.
   */
  of(start: { node: Js; file: JsFile; isAsked?: true | undefined; also?: readonly { node: Js; file: JsFile }[] }, skip: Skip): Outside[] & { isCut?: true } {
    const isWhole = start.node === start.file.top;
    const [most, deepest] = isWhole ? [MAX_FOUND_IN_FILE, MAX_LEVELS_IN_FILE] : [MAX_FOUND, MAX_LEVELS];
    let isCut = false;
    const done = () => Object.assign([...found.values()], isCut ? { isCut: true as const } : {});
    const found = new Map<string, Outside>();
    const seen = new Set<Js>([start.node, ...(start.also ?? []).map((x) => x.node)]);
    let level: { node: Js; file: JsFile; via: Outside['via'] }[] = [start, ...start.also ?? []].map(({ node, file }) => ({ node, file, via: [] }));
    for (let depth = 0; level.length && depth <= deepest; depth++) {
      const next: typeof level = [];
      for (const { node: fn, file, via } of level) {
        // Most of the functions in a file only run when something calls them.
        const whole = fn === file.top ? this.atLoad(file, start.isAsked) : null;
        const isPart = (node: Js, of: JsFile) => of === file && (whole ? whole.here.has(node) : node.start >= fn.start && node.end <= fn.end);
        const others = this.inside(skip, fn, file);
        const follow = (target: Value & { t: 'function' | 'class' }, callee: Js) => {
          if (seen.has(target.node)) return;
          if (seen.size >= MAX_FUNCTIONS || depth >= deepest) { isCut = true; return; }
          // `const sync = debounce(() => { … })`: what debounce was given is what runs in the end.
          if (target.t === 'function' && target.by && target.byIn) for (const { node, file: at } of givenTo(target.by, this.values, target.byIn)) if (!seen.has(node) && !isPart(node, at)) { seen.add(node); next.push({ node, file: at, via }); }
          seen.add(target.node);
          const node = target.t === 'class' ? (target.node['body'].body as Js[]).find((m) => m['kind'] === 'constructor')?.['value'] as Js | undefined : target.node;
          // One written right here is part of this code already.
          if (!node || isPart(node, target.file)) return;
          const name = target.node['id']?.name ?? (callee.type === 'Identifier' ? callee['name'] : callee.type === 'MemberExpression' && !callee['computed'] ? callee['property'].name : null);
          next.push({ node, file: target.file, via: [...via, { name, file: target.file.path, line: target.file.place(node.start).line, calledAt: { file: file.path, start: file.place(callee.start), end: file.place(callee.end) } }] });
        };
        // Both come in the order of the code, and functions are in one another or apart. So it's enough to know how far the ones that began reach.
        let [i, reach] = [0, 0];
        for (const x of whole ? whole.calls : this.callsIn(fn, file)) {
          const { node: c, scope } = x;
          for (; i < others.length && others[i]!.start <= c.start; i++) reach = Math.max(reach, others[i]!.end);
          if (c.end <= reach) continue;
          const { callee, args } = called(c);
          const target = this.values.of(callee, scope, file);
          // `setTimeout(main, 100)`, `.then(main)`: a function that's handed over by its name runs there as well.
          if (args.some((a) => a?.type === 'Identifier' || a?.type === 'MemberExpression') && this.runsWhatItsGiven(x, file, start.isAsked)) for (const a of args) {
            const given = a?.type === 'Identifier' || a?.type === 'MemberExpression' ? this.values.of(a, scope, file) : null;
            // One that answers a message only waits from here on.
            if (given?.t === 'function' && !skip.has(given.node)) follow(given, a!);
          }
          const out = target?.t === 'outside' && (!target.made || tellsOnWhatWasMade(target.module, target.path)) ? { module: target.module, member: target.path.join('.') } : this.more(callee, scope, file, c);
          if (out) {
            const at = { file: file.path, start: file.place(c.start), end: file.place(c.end) };
            // Each call that starts a program or asks an address may be for another one.
            const what = sinkOf({ t: 'outside', module: out.module, path: out.member ? out.member.split('.') : [] }, false)?.what;
            const key = `${out.module} ${out.member}${what === 'program' || what === 'address' || what === 'message' || out.module === 'web' ? ` ${at.file}:${c.start}${via.length ? ` ${via.at(-1)!.file}:${via.at(-1)!.calledAt.start.line}:${via.at(-1)!.calledAt.start.column}` : ''}` : ''}`;
            if (!found.has(key)) found.set(key, { ...out, via, at });
            if (found.size >= most) { isCut = true; return done(); }
          } else if (target?.t === 'function' || target?.t === 'class') follow(target, callee);
        }
      }
      level = next;
    }
    return done();
  }
}
/** What a file only does when it's started by itself: `if (require.main === module) main()`. */
function onlyAlone(file: JsFile): Js[] {
  if (!IS_MAIN.test(file.code)) return [];
  const asks = (e: Js) => e.end - e.start < 400 && IS_MAIN.test(file.code.slice(e.start, e.end));
  return ((file.top['body'] ?? []) as Js[]).flatMap((s): Js[] => {
    if (s.type === 'IfStatement') return asks(s['test']) ? [s['consequent']] : [];
    const e = s.type === 'ExpressionStatement' ? s['expression'] as Js : null;
    return e?.type === 'LogicalExpression' && asks(e['left']) ? [e['right']] : [];
  });
}
const scopes = new WeakMap<JsFile, Map<Js, Scope>>();
/** The functions among what a call in this file is given. */
export function givenTo(call: Js, values: Values, file: JsFile): { node: Js; file: JsFile }[] {
  let all = scopes.get(file);
  if (!all) scopes.set(file, all = new Map(file.calls.map((c) => [c.node, c.scope])));
  const scope = all.get(call);
  return scope ? (call['arguments'] as Js[]).flatMap((a) => { const v = values.of(a, scope, file); return v?.t === 'function' ? [{ node: v.node, file: v.file }] : []; }) : [];
}
export { isFunction };
