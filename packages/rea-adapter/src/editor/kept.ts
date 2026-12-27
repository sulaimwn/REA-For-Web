// Commands that an extension doesn't hand to the editor on the spot. Many keep them somewhere first, each with its name:
// in a class with an `execute`, in a table, behind a decorator. The names are in its package.json, so they can be looked
// for, and the function that's next to one is what it runs.
import type { Code, Range } from '../js/finder.js';
import { children, isFunction, keyOf, type Js, type JsFile, type Scope } from '../js/scope.js';
import type { Value, Values } from '../js/values.js';

export interface Kept { name: string; at: Range; code: Code }
/** What the function of a command is called, next to its name. */
const RUNS = ['execute', 'run', 'handler', 'handle', 'callback', 'action', 'call', 'invoke', 'perform', 'exec', 'fn', 'func', 'method', 'command'];

/** A place in the tree with the way to it. */
interface Place { node: Js; above: Place | null; scope: Scope }

/** A name can stand in a file thousands of times. Its command is next to one of the first. */
const MOST = 40;

export function keptCommands(files: readonly JsFile[], values: Values, wanted: ReadonlySet<string>): Kept[] {
  const left = new Set(wanted);
  const tried = new Map<string, number>();
  const found: Kept[] = [];
  for (const file of files) {
    if (!left.size) break;
    if (![...left].some((name) => file.code.includes(name))) continue;
    const [root] = file.inside.keys();
    for (const todo: Place[] = [{ node: root!, above: null, scope: file.root }]; todo.length && left.size;) {
      const at = todo.pop()!;
      const { node } = at;
      const name = node.type === 'Literal' ? node['value'] : node.type === 'TemplateLiteral' && node['quasis'].length === 1 ? node['quasis'][0].value.cooked : null;
      if (typeof name === 'string') {
        const times = left.has(name) ? (tried.get(name) ?? 0) + 1 : MOST + 1;
        if (times <= MOST) tried.set(name, times);
        const code = times <= MOST ? beside(at, file, values) : null;
        if (code) { left.delete(name); found.push({ name, at: { file: file.path, start: file.place(node.start), end: file.place(node.end) }, code }); }
        continue;
      }
      const scope = file.inside.get(node) ?? at.scope;
      const inner = children(node);
      for (let i = inner.length - 1; i >= 0; i--) todo.push({ node: inner[i]!, above: at, scope });
    }
  }
  return found;
}

/** The function that a name in the code stands for, by where it's written. */
function beside({ node, above, scope }: Place, file: JsFile, values: Values): Code | null {
  if (!above) return null;
  const { node: on } = above;
  const codeOf = (v: Value | null): Code | null => (v?.t === 'function' ? { node: v.node, file: v.file } : null);
  const first = (all: readonly (Js | null | undefined)[]): Code | null => { for (const x of all) { const code = x ? codeOf(isFunction(x) ? { t: 'function', node: x, file } : values.of(x, scope, file)) : null; if (code) return code; } return null; };
  /** The class around this place, and what it runs. */
  const inClass = (): Code | null => {
    for (let p: Place | null = above; p; p = p.above) if (p.node.type === 'ClassDeclaration' || p.node.type === 'ClassExpression') return methodOf({ t: 'instance', of: p.node, file });
    return null;
  };
  const methodOf = (it: Value): Code | null => { for (const name of RUNS) { const code = codeOf(values.member(it, name)); if (code) return code; } return null; };
  switch (on.type) {
    case 'Property': {
      // `{ 'notes.save': save }` and `{ id: 'notes.save', run() { … } }`
      if (on['key'] === node) return first([on['value']]);
      const all = above.above?.node['properties'] as Js[] | undefined ?? [];
      return first(RUNS.flatMap((name) => all.filter((p) => p !== on && p.type === 'Property' && keyOf(p) === name).map((p) => p['value'] as Js)));
    }
    // `id = 'notes.save'; execute() { … }`, and the same written in the constructor.
    case 'PropertyDefinition': return inClass();
    case 'AssignmentExpression': return on['left'].type === 'MemberExpression' && on['left'].object.type === 'ThisExpression' ? inClass() : null;
    case 'ArrayExpression': return above.above?.node['callee']?.type === 'Super' ? inClass() : first((on['elements'] as (Js | null)[]).slice(on['elements'].indexOf(node) + 1));
    case 'CallExpression': case 'NewExpression': {
      // `super('notes.save')`, and `__publicField(this, 'id', 'notes.save')`, which is how some compilers write a field.
      if (on['callee'].type === 'Super' || on['arguments'][0]?.type === 'ThisExpression') return inClass();
      const code = first((on['arguments'] as Js[]).slice(on['arguments'].indexOf(node) + 1));
      if (code) return code;
      // `__decorate([command('notes.save')], Notes.prototype, 'save', null)`
      const marks = above.above?.node.type === 'ArrayExpression' ? above.above.above?.node : null;
      const [, to, method] = marks?.type === 'CallExpression' ? marks['arguments'] as Js[] : [];
      if (to?.type !== 'MemberExpression' || to['property'].name !== 'prototype' || method?.type !== 'Literal') return null;
      const cls = values.of(to['object'], scope, file);
      return cls?.t === 'class' ? codeOf(values.member({ t: 'instance', of: cls.node, file: cls.file }, String(method['value']))) : null;
    }
    default: return null;
  }
}
