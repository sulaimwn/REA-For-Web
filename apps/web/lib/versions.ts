// Two versions of one app, and which of them came first.
import { compareVersions } from '@rea-studio/anatomy/compare';

/** What's known about one of them. */
export interface Release {
  name: string;
  version: string | null;
  /** What it's called on the visitor's disk. */
  called?: string | null;
  /** When it was last changed there. */
  changed?: number | null;
}
/** What the order goes by. Null: nothing says which one came first. */
export type By = 'version' | 'called' | 'changed' | null;

/** Names that differ in their numbers only: `notes-1041.apk` came before `notes-1042.apk`. 0 when that's not how they differ. */
function compareNames(a: string, b: string): number {
  const [x, y] = [a, b].map((name) => name.toLowerCase().split(/(\d+)/u)) as [string[], string[]];
  if (x.length !== y.length || x.some((part, i) => i % 2 === 0 && part !== y[i])) return 0;
  const at = x.findIndex((part, i) => i % 2 === 1 && Number(part) !== Number(y[i]));
  return at < 0 ? 0 : Number(x[at]) - Number(y[at]);
}
/** The longest version number in a name: `Notes 1.10.2 (x64).exe`. */
const versionIn = (name: string) => [...name.matchAll(/\d+(?:\.\d+)+/gu)].map(([v]) => v).sort((a, b) => b.length - a.length)[0] ?? null;

/** Their own numbers say it best, then those in their names, then which one was changed last. Above 0 when `a` is the newer one. */
export function inOrder(a: Release, b: Release): { order: number; by: By } {
  const own = compareVersions(a.version, b.version);
  if (own) return { order: own, by: 'version' };
  const named = a.called && b.called ? compareVersions(versionIn(a.called), versionIn(b.called)) || compareNames(a.called, b.called) : 0;
  if (named) return { order: named, by: 'called' };
  const later = a.changed && b.changed ? a.changed - b.changed : 0;
  return later ? { order: later, by: 'changed' } : { order: 0, by: null };
}

/** How the order was told, when it isn't plain from their own version numbers. */
export function whyThisOrder(by: By, version: string | null): string | null {
  const both = version ? `Both say they’re version ${version}.` : 'They don’t say which version they are.';
  return by === 'version' ? null
    : by === 'called' ? `${both} Which one is newer was told from their names.`
      : by === 'changed' ? `${both} The one that was changed last is taken for the newer one. If that’s wrong, swap them.`
        : `${both} The one that’s open is taken for the newer one. If that’s wrong, swap them.`;
}

/** What to call the two next to each other: by their versions if those differ, or else by whatever does. */
export function namesOf(before: Release, after: Release, open: 'before' | 'after'): [string, string] {
  if (before.version && after.version && before.version !== after.version) return [before.version, after.version];
  if (before.name !== after.name) return [before.name, after.name];
  if (before.called && after.called && before.called !== after.called) return [before.called, after.called];
  return open === 'after' ? ['the other one', 'the one that’s open'] : ['the one that’s open', 'the other one'];
}
