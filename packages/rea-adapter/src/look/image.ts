// A compiled program as it is in memory, whatever the kind of file: its code and data, where its functions start, and
// the places through which it calls what it borrowed.
export type Cpu = 'x64' | 'x86' | 'arm64';
/** A stretch of memory. `bytes` may be shorter: what's left is empty when the program starts. */
export interface Area { name: string; from: number; size: number; bytes: Uint8Array; runs: boolean }
export interface Borrowed { library: string; name: string }
/** A stretch of code and the function it belongs to: compilers move the parts of one that hardly ever run away from the rest. */
export interface Piece { from: number; to: number; of: number }

export interface Image {
  format: 'pe' | 'elf' | 'macho';
  cpu: Cpu | null;
  isLibrary: boolean;
  /** Its code is encrypted, as that of apps from Apple's App Store for iPhones is. */
  isLocked?: true;
  /** In the order of their addresses. */
  areas: Area[];
  entry: number | null;
  /** What the file itself says about where functions are. */
  pieces: Piece[];
  /** Places where a function starts, from other lists in the file. Where it ends isn't said. */
  starts: Set<number>;
  names: Map<number, string>;
  /** Places in memory that hold the address of something borrowed. */
  slots: Map<number, Borrowed>;
  /** Code that only passes a call on to something borrowed. */
  stubs: Map<number, Borrowed>;
  /** Everything it borrows, used or not. */
  borrowed: Borrowed[];
  /** Of a library: the functions that it offers other programs, by name, and where they start. */
  offers?: Map<string, number>;
  /** The files it says it can't start without. */
  needs?: string[];
  /** What places in memory point to, where the file keeps that in a list of its own instead of in the place. */
  points?: Map<number, number>;
  /** What was taken off every address, for a program so high up in memory that plain numbers can't tell its addresses apart. */
  lift?: bigint;
  /** Numbers in the code can be addresses: 32-bit programs, and those that are always put in the same place. */
  isFixed: boolean;
  /** Who made it and what it's called, as far as the file says. */
  about: Record<string, string>;
}

/** Which area an address is in, found fast: calls come in the millions. */
export class Areas {
  private last: Area | null = null;
  private readonly sorted: Area[];
  constructor(areas: readonly Area[]) { this.sorted = [...areas].sort((a, b) => a.from - b.from); }
  at(address: number): Area | null {
    if (this.last && address >= this.last.from && address < this.last.from + this.last.size) return this.last;
    let [low, high] = [0, this.sorted.length - 1];
    while (low <= high) {
      const middle = (low + high) >> 1;
      const a = this.sorted[middle]!;
      if (address < a.from) high = middle - 1; else if (address >= a.from + a.size) low = middle + 1; else return this.last = a;
    }
    return null;
  }
  [Symbol.iterator]() { return this.sorted[Symbol.iterator](); }
}
