'use client';

import { useEffect, useMemo, useState } from 'react';
import type { Preview } from '../../lib/preview';
import { Mat } from '../Mat';
import { Code } from '../explorer/Code';
import { Words } from '../explorer/Words';

/** What pressing Save does in the sample app, in the words of someone using it. Its third function isn't called by its page. */
const STORY: Record<string, string> = { 'notesApi.save()': 'keeps the note', 'notesApi.list()': 'reads the list again' };

/** The sample app's real map. Pick something the app does and follow it through the parts. */
export function HeroMap({ preview }: { preview: Preview }) {
  const paths = useMemo(() => preview.paths.filter((p) => p.title in STORY), [preview]);
  const [on, setOn] = useState<string | null>(null);
  // Starts by itself once, so the first thing a visitor sees is a message crossing the app.
  useEffect(() => {
    const t = setTimeout(() => setOn((now) => now ?? paths[0]?.id ?? null), 700);
    return () => clearTimeout(t);
  }, [paths]);
  const path = paths.find((p) => p.id === on);
  return (
    <div className="hero-map">
      <div className="hero-map__bar">
        <p><strong>A small notes app.</strong> When you press Save, it</p>
        <div className="hero-map__picks" role="group" aria-label="Follow">
          {paths.map((p) => <button key={p.id} type="button" className="hero-map__pick" aria-pressed={p.id === on} onClick={() => setOn(p.id)}>{STORY[p.title]}</button>)}
        </div>
      </div>
      <Mat name="Map of a small notes app" lanes={preview.lanes} wires={preview.wires} paths={paths} following={path ?? null} />
      <ol className="hero-map__steps" aria-live="polite">
        {(path ?? paths[0])?.steps.map((s, i) => (
          <li key={i}><Words text={s.text} />{s.code && <Code code={s.code} />}{s.where && <span className="code hero-map__where">{s.where}</span>}</li>
        ))}
      </ol>
    </div>
  );
}
