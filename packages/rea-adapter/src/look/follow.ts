// Finds a program's functions and what each of them calls, borrows and names, by reading its code from end to end once.
import { Pages } from './arm64.js';
import { Areas, type Area, type Borrowed, type Image } from './image.js';
import { Flow, newStep, readX86 } from './x86.js';

/** One thing a function does, by the order of its code. */
export type Deed = { does: 'calls' | 'hands'; to: number } | { does: 'borrows'; what: Borrowed };

export interface Graph {
  /** The function at an address, or the one that code there goes straight on to. -1 when there's none. */
  at(address: number): number;
  /** What a function calls, hands over and borrows, in the order it's written. */
  inOrder(fn: number): Deed[];
  /** Where each function starts. A function is known by its place in this list. */
  starts: number[];
  /** Its size in bytes, the parts that were moved away left out. */
  sizes: number[];
  /** What each function calls: pairs of places in `starts`, each once, with how often. */
  calls: Map<number, Map<number, number>>;
  /** Functions whose address one hands over, to be called later. */
  hands: Map<number, Set<number>>;
  borrows: Map<number, Map<Borrowed, number>>;
  /** Addresses of data that each function names. */
  names: Map<number, Set<number>>;
  /** There were more functions than anyone needs, and the rest wasn't read. */
  truncated: boolean;
}

const MOST = { functions: 700_000, bytes: 260_000_000, open: 1 << 20 };
const isPadding = (b: number) => b === 0xcc || b === 0x90 || b === 0;

export function follow(image: Image): Graph {
  const areas = new Areas(image.areas);
  const step = newStep();
  const pages = new Pages();
  const isArm = image.cpu === 'arm64';
  const is64 = image.cpu === 'x64';
  const views = new Map<Area, DataView>();
  const viewOf = (a: Area) => { let v = views.get(a); if (!v) views.set(a, v = new DataView(a.bytes.buffer, a.bytes.byteOffset, a.bytes.byteLength)); return v; };
  const read = (a: Area, at: number) => {
    const p = at - a.from;
    if (!isArm) readX86(a.bytes, p, a.bytes.length, at, is64, step);
    else if (p + 4 <= a.bytes.length) pages.read(viewOf(a), p, at, step);
    else step.length = 0;
  };
  /** The area of an address when there's code there. */
  const codeAt = (address: number): Area | null => { const a = areas.at(address); return a?.runs && address - a.from < a.bytes.length ? a : null; };

  const starts: number[] = [];
  const sizes: number[] = [];
  const index = new Map<number, number>();
  /** Functions that do nothing but go on to another one, or to something borrowed. */
  const goesOn = new Map<number, number>();
  const stubs = new Map(image.stubs);
  /** When someone wants to know what comes after what. */
  let heard: Deed[] | null = null;
  const inOrder = (fn: number): Deed[] => {
    const deeds: Deed[] = [];
    const start = starts[fn]!;
    const parts = pieces.filter((p) => p.of === start).map((p) => [p.from, p.to] as const);
    heard = deeds;
    for (const [from, to] of parts.length ? parts : [[start, start + sizes[fn]!] as const]) {
      const area = codeAt(from);
      if (!area) continue;
      pages.clear();
      for (let at = from; at < Math.min(to, area.from + area.bytes.length);) { read(area, at); const { length } = step; if (length) note(fn, from, to); at += length || 1; }
    }
    heard = null;
    return deeds;
  };
  const at = (address: number, depth = 0): number => { const on = goesOn.get(address); return index.get(address) ?? (on !== undefined && depth < 6 ? at(on, depth + 1) : -1); };
  const graph: Graph = { at: (address) => at(address), inOrder, starts, sizes, calls: new Map(), hands: new Map(), borrows: new Map(), names: new Map(), truncated: false };
  const count = <K>(all: Map<number, Map<K, number>>, from: number, what: K) => { let m = all.get(from); if (!m) all.set(from, m = new Map()); m.set(what, (m.get(what) ?? 0) + 1); };
  const keep = (all: Map<number, Set<number>>, from: number, what: number) => { let s = all.get(from); if (!s) all.set(from, s = new Set()); s.add(what); };

  // Stretches of code whose function is known, in order. The first address of one is a function only when it's its own.
  const pieces = image.pieces.filter((p) => p.to > p.from && p.to - p.from < 1 << 26).sort((a, b) => a.from - b.from || b.to - a.to);
  const pieceStarts = Float64Array.from(pieces, (p) => p.from);
  const pieceAt = (address: number): number => {
    let [low, high] = [0, pieceStarts.length - 1];
    while (low < high) { const middle = (low + high + 1) >> 1; if (pieceStarts[middle]! <= address) low = middle; else high = middle - 1; }
    return pieceStarts.length && pieceStarts[low]! <= address && address < pieces[low]!.to ? low : -1;
  };
  /** Functions of which only the start is known, waiting to be read. */
  const open: number[] = [];

  const add = (address: number): number => {
    const known = index.get(address);
    if (known !== undefined) return known;
    if (starts.length >= MOST.functions) { graph.truncated = true; return -1; }
    index.set(address, starts.length);
    starts.push(address);
    sizes.push(0);
    return starts.length - 1;
  };
  /** What an address that's called leads to: a function, something borrowed, or nothing that's known. */
  const resolve = (address: number, depth = 0): number | Borrowed | null => {
    const stub = stubs.get(address);
    if (stub) return stub;
    const on = goesOn.get(address);
    if (on !== undefined && on !== address && depth < 6) return resolve(on, depth + 1);
    const known = index.get(address);
    if (known !== undefined) return known;
    const area = codeAt(address);
    if (!area) return null;
    // The middle of a function: a piece of it that's shared, or a table in the code that was taken for a call.
    const piece = pieceAt(address);
    if (piece >= 0 && pieces[piece]!.from !== address) return null;
    const passes = passesTo(area, address, piece < 0);
    if (typeof passes === 'object' && passes) { stubs.set(address, passes); return passes; }
    if (passes !== null) { goesOn.set(address, passes); return resolve(passes, depth + 1); }
    if (piece >= 0 && pieces[piece]!.of !== address) return resolve(pieces[piece]!.of, depth + 1);
    const at = add(address);
    if (at >= 0 && piece < 0) open.push(address);
    return at;
  };

  /**
   * Where code leads that does nothing itself: `jmp [ReadFile]`. It may start with a mark for the processor, and on ARM it
   * takes four instructions. `mayJump`: a plain jump counts too.
   */
  const passesTo = (area: Area, address: number, mayJump: boolean): Borrowed | number | null => {
    if (isArm) pages.clear();
    for (let i = 0, at = address; i < 5; i++) {
      read(area, at);
      if (step.flow === Flow.jumpAt && step.to !== -1) { const own = image.points?.get(step.to); return image.slots.get(step.to) ?? (own !== undefined && codeAt(own) ? own : null); }
      if (step.flow === Flow.jump && i === 0 && mayJump && codeAt(step.to)) return step.to;
      const p = at - area.from;
      const isMark = isArm || (area.bytes[p] === 0xf3 && area.bytes[p + 1] === 0x0f && area.bytes[p + 2] === 0x1e);
      if (step.flow !== Flow.on || !isMark || step.length === 0) return null;
      at += step.length;
    }
    return null;
  };

  /** Notes what the instruction just read does, for the function it's in. */
  const note = (me: number, from: number, to: number) => {
    if (step.flow === Flow.call || ((step.flow === Flow.jump || step.flow === Flow.branch) && (step.to < from || step.to >= to))) {
      if (step.flow === Flow.branch && !stubs.has(step.to) && !index.has(step.to)) return;
      const goal = resolve(step.to);
      if (typeof goal === 'number') { if (goal >= 0 && goal !== me) { if (heard) heard.push({ does: 'calls', to: goal }); else count(graph.calls, me, goal); } } else if (goal) borrow(me, goal);
      return;
    }
    const isCall = step.flow === Flow.callAt || step.flow === Flow.jumpAt;
    const place = isCall ? step.to : step.names;
    const own = place === -1 || image.slots.has(place) ? undefined : image.points?.get(place);
    // A place that holds the address of one of the program's own functions, as the file itself says.
    if (own !== undefined && codeAt(own)) { const goal = resolve(own); if (typeof goal === 'number' && goal >= 0 && goal !== me) { if (heard) heard.push({ does: isCall ? 'calls' : 'hands', to: goal }); else if (isCall) count(graph.calls, me, goal); else keep(graph.hands, me, goal); } } else if (place !== -1) name(me, place, from, to);
    if (step.number !== -1 && image.isFixed && step.flow === Flow.on) name(me, step.number, from, to);
  };
  const borrow = (me: number, what: Borrowed) => { if (heard) heard.push({ does: 'borrows', what }); else count(graph.borrows, me, what); };
  const name = (me: number, address: number, from: number, to: number) => {
    const slot = image.slots.get(address);
    if (slot) { borrow(me, slot); return; }
    const area = areas.at(address);
    if (!area) return;
    if (!area.runs) { if (!heard) keep(graph.names, me, address); return; }
    if (address >= from && address < to) return;
    // The address of code is a function that's handed over, or a table beside the code.
    const piece = pieceAt(address);
    if (index.has(address) || stubs.has(address) || (piece >= 0 && pieces[piece]!.of === address)) { const goal = resolve(address); if (typeof goal === 'number' && goal >= 0 && goal !== me) { if (heard) heard.push({ does: 'hands', to: goal }); else keep(graph.hands, me, goal); } }
    else if (!heard) keep(graph.names, me, address);
  };

  // 32-bit programs list no functions, but every call names one. The code is read through once for those, from end to end.
  const called = new Map<number, number>();
  if (image.cpu === 'x86') for (const area of areas) {
    if (!area.runs) continue;
    for (let p = 0; p < area.bytes.length;) {
      readX86(area.bytes, p, area.bytes.length, area.from + p, false, step);
      if (step.flow === Flow.call && codeAt(step.to)) called.set(step.to, (called.get(step.to) ?? 0) + 1);
      p += step.length || 1;
    }
  }
  for (const [at, times] of called) {
    const area = codeAt(at)!;
    const before = at === area.from ? 0xcc : area.bytes[at - area.from - 1]!;
    // Data that was read as code calls places too. A real start is called often, stands on its own, or both.
    if (times < 2 && at % 16 !== 0 && !isPadding(before) && before !== 0xc3) called.delete(at);
  }
  /** Where functions are known to start, in order. Reading one of them stops at the next. */
  const begins = Float64Array.from(new Set([...called.keys(), ...image.starts, ...image.names.keys(), ...pieces.map((p) => p.from), ...(image.entry === null ? [] : [image.entry])])).sort();

  // --- what the file says, then what the code leads to
  if (image.entry !== null) resolve(image.entry);
  for (const p of pieces) if (codeAt(p.of)) { const stub = resolve(p.of); if (typeof stub !== 'number') continue; }
  for (const at of image.names.keys()) if (codeAt(at)) resolve(at);
  for (const at of image.starts) resolve(at);
  for (const at of called.keys()) resolve(at);
  let bytes = 0;
  for (const p of pieces) {
    const of = resolve(p.of);
    const area = codeAt(p.from);
    if (typeof of !== 'number' || of < 0 || !area) continue;
    if ((bytes += p.to - p.from) > MOST.bytes) { graph.truncated = true; break; }
    const end = Math.min(p.to, area.from + area.bytes.length);
    sizes[of]! += end - p.from;
    pages.clear();
    for (let at = p.from; at < end;) {
      read(area, at);
      if (step.length === 0) { at++; continue; }
      const length = step.length;
      note(of, p.from, end);
      at += length;
    }
  }
  const readOpen = () => {
    while (open.length && !graph.truncated) {
      const from = open.pop()!;
      const me = index.get(from)!;
      const area = codeAt(from)!;
      const limit = Math.min(area.from + area.bytes.length, from + MOST.open);
      const next = begins[firstAfter(begins, from)] ?? Infinity;
      let far = from;
      let at = from;
      pages.clear();
      while (at < limit && at < next) {
        if (at !== from && index.has(at) && at > far) break;
        read(area, at);
        const { length, flow, to } = step;
        if (length === 0) break;
        if ((flow === Flow.branch || flow === Flow.jump) && to > at && to < next && !index.has(to)) far = Math.max(far, to);
        else if (flow === Flow.jumpAt && to === -1 && image.isFixed && step.number !== -1) far = Math.max(far, lastOf(area, step.number, from));
        note(me, from, flow === Flow.jump && to <= far && to >= from ? Infinity : at + length);
        at += length;
        if ((flow === Flow.ends || flow === Flow.jump || flow === Flow.jumpAt) && at > far) break;
      }
      sizes[me] = at - from;
      if ((bytes += at - from) > MOST.bytes) graph.truncated = true;
    }
  };
  /** A `switch` jumps through a table of addresses in the code. The furthest one is still the same function. */
  const lastOf = (area: Area, table: number, from: number): number => {
    let far = from;
    const v = viewOf(area);
    for (let p = table - area.from, i = 0; p >= 0 && p + 4 <= area.bytes.length && i < 1_024; p += 4, i++) { const to = v.getUint32(p, true); if (to < from || to - from > 0x20000) break; far = Math.max(far, to); }
    return far;
  };
  readOpen();

  // 32-bit programs list no functions. What nothing leads to is found between the ones that are known.
  if (image.cpu === 'x86') {
    for (let round = 0; round < 2; round++) {
      const known = starts.map((s, i) => [s, s + sizes[i]!] as const).sort((a, b) => a[0] - b[0]);
      for (const area of areas) {
        if (!area.runs) continue;
        let at = area.from;
        const gap = (to: number) => {
          while (at < to) {
            while (at < to && isPadding(area.bytes[at - area.from] ?? 0)) at++;
            if (at >= to || !startsWell(area, at) || !endsWell(area, at, to)) { at = Math.ceil((at + 1) / 16) * 16; continue; }
            const me = resolve(at);
            if (typeof me === 'number' && me >= 0) { readOpen(); at += Math.max(1, sizes[me]!); } else at += 5;
          }
        };
        for (const [from, to] of known) { if (from < area.from || from >= area.from + area.bytes.length) continue; if (from > at) gap(from); at = Math.max(at, to); }
        gap(area.from + area.bytes.length);
      }
    }
  }
  return graph;

  /** Code that starts the way compilers start a function. */
  function startsWell(a: Area, at: number): boolean {
    const p = at - a.from;
    const [x, y, z] = [a.bytes[p]!, a.bytes[p + 1]!, a.bytes[p + 2]!];
    return (x === 0x55 && ((y === 0x8b && z === 0xec) || (y === 0x89 && z === 0xe5) || (at % 16 === 0 && (y === 0x53 || y === 0x56 || y === 0x57)))) || (x === 0x8b && y === 0xff && z === 0x55) || ((x === 0x53 || x === 0x56 || x === 0x57 || x === 0x51) && at % 16 === 0) || (x === 0x83 && y === 0xec) || (x === 0x81 && y === 0xec) || (x === 0x6a && at % 16 === 0);
  }
  /** Read to its end, it's all code, and it has an end. */
  function endsWell(a: Area, from: number, to: number): boolean {
    let far = from;
    for (let at = from, n = 0; at < to && n < 5_000; n++) {
      read(a, at);
      if (step.length === 0) return false;
      if (step.flow === Flow.branch && step.to > at) far = Math.max(far, step.to);
      at += step.length;
      if ((step.flow === Flow.ends || step.flow === Flow.jump) && at > far) return n > 0;
    }
    return false;
  }
}

/** The place of the first number above `x` in a sorted list. */
function firstAfter(list: Float64Array, x: number): number {
  let [low, high] = [0, list.length];
  while (low < high) { const middle = (low + high) >> 1; if (list[middle]! > x) high = middle; else low = middle + 1; }
  return low;
}
