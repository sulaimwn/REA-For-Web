import type { MapBuilder } from './map.js';
import type { NamePurpose } from './purposes.js';
import { PURPOSE } from './purposes.js';
import type { Borrowing, Check, Path, PhoneUse, Sentence } from './types.js';

/** What the drawing of each kind of app gives back. */
export interface Built { b: MapBuilder; paths: Path[]; summary: Sentence[]; borrowing?: Borrowing[]; phone?: PhoneUse[]; checks?: Check[]; sees?: Sentence[]; asksFor?: Sentence[] }

/** What a function calls outside of the program, when at least one of the calls says something. */
export function borrowingOf(id: string, calls: Iterable<string>, purposeOf: (id: string) => NamePurpose | undefined): Borrowing[] {
  const found = [...new Set(calls)].flatMap((x) => { const p = purposeOf(x); return p && !p.runtime ? [{ id: x, purpose: p.purpose, weak: p.weak }] : []; });
  return found.some((c) => !c.weak && !PURPOSE.get(c.purpose)!.everyday) ? [{ id, calls: found }] : [];
}
