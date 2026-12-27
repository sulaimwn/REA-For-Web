// What an expression in an app's code stands for, as far as the text settles it: a piece of text, one of the app's own
// functions or objects, or something from outside, such as `require('electron').shell`. Names are followed through
// variables, imports, exports and what bundlers and compilers wrap around those. A name that isn't settled stands for
// nothing: a parameter, something chosen while the app runs, what an unknown function gives back.
import { pushTo } from '../push.js';
import { children, isFunction, keyOf, type Binding, type Js, type JsFile, type Put, type Scope } from './scope.js';

export type Value =
  | { t: 'text'; text: string }
  | { t: 'flag'; on: boolean }
  /** `by`: the call that made it, when a function of the app's gives it back: `const save = message('save')`. */
  | { t: 'function'; node: Js; file: JsFile; by?: Js; /** The file that this call is in. */ byIn?: JsFile }
  | { t: 'class'; node: Js; file: JsFile }
  /** Something made with `new` from one of the app's classes. */
  | { t: 'instance'; of: Js; file: JsFile }
  | { t: 'object'; get(name: string): Value | null; entries(): Inside }
  | { t: 'list'; items: (Value | null)[] }
  /** `{ module: 'electron', path: ['shell', 'openExternal'] }`. `made`: what a call to it gave back, or an object made from it. */
  | { t: 'outside'; module: string; path: string[]; made?: true }
  /** Something on the page's own `window`. */
  | { t: 'page'; path: string[] };

/** What's in an object, by name. `more`: there may be other things in it, which only running it would tell. */
export interface Inside { all: [string, Value | null][]; more: boolean }
/** Several of them put together, the later ones over the earlier. Null is one that nothing is known of. */
const together = (parts: (Inside | null)[], own: Iterable<[string, Value | null]> = [], more = false): Inside => ({ all: [...new Map([...parts.flatMap((p) => p?.all ?? []), ...own])], more: more || parts.some((p) => p === null || p.more) });

/** The files of one app that have been read, and how they import each other. */
export interface Modules {
  /** The file a relative import leads to, when it's one of the app's. */
  resolve(from: JsFile, specifier: string): JsFile | null;
  /** The files next to it, itself left out. Packers split a big app into several files that share their modules. */
  siblings(of: JsFile): JsFile[];
}

const DEEP = 24;
/** Wrappers around an import that hand back what they're given. */
const HANDS_BACK = /^(?:__importDefault|__importStar|__toESM|__toCommonJS|__toModule|_interop(?:Require)?(?:Default|Namespace|Wildcard)\w*|promisify|bindActionCreators)$/u;
const text = (s: string): Value => ({ t: 'text', text: s });
/** Nothing with a name is longer. A text that doubles itself 25 times over would be more than JavaScript can hold. */
const LONGEST = 10_000;
/** `node:fs` and `fs` are one module. A few of Node.js's own go by a name that a package has too, and need the `node:`. */
export const bare = (specifier: string) => (/^node:(?:sea|sqlite|test)\b/u.test(specifier) ? specifier : specifier.replace(/^node:/u, ''));

/** `require`, however code gets at it that has none by itself: `createRequire(import.meta.url)`, `module.require`, `process.getBuiltinModule`, and what esbuild puts in its place. */
function isRequire(callee: Js, scope: Scope): boolean {
  if (callee.type === 'Identifier') {
    const b = scope.find(callee['name']);
    if (!b) return callee['name'] === 'require';
    if (callee['name'] === '__require') return true;
    const by: Js | undefined = b.writes === 0 && !b.path.length && b.init?.type === 'CallExpression' ? b.init['callee'] : undefined;
    return (by?.type === 'Identifier' ? by['name'] : by?.type === 'MemberExpression' && !by['computed'] ? by['property'].name : null) === 'createRequire';
  }
  if (callee.type !== 'MemberExpression' || callee['computed']) return false;
  const [on, name] = [callee['object'] as Js, callee['property'].name as string];
  if (name === 'getBuiltinModule') return on.type === 'Identifier' && on['name'] === 'process';
  return name === 'require' && ((on.type === 'Identifier' && on['name'] === 'module' && !scope.find('module')) || (on.type === 'MemberExpression' && !on['computed'] && on['property'].name === 'mainModule'));
}
interface Shared { own: Map<string, () => Value | null>; whole: (() => Value | null) | null; passedOn: string[] }

export class Values {
  private readonly known = new Map<Js, Value | null>();
  private readonly exported = new Map<unknown, Value>();
  private readonly packed = new Map<JsFile, { byId: Map<string, Js>; all: Set<Js> }>();
  /** For every name, the calls that define something on what it stands for: `__export(names, { … })`. */
  private readonly defining = new Map<JsFile, Map<Binding | string, { node: Js; scope: Scope }[]>>();
  /** For every object with a name, the calls it's handed to. */
  private readonly handed = new Map<JsFile, Map<Binding, { node: Js; scope: Scope; index: number }[]>>();
  private depth = 0;

  constructor(private readonly modules: Modules) {}

  /** What an expression stands for. */
  of(e: Js | null | undefined, scope: Scope, file: JsFile): Value | null {
    if (!e) return null;
    const known = this.known.get(e);
    if (known !== undefined) return known;
    if (this.depth > DEEP) return null;
    // While it's being worked out it stands for nothing, so a circle ends.
    this.known.set(e, null);
    this.depth++;
    const value = this.work(e, scope, file);
    this.depth--;
    this.known.set(e, value);
    return value;
  }

  private work(e: Js, scope: Scope, file: JsFile): Value | null {
    switch (e.type) {
      case 'Literal': return typeof e['value'] === 'string' ? text(e['value']) : typeof e['value'] === 'boolean' ? { t: 'flag', on: e['value'] } : null;
      // Packed code writes `!0` for true.
      case 'UnaryExpression': return e['operator'] === '!' && e['argument'].type === 'Literal' ? { t: 'flag', on: !e['argument'].value } : null;
      case 'TemplateLiteral': {
        let all = e['quasis'][0].value.cooked as string;
        for (const [i, x] of e['expressions'].entries()) {
          const part = this.of(x, scope, file);
          if (part?.t !== 'text') return null;
          all += part.text + e['quasis'][i + 1].value.cooked;
          if (all.length > LONGEST) return null;
        }
        return text(all);
      }
      case 'BinaryExpression': {
        if (e['operator'] !== '+') return null;
        const [a, b] = [this.of(e['left'], scope, file), this.of(e['right'], scope, file)];
        return a?.t === 'text' && b?.t === 'text' && a.text.length + b.text.length <= LONGEST ? text(a.text + b.text) : null;
      }
      case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression': return { t: 'function', node: e, file };
      case 'ClassDeclaration': case 'ClassExpression': return { t: 'class', node: e, file };
      case 'Identifier': return this.named(e['name'], scope, file);
      case 'ThisExpression': {
        const { self } = scope;
        return self && (self.of === 'object' ? this.of(self.node, self.scope, file) : self.of === 'class' ? { t: 'class', node: self.node, file } : { t: 'instance', of: self.node, file });
      }
      case 'ParenthesizedExpression': case 'AwaitExpression': case 'ChainExpression': return this.of(e['expression'] ?? e['argument'], scope, file);
      case 'SequenceExpression': return this.of(e['expressions'].at(-1), scope, file);
      // `exports.E = E = {}`: E may be given more elsewhere.
      case 'AssignmentExpression': return e['operator'] !== '=' ? null : (e['left'].type === 'Identifier' ? this.named(e['left'].name, scope, file) : null) ?? this.of(e['right'], scope, file);
      case 'LogicalExpression': return this.of(e['left'], scope, file) ?? this.of(e['right'], scope, file);
      case 'ArrayExpression': return { t: 'list', items: e['elements'].map((x: Js | null) => (x?.type === 'SpreadElement' ? null : this.of(x, scope, file))) };
      case 'ObjectExpression': return this.object(e, scope, file);
      case 'MemberExpression': {
        const key = e['computed'] ? this.of(e['property'], scope, file) : text(e['property'].name);
        return key?.t === 'text' ? this.member(this.of(e['object'], scope, file), key.text) : null;
      }
      case 'NewExpression': {
        const made = this.of(e['callee'], scope, file);
        return made?.t === 'class' ? { t: 'instance', of: made.node, file: made.file } : made?.t === 'outside' ? { ...made, made: true } : null;
      }
      case 'CallExpression': return this.call(e, scope, file);
      case 'ImportExpression': return this.load(e['source'], scope, file);
      default: return null;
    }
  }

  private object(e: Js, scope: Scope, file: JsFile): Value {
    /** Each value with the scope its names are looked up in: a getter's are inside its function. */
    const parts: [string, Js, Scope][] = [];
    const spreads: Js[] = [];
    let open = false;
    for (const p of e['properties'] as Js[]) {
      const key = p.type === 'SpreadElement' ? null : keyOf(p);
      if (p.type === 'SpreadElement') spreads.push(p['argument']);
      else if (key === null) open = true;
      else if (p['kind'] === 'get') {
        const given = returned(p['value']);
        if (given) parts.push([key, given, file.inside.get(p['value'])!]); else open = true;
      } else parts.push([key, p['value'], scope]);
    }
    /** `x = { ...x, more }` goes round in a circle. */
    let busy = false;
    const spread = <T>(look: () => T | null): T | null => {
      if (busy) return null;
      busy = true;
      try { return look(); } finally { busy = false; }
    };
    return {
      t: 'object',
      get: (name) => {
        const own = parts.filter(([k]) => k === name).at(-1);
        if (own) return this.of(own[1], own[2], file);
        return spreads.length ? spread(() => { for (const s of [...spreads].reverse()) { const found = this.member(this.of(s, scope, file), name); if (found) return found; } return null; }) : null;
      },
      entries: () => spread(() => together(spreads.map((s) => this.entriesOf(this.of(s, scope, file))), parts.map(([k, v, s]): [string, Value | null] => [k, this.of(v, s, file)]), open)) ?? { all: [], more: true },
    };
  }

  private named(name: string, scope: Scope, file: JsFile): Value | null {
    const b = scope.find(name);
    if (!b) return name === 'window' || name === 'globalThis' || name === 'self' || name === 'global' ? { t: 'page', path: [] } : name === '__dirname' ? text('.') : name === 'exports' || name === 'module' || name === 'require' || name === 'undefined' ? null : { t: 'page', path: [name] };
    return this.bound(b, file);
  }

  bound(b: Binding, file: JsFile): Value | null {
    if (b.kind === 'import') {
      const whole = this.imported(b.from!, file);
      return b.imported === '*' ? whole : b.imported === 'default' ? this.member(whole, 'default') : this.member(whole, b.imported!);
    }
    // `import('fs').then((fs) => { … })`
    const soon = b.kind === 'param' && b.index === 0 && b.writes === 0 ? this.importedFor(file).get(b.of!) : undefined;
    if (soon) return b.path.reduce<Value | null>((v, step) => (typeof step === 'string' && step !== '…' ? this.member(v, step) : null), this.load(soon.source, soon.scope, file));
    if (b.kind === 'param' || b.kind === 'loop' || b.kind === 'catch') return null;
    // `const C = {}; C.Save = 'save'`, what TypeScript makes of an enum, and esbuild of `import * as names`.
    const defined = !b.path.length && b.init?.type === 'ObjectExpression' && !b.init['properties'].length ? this.definedOn(file, b) : null;
    const puts = b.path.length ? [] : [{ file, members: b.members, inner: b.inner, open: b.open }, ...this.fillersOf(b, file)].filter((p) => p.members.size || p.inner?.size || p.open);
    if (puts.length || defined?.size) {
      const base = b.init && b.writes === 0 ? this.of(b.init, b.scope, file) : null;
      if (base?.t === 'function' || base?.t === 'class') return base;
      const one = (all: { put: Put; file: JsFile }[], otherwise: () => Value | null): Value | null => {
        const firm = all.filter(({ put }) => !put.ifNone && !isNothing(put.value));
        if (firm.length === 1) return this.of(firm[0]!.put.value, firm[0]!.put.scope, firm[0]!.file);
        const least = all.find(({ put }) => put.ifNone);
        return otherwise() ?? (least && !firm.length ? this.of(least.put.value, least.put.scope, least.file) : null);
      };
      const all = (name: string) => puts.flatMap((p) => (p.members.get(name) ?? []).map((put) => ({ put, file: p.file })));
      const get = (name: string): Value | null => {
        const it = one(all(name), () => defined?.get(name)?.() ?? this.member(base, name));
        const inside = puts.flatMap((p) => { const more = p.inner?.get(name); return more ? [{ file: p.file, more }] : []; });
        if (!inside.length || it?.t === 'function' || it?.t === 'class' || it?.t === 'outside' || it?.t === 'page') return it;
        const keys = new Set(inside.flatMap((p) => [...p.more.keys()]));
        const at = (key: string) => one(inside.flatMap((p) => (p.more.get(key) ?? []).map((put) => ({ put, file: p.file }))), () => this.member(it, key));
        return { t: 'object', get: (key) => (keys.has(key) ? at(key) : this.member(it, key)), entries: () => together([this.entriesOf(it)], [...keys].map((k): [string, Value | null] => [k, at(k)])) };
      };
      const own = new Set([...puts.flatMap((p) => [...p.members.keys(), ...(p.inner?.keys() ?? [])]), ...(defined?.keys() ?? [])]);
      return { t: 'object', get, entries: () => together(b.init || b.writes ? [this.entriesOf(base)] : [], [...own].map((k): [string, Value | null] => [k, get(k)]), puts.some((p) => p.open)) };
    }
    if (b.writes > 0) return null;
    let value = b.init ? this.of(b.init, b.scope, file) : null;
    for (const step of b.path) {
      if (step === '…') return null;
      value = typeof step === 'number' ? (value?.t === 'list' ? value.items[step] ?? null : null) : this.member(value, step);
    }
    return value;
  }

  /** What the app's own functions put on an object that they're given: `const api = {}; addFiles(api); addWindows(api)`. */
  private fillersOf(b: Binding, file: JsFile): { file: JsFile; members: Binding['members']; inner: Binding['inner']; open: Binding['open'] }[] {
    if (b.init?.type !== 'ObjectExpression') return [];
    let all = this.handed.get(file);
    if (!all) {
      this.handed.set(file, all = new Map());
      for (const { node, scope } of file.calls) for (const [index, a] of (node['arguments'] as Js[]).entries()) {
        const to = a.type === 'Identifier' ? scope.find(a['name']) : null;
        if (to?.init?.type !== 'ObjectExpression' || to.path.length) continue;
        const known = all.get(to);
        if (known) known.push({ node, scope, index }); else all.set(to, [{ node, scope, index }]);
      }
    }
    return (all.get(b) ?? []).flatMap(({ node, scope, index }) => {
      const does = this.of(node['callee'], scope, file);
      const p = does?.t === 'function' ? does.node['params'][index] as Js | undefined : undefined;
      const param = does?.t === 'function' && p?.type === 'Identifier' ? does.file.inside.get(does.node)!.names.get(p['name']) : undefined;
      return does?.t === 'function' && param ? [{ file: does.file, members: param.members, inner: param.inner, open: param.open }] : [];
    });
  }

  member(of: Value | null, name: string): Value | null {
    switch (of?.t) {
      case 'object': {
        const found = of.get(name);
        // `import x from './x'` of a file that says `module.exports = x`.
        return found ?? (name === 'default' ? of : null);
      }
      case 'outside': return name === 'default' ? of : { ...of, path: [...of.path, name] };
      case 'page': return { t: 'page', path: [...of.path, name] };
      case 'instance': return this.method(of.of, name, of.file, false);
      case 'class': return this.method(of.node, name, of.file, true);
      case 'function': return name === 'default' ? of : name === 'bind' ? { t: 'object', get: () => null, entries: () => ({ all: [], more: true }) } : null;
      default: return null;
    }
  }

  /** What's inside an object, or an instance of one of the app's classes. Null when it's something else, or nothing is known of it. */
  entriesOf(of: Value | null): Inside | null {
    if (of?.t === 'object') return of.entries();
    if (of?.t !== 'instance') return null;
    const all = (of.of['body'].body as Js[]).flatMap((m): [string, Value | null][] => { const name = m['static'] || m.type === 'StaticBlock' || m['kind'] === 'constructor' ? null : keyOf(m); return name === null ? [] : [[name, this.member(of, name)]]; });
    return { all, more: false };
  }

  /** A method or a field of a class, or of the one it extends. */
  private method(cls: Js, name: string, file: JsFile, isStatic: boolean, depth = 0): Value | null {
    const scope = file.inside.get(cls)!;
    for (const m of cls['body'].body as Js[]) {
      if (Boolean(m['static']) !== isStatic || m.type === 'StaticBlock' || keyOf(m) !== name) continue;
      if (m['kind'] === 'get') { const given = returned(m['value']); return given && this.of(given, file.inside.get(m['value'])!, file); }
      return this.of(m['value'], scope, file);
    }
    if (!isStatic) for (const m of cls['body'].body as Js[]) {
      if (m.type !== 'MethodDefinition' || m['kind'] !== 'constructor') continue;
      const inner = file.inside.get(m['value'])!;
      for (const s of m['value'].body.body as Js[]) {
        const a = s.type === 'ExpressionStatement' ? s['expression'] : null;
        for (const x of a?.type === 'SequenceExpression' ? a['expressions'] : [a]) if (x?.type === 'AssignmentExpression' && x['left'].type === 'MemberExpression' && x['left'].object.type === 'ThisExpression' && x['left'].property.name === name) return this.of(x['right'], inner, file);
      }
    }
    const above = cls['superClass'] && depth < 8 ? this.of(cls['superClass'], scope.parent!, file) : null;
    return above?.t === 'class' ? this.method(above.node, name, above.file, isStatic, depth + 1) : null;
  }

  private call(e: Js, scope: Scope, file: JsFile): Value | null {
    const callee: Js = e['callee'];
    const first: Js | undefined = e['arguments'][0];
    if (isRequire(callee, scope)) return this.load(first, scope, file);
    if (callee.type === 'Identifier') {
      const b = scope.find(callee['name']);
      // `n(1234)` fetches a packed module: `n` is the third parameter of every module, and a function of its own to the first.
      const id = first?.type === 'Literal' ? String(first['value']) : null;
      if (b && id !== null && e['arguments'].length === 1 && ((b.kind === 'param' && b.index === 2) || (b.kind === 'function' && isLoader(b.init!, file)))) {
        const { byId, all } = this.modulesIn(file);
        const isIts = b.kind === 'function' || all.has(b.of!);
        const here = isIts ? byId.get(id) : undefined;
        const there = isIts && !here ? this.moduleNextTo(file, id) : null;
        if (here || there) return here ? this.packedExports(here, file) : this.packedExports(there!.fn, there!.file);
      }
      // esbuild: `var require_x = __commonJS({ "x.js"(exports, module) { … } })`.
      const lazy = b?.init?.type === 'CallExpression' && e['arguments'].length === 0 ? b.init['arguments'][0] : null;
      const wrapped = lazy?.type === 'ObjectExpression' ? lazy['properties'][0]?.value : lazy;
      if (isFunction(wrapped) && b!.init!['arguments'].length === 1 && wrapped['params'].length >= 1 && wrapped['params'].length <= 2) return this.packedExports(wrapped, file, wrapped['params']);
      if (HANDS_BACK.test(callee['name'])) return this.of(first, scope, file);
    }
    // What newer compilers make of an enum: `((E) => { E.Save = 'save'; return E; })(E || {})`.
    if (isFunction(callee) && callee['params'].length === 1 && callee['params'][0]!.type === 'Identifier' && (first?.type === 'ObjectExpression' || first?.type === 'LogicalExpression')) {
      const [name, last] = [callee['params'][0]!['name'] as string, callee['body'].type === 'BlockStatement' ? (callee['body']['body'] as Js[]).at(-1) : undefined];
      const on = last?.type === 'ReturnStatement' && last['argument']?.type === 'Identifier' && last['argument'].name === name ? file.inside.get(callee)!.names.get(name) : undefined;
      if (on?.members.size) {
        const get = (key: string): Value | null => { const puts = on.members.get(key) ?? []; return puts.length === 1 ? this.of(puts[0]!.value, puts[0]!.scope, file) : null; };
        return { t: 'object', get, entries: () => ({ all: [...on.members.keys()].map((k) => [k, get(k)]), more: on.open === true }) };
      }
    }
    const target = this.of(callee, scope, file);
    // `tslib_1.__importStar(require('vscode'))` is what's loaded, and `(0, util.promisify)(cp.exec)` runs the same function in the end.
    if (target?.t === 'outside' && !target.made && HANDS_BACK.test(target.path.at(-1) ?? '') && /^(?:util|tslib)$/u.test(target.module)) return this.of(first, scope, file);
    if (target?.t === 'outside') return this.pathTo(target, e, scope, file) ?? { ...target, made: true };
    if (callee.type === 'MemberExpression') {
      const [on, name] = [this.of(callee['object'], scope, file), callee['computed'] ? null : callee['property'].name as string];
      if (name === 'bind' && on?.t === 'function') return on;
      if (on?.t === 'page' && on.path.length === 1 && on.path[0] === 'Object' && first) {
        const of = this.of(first, scope, file);
        if (name === 'assign' && e['arguments'].length > 1) {
          const given = (e['arguments'] as Js[]).map((a) => this.of(a.type === 'SpreadElement' ? null : a, scope, file));
          return { t: 'object', get: (key) => given.map((v) => this.member(v, key)).filter((v) => v !== null).at(-1) ?? null, entries: () => together(given.map((v) => this.entriesOf(v))) };
        }
        if (name === 'freeze' || name === 'assign' || name === 'seal') return of;
        const all = of?.t === 'object' ? of.entries().all : null;
        if (all && name === 'keys') return { t: 'list', items: all.map(([k]) => text(k)) };
        if (all && name === 'values') return { t: 'list', items: all.map(([, v]) => v) };
        if (all && name === 'entries') return { t: 'list', items: all.map(([k, v]) => ({ t: 'list', items: [text(k), v] })) };
      }
      if ((name === 'concat' || name === 'filter' || name === 'slice') && on?.t === 'list') return on;
      // webpack's `n.n(module)` makes a function that gives the module.
      if (name === 'n' && first && callee['object'].type === 'Identifier' && scope.find(callee['object'].name)?.kind === 'param') return this.of(first, scope, file);
    }
    if (target?.t === 'function') {
      // `(() => ({ … }))()` and other functions that only give something back. What depends on their parameters isn't settled.
      const [text, late] = [returned(target.node), givenInTheEnd(target.node)];
      const given = text ? this.of(text, target.file.inside.get(target.node)!, target.file) : late && this.of(late, target.file.inside.get(target.node['body'])!, target.file);
      if (given) return given.t === 'function' ? { ...given, by: e, byIn: file } : given;
    }
    // An unknown helper around an import nearly always gives the import back.
    const inner = e['arguments'].length <= 2 && first ? this.of(first, scope, file) : null;
    return inner?.t === 'outside' && !inner.path.length && !inner.made && (first!.type === 'CallExpression' || first!.type === 'Identifier') ? inner : null;
  }

  /** `path.join(__dirname, 'preload.js')`, `fileURLToPath(new URL('./preload.js', import.meta.url))`: a file next to this one. */
  private pathTo({ module, path }: Value & { t: 'outside' }, e: Js, scope: Scope, file: JsFile): Value | null {
    const does = path.at(-1);
    if (module === 'url' && does === 'fileURLToPath') { const [url] = e['arguments'] as Js[]; return url?.type === 'NewExpression' ? this.of(url['arguments'][0], scope, file) : null; }
    if (module !== 'path' || (does !== 'join' && does !== 'resolve' && does !== 'normalize')) return null;
    const out: string[] = [];
    for (const a of e['arguments'] as Js[]) {
      const part = this.of(a, scope, file);
      if (part?.t !== 'text') return null;
      for (const step of part.text.split(/[\\/]/u)) if (step === '..' && out.length && out.at(-1) !== '..') out.pop(); else if (step && step !== '.') out.push(step);
    }
    return text(out[0] === '..' ? out.join('/') : `./${out.join('/')}`);
  }

  private load(source: Js | undefined, scope: Scope, file: JsFile): Value | null {
    const specifier = this.of(source, scope, file);
    return specifier?.t === 'text' ? this.imported(specifier.text, file) : null;
  }

  private imported(specifier: string, file: JsFile): Value | null {
    if (!/^(?:\.|\/)/u.test(specifier)) return { t: 'outside', module: bare(specifier), path: [] };
    const other = this.modules.resolve(file, specifier);
    return other && this.exportsOf(other);
  }

  /** The functions that get a module once it's there, with what was asked for: `import('fs').then((fs) => { … })`. */
  private importedFor(file: JsFile): Map<Js, { source: Js; scope: Scope }> {
    let all = this.soon.get(file);
    if (!all) {
      this.soon.set(file, all = new Map());
      if (/\bimport\s*\(/u.test(file.code)) for (const { node, scope } of file.calls) {
        const on = node['callee'].type === 'MemberExpression' && !node['callee'].computed && node['callee'].property.name === 'then' ? node['callee'].object as Js : null;
        const fn = node['arguments'][0] as Js | undefined;
        if (on?.type === 'ImportExpression' && isFunction(fn)) all.set(fn, { source: on['source'], scope });
      }
    }
    return all;
  }
  private readonly soon = new Map<JsFile, Map<Js, { source: Js; scope: Scope }>>();

  /** What a file exports itself, by name or as a whole, and whose exports it passes on: `export * from './client.js'`. */
  private sharedBy(file: JsFile): Shared {
    const known = this.sharing.get(file);
    if (known) return known;
    const own = new Map<string, () => Value | null>();
    const passedOn: string[] = [];
    let whole: (() => Value | null) | null = null;
    for (const { node: n, scope } of file.exports) {
      if (n.type === 'AssignmentExpression') {
        const { left, right } = n as Js;
        const key: string = left.property.name ?? String(left.property.value);
        if (left.object.type === 'Identifier' && left.object.name === 'module') whole = () => this.of(right, scope, file);
        else if (!isNothing(right)) own.set(key, () => this.of(right, scope, file));
      } else if (n.type === 'ExportDefaultDeclaration') own.set('default', () => this.of(n['declaration'], scope, file));
      else if (n.type === 'ExportAllDeclaration') { if (n['exported']) own.set(n['exported'].name ?? n['exported'].value, () => this.imported(n['source'].value, file)); else passedOn.push(n['source'].value); }
      else {
        for (const s of n['specifiers']) own.set(s.exported.name ?? s.exported.value, n['source'] ? () => this.member(this.imported(n['source'].value, file), s.local.name ?? s.local.value) : () => this.named(s.local.name, scope, file));
        const d: Js | null = n['declaration'];
        if (d?.type === 'VariableDeclaration') for (const x of d['declarations']) { if (x.id.type === 'Identifier') own.set(x.id.name, () => this.named(x.id.name, scope, file)); } else if (d?.['id']) own.set(d['id'].name, () => this.named(d['id'].name, scope, file));
      }
    }
    if (!file.root.find('exports')) for (const [k, get] of this.definedOn(file, 'exports')) own.set(k, get);
    const shared: Shared = { own, whole, passedOn };
    this.sharing.set(file, shared);
    return shared;
  }
  private readonly sharing = new Map<JsFile, Shared>();

  /** Everything a file exports, by name. */
  exportsOf(file: JsFile): Value {
    const known = this.exported.get(file);
    if (known) return known;
    const { own, whole } = this.sharedBy(file);
    // Files can pass on each other's exports, in a circle too, and many can pass on the same. So each is looked at once.
    let reached: { files: JsFile[]; outside: Value[] } | null = null;
    const all = () => {
      if (reached) return reached;
      const files = new Set([file]);
      const outside: Value[] = [];
      for (const f of files) for (const from of this.sharedBy(f).passedOn) { const to = /^(?:\.|\/)/u.test(from) ? this.modules.resolve(f, from) : null; if (to) files.add(to); else if (!/^(?:\.|\/)/u.test(from)) outside.push(this.imported(from, f)!); }
      return reached = { files: [...files], outside };
    };
    let entries: Inside | null = null;
    const value: Value = {
      t: 'object',
      get: (name) => {
        for (const f of all().files) { const by = this.sharedBy(f); const v = by.own.get(name)?.() ?? (by.whole ? this.member(by.whole(), name) : null); if (v) return v; }
        return all().outside.map((v) => this.member(v, name)).find((v) => v !== null) ?? null;
      },
      entries: () => entries ??= together([...all().outside.map((v) => this.entriesOf(v)), ...all().files.flatMap((f) => { const by = this.sharedBy(f); return by.whole ? [this.entriesOf(by.whole())] : []; })], [...all().files].reverse().flatMap((f) => [...this.sharedBy(f).own].map(([k, get]): [string, Value | null] => [k, get()]))),
    };
    // Two files can each be the other's export. It's known before that's looked at, so the circle ends.
    this.exported.set(file, value);
    // `module.exports = saveNote`: the file is the function.
    const only = whole?.() ?? null;
    const result = only && only.t !== 'object' && !own.size ? only : value;
    this.exported.set(file, result);
    return result;
  }

  /** `Object.defineProperty(exports, 'x', { get: () => x })`, esbuild's `__export(exports, { x: () => x })` and webpack's `n.d(t, { x: () => x })`. */
  private definedOn(file: JsFile, on: Binding | 'exports'): Map<string, () => Value | null> {
    let all = this.defining.get(file);
    if (!all) {
      this.defining.set(file, all = new Map());
      for (const { node, scope } of file.calls) {
        const [first, second, ...more]: Js[] = node['arguments'];
        if (node.type !== 'CallExpression' || first?.type !== 'Identifier' || !(more.length === 1 ? second!.type === 'Literal' || (second!.type === 'ObjectExpression' && more[0]!.type === 'ObjectExpression') : more.length === 0 && second?.type === 'ObjectExpression')) continue;
        const key = scope.find(first['name']) ?? (first['name'] === 'exports' ? 'exports' : null);
        if (key) pushTo(all, key, { node, scope });
      }
    }
    const own = new Map<string, () => Value | null>();
    for (const { node: c, scope } of all.get(on) ?? []) {
      const args: Js[] = c['arguments'];
      const late = (v: Js | undefined): (() => Value | null) | null => { const given = v && isFunction(v) ? returned(v) : null; return given ? () => this.of(given, file.inside.get(v!)!, file) : null; };
      if (args.length === 3 && args[1]!.type === 'Literal') {
        if (args[1]!['value'] === '__esModule') continue;
        const how = args[2]!.type === 'ObjectExpression' ? (args[2]!['properties'] as Js[]).find((p) => keyOf(p) === 'get' || keyOf(p) === 'value') : null;
        const get = how ? late(how['value']) ?? (() => this.of(how['value'], scope, file)) : late(args[2]);
        if (get) own.set(String(args[1]!['value']), get);
      } else if (args[1]!.type === 'ObjectExpression') {
        // rspack writes names that never change next to the getters: `n.d(t, { save: () => save }, { NAME: 'save-note' })`.
        for (const p of (args[2]?.['properties'] ?? []) as Js[]) { const key = p.type === 'Property' ? keyOf(p) : null; if (key !== null) own.set(key, () => this.of(p['value'], scope, file)); }
        for (const p of args[1]!['properties'] as Js[]) { const get = p.type === 'Property' ? late(p['value']) : null; const key = p.type === 'Property' ? keyOf(p) : null; if (get && key !== null) own.set(key, get); }
      }
    }
    return own;
  }

  /** A module that a packer put into a file next to this one. None when two of them have one by that id. */
  private moduleNextTo(file: JsFile, id: string): { fn: Js; file: JsFile } | null {
    const found = this.modules.siblings(file).flatMap((f) => { const fn = this.modulesIn(f).byId.get(id); return fn ? [{ fn, file: f }] : []; });
    return found.length === 1 ? found[0]! : null;
  }

  /** webpack's modules in a file, by id: `{ 1234: (e, t, n) => { … } }`. */
  private modulesIn(file: JsFile): { byId: Map<string, Js>; all: Set<Js> } {
    const known = this.packed.get(file);
    if (known) return known;
    const byId = new Map<string, Js>();
    const fits = (n: Js | null) => isFunction(n) && n['params'].length <= 3;
    // Their table is an object or an array with nothing but such functions in it.
    const seen: Js[] = [file.inside.keys().next().value!];
    while (seen.length) {
      const n = seen.pop()!;
      if (n.type === 'ObjectExpression' && n['properties'].length && n['properties'].every((p: Js) => p.type === 'Property' && fits(p['value'])) && n['properties'].some((p: Js) => p['value'].params.length === 3)) for (const p of n['properties']) { const id = keyOf(p); if (id !== null) byId.set(id, p['value']); }
      else if (n.type === 'ArrayExpression' && n['elements'].length > 1 && n['elements'].every((x: Js | null) => x === null || fits(x)) && n['elements'].some((x: Js | null) => x?.['params'].length === 3)) n['elements'].forEach((x: Js | null, i: number) => { if (x) byId.set(String(i), x); });
      for (const c of children(n)) seen.push(c);
    }
    const found = { byId, all: new Set(byId.values()) };
    this.packed.set(file, found);
    return found;
  }

  private packedExports(fn: Js, file: JsFile, params: Js[] = [fn['params'][1], fn['params'][0]]): Value {
    const known = this.exported.get(fn);
    if (known) return known;
    const inner = file.inside.get(fn)!;
    const [exportsName, moduleName] = params.map((p) => (p?.type === 'Identifier' ? p['name'] as string : null));
    const own = new Map<string, () => Value | null>();
    const result: Value = { t: 'object', get: (name) => own.get(name)?.() ?? (whole ? this.member(this.of(whole.value, whole.scope, file), name) : null), entries: () => together(whole ? [this.entriesOf(this.of(whole.value, whole.scope, file))] : [], [...own].map(([k, f]): [string, Value | null] => [k, f()])) };
    const module = moduleName ? inner.names.get(moduleName) : undefined;
    const whole = module?.members.get('exports')?.at(-1);
    for (const [k, list] of (exportsName ? inner.names.get(exportsName)?.members : undefined) ?? []) { const last = list.filter((m) => !isNothing(m.value)).at(-1); if (last) own.set(k, () => this.of(last.value, last.scope, file)); }
    this.exported.set(fn, result);
    const exports = exportsName ? inner.names.get(exportsName) : undefined;
    if (exports) for (const [k, get] of this.definedOn(file, exports)) own.set(k, get);
    // `e.exports = require('electron')`: the module is what's outside.
    const only = whole ? this.of(whole.value, whole.scope, file) : null;
    if (only && only.t !== 'object' && !own.size) { this.exported.set(fn, only); return only; }
    return result;
  }
}

/** webpack's `function n(id) { … modules[id](m, m.exports, n); return m.exports }`. */
const isLoader = (fn: Js, file: JsFile): boolean => fn['params'].length === 1 && fn.end - fn.start < 800 && /\.exports\b/u.test(file.code.slice(fn.start, fn.end));

/** `exports.x = void 0`, which compilers write before the real thing. */
const isNothing = (n: Js): boolean => (n.type === 'UnaryExpression' && n['operator'] === 'void') || (n.type === 'AssignmentExpression' && isNothing(n['right'] as Js));

/** Whether a statement gives something back, not counting what functions inside it do. */
function givesBack(s: Js | null | undefined): boolean {
  switch (s?.type) {
    case 'ReturnStatement': return s['argument'] !== null;
    case 'BlockStatement': return (s['body'] as Js[]).some(givesBack);
    case 'IfStatement': return givesBack(s['consequent']) || givesBack(s['alternate']);
    case 'ForStatement': case 'ForInStatement': case 'ForOfStatement': case 'WhileStatement': case 'DoWhileStatement': case 'LabeledStatement': return givesBack(s['body']);
    case 'SwitchStatement': return (s['cases'] as Js[]).some((c) => (c['consequent'] as Js[]).some(givesBack));
    case 'TryStatement': return givesBack(s['block']) || givesBack(s['handler']?.body) || givesBack(s['finalizer']);
    default: return false;
  }
}
/** What a longer function gives back, when it has only one way to: `function createApi() { const api = { … }; …; return api }`. */
export function givenInTheEnd(fn: Js | null): Js | null {
  if (!isFunction(fn) || fn['async'] || fn['generator'] || fn['body'].type !== 'BlockStatement') return null;
  const all = fn['body'].body as Js[];
  const last = all.at(-1);
  if (last?.type !== 'ReturnStatement' || all.length < 2 || all.slice(0, -1).some(givesBack)) return null;
  const given: Js | null = last['argument'];
  return given?.type === 'SequenceExpression' ? given['expressions'].at(-1) : given;
}

/** What a function gives back, when that's all it does: `() => x`, `function () { return x }`. */
export function returned(fn: Js | null): Js | null {
  if (!isFunction(fn)) return null;
  const body: Js = fn['body'];
  if (body.type !== 'BlockStatement') return body;
  const [only, ...more] = body['body'] as Js[];
  return only?.type === 'ReturnStatement' && !more.length ? only['argument'] : null;
}
