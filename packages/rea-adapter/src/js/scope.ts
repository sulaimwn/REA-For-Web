// One JavaScript file, parsed, with every name tied to where it's declared. Read as text and never run.
import { parse, type Node } from 'acorn';

/** acorn's tree, loosely: this code looks at a handful of node types and checks their `type` first. */
export type Js = Node & { [field: string]: any }; // eslint-disable-line @typescript-eslint/no-explicit-any

/** What's put on something with a name. `ifNone`: `a.b = a.b || {}` only makes sure that there's something. */
export interface Put { value: Js; scope: Scope; ifNone?: true }

export interface Binding {
  name: string;
  kind: 'param' | 'var' | 'let' | 'const' | 'function' | 'class' | 'import' | 'catch' | 'loop';
  /** What it's given where it's declared, and the way from there to this name: `['ipcRenderer']` for `const { ipcRenderer } = electron`. */
  init: Js | null;
  path: (string | number)[];
  /** Where `init` is written, to look its names up. */
  scope: Scope;
  /** For a parameter: the function and which one. */
  of?: Js;
  index?: number;
  /** For an import. */
  from?: string;
  imported?: string;
  /** Given something else later on, so what it stands for isn't settled. */
  writes: number;
  /** Times it's read. */
  reads: number;
  /** `NAME.key = value`, wherever that is written. */
  members: Map<string, Put[]>;
  /** `NAME.key.more = value`, one step further in. */
  inner?: Map<string, Map<string, Put[]>>;
  /** `NAME[key] = value` with a key that only running it would tell: there's more on it than can be listed. */
  open?: true;
}

/** What `this` is: something made from a class, the class itself in its static parts, or the object a method is written in. */
export type Self = { of: 'instance' | 'class' | 'object'; node: Js; scope: Scope } | null;

export class Scope {
  readonly names = new Map<string, Binding>();
  constructor(readonly parent: Scope | null, /** The function this is inside. */ readonly fn: Js | null, readonly self: Self) {}
  find(name: string): Binding | null {
    for (let s: Scope | null = this; s; s = s.parent) {
      const found = s.names.get(name);
      if (found) return found;
    }
    return null;
  }
}

export type JsFunction = Js & { params: Js[]; body: Js };
export const isFunction = (n: Js | null | undefined): n is JsFunction => n?.type === 'FunctionDeclaration' || n?.type === 'FunctionExpression' || n?.type === 'ArrowFunctionExpression';
export const keyOf = (p: Js): string | null => (p['computed'] ? (p['key'].type === 'Literal' ? String(p['key'].value) : null) : p['key'].type === 'Identifier' ? p['key'].name : p['key'].type === 'Literal' ? String(p['key'].value) : null);

/** The nodes right inside this one, in the order they're written. Called for every node there is, so it makes little garbage. */
export function children(n: Js): Js[] {
  const found: Js[] = [];
  for (const key in n) {
    const v = n[key];
    // Numbers, names and flags are what most fields hold.
    if (v === null || typeof v !== 'object') continue;
    if (Array.isArray(v)) { for (const x of v) if (x !== null && typeof x === 'object' && typeof x.type === 'string') found.push(x); } else if (typeof v.type === 'string') found.push(v);
  }
  return found;
}

/** Every name a pattern declares, with the way to it. */
function* named(p: Js | null, path: (string | number)[] = []): Generator<[name: string, path: (string | number)[]]> {
  switch (p?.type) {
    case 'Identifier': yield [p['name'], path]; break;
    case 'AssignmentPattern': yield* named(p['left'], path); break;
    case 'RestElement': yield* named(p['argument'], [...path, '…']); break;
    case 'ArrayPattern': for (const [i, e] of p['elements'].entries()) yield* named(e, [...path, i]); break;
    case 'ObjectPattern': for (const q of p['properties']) yield* q.type === 'RestElement' ? named(q.argument, [...path, '…']) : named(q.value, [...path, keyOf(q) ?? '…']); break;
  }
}

export interface JsFile {
  path: string;
  code: string;
  /** The whole of it. */
  top: Js;
  root: Scope;
  /** Every call and `new`, with the scope it's written in, in reading order. `used`: something is done with what it gives back. */
  calls: { node: Js; scope: Scope; parent: Js | null; used: boolean }[];
  /** The scope inside a function or class, by its node, and inside a function's body, by that. */
  inside: Map<Js, Scope>;
  /** Functions written in an object or a class, with whose they are. Any other function is called with a `this` of the caller's. */
  methods: Map<Js, Self>;
  /** What it loads by name: `require('fs')`, `import x from './x.js'`, `import('./later.js')`. */
  loads: { specifier: string; node: Js }[];
  /** Where exports are written: `exports.x = …`, `module.exports = …`, and the module declarations themselves. */
  exports: { node: Js; scope: Scope }[];
  /** Line and column of a place in the text, the way JavaScript counts lines. */
  place(at: number): { line: number; column: number };
}

const WRAPPER = ['exports', 'require', 'module', '__filename', '__dirname'];
const BLOCKS = new Set(['BlockStatement', 'ForStatement', 'ForInStatement', 'ForOfStatement', 'SwitchStatement', 'CatchClause', 'StaticBlock']);

/** Null when it isn't JavaScript this can read. */
export function readFile(path: string, code: string): JsFile | null {
  let ast: Js | null = null;
  // Packed files are scripts, but a script may not hold `import`, and a module may not hold everything a script may.
  for (const sourceType of /^\s*(?:import|export)\b|[;}]\s*(?:import\s*[\w{*'"]|export\s*[{*]|export\s+(?:default|const|let|var|function|class|async)\b)/u.test(code) ? ['module', 'script'] as const : ['script', 'module'] as const) {
    try {
      ast = parse(code, { ecmaVersion: 'latest', sourceType, allowHashBang: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true, allowSuperOutsideMethod: true }) as Js;
      break;
    } catch { /* try it the other way */ }
  }
  if (!ast) return null;

  const root = new Scope(null, null, null);
  const methods = new Map<Js, Self>();
  const file: JsFile = { path, code, top: ast, root, calls: [], inside: new Map([[ast, root]]), methods, loads: [], exports: [], place: placesIn(code) };
  const declare = (scope: Scope, name: string, b: Partial<Binding> & Pick<Binding, 'kind'>) => {
    const known = scope.names.get(name);
    // The declaration itself is met as a name too, and isn't a read. Imports are passed over whole.
    const own = b.kind === 'import' ? 0 : 1;
    if (known) known.reads -= own;
    if (!known) scope.names.set(name, { name, init: null, path: [], scope, writes: 0, reads: -own, members: new Map(), ...b });
    // `var x; var x = 1` is one name, given something once.
    else if (known.kind === 'var' && !known.init && b.init) Object.assign(known, { init: b.init, path: b.path ?? [], scope: b.scope ?? scope });
    else if (b.init || b.kind === 'function') known.writes++;
  };
  const uses: { node: Js; scope: Scope }[] = [];
  const writes: { node: Js; scope: Scope }[] = [];
  /** Depth first, in reading order. A deep bundle would overflow the stack, so this keeps its own. */
  const todo: { node: Js; parent: Js | null; scope: Scope; hoist: Scope; used: boolean }[] = [{ node: ast, parent: null, scope: root, hoist: root, used: true }];
  while (todo.length) {
    const { node: n, parent, scope, hoist, used } = todo.pop()!;
    let s = scope;
    let h = hoist;
    if (isFunction(n)) {
      if (n.type === 'FunctionDeclaration' && n['id']) declare(scope, n['id'].name, { kind: 'function', init: n });
      s = h = new Scope(scope, n, n.type === 'ArrowFunctionExpression' ? scope.self : methods.get(n) ?? null);
      if (n.type === 'FunctionExpression' && n['id']) declare(s, n['id'].name, { kind: 'function', init: n });
      // A file kept for V8's cache comes in the wrapper that Node.js puts around it. Inside, `require` is still the real one.
      const isWrapper = WRAPPER.every((name, i) => n['params'][i]?.name === name);
      if (!isWrapper) for (const [index, p] of n['params'].entries()) for (const [name, way] of named(p)) declare(s, name, { kind: 'param', of: n, index, path: way });
      file.inside.set(n, s);
    } else if (n.type === 'ClassDeclaration' || n.type === 'ClassExpression') {
      if (n.type === 'ClassDeclaration' && n['id']) declare(scope, n['id'].name, { kind: 'class', init: n });
      s = new Scope(scope, scope.fn, { of: 'instance', node: n, scope });
      for (const m of n['body'].body as Js[]) if (isFunction(m['value'])) methods.set(m['value'], { of: m['static'] ? 'class' : 'instance', node: n, scope });
      if (n.type === 'ClassExpression' && n['id']) declare(s, n['id'].name, { kind: 'class', init: n });
      file.inside.set(n, s);
    } else if (n.type === 'ObjectExpression') {
      for (const p of n['properties'] as Js[]) if (isFunction(p['value'])) methods.set(p['value'], { of: 'object', node: n, scope });
    } else if (BLOCKS.has(n.type) && n !== ast) {
      s = new Scope(scope, scope.fn, scope.self);
      // What a function declares in its body isn't known among its parameters.
      if (isFunction(parent)) file.inside.set(n, s);
      if (n.type === 'CatchClause') for (const [name] of named(n['param'])) declare(s, name, { kind: 'catch' });
      if (n.type === 'ForOfStatement' && n['left'].type === 'VariableDeclaration') for (const [name, way] of named(n['left'].declarations[0].id)) declare(s, name, { kind: 'loop', init: n['right'], path: way });
    } else if (n.type === 'VariableDeclaration' && parent?.type !== 'ForOfStatement') {
      const into = n['kind'] === 'var' ? hoist : scope;
      for (const d of n['declarations']) for (const [name, way] of named(d.id)) declare(into, name, { kind: n['kind'], init: d.init, path: way, scope });
    } else if (n.type === 'ImportDeclaration') {
      for (const x of n['specifiers']) declare(scope, x.local.name, { kind: 'import', from: n['source'].value, imported: x.type === 'ImportSpecifier' ? x.imported.name ?? x.imported.value : x.type === 'ImportDefaultSpecifier' ? 'default' : '*' });
    } else if (n.type === 'AssignmentExpression' || n.type === 'UpdateExpression') writes.push({ node: n, scope });
    else if (n.type === 'Identifier') uses.push({ node: n, scope });
    else if (n.type === 'ExportNamedDeclaration' || n.type === 'ExportDefaultDeclaration' || n.type === 'ExportAllDeclaration') file.exports.push({ node: n, scope });
    if (n.type === 'CallExpression' || n.type === 'NewExpression') file.calls.push({ node: n, scope, parent, used });
    const loaded: Js | undefined = n.type === 'CallExpression' ? (n['callee'].type === 'Identifier' && /^(?:__)?require$/u.test(n['callee'].name) ? n['arguments'][0] : undefined)
      : n.type === 'ImportExpression' || n.type === 'ImportDeclaration' || n.type === 'ExportNamedDeclaration' || n.type === 'ExportAllDeclaration' ? n['source'] ?? undefined : undefined;
    if (loaded?.type === 'Literal' && typeof loaded['value'] === 'string') file.loads.push({ specifier: loaded['value'], node: n });
    const inner: Js[] = [];
    for (const c of children(n)) {
      // Names that only label something aren't uses of a variable.
      if (c === n['property'] && !n['computed']) continue;
      if (c === n['key'] && !n['computed']) continue;
      if (n.type === 'ExportSpecifier' && c !== n['local']) continue;
      if (n.type === 'ImportDeclaration' || n.type === 'LabeledStatement' && c === n['label'] || n.type === 'BreakStatement' || n.type === 'ContinueStatement') continue;
      inner.push(c);
    }
    const isUsed = (c: Js, i: number) => (n.type === 'ExpressionStatement' ? false : n.type === 'SequenceExpression' ? i === inner.length - 1 && used : n.type === 'LogicalExpression' || n.type === 'ConditionalExpression' ? c === n['left'] || c === n['test'] || used : true);
    for (let i = inner.length - 1; i >= 0; i--) todo.push({ node: inner[i]!, parent: n, scope: s, hoist: h, used: isUsed(inner[i]!, i) });
  }

  for (const { node, scope } of uses) {
    const b = scope.find(node['name']);
    if (b) b.reads++;
  }
  /** `A = B || (B = {})`: two names for one object. */
  const twins: [Binding, Binding][] = [];
  for (const { node: n, scope } of writes) {
    if (n.type === 'UpdateExpression') { if (n['argument'].type === 'Identifier') { const b = scope.find(n['argument'].name); if (b) b.writes++; } continue; }
    const left: Js = n['left'];
    if (left.type === 'Identifier') {
      const b = scope.find(left['name']);
      if (!b) continue;
      b.reads--;
      // `let fs = require('fs'); fs = __toESM(fs)` is how Rolldown writes every import. It's still that module.
      if (n['operator'] === '=' && isLoaded(b.init) && isAround(n['right'], left['name'])) continue;
      if (n['operator'] === '=' && n['right'].type === 'LogicalExpression' && n['right'].left.type === 'Identifier') { const twin = scope.find(n['right'].left.name); if (twin && twin !== b) twins.push([twin, b]); }
      // `let save; save = () => …` is given something once, like a declaration.
      if (n['operator'] === '=' && !b.init && b.writes === 0 && (b.kind === 'var' || b.kind === 'let')) Object.assign(b, { init: n['right'], scope });
      // `client = undefined` only lets go of what was there.
      else if (n['operator'] !== '=' || !isNothing(n['right'])) b.writes++;
    } else if (left.type === 'MemberExpression') {
      const key = nameIn(left);
      // Packed enums start with `(A = B || (B = {})).Save = 'save'`.
      const on: Js = left['object'].type === 'AssignmentExpression' ? left['object'].left : left['object'];
      if (on.type === 'Identifier' && key === null && left['property'].type !== 'AssignmentExpression') { const b = scope.find(on['name']); if (b) b.open = true; }
      if (on.type === 'Identifier' && key !== null && n['operator'] === '=') {
        const b = scope.find(on['name']);
        const made = n['right'].type === 'LogicalExpression' && sameWay(n['right'].left, left) ? n['right'].right as Js : null;
        if (b) putOn(b.members, key, made ? { value: made, scope, ifNone: true } : { value: n['right'], scope });
        else if (on['name'] === 'exports' || (on['name'] === 'module' && key === 'exports')) file.exports.push({ node: n, scope });
      } else if (isModuleExports(left['object'], scope) && n['operator'] === '=') file.exports.push({ node: n, scope });
      else if (on.type === 'MemberExpression' && on['object'].type === 'Identifier' && key !== null && n['operator'] === '=') {
        const [b, first] = [scope.find(on['object'].name), nameIn(on)];
        if (b && first !== null) { b.inner ??= new Map(); if (!b.inner.has(first)) b.inner.set(first, new Map()); putOn(b.inner.get(first)!, key, { value: n['right'], scope }); }
      }
    } else for (const [name] of named(left)) { const b = scope.find(name); if (b) b.writes++; }
  }
  // TypeScript's enums: `(function (E) { E.Save = 'save' })(E || (E = {}))`, or `(E ||= {})`. What's put on the parameter is put on E.
  for (const { node: c, scope } of file.calls) {
    const [first] = c['arguments'] ?? [];
    const fn: Js = c['callee'];
    const from = (first?.type === 'LogicalExpression' || (first?.type === 'AssignmentExpression' && first.operator === '||=')) && first.left.type === 'Identifier' ? scope.find(first.left.name) : null;
    const to = isFunction(fn) && fn['params'][0]?.type === 'Identifier' ? file.inside.get(fn)!.names.get(fn['params'][0].name) : null;
    if (from && to) twins.push([from, to]);
  }
  for (const [one, other] of twins) for (const [key, list] of other.members) one.members.set(key, [...(one.members.get(key) ?? []), ...list]);
  // The loop pushes and pops, so calls came out in reading order of their ends. Put them in order of their starts.
  file.calls.sort((a, b) => a.node.start - b.node.start || b.node.end - a.node.end);
  return file;
}

const isLoaded = (n: Js | null): boolean => n?.type === 'CallExpression' && n['callee'].type === 'Identifier' && /^(?:__)?require\w*$/u.test(n['callee'].name);
/** `undefined`, `null` and `void 0`. */
const isNothing = (n: Js): boolean => (n.type === 'Identifier' && n['name'] === 'undefined') || (n.type === 'Literal' && n['raw'] === 'null') || (n.type === 'UnaryExpression' && n['operator'] === 'void');
/** `helper(name)`, with at most a setting next to it. */
const isAround = (n: Js, name: string): boolean => n.type === 'CallExpression' && n['arguments'].length <= 2 && n['arguments'][0]?.type === 'Identifier' && n['arguments'][0].name === name && (n['arguments'][1]?.type ?? 'Literal') === 'Literal';
const putOn = (all: Map<string, Put[]>, key: string, put: Put) => { const known = all.get(key); if (known) known.push(put); else all.set(key, [put]); };
/** The name after the dot, or between the brackets: `a.b`, `a['b']`. */
const nameIn = (n: Js): string | null => (n['computed'] ? (n['property'].type === 'Literal' ? String(n['property'].value) : null) : n['property'].name);
/** `a.b` and `a.b`, or `a` and `a`. */
const sameWay = (a: Js, b: Js): boolean => a.type === b.type && (a.type === 'Identifier' ? a['name'] === b['name'] : a.type === 'MemberExpression' && nameIn(a) !== null && nameIn(a) === nameIn(b) && sameWay(a['object'], b['object']));
const isModuleExports = (n: Js, scope: Scope) => n.type === 'MemberExpression' && !n['computed'] && n['object'].type === 'Identifier' && n['object'].name === 'module' && n['property'].name === 'exports' && !scope.find('module');

export function placesIn(code: string): JsFile['place'] {
  const starts = [0];
  for (const m of code.matchAll(/\r\n|[\n\r\u2028\u2029]/gu)) starts.push(m.index + m[0].length);
  return (at) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle]! <= at) low = middle; else high = middle - 1;
    }
    return { line: low + 1, column: at - starts[low]! };
  };
}
