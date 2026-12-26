// What a name in the app's code stands for: one of its own functions, or something from outside its code.
//
// This follows imports, exports, objects made with `new`, and what compilers wrap around all of those, as far as
// REA's facts settle it. A name they don't settle stands for nothing: an object handed in from elsewhere, a function
// picked from a table, what one of the app's own functions returns.
import {
  calleeOf, classAround, compare, inOrder, inPlace, isFile, startingFrom, within,
  type AppCode, type Call, type CodeFile, type Export, type Fn, type Import, type Owner, type Place, type Read, type Variable,
} from './app-code.js';
import { entriesOf, type Entries, type Value } from './object-keys.js';

export type Meaning = OwnFunction | Outside;
interface OwnFunction {
  kind: 'own';
  fn: Fn;
  /** It was handed to a call and this is what came back: `const save = debounce(() => { … })`. */
  wrapped: boolean;
}
export interface Outside {
  kind: 'outside';
  from: Import;
  members: string[];
  /** Where the object a member belongs to was made: `new Database(file)` for `db.prepare`. */
  madeAt: readonly Place[];
  /** That object is what a call gave back, not a `new` one: `spawn` for `kill` after `const child = spawn(file)`. Empty when the module itself was called. */
  givenBy: string | null;
}

export interface Use { at: Place; meaning: Meaning }
/** A stretch of code looked at on its own: a function, or an expression such as `wrap(saveNote)`. */
export interface Stretch { uses: Use[]; calls: Place[]; inner: Fn[] }

/** The call an object comes from. A variable can be filled in more than one place, each time by the same call. */
interface Maker { call: Call; places: Place[] }

/** What an export writes out. */
interface Written {
  /** `exports.save = () => {}` */
  fn: Fn | undefined;
  /** `module.exports = new Store()` */
  call: Call | undefined;
  /** `Object.defineProperty(exports, 'save', { get: function () { return notes_1.save; } })`: how TypeScript passes an export on. */
  getter: Fn | undefined;
  /** Everything in it: `module.exports = { save() { … }, notes, dir: path.dir, ...require('./more') }`. */
  values: (Fn | Read | Call)[];
}

const isRelative = (specifier: string) => specifier === '' || /^(?:\.|\/|[a-z]:)/iu.test(specifier);
/** The installed package a file belongs to, by its innermost node_modules folder; '' for the app's own files. */
const packageOf = (path: string) => /^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/u.exec(path)?.[0] ?? '';

/**
 * Helpers that hand back what they are given: what TypeScript, Babel, esbuild and Rollup wrap around an import, and
 * `util.promisify`. `const readFile = promisify(fs.readFile)` is still `fs.readFile`.
 */
const HANDS_BACK = /^(?:__importDefault|__importStar|__toESM|__toModule|_interop(?:Require)?(?:Default|Namespace|Wildcard)\w*|promisify)$/u;
/** How TypeScript and esbuild write `export * from './notes'` in CommonJS. */
const PASSES_ALL_ON = /^(?:__exportStar|__reExport)$/u;
/** `watcher.off('change', onChange)` names onChange so that it no longer runs. */
const STOPS = /^(?:off|removeListener|removeEventListener)$/u;
/** `saveNote.bind(null, db)` is about saveNote. */
const withoutCallHelpers = (members: string[]) => (/^(?:bind|call|apply)$/u.test(members.at(-1) ?? '') ? members.slice(0, -1) : members);
const PLAIN = [String.prototype, Array.prototype, Promise.prototype, Number.prototype, Date.prototype];
/** What every string, list, promise, number and date can do. `info.username.trim()` says nothing about the `os.userInfo` that gave `info`. */
const isPlainMember = (name: string) => PLAIN.some((p) => name in p);

/** Aliases of aliases, and exports of exports, are followed this far; it also ends circular ones. */
const MAX_HOPS = 12;
/** Far more exports than the handlers of a real app lead to. Code written so that looking up one name starts looking up several others, or the same large object over and over, stops here. */
const MAX_LOOKUPS = 100_000;
/** Going through this many values of an object counts as one more. */
const VALUES_PER_LOOKUP = 10;
/** A variable that is filled in more places than this isn't settled. */
const MAX_FILLED = 20;

const own = (fn: Fn, wrapped = false): OwnFunction => ({ kind: 'own', fn, wrapped });
/** The method `save` for `save` on an object of a class. A static one can have the same name, and REA doesn't say which is which. */
function method(fn: Fn, members: string[]): Meaning | null {
  const [found, ...others] = fn.kind === 'class' && members.length === 1 ? fn.inner.filter((f) => f.name === members[0]) : [];
  return found && others.length === 0 ? own(found) : null;
}
/** Is something all that is exported, rather than a part of it? REA counts the semicolon after `export default save();` in. */
function isAllOf(e: Export, { start, end }: Place): boolean {
  if (compare(end, e.at.end) === 0) return true;
  return e.isModule && start.line === e.at.start.line && start.column === e.at.start.column + 'export default '.length && end.line === e.at.end.line && end.column === e.at.end.column - 1;
}

function meansTheSame(a: Meaning, b: Meaning): boolean {
  if (a.kind === 'own') return b.kind === 'own' && a.fn === b.fn;
  return b.kind === 'outside' && a.from.target === b.from.target && a.members.join('.') === b.members.join('.');
}
/** What a name is when it is written in several places: nothing when they differ, undefined when none of them says. */
function agreed(answers: readonly (Meaning | null)[]): Meaning | null | undefined {
  const [first, ...others] = answers.filter((a) => a !== null);
  return first && (others.every((a) => meansTheSame(a, first)) ? first : null);
}

/** Remembers answers, so that nothing is worked out twice however often a name is used. */
function remembered<K, V>(answers: Map<K, V>, key: K, work: () => V): V {
  if (!answers.has(key)) answers.set(key, work());
  return answers.get(key)!;
}

export class Names {
  private readonly stretches = new Map<Fn, Stretch>();
  private readonly importOf = new Map<Variable, Import | null | undefined>();
  private readonly functions = new Map<Variable, Fn | null>();
  private readonly makers = new Map<Variable, Maker | null>();
  private readonly fieldMakers = new Map<Fn, Map<string, Maker | null>>();
  private readonly helpers = new Map<Fn, boolean>();
  private readonly exported = new Map<string, Meaning | null>();
  private readonly writtenIn = new Map<Export, Written>();
  private readonly entriesIn = new Map<Export, Entries<Fn | Read | Call>>();
  private readonly passedOn = new Map<CodeFile, Import[]>();
  private readonly tight = new Map<CodeFile, boolean | undefined>();
  private filesDeep = 0;
  private lookups = 0;

  constructor(private readonly code: AppCode) {}

  /** What is written directly in a function, or null when REA didn't read its whole file. */
  inside(fn: Fn): Stretch | null {
    if (!this.code.isWhole(fn.at.file)) return null;
    return remembered(this.stretches, fn, () => {
      const { reads, calls } = this.code.body(fn);
      // Making an object runs the class's constructor, not its other methods.
      return this.stretch(fn, reads, calls, fn.kind === 'class' ? fn.inner.filter((f) => f.name === 'constructor') : fn.inner, false);
    });
  }

  /** The same for an expression that is handed over to be run, such as `store.save` in `ipcMain.handle('save', store.save)`. */
  expression(at: Place): Stretch | null {
    if (!this.code.isWhole(at.file)) return null;
    const owner = this.code.ownerOf(at);
    const { reads, calls } = this.code.body(owner);
    return this.stretch(owner, inPlace(reads, at), inPlace(calls, at), this.code.functionsIn(at), true);
  }

  private stretch(owner: Owner, reads: Read[], calls: Call[], inner: Fn[], isRun: boolean): Stretch {
    const { callOf } = this.code.body(owner);
    const uses: Use[] = [];
    // The calls around a read, innermost last.
    const around: Call[] = [];
    let next = 0;
    for (const read of reads) {
      for (; next < calls.length && compare(calls[next]!.at.start, read.at.start) <= 0; next++) {
        while (around.length > 0 && !within(around.at(-1)!.at, calls[next]!.at)) around.pop();
        around.push(calls[next]!);
      }
      while (around.length > 0 && !within(around.at(-1)!.at, read.at)) around.pop();
      const call = callOf.get(read);
      const meaning = this.meaning(read, owner, 0);
      if (!meaning || !isUse(meaning, read, call, isRun)) continue;
      const isStopped = !call && around.length > 0 && STOPS.test(calleeOf(reads, around.at(-1)!)?.name ?? '');
      if (!isStopped) uses.push({ at: call?.at ?? read.at, meaning });
    }
    for (const call of calls) for (const fn of call.runs) uses.push({ at: call.at, meaning: own(fn) });
    return { uses: uses.sort(inOrder), calls: calls.map((c) => c.at), inner };
  }

  private meaning(read: Read, owner: Owner, hops: number): Meaning | null {
    if (hops > MAX_HOPS || read.of === 'unknown') return null;
    const members = withoutCallHelpers(read.members);
    if (read.of === 'this') {
      const cls = classAround(owner);
      return cls && (method(cls, members) ?? this.fieldOf(cls, members, hops));
    }
    return 'loaded' in read.of ? this.imported(read.of.loaded, members) : this.standsFor(read.of.variable, members, hops);
  }

  private standsFor(v: Variable, members: string[], hops: number): Meaning | null {
    if (hops > MAX_HOPS) return null;
    const f = this.code.file(v.at.file);
    const from = remembered(this.importOf, v, () => importFor(v, f.imports.get(v.name) ?? []));
    if (from !== undefined) return from && this.imported(from, members);
    const [taken, ...others] = v.takenFrom;
    if (taken) {
      const source = others.length === 0 ? f.variables.get(taken.of) : undefined;
      return source ? this.standsFor(source, [...taken.members, ...members], hops + 1) : null;
    }
    const fn = this.functionNamed(v);
    if (fn) return members.length === 0 ? own(fn) : method(fn, members);
    const maker = remembered(this.makers, v, () => this.makerOf(v.madeBy) ?? this.helperBehind(v));
    return maker && this.resultOf(maker, members, hops + 1);
  }

  /** The function a variable was declared as: `function save() {}`, `class Store {}` or `const save = () => {}`. */
  private functionNamed(v: Variable): Fn | null {
    return remembered(this.functions, v, () => {
      if (v.declared === 'function' || v.declared === 'class') {
        const fn = this.code.ownerOf(v.at);
        return !isFile(fn) && fn.name === v.name ? fn : null;
      }
      // REA names a function after the variable it is assigned to. Right behind the variable, that's this one.
      const f = this.code.file(v.at.file);
      const next = v.declared === 'variable' ? f.fns[startingFrom(f.fns, v.at.end)] : undefined;
      if (next?.name !== v.name || next.kind === 'method' || !followsDirectly(v.at, next.at)) return null;
      // A class is given again to put decorators on it. Anything else given again may be something else.
      return v.givenAgain.length > 0 && next.kind !== 'class' ? null : next;
    });
  }

  /** The one call a set of results comes from; null when they come from different ones, such as `http.createServer()` here and `https` there. */
  private makerOf(calls: readonly Call[]): Maker | null {
    const callee = (c: Call) => calleeOf(this.code.body(this.code.ownerOf(c.at)).reads, c);
    const [call, ...others] = [...calls].sort(inOrder);
    const first = call && callee(call);
    if (!call || !first || others.length >= MAX_FILLED) return null;
    const isSame = (c: Call) => {
      const read = callee(c);
      return read !== undefined && c.isNew === call.isNew && read.members.join('.') === first.members.join('.') && sameSource(read, first);
    };
    return others.every(isSame) ? { call, places: [call, ...others].map((c) => c.at) } : null;
  }

  /** `const fs_1 = __importDefault(require('fs'))`: REA looks into the helper and drops the call, which still stands right behind the variable. */
  private helperBehind(v: Variable): Maker | null {
    const f = this.code.file(v.at.file);
    const { reads, calls } = this.code.body(this.code.ownerOf(v.at));
    const call = v.declared === 'variable' ? calls[startingFrom(calls, v.at.end)] : undefined;
    const next = f.variablesInOrder[startingFrom(f.variablesInOrder, v.at.end)];
    if (!call || call.at.start.line !== v.at.end.line || (next && compare(next.at.start, call.at.start) < 0)) return null;
    const callee = calleeOf(reads, call);
    return callee && this.handsBack(callee) ? { call, places: [call.at] } : null;
  }

  /** In minified code the helper around an import has no telling name, but it still asks for `__esModule`, which nothing else does. */
  private handsBack(callee: Read): boolean {
    if (HANDS_BACK.test(callee.name)) return true;
    const fn = typeof callee.of === 'object' && 'variable' in callee.of ? this.functionNamed(callee.of.variable) : null;
    return fn?.kind === 'function' && remembered(this.helpers, fn, () => this.code.body(fn).reads.some((r) => r.members.at(-1) === '__esModule'));
  }

  /** `this.db.prepare`, where the class has `this.db = new Database(file)`. */
  private fieldOf(cls: Fn, [name = '', ...members]: string[], hops: number): Meaning | null {
    if (members.length === 0) return null;
    const makers = remembered(this.fieldMakers, cls, () => new Map<string, Maker | null>());
    const maker = remembered(makers, name, () => this.makerOf(this.code.fieldSets(cls, name).flatMap(({ at, given }) => {
      const { reads, calls } = this.code.body(this.code.ownerOf(at));
      const call = calls[startingFrom(calls, at.end)];
      const callee = call && calleeOf(reads, call);
      // The call has to be what the field is given, not just the next thing on the line: `this.win = null, app.quit()`.
      return callee && given.some((g) => compare(g.start, callee.at.start) === 0) ? [call] : [];
    })));
    return maker && this.resultOf(maker, members, hops + 1);
  }

  /** What is reached through what a call gave: `db.prepare` after `const db = new Database(file)`. */
  private resultOf({ call, places }: Maker, members: string[], hops: number): Meaning | null {
    const owner = this.code.ownerOf(call.at);
    const { reads, callOf } = this.code.body(owner);
    const callee = calleeOf(reads, call);
    // `new Database(file).prepare(sql)`: what the second call gives isn't known.
    if (!callee || callOf.get(callee) !== call) return null;
    if (this.handsBack(callee)) {
      const given = inPlace(reads, call.at).find((r) => compare(r.at.start, callee.at.end) >= 0);
      return given ? this.meaning({ ...given, members: [...given.members, ...members] }, owner, hops + 1) : null;
    }
    const [handed, ...others] = call.isNew || members.length > 0 ? [] : this.code.functionsIn(call.at);
    if (handed && others.length === 0 && isArgument(handed, callee)) return own(handed, true);
    const maker = this.meaning(callee, owner, hops + 1);
    // What one of the app's own functions returns isn't known. What it makes with `new` is.
    if (maker?.kind === 'own') return call.isNew ? method(maker.fn, members) : null;
    if (!maker || (call.isNew ? members.length === 0 : members.some(isPlainMember))) return null;
    // `new` names the class (`BrowserWindow.minimize`); what another call gives has no name, only its method (`kill` on a spawned program).
    const named = call.isNew ? { members: [...maker.members, ...members], givenBy: maker.givenBy } : { members, givenBy: maker.members.filter((m) => m !== 'default').join('.') };
    return { ...maker, ...named, madeAt: maker.madeAt.length > 0 ? maker.madeAt : places };
  }

  private imported(from: Import, more: string[]): Meaning | null {
    const members = [...from.members, ...more];
    if (isOwnFile(from)) return this.exportOf(from.file, members);
    // A file of the app that REA couldn't find isn't something outside it.
    if (from.file === null && isRelative(from.specifier) && !/\.node$/iu.test(from.specifier)) return null;
    return { kind: 'outside', from, members, madeAt: [], givenBy: null };
  }

  /**
   * A name that comes along with everything a module has: `export * from './notes'` or `{ ...require('./notes') }`. What
   * is in a file of the app can be looked up. A package could have any name in it, so it is the answer only when it's
   * the one place left.
   */
  private broughtAlong(whole: readonly Import[], members: string[]): Meaning | null {
    const files = whole.filter(isOwnFile);
    const found = agreed(files.map((from) => this.imported(from, members)));
    if (found !== undefined) return found;
    const [only, ...others] = whole.filter((from) => !isOwnFile(from));
    return only && others.length === 0 && !files.some((from) => this.mayHave(from, members[0])) ? this.imported(only, members) : null;
  }

  /** Can a file of the app export something under a name, even though it isn't known what? */
  private mayHave({ file }: { file: string }, name = 'default'): boolean {
    const f = this.code.file(file);
    return f.exports.has(name) || (f.exports.get('default') ?? []).some((e) => this.entries(e, f).named.has(name) || this.entries(e, f).hiddenUnder(name) !== null);
  }

  /** What `save` or `notes.add` means to a file that imports this one. No members stands for the module itself. */
  private exportOf(file: string, members: string[]): Meaning | null {
    const key = JSON.stringify([file, ...members]);
    const known = this.exported.get(key);
    if (known !== undefined) return known;
    if (this.filesDeep >= MAX_HOPS) return null;
    this.exported.set(key, null); // ends files that export each other
    this.filesDeep++;
    const found = this.findExport(this.code.file(file), members);
    this.filesDeep--;
    this.exported.set(key, found);
    return found;
  }

  private findExport(f: CodeFile, [name = 'default', ...rest]: string[]): Meaning | null {
    const named = f.exports.get(name) ?? [];
    const found = agreed(named.map((e) => this.exportedAs(e, f, rest)));
    if (found !== undefined || name === 'default') return found ?? null;
    // CommonJS: `module.exports = { save, notes }` is one export with everything in it.
    const inOne = agreed((f.exports.get('default') ?? []).map((e) => this.exportedAs(e, f, [name, ...rest])));
    if (inOne !== undefined) return inOne;
    // A name of the file's own comes first, also when it isn't known what it is.
    return named.length > 0 ? null : this.broughtAlong(this.passedOnWhole(f), [name, ...rest]);
  }

  /** The modules whose exports are all exports of this file too. */
  private passedOnWhole(f: CodeFile): Import[] {
    return remembered(this.passedOn, f, () => {
      const { reads, calls } = this.code.body(f);
      const loaded = [...f.loadedHere].sort(inOrder);
      const compiled = calls.filter((c) => PASSES_ALL_ON.test(calleeOf(reads, c)?.name ?? '')).flatMap((c) => inPlace(loaded, c.at));
      return [...(f.passedOn.get('*') ?? []), ...compiled];
    });
  }

  private exportedAs(e: Export, f: CodeFile, rest: string[]): Meaning | null {
    if (++this.lookups > MAX_LOOKUPS) return null;
    const from = f.passedOn.get(e.name)?.[0];
    if (from) return this.imported(from, rest);
    const v = exportedVariable(e, f);
    const written = this.written(e, f);
    if (v) return this.standsFor(v, rest, 0) ?? this.inObject(e, f, rest);
    if (written.getter) {
      const [passed, ...others] = this.code.body(written.getter).reads;
      return passed && others.length === 0 ? this.meaning({ ...passed, members: [...passed.members, ...rest] }, written.getter, 0) : null;
    }
    if (written.call) return this.resultOf({ call: written.call, places: [written.call.at] }, rest, 0);
    if (rest.length > 0) return this.inObject(e, f, rest);
    return written.fn ? own(written.fn) : null;
  }

  private written(e: Export, f: CodeFile): Written {
    return remembered(this.writtenIn, e, () => {
      const { reads, calls, callOf } = this.code.body(f);
      const functions = this.code.functionsIn(e.at);
      const inside = inPlace(calls, e.at);
      const call = inside.find((c) => isAllOf(e, c.at));
      const isGetter = call !== undefined && calleeOf(reads, call)?.name === 'defineProperty';
      const [fn, ...others] = functions;
      return {
        fn: fn && others.length === 0 && fn.kind !== 'method' && isAllOf(e, fn.at) ? fn : undefined,
        call, getter: isGetter ? functions.find((x) => x.name === 'get') : undefined,
        // `dir: path.dir` is that member; `join: path.join(a, b)` is only what it gave.
        values: [...functions, ...inPlace(reads, e.at).filter((r) => !callOf.has(r)), ...inside],
      };
    });
  }

  private entries(e: Export, f: CodeFile): Entries<Fn | Read | Call> {
    const { values } = this.written(e, f);
    return remembered(this.entriesIn, e, () => {
      this.lookups += Math.floor(values.length / VALUES_PER_LOOKUP);
      return entriesOf(e, { head: headOf(e, f, this.code.body(f).reads), isTight: this.isTight(f) }, values.map(valueOf));
    });
  }

  /** Is a file written without spaces, as minifiers leave it? The room for the equals sign between a variable and what it is given tells. */
  private isTight(f: CodeFile): boolean | undefined {
    return remembered(this.tight, f, () => {
      const { reads, calls } = this.code.body(f);
      for (const v of f.variablesInOrder) {
        for (const list of v.declared === 'variable' ? [f.fns, calls, reads] : []) {
          const next = list[startingFrom(list, v.at.end)];
          const room = next?.at.start.line === v.at.end.line ? next.at.start.column - v.at.end.column : 0;
          if (room === '='.length || room === ' = '.length) return room === '='.length;
        }
      }
      return undefined;
    });
  }

  /** A member of an object written out in an export: a method, a name on its own, or something under its own name (`save: store.save`). */
  private inObject(e: Export, f: CodeFile, [name, ...rest]: string[]): Meaning | null {
    if (name === undefined) return null;
    const entries = this.entries(e, f);
    const found = entries.named.get(name);
    const hidden = entries.hiddenUnder(name);
    // The last one wins: `{ save, ...require('./more') }` has the `save` of the other file, if there is one.
    const after = entries.spread.slice(found?.spreadBefore ?? hidden ?? 0).flatMap((r) => ('of' in r && typeof r.of === 'object' && 'loaded' in r.of ? [r.of.loaded] : []));
    for (const from of after.filter(isOwnFile).reverse()) {
      const last = this.imported(from, [name, ...rest]);
      if (last || this.mayHave(from, name)) return last;
    }
    if (!found) return hidden === null ? this.broughtAlong(after, [name, ...rest]) : null;
    if ('members' in found.what) return this.meaning({ ...found.what, members: [...found.what.members, ...rest] }, f, 0);
    return 'kind' in found.what && rest.length === 0 ? own(found.what) : null;
  }
}

/**
 * The import a variable is, among the file's imports with its name. Undefined when it isn't one, as a parameter can be
 * called `fs` too. Null when it is given something else later on: then it isn't settled which of the two is used.
 */
function importFor(v: Variable, imports: readonly Import[]): Import | null | undefined {
  const from = imports.find((i) => within(i.at, v.at));
  if (!from || v.givenAgain.length === 0) return from;
  // Files put together into one can load the same thing twice: `var fs = require('fs')`.
  const isAgain = (at: Place) => imports.some((i) => i.target === from.target && i.members.join('.') === from.members.join('.') && within(i.at, at));
  return v.givenAgain.length <= MAX_FILLED && v.givenAgain.every(isAgain) ? from : null;
}

const exportedVariable = (e: Export, f: CodeFile) => (e.localName === null ? undefined : f.variablesByName.get(e.localName)?.find((v) => v.shared));

/** For object-keys.ts: how much room `const notes`, `export default`, `module.exports` or `exports.notes` takes. */
function headOf(e: Export, f: CodeFile, reads: readonly Read[]): number {
  const v = exportedVariable(e, f);
  if (v) return v.at.end.column - e.at.start.column;
  if (e.isModule) return 'export default'.length;
  if (reads[startingFrom(reads, e.at.start)]?.name !== 'module') return 'exports.'.length + e.name.length;
  return e.name === 'default' ? 'module.exports'.length : 'module.exports.'.length + e.name.length;
}

/** For object-keys.ts. A function without a name can be under any key. */
function valueOf(what: Fn | Read | Call): Value<Fn | Read | Call> {
  const { at } = what;
  if ('members' in what) return what.name === '' ? { what, at, name: null, kind: 'module' } : { what, at, name: what.name, kind: what.members.length > 0 ? 'member' : 'name' };
  if (!('kind' in what) || what.name === null) return { what, at, name: null, kind: 'other' };
  return { what, at, name: what.name, kind: what.kind === 'method' ? 'method' : 'function' };
}

/**
 * Is a function what a variable is given right there, and not something in an object that is: `save = () => {}`, not
 * `save = { save: () => {} }`? On the line below, a key would push it further to the right.
 */
function followsDirectly(variable: Place, fn: Place): boolean {
  if (fn.start.line === variable.end.line) return fn.start.column - variable.end.column <= ' = '.length;
  return fn.start.line === variable.end.line + 1 && fn.start.column < variable.start.column;
}

/** Is a function given to a call as it is, as in `debounce(() => { … })`? One in an object, as in `freeze({ save: () => { … } })`, has a name from its key. */
const isArgument = (fn: Fn, callee: Read) => fn.kind === 'function' && (fn.name === null || (fn.at.start.line === callee.at.end.line && fn.at.start.column === callee.at.end.column + 1));

/** Is it one of the files the importing one belongs with? A package shipped with the app is somebody else's code: what the app takes from it is the answer. */
const isOwnFile = (from: Import): from is Import & { file: string } => from.file !== null && packageOf(from.file) === packageOf(from.at.file);

/** Naming a thing isn't always using it. With `isRun` it is handed over to be run, so it needs no call of its own. */
function isUse(meaning: Meaning, read: Read, call: Call | undefined, isRun: boolean): boolean {
  const runs = isRun || call !== undefined;
  // What a call gave back can be plain data: `info.username` says nothing about `os.userInfo`. Running a part of it does.
  if (meaning.kind === 'outside') return runs || meaning.givenBy === null;
  // `x instanceof Store` runs nothing, and neither does only loading one of the app's own files.
  if (meaning.fn.kind === 'class') return call?.isNew === true;
  const onlyLoads = typeof read.of === 'object' && 'loaded' in read.of && read.members.length === 0;
  return runs || !(meaning.wrapped || onlyLoads);
}

function sameSource(a: Read, b: Read): boolean {
  if (typeof a.of !== 'object' || typeof b.of !== 'object') return false;
  if ('variable' in a.of) return 'variable' in b.of && a.of.variable === b.of.variable;
  return 'loaded' in b.of && a.of.loaded.target === b.of.loaded.target;
}
