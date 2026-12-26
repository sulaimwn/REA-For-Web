// The other version of the app that's open: read here in the browser, or given with an example.
import { compareMaps, compareVersions, prepareAnatomy, type Comparison } from '@rea-studio/anatomy';
import type { StudioProject } from '@rea-studio/schema';
import { useCallback, useEffect, useRef, useState } from 'react';
import { nameOf, type InHand } from '../../lib/dropped';
import type { Against } from './ChangesView';

export function useAgainst(project: StudioProject, first: StudioProject | null, ready: string | null) {
  const [against, setAgainst] = useState<Against>({ is: 'nothing' });
  const other = useRef<StudioProject | null>(null);
  const busy = useRef<AbortController | null>(null);

  const hold = useCallback(async (against: StudioProject, turn = false) => {
    await Promise.all([prepareAnatomy(project.target.appKind), prepareAnatomy(against.target.appKind)]);
    other.current = against;
    // Without numbers to go by, the one that's open is taken for the newer one.
    const isNewer = compareVersions(project.target.version, against.target.version) >= 0 !== turn;
    setAgainst({ is: 'known', comparison: isNewer ? compareMaps(against, project) : compareMaps(project, against), open: isNewer ? 'after' : 'before' });
  }, [project]);

  const read = useCallback(async (given: InHand) => {
    if (!given.folder && !given.found && !given.files.length) return;
    busy.current?.abort();
    const abort = new AbortController();
    busy.current = abort;
    const isMine = () => busy.current === abort;
    const name = nameOf(given);
    setAgainst({ is: 'reading', name, share: null });
    try {
      const { projectFrom } = await import('../../lib/open-app');
      const made = await projectFrom(given, { signal: abort.signal, onShare: (share) => { if (isMine()) setAgainst({ is: 'reading', name, share }); } });
      if (isMine()) await hold(made);
    } catch (e) {
      if (isMine()) setAgainst({ is: 'nothing', problem: e instanceof Error && e.name === 'Error' && e.message ? e.message : 'That couldn’t be read. If the app is running, close it, or copy the file somewhere else first.' });
    } finally {
      if (isMine()) busy.current = null;
    }
  }, [hold]);
  const forget = useCallback(() => { busy.current?.abort(); busy.current = null; other.current = null; setAgainst({ is: 'nothing' }); }, []);
  const swap = () => { if (against.is === 'known' && other.current) void hold(other.current, against.open === 'after' ? compareVersions(project.target.version, other.current.target.version) >= 0 : compareVersions(project.target.version, other.current.target.version) < 0); };

  useEffect(() => { if (first) void hold(first); }, [first, hold]);
  /** An example's comparison was made beforehand, and only comes when somebody wants to see it. */
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!asked || !ready) return;
    let on = true;
    fetch(ready).then((r) => (r.ok ? r.json() as Promise<Comparison> : null)).then((c) => { if (on && c) setAgainst((now) => (now.is === 'nothing' ? { is: 'known', comparison: c, open: 'after' } : now)); }, () => undefined);
    return () => { on = false; };
  }, [asked, ready]);
  useEffect(() => () => busy.current?.abort(), []);
  return { against, read, swap, forget, ask: () => setAsked(true) };
}
