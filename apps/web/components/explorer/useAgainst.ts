// The other version of the app that's open: read here in the browser, or told by a file that came with an example.
import { prepareFor } from '@rea-studio/anatomy';
import type { Comparison } from '@rea-studio/anatomy/compare';
import type { StudioProject } from '@rea-studio/schema';
import { useCallback, useEffect, useRef } from 'react';
import type { InHand } from '../../lib/dropped';
import { notHere } from '../../lib/not-here';
import type { Version } from '../../lib/open-app';
import type { FindEdits } from '../../lib/read-lines';
import type { By, Release } from '../../lib/versions';
import { boxOf, useKept } from '../useKept';

/** What there is to pick from when several apps came as one. */
export interface Which { label: string; take: () => Promise<InHand> }
/** `share`: how much of the other version is read. Null before that's known, and for one that's only being fetched. */
export type Against = { is: 'nothing'; problem?: string; which?: readonly Which[] } | { is: 'coming'; name: string | null; share: number | null } | {
  is: 'known'; comparison: Comparison;
  /** Which side is the map that's open. */
  open: 'before' | 'after';
  /** The two, older one first, and what their order goes by. Null for an example, whose versions are known. */
  told: { releases: [Release, Release]; by: By } | null;
  /** The lines that changed in a file. Null where there's no app to look in, only its map. */
  edits: FindEdits | null;
};

const comparing = () => import('@rea-studio/anatomy/compare');
const turnedEdits = (find: FindEdits): FindEdits => async (before, after) => {
  const found = await find(after, before);
  return found === 'packed' ? found : { ...found, added: found.gone, gone: found.added, hunks: found.hunks.map((h) => ({ before: h.after, after: h.before, lines: h.lines.map((l) => ({ ...l, sign: l.sign === '+' ? '-' : l.sign === '-' ? '+' : ' ' })) })) };
};
const NOTHING: Against = { is: 'nothing' };

/**
 * `mine`: the app that's open. `first`: a version that came along. `ready`: the files with an example's comparison and its
 * lines, which are fetched once they're `wanted`. What was compared stays with the map: into one of its files and back finds it again.
 */
export function useAgainst(project: StudioProject, { mine, first, ready, wanted }: { mine: Pick<Version, 'app' | 'called' | 'changed'>; first: Version | null; ready: { file: string; lines: string } | null; wanted: boolean }) {
  const [against, setAgainst] = useKept<Against>(project, 'against', () => NOTHING);
  const busy = useRef<AbortController | null>(null);
  const { app, called, changed } = mine;

  const hold = useCallback(async (other: Version) => {
    const [{ compareMaps }, { BothApps }, { inOrder }, { releaseOf }] = await Promise.all([comparing(), import('../../lib/read-lines'), import('../../lib/versions'), import('../../lib/open-app')]).catch(() => { throw new Error(notHere('compares versions')); });
    await Promise.all([prepareFor(project), prepareFor(other.project)]);
    const [here, there] = [releaseOf({ project, called, changed }), releaseOf(other)];
    const { order, by } = inOrder(here, there);
    // Without anything to go by, the one that's open is taken for the newer one.
    const isNewer = order >= 0;
    const reader = boxOf<{ close: () => void } | null>(project, 'reader', () => null);
    reader.value?.close();
    const apps = app && other.app ? (isNewer ? new BothApps(other.app, app) : new BothApps(app, other.app)) : null;
    reader.value = apps;
    setAgainst({ is: 'known', comparison: isNewer ? compareMaps(other.project, project) : compareMaps(project, other.project), open: isNewer ? 'after' : 'before', told: { releases: isNewer ? [there, here] : [here, there], by }, edits: apps && apps.edits });
  }, [project, app, called, changed, setAgainst]);

  /** Whatever is under way now, unless something else was started since. */
  const run = useCallback(async (name: string | null, work: (abort: AbortController, isMine: () => boolean) => Promise<void>) => {
    busy.current?.abort();
    const abort = new AbortController();
    busy.current = abort;
    const isMine = () => busy.current === abort;
    setAgainst({ is: 'coming', name, share: null });
    try { await work(abort, isMine); } catch (e) {
      if (!isMine()) return;
      // Whoever throws a plain Error wrote it for people to read. The browser's own have names of their own.
      const isPlain = e instanceof Error && !(e instanceof DOMException) && !/^(?:Type|Range|Syntax|Reference)Error$/u.test(e.name) && e.message !== '';
      setAgainst({ is: 'nothing', problem: isPlain ? e.message : 'Your browser couldn’t read that. If the app is running, close it, or copy the file somewhere else first.', ...(e instanceof Error && 'options' in e ? { which: e.options as Which[] } : {}) });
    } finally { if (isMine()) busy.current = null; }
  }, [setAgainst]);

  const read = useCallback((name: string, find: () => Promise<InHand>) => {
    void run(name, async ({ signal }, isMine) => {
      const { openOne } = await import('../../lib/open-app').catch(() => { throw new Error(notHere('reads apps')); });
      const other = await openOne(await find(), { signal, onShare: (share) => { if (isMine()) setAgainst({ is: 'coming', name, share }); } });
      if (isMine()) await hold({ ...other, app: other.app?.file ?? null });
    });
  }, [run, hold, setAgainst]);

  const [file, lines] = [ready?.file, ready?.lines];
  useEffect(() => {
    // Once. After that it's up to whoever looks at the map what it's held against.
    const isNew = boxOf(project, 'against-first', () => true);
    if (!first || !isNew.value) return;
    isNew.value = false;
    void run(null, async () => hold(first));
  }, [project, first, run, hold]);
  useEffect(() => {
    if (!file || !lines || !wanted || boxOf<Against>(project, 'against', () => NOTHING).value.is === 'known') return;
    void run(null, async ({ signal }, isMine) => {
      const answer = await fetch(file, { signal });
      if (!answer.ok) throw new Error('What changed couldn’t be fetched. Reload the page to try again.');
      const [comparison, { keptEdits }] = [await answer.json() as Comparison, await import('../../lib/read-lines').catch(() => { throw new Error(notHere('compares versions')); })];
      if (isMine()) setAgainst({ is: 'known', comparison, open: 'after', told: null, edits: keptEdits(lines) });
    });
  }, [project, file, lines, wanted, run, setAgainst]);
  useEffect(() => () => {
    // What's under way ends with the map. What's done stays for whoever comes back.
    if (busy.current) boxOf(project, 'against-first', () => true).value = true;
    busy.current?.abort();
    busy.current = null;
    setAgainst((now) => (now.is === 'coming' ? NOTHING : now));
    boxOf<{ close: () => void } | null>(project, 'reader', () => null).value?.close();
  }, [project, setAgainst]);

  const forget = () => {
    busy.current?.abort();
    busy.current = null;
    const reader = boxOf<{ close: () => void } | null>(project, 'reader', () => null);
    reader.value?.close();
    reader.value = null;
    setAgainst(NOTHING);
  };
  const swap = () => void comparing().then(({ turned }) => setAgainst((now) => (now.is === 'known' ? {
    ...now, comparison: turned(now.comparison), open: now.open === 'after' ? 'before' : 'after', edits: now.edits && turnedEdits(now.edits),
    // Whoever swaps them knows better than what they go by.
    told: now.told && { releases: [now.told.releases[1], now.told.releases[0]], by: 'version' },
  } : now)));
  return { against, read, swap, forget };
}
