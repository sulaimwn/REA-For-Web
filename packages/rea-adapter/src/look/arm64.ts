// Machine code of 64-bit ARM processors: every instruction is four bytes, and few of them matter to a map.
import { Flow, type Step } from './x86.js';

/** The page an earlier instruction put into each register, for the next one to finish: a far address takes two. */
export class Pages {
  private readonly page = new Float64Array(32).fill(-1);
  clear(): void { this.page.fill(-1); }
  /** Reads the instruction at `at`, which is at `address` when the program runs, into `step`. */
  read(v: DataView, at: number, address: number, step: Step): void {
    step.length = 4; step.flow = Flow.on; step.to = step.names = step.number = -1;
    const w = v.getUint32(at, true);
    const rd = w & 31;
    const rn = (w >>> 5) & 31;
    if ((w & 0x7c000000) >>> 0 === 0x14000000) { // b, bl
      step.flow = w >>> 31 ? Flow.call : Flow.jump;
      step.to = address + ((w << 6) >> 4);
    } else if ((w & 0xff000010) >>> 0 === 0x54000000 || (w & 0x7e000000) === 0x34000000) { // b.eq, cbz
      step.flow = Flow.branch;
      step.to = address + (((w >>> 5) << 13) >> 11);
    } else if ((w & 0x7e000000) === 0x36000000) { // tbz
      step.flow = Flow.branch;
      step.to = address + (((w >>> 5) << 18) >> 16);
    } else if ((w & 0xfe000000) >>> 0 === 0xd6000000) { // br, blr, ret and their signed relatives
      const kind = (w >>> 21) & 7;
      const from = this.page[rn]!;
      // The register was loaded from a place that's known: that's how borrowed functions are called.
      if (kind === 0) { step.flow = Flow.jumpAt; step.to = from < -1 ? -from : -1; } else if (kind === 1) { step.flow = Flow.callAt; step.to = from < -1 ? -from : -1; } else step.flow = Flow.ends;
    } else if ((w & 0x9f000000) >>> 0 === 0x90000000) { // adrp
      const pages = (((w >>> 5) << 13) >> 11) | ((w >>> 29) & 3);
      this.page[rd] = Math.floor(address / 4096) * 4096 + pages * 4096;
      return;
    } else if ((w & 0x9f000000) === 0x10000000) step.names = address + ((((w >>> 5) << 13) >> 11) | ((w >>> 29) & 3)); // adr
    else if ((w & 0xff800000) >>> 0 === 0x91000000 && this.page[rn]! > 0) { // add: the rest of the address
      step.names = this.page[rn]! + ((w >>> 10) & 0xfff) * (w & 0x400000 ? 4096 : 1);
    } else if ((w & 0xffc00000) >>> 0 === 0xf9400000 && this.page[rn]! > 0) { // ldr: what is kept at the address
      step.names = this.page[rn]! + ((w >>> 10) & 0xfff) * 8;
      this.page[rd] = -step.names;
      return;
    } else if (w === 0 || (w & 0xffe0001f) >>> 0 === 0xd4200000) step.flow = Flow.ends; // udf, brk
    // Most instructions write to a register, and what was known about it is gone.
    if (step.flow === Flow.on) this.page[rd] = -1;
    else if (step.flow === Flow.call || step.flow === Flow.callAt) this.page.fill(-1, 0, 19);
  }
}
