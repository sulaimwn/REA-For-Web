// All of an Android app's code as one, whichever of its files a class is in: which functions call which, what they make
// and name, and how far the code of each part that Android can start reaches. The code is gone through once.
import { type Dex, FLAG, LENGTH, plainType, tableLength } from './dex.js';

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
export type Known = { is: 'text'; text: string } | { is: 'class' | 'made' | /** Something of that class, or of one that builds on it. */ 'one'; type: number } | { is: 'number'; number: number } | { is: 'field'; type: number; name: string } | null;
export interface Watch { name: string; /** What it takes and gives, e.g. `(java.lang.String,int)`. */ takes?: RegExp; take: (args: Known[], at: Spot, outside: string) => void }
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
  readonly typeOf: Int32Array;
  readonly nameOf: Int32Array;
  readonly protoOf: Int32Array;
  readonly codeOf: Int32Array;
  readonly flagsOf: Int32Array;
  private readonly dexOf: Uint8Array;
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
    this.wasCalled = new Uint8Array(this.functions);
    this.callsFrom = new Int32Array(this.functions + 1);
    this.usesFrom = new Int32Array(this.functions + 1);
    for (const [d, dex] of dexes.entries()) { const map = this.maps[d]; if (map) this.takeClasses(d, dex, map, isLibrary, isPhones); }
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
      const { direct, virtual } = dex.members(row);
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
  own(type: number): readonly number[] { return this.functionsOf.get(type) ?? []; }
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
        if (g !== -1 && this.codeOf[g]) out.add(g);
        queue.push(...(this.heirs.get(queue[i]!) ?? []).slice(0, MOST.heirs));
      }
      // Something that dozens of classes can do says nothing about which of them does it here.
      if (queue.length > MOST.heirs || out.size > MOST.answers) { out.clear(); if (own !== -1 && this.codeOf[own]) out.add(own); }
    }
    const list = [...out].filter((g) => this.isRead[this.typeOf[g]!]);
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
      const code = this.codeOf[f]!;
      if (code === 0) continue;
      const isOthers = !this.isRead[this.typeOf[f]!];
      if (isOthers && !onSkimmed) continue;
      const d = this.dexOf[f]!;
      const [dex, map] = [this.dexes[d]!, this.maps[d]!];
      const { u16 } = dex;
      const start = (code + 16) >> 1;
      const end = Math.min(u16.length, start + (u16[start - 2]! + u16[start - 1]! * 65_536));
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
      for (let i = start; i < end;) {
        const word = u16[i]!, op = word & 0xff;
        if (op >= 0x6e && op <= 0x78 && op !== 0x73) {
          const callee = map.functions[u16[i + 1]!];
          if (callee !== undefined) {
            const is = interest[callee]! || judge(callee);
            if (is & 10) onCall(callee, this.outside(callee)!, { fn: f, at: i - start });
            if (is & 4) wants = true;
            if (called[callee] !== f) { called[callee] = f; this.calls.push(callee * 2 + (op === 0x6e || op === 0x72 || op === 0x74 || op === 0x78 ? 1 : 0)); this.wasCalled[callee] = 1; }
          }
        } else if (op === 0x1a || op === 0x1b) onText(dex.text(op === 0x1a ? u16[i + 1]! : u16[i + 1]! + u16[i + 2]! * 65_536), { fn: f, at: i - start });
        else if (op === 0x22 || op === 0x1c) { const t = map.types[u16[i + 1]!]; if (t !== undefined && used[t] !== f && this.isRead[t]) { used[t] = f; this.uses.push(t); } }
        else if (op === 0x62) {
          const field = u16[i + 1]!;
          if (field < dex.fields) {
            const t = map.types[dex.fieldType(field)] ?? 0;
            // `Thing.INSTANCE`: one that's made once, and handed over here.
            if (this.isRead[t]) { if (used[t] !== f && dex.fieldHolds(field) === dex.fieldType(field)) { used[t] = f; this.uses.push(t); } }
            else if (this.rowOf[t] === -1) onField(this.types[t]!, dex.text(dex.fieldText(field)), { fn: f, at: i - start });
          }
        } else if (op === 0x14) onNumber(u16[i + 1]! + u16[i + 2]! * 65_536, { fn: f, at: i - start });
        else if (op === 0 && word !== 0) { i += Math.max(1, tableLength(u16, i)); continue; }
        i += LENGTH[op]!;
      }
      if (!wants) continue;
      following -= (end - start) * Math.max(1, u16[start - 8]! >> 4);
      if (following < 0) this.isWhole = false; else this.follow(f, dex, map, start, end, watched);
    }
    this.callsFrom[this.functions] = this.calls.length;
    this.usesFrom[this.functions] = this.uses.length;
  }

  /** Goes through one function keeping track of what's in each register, for the calls whose arguments somebody wants. */
  private follow(f: number, dex: Dex, map: { types: Int32Array; functions: Int32Array }, start: number, end: number, watched: ReadonlyMap<number, { watch: Watch; outside: string }[]>): void {
    const { u16 } = dex;
    const registers = u16[start - 8]!;
    if (registers > MOST.registers) return;
    type State = Known[];
    let now: State | null = new Array<Known>(registers).fill(null);
    // What a function is given comes in the last registers: first what it belongs to, then the rest in order.
    const { takes } = this.protos[this.protoOf[f]!]!;
    let given = registers - u16[start - 7]!;
    if (!(this.flagsOf[f]! & FLAG.static)) now[given++] = { is: 'one', type: this.typeOf[f]! };
    for (const t of takes) { if (given >= registers) break; now[given] = { is: 'one', type: t }; const name = this.types[t]; given += name === 'long' || name === 'double' ? 2 : 1; }
    let gives = -1;
    const later = new Map<number, State>();
    const same = (a: Known, b: Known) => a === b || (a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));
    /** Code that can be reached two ways knows only what's true for both. */
    const arrive = (at: number) => { if (!now || at <= start || later.size > 4_096) return; const known = later.get(at); later.set(at, known ? known.map((k, r) => (same(k, now![r]!) ? k : null)) : now.slice()); };
    const signed = (n: number) => (n << 16) >> 16;
    // A loop comes back to where it starts, by when anything written inside it may be something else.
    const loops = new Map<number, number>();
    const jump = (i: number): number[] => {
      const word = u16[i]!, op = word & 0xff;
      if (op === 0x28) return [i + ((word << 16) >> 24)];
      if (op === 0x29) return [i + signed(u16[i + 1]!)];
      if (op === 0x2a) return [i + (u16[i + 1]! | (u16[i + 2]! << 16))];
      if (op >= 0x32 && op <= 0x3d) return [i + signed(u16[i + 1]!)];
      if (op === 0x2b || op === 0x2c) {
        const t = i + (u16[i + 1]! | (u16[i + 2]! << 16));
        if (t <= start || t >= end || (u16[t] !== 0x0100 && u16[t] !== 0x0200)) return [];
        const [count, from] = [u16[t + 1]!, u16[t] === 0x0100 ? t + 4 : t + 2 + u16[t + 1]! * 2];
        return Array.from({ length: Math.min(count, 1_024) }, (_, k) => i + (u16[from + k * 2]! | (u16[from + k * 2 + 1]! << 16)));
      }
      return [];
    };
    const step = (i: number) => { const word = u16[i]!; return (word & 0xff) === 0 && word !== 0 ? Math.max(1, tableLength(u16, i)) : LENGTH[word & 0xff]!; };
    for (let i = start; i < end; i += step(i)) for (const to of jump(i)) if (to <= i && to >= start) loops.set(to, Math.max(loops.get(to) ?? 0, i));
    const written = (i: number): number => {
      const word = u16[i]!, op = word & 0xff;
      if (op === 0x03 || op === 0x06 || op === 0x09) return u16[i + 1]!;
      if (op === 0x01 || op === 0x04 || op === 0x07 || op === 0x12 || op === 0x20 || op === 0x21 || op === 0x23 || (op >= 0x52 && op <= 0x58) || (op >= 0x7b && op <= 0x8f) || (op >= 0xb0 && op <= 0xd7)) return (word >> 8) & 0xf;
      return op === 0x02 || op === 0x05 || op === 0x08 || (op >= 0x0a && op <= 0x0d) || (op >= 0x13 && op <= 0x1c) || op === 0x22 || (op >= 0x2d && op <= 0x31) || (op >= 0x44 && op <= 0x4a) || (op >= 0x60 && op <= 0x66) || (op >= 0x90 && op <= 0xaf) || (op >= 0xd8 && op <= 0xe2) || op >= 0xfe ? word >> 8 : -1;
    };
    for (let i = start; i < end; i += step(i)) {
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
        if ((op >= 0x0e && op <= 0x11) || op === 0x27 || (op >= 0x28 && op <= 0x2a)) now = null;
      }
    }
  }

  /** What a function calls, for `answers`. */
  *callsOf(f: number): Generator<number> { for (let i = this.callsFrom[f]!, end = this.callsFrom[f + 1]!; i < end; i++) yield this.calls.data[i]!; }
  *usesOf(f: number): Generator<number> { for (let i = this.usesFrom[f]!, end = this.usesFrom[f + 1]!; i < end; i++) yield this.uses.data[i]!; }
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
      for (const t of this.usesOf(f)) if (!isRoot.has(t)) for (const g of this.awaited(t)) add(g, root, f, hops);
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
