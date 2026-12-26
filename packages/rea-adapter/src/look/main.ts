// Where a program's own code starts. The first code that runs belongs to the compiler: it gets things ready, calls the
// program's main function, and ends the program with what that gives back.
import type { Graph } from './follow.js';
import type { Image } from './image.js';

const NAMED = /^_*(?:w?main|w?WinMain)(?:@\d+)?$|^main\.main$/u;
/** What the start-up code asks for right before it calls main, and what it does right after. */
const BEFORE = /^(?:_get_(?:initial_)?(?:wide|narrow)_(?:environment|winmain_command_line)|__p___w?argv|__p___argc|__w?getmainargs)$/u;
const AFTER = /^(?:exit|_cexit|_c_exit|_exit|_amsg_exit|ExitProcess)$/u;

export interface Main { fn: number; why: string }

/** `if (done) return; done = 1; …`: MinGW's own `__main`, which the start-up code calls right before the program's. */
function runsOnce(image: Image, at: number): boolean {
  const area = image.areas?.find((a) => a.runs && at >= a.from && at < a.from + a.bytes.length);
  if (!area) return false;
  const p = at - area.from;
  const b = (i: number) => area.bytes[p + i];
  // mov eax, [flag]; test eax, eax; je; ret
  const read = b(0) === 0x8b && b(1) === 0x05 ? 6 : b(0) === 0xa1 ? 5 : 0;
  return read > 0 && b(read) === 0x85 && b(read + 1) === 0xc0 && b(read + 2) === 0x74 && (b(read + 4) === 0xc3 || (b(read + 4) === 0xf3 && b(read + 5) === 0xc3));
}

export function findMain(image: Image, graph: Graph, entry: number, madeWith: string | null): Main | null {
  if (entry < 0 || image.isLibrary || image.format === 'macho' || graph.starts.some((at) => NAMED.test(image.names.get(at) ?? ''))) return null;
  const deeds = (fn: number) => graph.inOrder(fn);
  if (image.format === 'elf') {
    // On Linux, main is handed to the C library, which calls it.
    const hands = (fn: number) => deeds(fn).filter((d) => d.does === 'hands').at(-1);
    // Android puts a function of its own in between.
    const handed = hands(entry) ?? deeds(entry).flatMap((d) => (d.does === 'calls' ? hands(d.to) ?? [] : []))[0];
    return handed?.does === 'hands' ? { fn: handed.to, why: 'The start-up code hands it to the system’s C library as the program’s main function.' } : null;
  }
  // Cygwin's start-up code is in a library, which is handed main.
  if (image.borrowed.some((b) => b.name === '_dll_crt0')) {
    const handed = deeds(entry).find((d) => d.does === 'hands');
    return handed?.does === 'hands' ? { fn: handed.to, why: 'The start-up code hands it to Cygwin’s library as the program’s main function.' } : null;
  }
  const seen = new Set([entry]);
  let now = [entry];
  for (let depth = 0; depth < 4 && now.length; depth++) {
    const next: number[] = [];
    for (const fn of now) {
      const all = deeds(fn);
      const picked = calledAsMain(graph, all);
      if (picked !== null) {
        // What's called there first may only be a helper that gets things ready. The program itself leads to far more.
        const reach = (fn: number) => { const seen = new Set([fn]); for (const at of seen) { if (seen.size > 20_000) break; for (const to of graph.calls.get(at)?.keys() ?? []) seen.add(to); } return seen.size; };
        const [first, ...others] = [picked, ...new Set(all.flatMap((d) => (d.does === 'calls' && d.to !== picked && d.to !== fn ? [d.to] : [])))].map((f) => ({ f, size: reach(f) }));
        const biggest = others.sort((x, y) => y.size - x.size)[0];
        const isHelper = runsOnce(image, graph.starts[picked]!);
        return throughRust(graph, biggest && (isHelper || (biggest.size >= 3 * first!.size && biggest.size >= 12)) ? biggest.f : picked, madeWith);
      }
      for (const d of all) if (d.does === 'calls' && !seen.has(d.to)) { seen.add(d.to); next.push(d.to); }
    }
    now = next.slice(0, 40);
  }
  return null;
}

function calledAsMain(graph: Graph, all: ReturnType<Graph['inOrder']>): number | null {
  const borrowed = (i: number) => { const d = all[i]; return d?.does === 'borrows' ? d.what.name : ''; };
  // Newer Microsoft compilers: it's asked for the arguments, main runs, then comes a check of whether this is a .NET program.
  const isCheck = (fn: number) => (graph.sizes[fn] ?? 0) < 200 && (graph.calls.get(fn)?.size ?? 0) === 0 && [...graph.borrows.get(fn)?.keys() ?? []].map((b) => b.name).join() === 'GetModuleHandleW';
  for (let i = 0; i + 1 < all.length; i++) { const [d, then] = [all[i]!, all[i + 1]!]; if (d.does === 'calls' && then.does === 'calls' && isCheck(then.to)) return d.to; }
  const asked = all.reduce((last, d, i) => (d.does === 'borrows' && BEFORE.test(d.what.name) ? i : last), -1);
  if (asked >= 0) { const d = all.slice(asked).find((x) => x.does === 'calls'); if (d?.does === 'calls') return d.to; }
  // Older ones: what's called last before the program is told to end.
  const start = all.some((d) => d.does === 'borrows' && /^(?:GetStartupInfo[AW]|GetCommandLine[AW]|_initterm|__set_app_type)$/u.test(d.what.name));
  for (let i = 1; start && i < all.length; i++) { const d = all[i - 1]!; if (AFTER.test(borrowed(i)) && d.does === 'calls') return d.to; }
  return null;
}

/** Rust's own main only passes the program's on: `lang_start(main)`. */
function throughRust(graph: Graph, fn: number, madeWith: string | null): Main {
  const handed = madeWith === 'Rust' ? graph.inOrder(fn).find((d) => d.does === 'hands') : undefined;
  return handed?.does === 'hands' ? { fn: handed.to, why: 'Rust’s start-up code is handed this function to run.' } : { fn, why: 'The compiler’s start-up code calls it where a program’s main function goes.' };
}
