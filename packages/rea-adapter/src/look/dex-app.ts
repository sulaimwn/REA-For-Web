// All of an Android app's code as one, whichever of its files a class is in: which functions call which, what they make
// and name, and how far the code of each part that Android can start reaches. The code is gone through once.
import { type Dex, FLAG, LENGTH, plainType, tableLength } from './dex.js';
import { casesOf, endsHere, jumps, markedBy, markersOf, numbersGiven, signed, stepOf, writes } from './merged.js';

/** `com.example.Main$onCreate$1` is a piece of `com.example.Main` that the compiler made a class of its own. */
export function writtenIn(name: string): string {
  const dot = name.lastIndexOf('.') + 1;
  const lambda = /^-\$\$Lambda\$(\w+)\$/u.exec(name.slice(dot));
  if (lambda) return name.slice(0, dot) + lambda[1];
  const pieces = name.slice(dot).split('$');
  let n = pieces[0] === '' ? 2 : 1;
  while (n < pieces.length && /^[A-Z]\w*$/u.test(pieces[n]!) && !/^(?:Companion|DefaultImpls|WhenMappings|EntriesMappings|Lambda|Creator|CREATOR)$/u.test(pieces[n]!)) n++;
  return name.slice(0, dot) + pieces.slice(0, n).join('$');
}

/** Numbers that grow as they come. */
class Numbers {
  length = 0;
  data = new Int32Array(1 << 14);
  push(n: number): void {
    if (this.length === this.data.length) { const more = new Int32Array(this.length * 2); more.set(this.data); this.data = more; }
    this.data[this.length++] = n;
  }
}

/** What an instruction needs its arguments known for. `take` gets what's known of each: see `Known`. */
export type Known = { is: 'text'; text: string } | { is: 'class' | 'made' | /** Something of that class, or of one that builds on it. */ 'one'; type: number; /** What the function was given as its so-manieth argument, itself left out. */ given?: number } | { is: 'number'; number: number } | { is: 'field'; type: number; name: string } | null;
export interface Watch { name: string; /** What it takes and gives, e.g. `(java.lang.String,int)`. */ takes?: RegExp; take: (args: Known[], at: Spot, outside: string) => void }
/** What Kotlin puts in a class of its own for functions that belong to a class rather than to one of its objects. People write `Notes.save()`. The other name is one that Android asks for. */
export const isCompanion = (name: string): boolean => /\$(?:Companion|CREATOR)$/u.test(name);
/** Whether the compiler made this class out of a piece of code, such as what a button does. */
const isPiece = (name: string): boolean => writtenIn(name) !== name && !isCompanion(name);
/** A place in the code: a function, and which of its instructions. */
export interface Spot { fn: number; at: number }

/**
 * How far to look for the class that really answers a call that only names what it should be able to do, and how far to
 * follow one part's code. A function that leads to more than `crossing` places is one that everything goes through, such
 * as the one that makes all of an app's objects: past it, every part would seem to do everything.
 */
const MOST = { answers: 8, heirs: 256, labels: 3, crossing: 60, hops: 12, registers: 1_024, /** Pieces of code gone through, two bytes each. The biggest app on hand has 20 million. */ units: 150_000_000, followed: 60_000_000 };

export class DexApp {
  readonly types: string[] = [];
  private readonly typeNumber = new Map<string, number>();
  readonly names: string[] = [];
  private readonly nameNumber = new Map<string, number>();
  private readonly protos: { takes: number[]; gives: number; key: string }[] = [];
  private readonly protoNumber = new Map<string, number>();

  /** Functions, those of others included: whose, called what, taking what, and where the code is. */
  functions = 0;
  typeOf: Int32Array;
  nameOf: Int32Array;
  protoOf: Int32Array;
  codeOf: Int32Array;
  flagsOf: Int32Array;
  private dexOf: Uint8Array;
  private readonly table: Int32Array;

  /** By class: its row in its file, or -1 for one that isn't in the app. */
  private readonly rowOf: Int32Array;
  private readonly dexOfType: Uint8Array;
  readonly superOf: Int32Array;
  private readonly interfacesOf = new Map<number, number[]>();
  private readonly heirs = new Map<number, number[]>();
  /** 1 for a class in the app that isn't a known library's. Only their code is read. */
  readonly isRead: Uint8Array;
  private readonly functionsOf = new Map<number, number[]>();

  // What each function calls, and which classes it makes or names. A call is kept as twice its function's number, and one
  // more when a class that builds on that function's class may answer it.
  private readonly calls = new Numbers();
  private readonly callsFrom: Int32Array;
  private readonly uses = new Numbers();
  private readonly usesFrom: Int32Array;
  // Classes that Android's build tool made of several (merged.ts). A function that asks which of them its object was is
  // told apart into pieces, each a function of its own here, and what makes such an object is kept with the number it gives.
  private readonly piecesOf = new Map<number, { id: number | null; f: number }[]>();
  private readonly pieceOf = new Map<number, { id: number | null; of: number; has: ReadonlySet<number> }>();
  private readonly markers = new Map<number, ReadonlySet<number>>();
  /** For the constructors of such classes, how they set that number. */
  private readonly setBy = new Map<number, { is: number } | { word: number }>();
  /** Ones that are made once and kept in a fixed field, by class and field. */
  private readonly keptAs = new Map<string, number>();
  private readonly made: { type: number; id: number }[] = [];
  private readonly madeRow = new Map<string, number>();
  private makers: Map<string, number[]> | null = null;
  /** Which functions make or name a class, for the few classes where that's asked. */
  private users: Map<number, number[]> | null = null;
  private readonly wasCalled: Uint8Array;

  /** Whether all of the code was gone through. An app can be made so that this would take forever. */
  isWhole = true;

  /** `isPhones`: a class that every phone has. The phone takes its own, even when an app brings one by that name. */
  constructor(readonly dexes: readonly Dex[], isLibrary: (name: string) => boolean, isPhones: (name: string) => boolean = () => false) {
    const total = dexes.reduce((n, d) => n + d.methods, 0);
    [this.typeOf, this.nameOf, this.protoOf, this.codeOf, this.flagsOf] = [0, 0, 0, 0, 0].map(() => new Int32Array(total)) as [Int32Array, Int32Array, Int32Array, Int32Array, Int32Array];
    this.dexOf = new Uint8Array(total);
    let slots = 1024;
    while (slots < total * 2) slots *= 2;
    this.table = new Int32Array(slots).fill(-1);
    // A file that's damaged is left out. The rest of the app still says a lot.
    this.maps = dexes.map((dex) => { try { return this.take(dex); } catch { return null; } });
    const types = this.types.length;
    this.rowOf = new Int32Array(types).fill(-1);
    this.superOf = new Int32Array(types).fill(-1);
    this.dexOfType = new Uint8Array(types);
    this.isRead = new Uint8Array(types);
    for (const [d, dex] of dexes.entries()) { const map = this.maps[d]; if (map) this.takeClasses(d, dex, map, isLibrary, isPhones); }
    this.tellApart();
    this.wasCalled = new Uint8Array(this.functions);
    this.callsFrom = new Int32Array(this.functions + 1);
    this.usesFrom = new Int32Array(this.functions + 1);
  }

  private body(f: number): { dex: Dex; map: { types: Int32Array; functions: Int32Array }; start: number; end: number } {
    const d = this.dexOf[f]!;
    const dex = this.dexes[d]!;
    const start = (this.codeOf[f]! + 16) >> 1;
    return { dex, map: this.maps[d]!, start, end: Math.min(dex.u16.length, start + (dex.u16[start - 2]! + dex.u16[start - 1]! * 65_536)) };
  }
  private tellApart(): void {
    const found: { f: number; field: number; cases: NonNullable<ReturnType<typeof casesOf>>['cases'] }[] = [];
    const fields = new Map<number, number>();
    for (const [type, markers] of this.markers) for (const f of this.functionsOf.get(type) ?? []) {
      if (!this.codeOf[f] || this.flagsOf[f]! & (FLAG.static | FLAG.constructor)) continue;
      let is: ReturnType<typeof casesOf> = null;
      try { is = casesOf(this.dexes[this.dexOf[f]!]!, markers, this.codeOf[f]!); } catch { continue; }
      if (!is || (fields.get(type) ?? is.field) !== is.field) continue;
      fields.set(type, is.field);
      found.push({ f, ...is });
    }
    for (const [type, field] of fields) for (const f of this.functionsOf.get(type)!) if (this.codeOf[f] && this.name(f) === '<init>') { const by = markedBy(this.dexes[this.dexOf[f]!]!, this.codeOf[f]!, field); if (by) this.setBy.set(f, by); }
    const more = found.reduce((n, x) => n + x.cases.length, 0);
    if (!more) return;
    const grow = <T extends Int32Array | Uint8Array>(list: T, into: T): T => { into.set(list.subarray(0, this.functions)); return into; };
    [this.typeOf, this.nameOf, this.protoOf, this.codeOf, this.flagsOf] = [this.typeOf, this.nameOf, this.protoOf, this.codeOf, this.flagsOf].map((list) => grow(list, new Int32Array(this.functions + more))) as [Int32Array, Int32Array, Int32Array, Int32Array, Int32Array];
    this.dexOf = grow(this.dexOf, new Uint8Array(this.functions + more));
    for (const { f, cases } of found) this.piecesOf.set(f, cases.map(({ id, has }) => {
      const g = this.functions++;
      for (const list of [this.typeOf, this.nameOf, this.protoOf, this.codeOf, this.flagsOf, this.dexOf]) list[g] = list[f]!;
      this.pieceOf.set(g, { id, of: f, has });
      return { id, f: g };
    }));
    for (const type of fields.keys()) for (const f of this.functionsOf.get(type)!) if (this.codeOf[f] && this.name(f) === '<clinit>') this.keep(type, f);
  }
  /** `static final Thing EMPTY = new Thing(3)`, in a class made of several. */
  private keep(type: number, f: number): void {
    const { dex, map, start, end } = this.body(f);
    const { u16 } = dex;
    const given = this.numbersFor(u16, map, start, end);
    const holds = new Map<number, number>();
    for (let i = start; i < end; i += stepOf(u16, i)) {
      const word = u16[i]!, op = word & 0xff;
      const id = given.get(i);
      if (typeof id === 'number') holds.set(op === 0x76 ? u16[i + 2]! : u16[i + 2]! & 0xf, id);
      else if (op === 0x69 && holds.has(word >> 8)) this.keptAs.set(`${type} ${dex.text(dex.fieldText(u16[i + 1]!))}`, holds.get(word >> 8)!);
    }
  }
  /** The numbers that classes made of several are made with in some code, by the place of each call. */
  private numbersFor(u16: Uint16Array, map: { functions: Int32Array }, start: number, end: number): Map<number, number | null> {
    const [wanted, out] = [new Map<number, number>(), new Map<number, number | null>()];
    for (let i = start; i < end; i += stepOf(u16, i)) {
      const op = u16[i]! & 0xff;
      const by = op === 0x70 || op === 0x76 ? this.setBy.get(map.functions[u16[i + 1]!] ?? -1) : undefined;
      if (by) { if ('is' in by) out.set(i, by.is); else wanted.set(i, by.word); }
    }
    for (const [i, id] of wanted.size ? numbersGiven(u16, start, end, wanted) : []) out.set(i, id);
    return out;
  }

  /** Each file numbers its classes, names and functions its own way. These turn its numbers into the shared ones. */
  private readonly maps: ({ types: Int32Array; functions: Int32Array } | null)[];
  private numberOf(map: Map<string, number>, list: string[], text: string): number {
    let n = map.get(text);
    if (n === undefined) { n = list.length; list.push(text); map.set(text, n); }
    return n;
  }
  private take(dex: Dex): { types: Int32Array; functions: Int32Array } {
    const types = new Int32Array(dex.types);
    for (let i = 0; i < dex.types; i++) types[i] = this.numberOf(this.typeNumber, this.types, plainType(dex.type(i)));
    const protos = new Int32Array(dex.protos);
    for (let i = 0; i < dex.protos; i++) {
      const takes = dex.takes(i).map((t) => types[t] ?? 0);
      const gives = types[dex.gives(i)] ?? 0;
      const key = `${takes.join()}:${gives}`;
      let n = this.protoNumber.get(key);
      if (n === undefined) { n = this.protos.length; this.protos.push({ takes, gives, key }); this.protoNumber.set(key, n); }
      protos[i] = n;
    }
    const names = new Int32Array(dex.texts).fill(-1);
    const functions = new Int32Array(dex.methods);
    for (let i = 0; i < dex.methods; i++) {
      const row = dex.methodText(i);
      let name = names[row] ?? 0;
      if (name === -1) name = names[row] = this.numberOf(this.nameNumber, this.names, dex.text(row));
      functions[i] = this.find(types[dex.methodType(i)] ?? 0, name, protos[dex.protoOf(i)] ?? 0, true);
    }
    return { types, functions };
  }
  /** The number of a function, or -1. */
  private find(type: number, name: number, proto: number, add = false): number {
    const { table } = this;
    const mask = table.length - 1;
    for (let slot = (Math.imul(type, 0x9e3779b1) ^ Math.imul(name, 0x85ebca6b) ^ Math.imul(proto, 0xc2b2ae35)) >>> 0 & mask; ; slot = (slot + 1) & mask) {
      const f = table[slot]!;
      if (f === -1) {
        if (!add) return -1;
        table[slot] = this.functions;
        [this.typeOf[this.functions], this.nameOf[this.functions], this.protoOf[this.functions]] = [type, name, proto];
        return this.functions++;
      }
      if (this.typeOf[f] === type && this.nameOf[f] === name && this.protoOf[f] === proto) return f;
    }
  }

  private takeClasses(d: number, dex: Dex, map: { types: Int32Array; functions: Int32Array }, isLibrary: (name: string) => boolean, isPhones: (name: string) => boolean): void {
    for (let row = 0; row < dex.classes; row++) {
      const type = map.types[dex.classType(row)] ?? 0;
      // Android takes the first of two classes with one name.
      if (this.rowOf[type] !== -1 || isPhones(this.types[type]!)) continue;
      this.rowOf[type] = row;
      this.dexOfType[type] = d;
      if (!isLibrary(this.types[type]!)) this.isRead[type] = 1;
      const above = dex.superType(row);
      const upper = above === -1 ? -1 : map.types[above] ?? -1;
      this.superOf[type] = upper;
      const does = dex.interfaces(row).map((t) => map.types[t] ?? 0);
      if (does.length) this.interfacesOf.set(type, does);
      for (const t of upper === -1 ? does : [upper, ...does]) { const list = this.heirs.get(t); if (list) list.push(type); else this.heirs.set(t, [type]); }
      const { direct, virtual, fields } = dex.members(row);
      const markers = this.isRead[type] ? markersOf(dex, fields) : null;
      if (markers?.size) this.markers.set(type, markers);
      const own: number[] = [];
      for (const m of [...direct, ...virtual]) {
        const f = map.functions[m.row];
        if (f === undefined) continue;
        [this.codeOf[f], this.flagsOf[f], this.dexOf[f]] = [m.code, m.flags | 0x40000000, d];
        own.push(f);
      }
      this.functionsOf.set(type, own);
    }
  }

  // --- what there is
  type(name: string): number { return this.typeNumber.get(name) ?? -1; }
  isInApp(type: number): boolean { return (this.rowOf[type] ?? -1) !== -1; }
  /** A class's functions. One that's told apart is there as its pieces. */
  own(type: number): readonly number[] { const all = this.functionsOf.get(type) ?? []; return this.markers.has(type) && all.some((f) => this.piecesOf.has(f)) ? all.flatMap((f) => this.piecesOf.get(f)?.map((p) => p.f) ?? [f]) : all; }
  /** Tells the pieces of one function apart: `:3`. Empty for a whole one. */
  piece(f: number): string { const p = this.pieceOf.get(f); return p ? `:${p.id ?? 'else'}` : ''; }
  implemented(type: number): readonly number[] { return this.interfacesOf.get(type) ?? []; }
  name(f: number): string { return this.names[this.nameOf[f]!]!; }
  takes(f: number): string[] { return this.protos[this.protoOf[f]!]!.takes.map((t) => this.types[t]!); }
  gives(f: number): string { return this.types[this.protos[this.protoOf[f]!]!.gives]!; }
  place(type: number): { dex: Dex; row: number } | null { const row = this.rowOf[type] ?? -1; return row === -1 ? null : { dex: this.dexes[this.dexOfType[type]!]!, row }; }
  /** Every class in the app whose code is read. */
  *classes(): Generator<number> { for (let t = 0; t < this.rowOf.length; t++) if (this.rowOf[t] !== -1 && this.isRead[t]) yield t; }
  /** Written for the app or for a library it brings, rather than by Android or Java. */
  private defined(f: number): boolean { return (this.flagsOf[f]! & 0x40000000) !== 0; }
  /** The line that an instruction was written on, where the app's makers left that in. */
  line({ fn, at }: Spot): number | null {
    let line: number | null = null;
    for (const step of this.dexes[this.dexOf[fn]!]!.lines(this.codeOf[fn]!)) { if (step.at > at) break; line = step.line; }
    return line;
  }
  sourceFile(type: number): string | null { const p = this.place(type); return p && p.dex.sourceFile(p.row); }

  /** Goes up from a class to the first one that has a function of its own by that name. -1: it's in none of the app's classes. */
  private definedAbove(type: number, name: number, proto: number): number {
    for (let t = type, i = 0; t !== -1 && i < 64; t = this.superOf[t]!, i++) {
      const f = this.find(t, name, proto);
      if (f !== -1 && this.defined(f)) return f;
      if (this.rowOf[t] === -1) return -1;
    }
    return -1;
  }
  /**
   * The class of somebody else's that a call ends up in: `android.app.Activity` for `this.startActivity()`, and
   * `com.adjust.sdk.Adjust` for a function of a library that the app brings along. Null when the app's own code has it.
   */
  outside(f: number): string | null {
    const [name, proto] = [this.nameOf[f]!, this.protoOf[f]!];
    for (let t = this.typeOf[f]!, i = 0; t !== -1 && i < 64; t = this.superOf[t]!, i++) {
      if (this.rowOf[t] === -1) return this.types[t]!;
      const g = this.find(t, name, proto);
      if (g !== -1 && this.defined(g)) return this.isRead[t] ? null : this.types[t]!;
    }
    return null;
  }
  /** Whether a class belongs to a library that's in the app. */
  isLibrary(className: string): boolean { const t = this.type(className); return this.isInApp(t) && this.isRead[t] === 0; }
  /** The first class above this one that isn't the app's own, and whether it's more than Java's plain object. */
  base(type: number): string | null {
    for (let t = this.superOf[type]!, i = 0; t !== -1 && i < 64; t = this.superOf[t]!, i++) if (!this.isRead[t]) return this.types[t]!;
    return null;
  }
  isA(type: number, name: string): boolean {
    for (let t = type, i = 0; t !== -1 && i < 64; t = this.superOf[t] ?? -1, i++) if (this.types[t] === name) return true;
    return false;
  }

  /**
   * Every function of the app that can answer a call: the one that's named, or those of the classes that build on its
   * class. A call to something of Android's or Java's isn't followed back into the app: what that ends up in, `awaited`
   * finds where it was handed over.
   */
  private readonly answered = new Map<number, readonly number[]>();
  answers(call: number): readonly number[] {
    const known = this.answered.get(call);
    if (known) return known;
    const f = call >> 1;
    const [name, proto] = [this.nameOf[f]!, this.protoOf[f]!];
    const out = new Set<number>();
    const isInside = this.isRead[this.typeOf[f]!] === 1;
    const own = isInside ? this.definedAbove(this.typeOf[f]!, name, proto) : -1;
    if (own !== -1 && this.codeOf[own]) out.add(own);
    if (isInside && call & 1) {
      const queue = [...(this.heirs.get(this.typeOf[f]!) ?? [])];
      for (let i = 0; i < queue.length && i < MOST.heirs; i++) {
        const g = this.find(queue[i]!, name, proto);
        // A small class that the compiler made of a piece of code is only known to the function that hands it over, and
        // that's where it's followed from. Any other caller would seem to call into every such function.
        if (g !== -1 && this.codeOf[g] && !this.piecesOf.has(g) && !isPiece(this.types[queue[i]!]!)) out.add(g);
        queue.push(...(this.heirs.get(queue[i]!) ?? []).slice(0, MOST.heirs));
      }
      // Something that dozens of classes can do says nothing about which of them does it here.
      if (queue.length > MOST.heirs || out.size > MOST.answers) { out.clear(); if (own !== -1 && this.codeOf[own]) out.add(own); }
    }
    const list = [...out].filter((g) => this.isRead[this.typeOf[g]!]).flatMap((g) => this.piecesOf.get(g)?.map((p) => p.f) ?? [g]);
    this.answered.set(call, list);
    return list;
  }

  /**
   * Goes through all the code once. `telling` says whether a function of somebody else's is worth a note, `toLibrary`
   * whether a call into a library is, `onText` gets every text, and `watches` get the calls whose arguments they want to
   * know. Code in classes named like a library's is only skimmed, for telling calls and web addresses: the name is all
   * that says it's a library's.
   */
  read({ telling, toLibrary = () => false, watches, onCall, onText, onField, onNumber, onSkimmed }: {
    telling: (outside: string, name: string) => boolean; toLibrary?: (outside: string) => boolean; watches: readonly Watch[];
    onSkimmed?: (found: { callee: number; outside: string } | { address: string }, fn: number) => void;
    onCall: (callee: number, outside: string, at: Spot) => void; onText: (text: string, at: Spot) => void;
    onField: (type: string, name: string, at: Spot) => void; onNumber: (n: number, at: Spot) => void;
  }): void {
    /** By function of somebody else's: 1 nothing, 2 telling, 4 watched, 8 a library's. */
    const interest = new Uint8Array(this.functions);
    const watched = new Map<number, { watch: Watch; outside: string }[]>();
    const byName = new Map<string, Watch[]>();
    for (const w of watches) byName.set(w.name, [...(byName.get(w.name) ?? []), w]);
    const judge = (f: number): number => {
      const outside = this.outside(f);
      let is = 1;
      if (outside !== null) {
        const name = this.name(f);
        if (telling(outside, name)) is |= 2;
        if (toLibrary(outside)) is |= 8;
        const fits = (byName.get(name) ?? []).filter((w) => !w.takes || w.takes.test(`${outside}(${this.takes(f).join()})`));
        if (fits.length) { is |= 4; watched.set(f, fits.map((watch) => ({ watch, outside }))); }
      }
      return (interest[f] = is);
    };
    const called = new Int32Array(this.functions).fill(-1);
    const used = new Int32Array(this.types.length).fill(-1);
    let [left, following] = [MOST.units, MOST.followed];
    for (let f = 0; f < this.functions; f++) {
      this.callsFrom[f] = this.calls.length;
      this.usesFrom[f] = this.uses.length;
      if (this.codeOf[f] === 0 || this.piecesOf.has(f)) continue;
      const isOthers = !this.isRead[this.typeOf[f]!];
      if (isOthers && !onSkimmed) continue;
      const { dex, map, start, end } = this.body(f);
      const { u16 } = dex;
      const only = this.pieceOf.get(f)?.has;
      if ((left -= end - start) < 0) { this.isWhole = false; continue; }
      if (isOthers) {
        for (let i = start; i < end;) {
          const word = u16[i]!, op = word & 0xff;
          if (op >= 0x6e && op <= 0x78 && op !== 0x73) {
            const callee = map.functions[u16[i + 1]!];
            if (callee !== undefined && (interest[callee]! || judge(callee)) & 2) onSkimmed!({ callee, outside: this.outside(callee)! }, f);
          } else if (op === 0x1a || op === 0x1b) { const row = op === 0x1a ? u16[i + 1]! : u16[i + 1]! + u16[i + 2]! * 65_536; if (dex.isAddress(row)) onSkimmed!({ address: dex.text(row) }, f); }
          else if (op === 0 && word !== 0) { i += Math.max(1, tableLength(u16, i)); continue; }
          i += LENGTH[op]!;
        }
        continue;
      }
      let wants = false;
      let given: Map<number, number | null> | null = null;
      const uses = new Set<number>();
      const use = (type: number, id: number) => { const key = `${type} ${id}`; let n = this.madeRow.get(key); if (n === undefined) { n = this.made.length; this.made.push({ type, id }); this.madeRow.set(key, n); } if (!uses.has(n)) { uses.add(n); this.uses.push(-n - 1); } };
      const name = (type: number) => { if (used[type] !== f && this.isRead[type]) { used[type] = f; this.uses.push(type); } };
      for (let i = start; i < end;) {
        const word = u16[i]!, op = word & 0xff;
        if (only && !only.has(i)) { i += stepOf(u16, i); continue; }
        if (op >= 0x6e && op <= 0x78 && op !== 0x73) {
          const callee = map.functions[u16[i + 1]!];
          if (callee !== undefined) {
            if ((op === 0x70 || op === 0x76) && this.setBy.has(callee) && this.name(f) !== '<init>') { given ??= this.numbersFor(u16, map, start, end); const id = given.get(i); const type = this.typeOf[callee]!; if (typeof id === 'number') use(type, id); else name(type); }
            const is = interest[callee]! || judge(callee);
            if (is & 10) onCall(callee, this.outside(callee)!, { fn: f, at: i - start });
            if (is & 4) wants = true;
            if (called[callee] !== f) { called[callee] = f; this.calls.push(callee * 2 + (op === 0x6e || op === 0x72 || op === 0x74 || op === 0x78 ? 1 : 0)); this.wasCalled[callee] = 1; for (const p of this.piecesOf.get(callee) ?? []) this.wasCalled[p.f] = 1; }
          }
        } else if (op === 0x1a || op === 0x1b) onText(dex.text(op === 0x1a ? u16[i + 1]! : u16[i + 1]! + u16[i + 2]! * 65_536), { fn: f, at: i - start });
        else if (op === 0x22 || op === 0x1c) { const t = map.types[u16[i + 1]!]; if (t !== undefined && !(op === 0x22 && this.isSeveral(t))) name(t); }
        else if (op === 0x62) {
          const field = u16[i + 1]!;
          if (field < dex.fields) {
            const t = map.types[dex.fieldType(field)] ?? 0;
            // `Thing.INSTANCE`: one that's made once, and handed over here.
            if (this.isRead[t]) { const id = this.isSeveral(t) ? this.keptAs.get(`${t} ${dex.text(dex.fieldText(field))}`) : undefined; if (id !== undefined) use(t, id); else if (dex.fieldHolds(field) === dex.fieldType(field)) name(t); }
            else if (this.rowOf[t] === -1) onField(this.types[t]!, dex.text(dex.fieldText(field)), { fn: f, at: i - start });
          }
        } else if (op === 0x14) onNumber(u16[i + 1]! + u16[i + 2]! * 65_536, { fn: f, at: i - start });
        else if (op === 0 && word !== 0) { i += Math.max(1, tableLength(u16, i)); continue; }
        i += LENGTH[op]!;
      }
      if (!wants) continue;
      following -= (end - start) * Math.max(1, u16[start - 8]! >> 4);
      if (following < 0) this.isWhole = false; else this.follow(f, watched);
    }
    this.callsFrom[this.functions] = this.calls.length;
    this.usesFrom[this.functions] = this.uses.length;
  }

  /** Goes through one function keeping track of what's in each register, for the calls whose arguments somebody wants. */
  private follow(f: number, watched: ReadonlyMap<number, { watch: Watch; outside: string }[]>): void {
    const { dex, map, start, end } = this.body(f);
    const only = this.pieceOf.get(f)?.has;
    const { u16 } = dex;
    const registers = u16[start - 8]!;
    if (registers > MOST.registers) return;
    type State = Known[];
    let now: State | null = new Array<Known>(registers).fill(null);
    // What a function is given comes in the last registers: first what it belongs to, then the rest in order.
    const { takes } = this.protos[this.protoOf[f]!]!;
    let given = registers - u16[start - 7]!;
    if (!(this.flagsOf[f]! & FLAG.static)) now[given++] = { is: 'one', type: this.typeOf[f]! };
    for (const [nth, t] of takes.entries()) { if (given >= registers) break; now[given] = { is: 'one', type: t, given: nth }; const name = this.types[t]; given += name === 'long' || name === 'double' ? 2 : 1; }
    let gives = -1;
    const later = new Map<number, State>();
    const same = (a: Known, b: Known) => a === b || (a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));
    /** Code that can be reached two ways knows only what's true for both. */
    const arrive = (at: number) => { if (!now || at <= start || later.size > 4_096) return; const known = later.get(at); later.set(at, known ? known.map((k, r) => (same(k, now![r]!) ? k : null)) : now.slice()); };
    // A loop comes back to where it starts, by when anything written inside it may be something else.
    const loops = new Map<number, number>();
    const jump = (i: number) => jumps(u16, i, start, end);
    const step = (i: number) => stepOf(u16, i);
    for (let i = start; i < end; i += step(i)) for (const to of jump(i)) if (to <= i && to >= start) loops.set(to, Math.max(loops.get(to) ?? 0, i));
    const written = (i: number): number => writes(u16, i);
    for (let i = start; i < end; i += step(i)) {
      if (only && !only.has(i)) { now = null; later.delete(i); continue; }
      const met = later.get(i);
      if (met) { now = now ? now.map((k, r) => (same(k, met[r]!) ? k : null)) : met; later.delete(i); }
      // Nothing jumps here that was seen: it's where an error is caught, and anything may be in there.
      now ??= new Array<Known>(registers).fill(null);
      const back = loops.get(i);
      if (back !== undefined) for (let k = i; k <= back; k += step(k)) { const r = written(k); if (r >= 0) { now[r] = null; if (r + 1 < registers) now[r + 1] = null; } }
      const word = u16[i]!, op = word & 0xff;
      if (op >= 0x6e && op <= 0x78 && op !== 0x73) {
        const callee = map.functions[u16[i + 1]!];
        const fits = callee === undefined ? undefined : watched.get(callee);
        gives = callee === undefined ? -1 : this.protos[this.protoOf[callee]!]!.gives;
        if (fits) {
          const range = op >= 0x74;
          const count = range ? word >> 8 : word >> 12;
          const args: Known[] = [];
          for (let k = 0; k < count; k++) args.push(now[range ? u16[i + 2]! + k : k === 4 ? (word >> 8) & 0xf : (u16[i + 2]! >> (k * 4)) & 0xf] ?? null);
          for (const { watch, outside } of fits) watch.take(args, { fn: f, at: i - start }, outside);
        }
      } else {
        const r = written(i);
        if (r >= 0 && r < registers) {
          let known: Known = null;
          if (op === 0x01 || op === 0x07) known = now[word >> 12] ?? null;
          else if (op === 0x02 || op === 0x08) known = now[u16[i + 1]!] ?? null;
          else if (op === 0x03 || op === 0x09) known = now[u16[i + 2]!] ?? null;
          else if (op === 0x12) known = { is: 'number', number: (word << 16) >> 28 };
          else if (op === 0x13) known = { is: 'number', number: signed(u16[i + 1]!) };
          else if (op === 0x14) known = { is: 'number', number: u16[i + 1]! | (u16[i + 2]! << 16) };
          else if (op === 0x15) known = { is: 'number', number: u16[i + 1]! << 16 };
          else if (op === 0x1a) known = { is: 'text', text: dex.text(u16[i + 1]!) };
          else if (op === 0x1b) known = { is: 'text', text: dex.text(u16[i + 1]! + u16[i + 2]! * 65_536) };
          else if (op === 0x1c) known = { is: 'class', type: map.types[u16[i + 1]!] ?? 0 };
          else if (op === 0x22) known = { is: 'made', type: map.types[u16[i + 1]!] ?? 0 };
          else if (op === 0x0c) known = gives === -1 ? null : { is: 'one', type: gives };
          else if (op === 0x54 && u16[i + 1]! < dex.fields) known = { is: 'one', type: map.types[dex.fieldHolds(u16[i + 1]!)] ?? 0 };
          else if (op === 0x62 && u16[i + 1]! < dex.fields) known = { is: 'field', type: map.types[dex.fieldType(u16[i + 1]!)] ?? 0, name: dex.text(dex.fieldText(u16[i + 1]!)) };
          now[r] = known;
          // Long numbers take two.
          if ((op >= 0x04 && op <= 0x06) || op === 0x0b || (op >= 0x16 && op <= 0x19) || op === 0x45 || op === 0x53 || op === 0x61) now[r + 1] = null;
        }
        for (const to of jump(i)) if (to > i) arrive(to);
        if (endsHere(op)) now = null;
      }
    }
  }

  /** What each call to a function is given, over all the code that names it: `super(context, name)` in one class, `new Store(context, "notes.db")` in another. */
  given(to: number): { args: Known[]; at: Spot }[] {
    const out: { args: Known[]; at: Spot }[] = [];
    const watch: Watch = { name: '', take: (args, at) => { if (out.length < 32) out.push({ args, at }); } };
    const watched = new Map([[to, [{ watch, outside: '' }]]]);
    for (let f = 0; f < this.functions; f++) if (!this.piecesOf.has(f)) for (const call of this.callsOf(f)) if (call >> 1 === to) { this.follow(f, watched); break; }
    return out;
  }
  /** Which functions call this one, from anywhere in the app. */
  callersOf(f: number): readonly number[] {
    if (!this.calledFrom) {
      this.calledFrom = new Map();
      for (let g = 0; g < this.functions; g++) for (const call of this.callsOf(g)) if (this.isRead[this.typeOf[call >> 1]!]) { const list = this.calledFrom.get(call >> 1); if (list) list.push(g); else this.calledFrom.set(call >> 1, [g]); }
    }
    return this.calledFrom.get(this.pieceOf.get(f)?.of ?? f) ?? [];
  }
  private calledFrom: Map<number, number[]> | null = null;
  /** Where a function first calls another. */
  placeOf(f: number, callee: number): Spot {
    const { dex, map, start, end } = this.body(f);
    for (let i = start; i < end; i += stepOf(dex.u16, i)) { const op = dex.u16[i]! & 0xff; if (op >= 0x6e && op <= 0x78 && op !== 0x73 && map.functions[dex.u16[i + 1]!] === callee) return { fn: f, at: i - start }; }
    return { fn: f, at: 0 };
  }
  private isSeveral(type: number): boolean { return this.markers.has(type) && (this.functionsOf.get(type) ?? []).some((f) => this.piecesOf.has(f)); }

  /** What a function calls, for `answers`. */
  *callsOf(f: number): Generator<number> { for (let i = this.callsFrom[f]!, end = this.callsFrom[f + 1]!; i < end; i++) yield this.calls.data[i]!; }
  *usesOf(f: number): Generator<number> { for (let i = this.usesFrom[f]!, end = this.usesFrom[f + 1]!; i < end; i++) { const n = this.uses.data[i]!; yield n < 0 ? this.made[-n - 1]!.type : n; } }
  /** For each thing a function makes or names: its class, and those of its functions that nobody in the app calls. */
  *hands(f: number): Generator<[type: number, functions: number[]]> {
    for (let i = this.usesFrom[f]!, end = this.usesFrom[f + 1]!; i < end; i++) {
      const n = this.uses.data[i]!;
      if (n >= 0) { yield [n, this.awaited(n)]; continue; }
      const { type, id } = this.made[-n - 1]!;
      yield [type, this.awaited(type).filter((g) => { const p = this.pieceOf.get(g); return !p || p.id === id || (p.id === null && !this.piecesOf.get(p.of)!.some((x) => x.id === id)); })];
    }
  }
  /** The functions that make the class a function is in. For a piece of a class made of several, only those that make that one. */
  makersOf(f: number): readonly number[] {
    const p = this.pieceOf.get(f);
    const type = this.typeOf[f]!;
    if (!p) return this.usersOf(type);
    if (!this.makers) { this.makers = new Map(); for (let g = 0; g < this.functions; g++) for (let i = this.usesFrom[g]!, end = this.usesFrom[g + 1]!; i < end; i++) { const n = this.uses.data[i]!; if (n >= 0) continue; const m = this.made[-n - 1]!; const key = `${m.type} ${m.id}`; const list = this.makers.get(key); if (list) list.push(g); else this.makers.set(key, [g]); } }
    if (p.id !== null) return this.makers.get(`${type} ${p.id}`) ?? [];
    const told = new Set(this.piecesOf.get(p.of)!.map((x) => x.id));
    return this.made.filter((m) => m.type === type && !told.has(m.id)).flatMap((m) => this.makers!.get(`${type} ${m.id}`) ?? []);
  }
  /** The functions that make a class or name it. */
  usersOf(type: number): readonly number[] {
    if (!this.users) {
      this.users = new Map();
      for (let f = 0; f < this.functions; f++) for (const t of this.usesOf(f)) { const list = this.users.get(t); if (list) list.push(f); else this.users.set(t, [f]); }
    }
    return this.users.get(type) ?? [];
  }

  private isCrossing(f: number): boolean {
    let places = this.usesFrom[f + 1]! - this.usesFrom[f]!;
    for (const call of this.callsOf(f)) places += this.isRead[this.typeOf[call >> 1]!]!;
    return places > MOST.crossing;
  }

  /** Whether one function calls the other in so many words, rather than something that may turn out to be it. */
  isPlain(from: number, to: number): boolean {
    for (const call of this.callsOf(from)) { if (call >> 1 === to) return true; const all = this.answers(call); if (all.length === 1 && all[0] === to) return true; }
    return false;
  }

  /**
   * What happens in a class that nobody in the app calls: Android or a library does. `onClick` of something that was
   * made to listen for clicks is one.
   */
  awaited(type: number): number[] {
    const outside = this.implemented(type).some((t) => !this.isRead[t]) || (this.base(type) ?? 'java.lang.Object') !== 'java.lang.Object';
    const read = this.implemented(type).length > 0;
    return outside || read ? this.own(type).filter((f) => this.codeOf[f] && !this.wasCalled[f] && !(this.flagsOf[f]! & (FLAG.static | FLAG.constructor))) : [];
  }

  /**
   * From each of these classes on, which functions its code can get to, and through which one. A function keeps the
   * nearest three of them. The code of another of these classes isn't followed: that's a part of its own.
   */
  reach(roots: readonly number[]): Reach {
    const n = this.functions;
    const [label, through] = [new Int32Array(n * MOST.labels).fill(-1), new Int32Array(n * MOST.labels).fill(-1)];
    const far = new Uint8Array(n * MOST.labels);
    const isRoot = new Set(roots);
    const queue = new Numbers();
    const add = (f: number, root: number, from: number, hops: number) => {
      for (let s = 0; s < MOST.labels; s++) {
        const slot = f * MOST.labels + s;
        if (label[slot] === root) return;
        if (label[slot] !== -1) continue;
        [label[slot], through[slot], far[slot]] = [root, from, hops];
        queue.push(slot);
        return;
      }
    };
    for (const [i, t] of roots.entries()) {
      for (const f of this.own(t)) add(f, i, -1, 0);
      // What it takes over from the app's own classes above it runs as part of it too.
      for (let up = this.superOf[t]!, k = 0; up !== -1 && k < 16 && this.isRead[up]; up = this.superOf[up]!, k++) for (const f of this.own(up)) if (this.codeOf[f] && !(this.flagsOf[f]! & (FLAG.static | FLAG.constructor))) add(f, i, -1, 0);
    }
    for (let q = 0; q < queue.length; q++) {
      const slot = queue.data[q]!;
      const [f, root, hops] = [Math.floor(slot / MOST.labels), label[slot]!, far[slot]! + 1];
      if (hops > MOST.hops || (hops > 1 && this.isCrossing(f))) continue;
      for (const call of this.callsOf(f)) for (const g of this.answers(call)) if (!isRoot.has(this.typeOf[g]!) || this.typeOf[g] === roots[root]) add(g, root, f, hops);
      for (const [t, list] of this.hands(f)) if (!isRoot.has(t)) for (const g of list) add(g, root, f, hops);
    }
    return {
      from: (f) => { const out: number[] = []; for (let s = 0; s < MOST.labels; s++) { const l = label[f * MOST.labels + s]!; if (l !== -1) out.push(l); } return out; },
      way: (f, root) => {
        const out = [f];
        for (let at = f, i = 0; i < 64; i++) {
          let from = -1;
          for (let s = 0; s < MOST.labels; s++) if (label[at * MOST.labels + s] === root) from = through[at * MOST.labels + s]!;
          if (from === -1) break;
          out.unshift(from);
          at = from;
        }
        return out;
      },
    };
  }
}

export interface Reach { /** Which of the classes a function is reached from: their places in the list. */ from(f: number): number[]; /** The functions on the way there, the first one the class's own. */ way(f: number, root: number): number[] }
