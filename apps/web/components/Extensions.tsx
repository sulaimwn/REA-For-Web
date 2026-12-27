'use client';

// All the extensions of a browser, by how far each of them gets into the websites that somebody opens, or those of a code
// editor, or all packages of a project, by when they run. Their manifests say that at once. Their code is read meanwhile, one after the other, and adds what it was seen to do.
import { groupsOf, isQuiet, kindOf, lineOf, NO_HARM, quietWords, toldOf, type Seen } from '@rea-studio/anatomy/glance';
import { useEffect, useMemo, useState } from 'react';
import type { Choice } from '../lib/app-in-folder';

/** What was found in the code of each. A map opens in the place of the list, which goes on where it was afterwards. */
const KNOWN = new WeakMap<readonly Choice[], Map<Choice, Seen>>();
/** Reading an extension takes a whole processor, and up to a few hundred megabytes. Most packages are small, and there are hundreds. */
const atOnce = (of: ReturnType<typeof kindOf>): number => (of === 'package' ? Math.min(4, Math.max(2, Math.floor((navigator.hardwareConcurrency || 4) / 2))) : 2);

/** Those in which nothing was found, in a line for all of them. */
function Rest({ text, isOpen, onOpen }: { text: string | null; isOpen: boolean; onOpen: () => void }) {
  if (text === null) return null;
  return <p>{text} <button type="button" className="act" aria-expanded={isOpen} onClick={onOpen}>{isOpen ? 'Show fewer' : 'Show all'}</button></p>;
}

export function Extensions({ which, onPick }: { which: readonly Choice[]; onPick: (which: Choice) => void }) {
  const [known] = useState(() => { const before = KNOWN.get(which) ?? new Map<Choice, Seen>(); KNOWN.set(which, before); return before; });
  const [done, setDone] = useState(known.size);
  const groups = useMemo(() => groupsOf(which.flatMap((choice) => (choice.manifest ? [{ choice, asks: choice.manifest }] : []))), [which]);
  const of = which[0]?.manifest ? kindOf(which[0].manifest) : 'browser';
  const all = useMemo(() => groups.flatMap((g) => g.all.map((x) => x.choice)), [groups]);

  useEffect(() => {
    const abort = new AbortController();
    const waiting = all.filter((c) => !known.has(c));
    let end = () => {};
    const work = async () => {
      const { letGo, seenInCode } = await import('../lib/open-app');
      end = letGo;
      for (let next = waiting.shift(); next && !abort.signal.aborted; next = waiting.shift()) {
        const found = await seenInCode(next, abort.signal).catch(() => null);
        if (abort.signal.aborted) return;
        known.set(next, found);
        setDone(known.size);
      }
    };
    // The threads that did it are kept from one to the next, and end with the last.
    void Promise.all(Array.from({ length: atOnce(of) }, () => work().catch(() => { /* a part of the site isn't there: the list says what it knows */ }))).then(() => end());
    return () => { abort.abort(); end(); };
  }, [all, known, of]);

  const [isOpen, setOpen] = useState(false);
  const isDone = done >= all.length;
  // Whoever has the page read to them hears of what's found once, and not of each line as it changes.
  return (
    <div aria-live="off">
      <p role="status">{isDone ? toldOf([...known.values()], of) : 'Your browser is reading their code, right here.'}</p>
      {!isDone && <progress className="meter" value={done} max={all.length} aria-label="Read so far" />}
      {groups.map(({ reach, title, all }) => (
        <section key={reach}>
          <h3>{title}</h3>
          <ul className="every">
            {all.map(({ choice, asks }, i) => {
              const seen = known.get(choice);
              const { name, version, on, can, plain, more } = lineOf(asks, seen);
              return !isOpen && (isQuiet(asks, seen) || (reach === 'used' && seen === undefined)) ? null : (
                <li key={`${i} ${choice.label}`}>
                  <span><button type="button" className="act" onClick={() => onPick(choice)}>{name}</button> <span className="muted small">{version}</span></span>
                  <span>{on} {can ?? (plain && <span className="muted">{plain}</span>)} {more.join(' ')}</span>
                </li>
              );
            })}
          </ul>
          {reach === 'used' && isDone && <Rest text={quietWords(all.flatMap(({ choice, asks }) => (isQuiet(asks, known.get(choice)) ? [known.get(choice)] : [])), all.length)} isOpen={isOpen} onOpen={() => setOpen(!isOpen)} />}
        </section>
      ))}
      <div className="every__more">
        <p>{NO_HARM[of]} Each map shows what the code does with it.</p>
        {of === 'browser' && <p>Your browser can hold one back: on its page for extensions, open the details of one and set its site access to “On click”.</p>}
      </div>
    </div>
  );
}
