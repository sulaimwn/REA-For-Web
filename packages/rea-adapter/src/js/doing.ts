// What a function of the app does with things from outside its own code: which of Electron's, Node.js's or a package's
// functions it calls, itself or through the app's other functions.
import type { Js, JsFile, Scope } from './scope.js';
import { isFunction } from './scope.js';
import type { Range } from './finder.js';
import { sinkOf, tellsOnWhatWasMade } from './sinks.js';
import type { Values } from './values.js';

export interface Outside {
  module: string;
  /** `shell.openExternal`, `writeFile`. Empty for the module itself. */
  member: string;
  at: Range;
  via: Through[];
}
/** One of the app's own functions on the way: where it's written, and where it's called. */
export interface Through { name: string | null; file: string; line: number; calledAt: Range }

const MAX_LEVELS = 5;
const MAX_FUNCTIONS = 400;
const MAX_FOUND = 40;

export class Doing {
  /** Calls by where they start, to find the ones inside a function quickly. */
  private readonly starts = new Map<JsFile, number[]>();
  /** `more`: tells what else counts as outside, by what's called. */
  constructor(private readonly values: Values, private readonly more: (callee: Js, scope: Scope, file: JsFile) => Pick<Outside, 'module' | 'member'> | null = () => null) {}

  private *callsIn(fn: Js, file: JsFile): Generator<{ node: Js; scope: Scope }> {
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

  /** The functions to skip that are in this one, in the order of the code. There can be thousands, and every function on the way asks for them. */
  private inside(skip: ReadonlySet<Js>, fn: Js): Js[] {
    let all = this.sorted.get(skip);
    if (!all) this.sorted.set(skip, all = [...skip].sort((a, b) => a.start - b.start));
    let [low, high] = [0, all.length];
    while (low < high) { const middle = (low + high) >> 1; if (all[middle]!.start <= fn.start) low = middle + 1; else high = middle; }
    const found: Js[] = [];
    for (let i = low; i < all.length && all[i]!.start < fn.end; i++) if (all[i]!.end <= fn.end) found.push(all[i]!);
    return found;
  }
  private readonly sorted = new WeakMap<ReadonlySet<Js>, Js[]>();

  /** `skip`: functions that answer other messages. Setting one up doesn't run it. */
  of(start: { node: Js; file: JsFile; also?: readonly { node: Js; file: JsFile }[] }, skip: ReadonlySet<Js>): Outside[] {
    const found = new Map<string, Outside>();
    const seen = new Set<Js>([start.node, ...(start.also ?? []).map((x) => x.node)]);
    let level: { node: Js; file: JsFile; via: Outside['via'] }[] = [start, ...start.also ?? []].map(({ node, file }) => ({ node, file, via: [] }));
    for (let depth = 0; level.length && depth <= MAX_LEVELS; depth++) {
      const next: typeof level = [];
      for (const { node: fn, file, via } of level) {
        const others = this.inside(skip, fn);
        // Both come in the order of the code, and functions are in one another or apart. So it's enough to know how far the ones that began reach.
        let [i, reach] = [0, 0];
        for (const { node: c, scope } of this.callsIn(fn, file)) {
          for (; i < others.length && others[i]!.start <= c.start; i++) reach = Math.max(reach, others[i]!.end);
          if (c.end <= reach) continue;
          const callee: Js = c['callee'].type === 'ChainExpression' ? c['callee'].expression : c['callee'];
          const target = this.values.of(callee, scope, file);
          const out = target?.t === 'outside' && (!target.made || tellsOnWhatWasMade(target.module, target.path)) ? { module: target.module, member: target.path.join('.') } : this.more(callee, scope, file);
          if (out) {
            const at = { file: file.path, start: file.place(c.start), end: file.place(c.end) };
            // Each call that starts a program or asks an address may be for another one.
            const what = sinkOf({ t: 'outside', module: out.module, path: out.member ? out.member.split('.') : [] }, false)?.what;
            const key = `${out.module} ${out.member}${what === 'program' || what === 'address' || what === 'message' || out.module === 'web' ? ` ${at.file}:${c.start}${via.length ? ` ${via.at(-1)!.file}:${via.at(-1)!.calledAt.start.line}:${via.at(-1)!.calledAt.start.column}` : ''}` : ''}`;
            if (!found.has(key)) found.set(key, { ...out, via, at });
            if (found.size >= MAX_FOUND) return [...found.values()];
          } else if ((target?.t === 'function' || target?.t === 'class') && !seen.has(target.node) && seen.size < MAX_FUNCTIONS && depth < MAX_LEVELS) {
            // `const sync = debounce(() => { … })`: what debounce was given is what runs in the end.
            if (target.t === 'function' && target.by && target.byIn) for (const { node, file: at } of givenTo(target.by, this.values, target.byIn)) if (!seen.has(node) && !(at === file && node.start >= fn.start && node.end <= fn.end)) { seen.add(node); next.push({ node, file: at, via }); }
            seen.add(target.node);
            const node = target.t === 'class' ? (target.node['body'].body as Js[]).find((m) => m['kind'] === 'constructor')?.['value'] as Js | undefined : target.node;
            // One written right here is part of this code already.
            if (!node || (target.file === file && node.start >= fn.start && node.end <= fn.end)) continue;
            const name = target.node['id']?.name ?? (callee.type === 'Identifier' ? callee['name'] : callee.type === 'MemberExpression' && !callee['computed'] ? callee['property'].name : null);
            next.push({ node, file: target.file, via: [...via, { name, file: target.file.path, line: target.file.place(node.start).line, calledAt: { file: file.path, start: file.place(callee.start), end: file.place(callee.end) } }] });
          }
        }
      }
      level = next;
    }
    return [...found.values()];
  }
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
