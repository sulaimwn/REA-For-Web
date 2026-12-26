// What machine code inside another kind of app can ask the system for, by the names it borrows: a native add-on of an
// Electron app, or a library in an Android app. Its own code isn't read, so nothing here says that it does any of it.
import { pushTo } from './project.js';
import { groupByPurpose, type NamePurpose } from './purposes.js';
import { tableIf } from './tables.js';
import { list, plainText } from './words.js';

/** From what few apps do to what most do, each in a word or two for a row on the map. */
const RARE: readonly (readonly [id: string, brief: string])[] = [
  ['other-programs-memory', 'other programs’ memory'], ['keyboard-hooks', 'keys and mouse everywhere'], ['sends-input', 'pressing keys itself'], ['saved-passwords', 'saved passwords'], ['unlocks-data', 'locked data'], ['installs-service', 'Windows services'], ['shuts-down', 'shutting down'],
  ['reads-clipboard', 'the clipboard'], ['listens', 'incoming connections'], ['lists-programs', 'the running programs'], ['connects', 'the network'], ['starts-programs', 'other programs'], ['writes-registry', 'the Windows registry'], ['reads-registry', 'the Windows registry'],
  ['printing', 'printing'], ['watches-files', 'watching folders'], ['encrypts', 'encryption'], ['deletes-files', 'files'],
];
const ORDINARY = RARE.findIndex(([id]) => id === 'starts-programs');
interface Machine { borrows?: Record<string, string[]> }
/** `says` finishes "it can …". */
export interface Ability { id: string; says: string; names: string[]; /** Few apps can. */ isRare: boolean; /** Of the rarest, 0. */ rank: number }
export interface Abilities {
  /** What few programs can do, the most telling first. */
  can: Ability[];
  /** What the rest of it is for, in a word or two each. */
  uses: string[];
}

const known = new WeakMap<object, Abilities | null>();
/** Null when nobody read what it borrows. Await `prepareFor` for the app first. */
export function abilitiesOf({ borrows }: Machine): Abilities | null {
  const names = tableIf('native');
  if (!borrows || !names) return null;
  const before = known.get(borrows);
  if (before !== undefined) return before;
  const all = names.classifyImports(Object.entries(borrows).flatMap(([library, some]) => some.map((name) => ({ library, name }))));
  const by = new Map<string, string[]>();
  for (const { item, result } of all) if (!result?.runtime) for (const id of names.notableFor(item.library, item.name)) pushTo(by, id, names.importForms(item.library, item.name)[0] ?? item.name);
  const rank = (id: string) => { const i = RARE.findIndex(([x]) => x === id); return i < 0 ? RARE.length : i; };
  const both = by.has('reads-registry') && by.has('writes-registry');
  const can = names.NOTABLE_IMPORTS.flatMap(({ id, says }) => (by.has(id) && !(both && id === 'reads-registry') ? [{ id, says: both && id === 'writes-registry' ? 'read and write the Windows registry' : says.replace(/^can /u, ''), names: by.get(id)!, isRare: rank(id) < ORDINARY, rank: rank(id) }] : [])).sort((a, b) => a.rank - b.rank);
  const uses = groupByPurpose(all, (x): NamePurpose | undefined => x.result ?? undefined).filter((g) => g.telling).map((g) => g.words.noun);
  const found = { can, uses };
  known.set(borrows, found);
  return found;
}

/** Both in a sentence, for the details of one file. */
export function abilitiesText(n: Machine): string | null {
  const a = abilitiesOf(n);
  if (!a) return null;
  if (a.can.length) return `By the functions it borrows from the system, it can ${plainText(list(a.can.map((x) => x.says), 5))}.`;
  return a.uses.length ? `The functions it borrows from the system are for ${plainText(list(a.uses, 4))}.` : 'It borrows only what nearly every program does.';
}

/** In a few words, for a row on the map. */
export function abilitiesBrief(n: Machine): string | null {
  const a = abilitiesOf(n);
  if (!a) return null;
  const words = a.can.length ? a.can.flatMap(({ id }) => RARE.find(([x]) => x === id)?.[1] ?? []) : a.uses;
  return words.length ? [...new Set(words)].slice(0, 2).join(', ') : null;
}
