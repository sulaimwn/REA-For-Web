// The other version of the app that's open: read here in the browser, or told by a file that came with an example.
import { prepareAnatomy } from '@rea-studio/anatomy';
import type { Comparison } from '@rea-studio/anatomy/compare';
import type { StudioProject } from '@rea-studio/schema';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { InHand } from '../../lib/dropped';
import type { FindEdits } from '../../lib/read-lines';

/** `share`: how much of the other version is read. Null before that's known, and for one that's only being fetched. */
export type Against = { is: 'nothing'; problem?: string } | { is: 'coming'; name: string | null; share: number | null } | { is: 'known'; comparison: Comparison; /** Which side is the map that's open. */ open: 'before' | 'after'; /** The lines that changed in a file. Null where there's no app to look in, only its map. */ edits: FindEdits | null };
/** A map, with the app it was made from where that's at hand. */
export interface Version { project: StudioProject; app: File | null }

const comparing = () => import('@rea-studio/anatomy/compare');
const turnedEdits = (find: FindEdits): FindEdits => async (before, after) => {
  const found = await find(after, before);
  return found === 'packed' ? found : { ...found, added: found.gone, gone: found.added, hunks: found.hunks.map((h) => ({ before: h.after, after: h.before, lines: h.lines.map((l) => ({ ...l, sign: l.sign === '+' ? '-' : l.sign === '-' ? '+' : ' ' })) })) };
};
const NOT_HERE = 'The part of this page that compares versions didn’t load. The site may have been updated since you opened it: save this map, then reload the page.';

/**
 * `app`: the one that's open. `first`: a version that came along. `ready`: the files with an example's comparison and its
 * lines, which are fetched once they're `wanted`.
 */
export function useAgainst(project: StudioProject, { app, first, ready, wanted }: { app: File | null; first: Version | null; ready: { file: string; lines: string } | null; wanted: boolean }) {
  const [against, setAgainst] = useState<Against>({ is: 'nothing' });
  const busy = useRef<AbortController | null>(null);
  const reader = useRef<{ close: () => void } | null>(null);
  const done = useCallback(() => { reader.current?.close(); reader.current = null; }, []);

  const hold = useCallback(async ({ project: other, app: theirs }: Version) => {
    const [{ compareMaps, compareVersions }, { BothApps }] = await Promise.all([comparing(), import('../../lib/read-lines')]).catch(() => { throw new Error(NOT_HERE); });
    await Promise.all([prepareAnatomy(project.target.appKind), prepareAnatomy(other.target.appKind)]);
    // Without numbers to go by, the one that's open is taken for the newer one.
    const isNewer = compareVersions(project.target.version, other.target.version) >= 0;
    done();
    const apps = app && theirs ? (isNewer ? new BothApps(theirs, app) : new BothApps(app, theirs)) : null;
    reader.current = apps;
    setAgainst({ is: 'known', comparison: isNewer ? compareMaps(other, project) : compareMaps(project, other), open: isNewer ? 'after' : 'before', edits: apps && apps.edits });
  }, [project, app, done]);

  /** Whatever is under way now, unless something else was started since. */
  const run = useCallback(async (name: string | null, work: (abort: AbortController, isMine: () => boolean) => Promise<void>) => {
    busy.current?.abort();
    const abort = new AbortController();
    busy.current = abort;
    const isMine = () => busy.current === abort;
    setAgainst({ is: 'coming', name, share: null });
    try { await work(abort, isMine); } catch (e) {
      // Whoever throws a plain Error wrote it for people to read. The browser's own have names of their own.
      if (isMine()) setAgainst({ is: 'nothing', problem: e instanceof Error && !(e instanceof DOMException) && !/^(?:Type|Range|Syntax|Reference)Error$/u.test(e.name) && e.message ? e.message : 'Your browser couldn’t read that. If the app is running, close it, or copy the file somewhere else first.' });
    } finally { if (isMine()) busy.current = null; }
  }, []);

  const read = useCallback((name: string, find: () => Promise<InHand>) => {
    void run(name, async ({ signal }, isMine) => {
      const { openOne } = await import('../../lib/open-app').catch(() => { throw new Error(NOT_HERE); });
      const other = await openOne(await find(), { signal, onShare: (share) => { if (isMine()) setAgainst({ is: 'coming', name, share }); } });
      if (isMine()) await hold({ project: other.project, app: other.app?.file ?? null });
    });
  }, [run, hold]);

  useEffect(() => { if (first) void run(null, async () => hold(first)); }, [first, run, hold]);
  const [file, lines] = [ready?.file, ready?.lines];
  useEffect(() => {
    if (!file || !lines || !wanted) return;
    void run(null, async ({ signal }, isMine) => {
      const answer = await fetch(file, { signal });
      if (!answer.ok) throw new Error('What changed couldn’t be fetched. Reload the page to try again.');
      const [comparison, { keptEdits }] = [await answer.json() as Comparison, await import('../../lib/read-lines').catch(() => { throw new Error(NOT_HERE); })];
      if (isMine()) setAgainst({ is: 'known', comparison, open: 'after', edits: keptEdits(lines) });
    });
  }, [file, lines, wanted, run]);
  useEffect(() => () => { busy.current?.abort(); busy.current = null; done(); }, [done]);

  const forget = () => { busy.current?.abort(); busy.current = null; done(); setAgainst({ is: 'nothing' }); };
  const swap = () => void comparing().then(({ turned }) => setAgainst((now) => (now.is === 'known' ? { ...now, comparison: turned(now.comparison), open: now.open === 'after' ? 'before' : 'after', edits: now.edits && turnedEdits(now.edits) } : now)));
  return { against, read, swap, forget };
}
