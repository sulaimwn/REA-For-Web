// What borrowed code is for: the purposes the map groups it under, in the site's own words. Which name belongs to
// which purpose is in names/. All of it is our reading of names, never an REA finding, and the map says so.
import type { NodeOf } from './project.js';
import { table } from './tables.js';
import { list, plainText } from './words.js';

export type Purpose =
  | 'files' | 'network' | 'data' | 'registry' | 'processes' | 'sharing' | 'ui' | 'devices' | 'crypto' | 'security' | 'system' | 'console' | 'time'
  | 'components' | 'logging' | 'loading' | 'threads' | 'memory' | 'text' | 'math' | 'errors' | 'basics' | 'startup' | 'other';

export interface PurposeWords {
  id: Purpose;
  title: string;
  /** Finishes "including ones for …". */
  noun: string;
  /** Finishes "this function …". */
  does: string;
  /** Nearly every program does this, so it says little about this one. */
  everyday: boolean;
}

/** Most telling first: what a program reaches matters more than how it copies strings. */
export const PURPOSES: readonly PurposeWords[] = [
  { id: 'files', title: 'Files', noun: 'files', does: 'reads or writes files', everyday: false },
  { id: 'network', title: 'Network', noun: 'the network', does: 'uses the network', everyday: false },
  { id: 'data', title: 'Databases', noun: 'databases', does: 'uses a database', everyday: false },
  { id: 'registry', title: 'Windows registry', noun: 'the Windows registry', does: 'reads or writes the registry', everyday: false },
  { id: 'processes', title: 'Other programs', noun: 'other programs', does: 'starts or controls other programs', everyday: false },
  { id: 'sharing', title: 'Between programs', noun: 'passing data between programs', does: 'passes data to other programs', everyday: false },
  { id: 'ui', title: 'On-screen windows', noun: 'on-screen windows', does: 'shows windows or draws', everyday: false },
  { id: 'devices', title: 'Sound and devices', noun: 'sound and devices', does: 'uses devices or sound', everyday: false },
  { id: 'crypto', title: 'Encryption', noun: 'encryption', does: 'encrypts, hashes or makes random keys', everyday: false },
  { id: 'security', title: 'Users and permissions', noun: 'users and permissions', does: 'checks users or permissions', everyday: false },
  { id: 'system', title: 'System details', noun: 'system details', does: 'reads system details', everyday: false },
  { id: 'console', title: 'Printing and input', noun: 'printing', does: 'prints or reads input', everyday: true },
  { id: 'time', title: 'Date and time', noun: 'dates', does: 'reads the clock or waits', everyday: true },
  { id: 'components', title: 'System components', noun: 'system components', does: 'talks to other system components', everyday: true },
  { id: 'logging', title: 'System logs', noun: 'system logs', does: 'writes to system logs', everyday: true },
  { id: 'loading', title: 'Loading code', noun: 'loading code', does: 'loads libraries while running', everyday: true },
  { id: 'threads', title: 'Threads and locks', noun: 'threads', does: 'runs work in parallel', everyday: true },
  { id: 'memory', title: 'Memory', noun: 'memory', does: 'manages memory', everyday: true },
  { id: 'text', title: 'Text', noun: 'text', does: 'works with text', everyday: true },
  { id: 'math', title: 'Math', noun: 'math', does: 'does math', everyday: true },
  { id: 'errors', title: 'Errors', noun: 'errors', does: 'handles errors', everyday: true },
  { id: 'basics', title: 'Lists, objects and waiting', noun: 'language basics', does: 'uses basics of its language', everyday: true },
  { id: 'startup', title: 'Starting up', noun: 'starting up', does: 'starts and stops the program', everyday: true },
  { id: 'other', title: 'Other', noun: 'other things', does: 'does something else', everyday: true },
];
export const PURPOSE = new Map(PURPOSES.map((p) => [p.id, p]));

export interface NamePurpose {
  purpose: Purpose;
  /** Fits, but proves nothing by itself: `CloseHandle` doesn't make a program one that uses files. */
  weak: boolean;
  /** Compilers put it in nearly every program. */
  runtime: boolean;
}
const UNKNOWN: NamePurpose = { purpose: 'other', weak: false, runtime: false };

/** Purposes for a whole import list. Judged together, because a program can carry its own copy of the C runtime, whose calls then look like the program's. */
export function importPurposes(imports: readonly NodeOf<'native-import'>[]): Map<string, NamePurpose> {
  const list = imports.map((n) => ({ id: n.id, library: n.library, name: n.entryPoint }));
  return new Map(table('native').classifyImports(list).map(({ item, result }) => [item.id, result ?? UNKNOWN]));
}

export interface MemberPurpose extends NamePurpose {
  /** Known from the class it belongs to, rather than guessed from its name. */
  sure: boolean;
}
export function memberPurpose(n: NodeOf<'external-member'>): MemberPurpose {
  const found = table('dotnet').classifyDotnetMember(n);
  return found ? { ...found, sure: found.by === 'type' } : { ...UNKNOWN, sure: false };
}

/** What the everyday groups are for, as a note under the one card they share. */
export const everydayNote = (groups: readonly PurposeGroup<unknown>[]): string => {
  const nouns = groups.filter((g) => !g.telling && g.words.everyday && g.words.id !== 'other').map((g) => g.words.noun);
  return nouns.length ? `for ${plainText(list(nouns, 3))}` : 'nearly every program has these';
};

/** Items grouped by purpose, most telling first. What the compiler added is left out. */
export interface PurposeGroup<T> {
  words: PurposeWords;
  items: T[];
  /** At least one of them proves it. The rest may only fit, like `CloseHandle` for files. */
  sure: boolean;
  /** Sure, and worth telling: not what nearly every program does. */
  telling: boolean;
}
export function groupByPurpose<T>(items: readonly T[], purposeOf: (item: T) => NamePurpose | undefined): PurposeGroup<T>[] {
  const by = new Map<Purpose, { items: T[]; strong: boolean }>();
  for (const item of items) {
    const p = purposeOf(item) ?? UNKNOWN;
    if (p.runtime) continue;
    const group = by.get(p.purpose) ?? { items: [], strong: false };
    group.items.push(item);
    group.strong ||= !p.weak;
    by.set(p.purpose, group);
  }
  return PURPOSES.flatMap((words) => {
    const g = by.get(words.id);
    return g ? [{ words, items: g.items, sure: g.strong, telling: g.strong && !words.everyday }] : [];
  });
}
