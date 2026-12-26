// The lines that changed in a file, between two versions of an app.
import type { TextAt } from '@rea-studio/anatomy/compare';
import type { Edited } from '@rea-studio/anatomy/lines';
import { notHere } from './not-here';

/** `packed`: the file has a few endless lines that can't be laid out, so there's nothing to hold side by side. Null for a side that hasn't got the file. */
export type FindEdits = (before: TextAt | null, after: TextAt | null) => Promise<Edited | 'packed'>;
export type Asked = { apps: [before: File, after: File] } | { id: number; before: TextAt | null; after: TextAt | null };
/** `ready`: the thread has everything it needs. */
export type Told = { ready: true } | { id: number; found: Edited | 'packed' | null };

const start = () => new Worker(new URL('./read-lines.worker.ts', import.meta.url), { type: 'module' });
/** Fetches what the thread is made of, so that it starts without a connection later on. */
export function warmUp(): Promise<void> {
  const worker = start();
  return new Promise<void>((done, fail) => {
    worker.addEventListener('message', () => done(), { once: true });
    worker.addEventListener('error', () => fail(new Error('not loaded')), { once: true });
  }).finally(() => worker.terminate());
}

/** Both versions, on the visitor's own disk. A thread reads in them from the first question on, until it's closed. */
export class BothApps {
  private worker: Worker | null = null;
  private readonly waiting = new Map<number, { done: (found: Edited | 'packed') => void; fail: (e: Error) => void }>();
  private asked = 0;
  private runs = false;
  constructor(private readonly before: File, private readonly after: File) {}

  private start(): Worker {
    const worker = start();
    this.runs = false;
    worker.addEventListener('message', ({ data }: MessageEvent<Told>) => {
      if ('ready' in data) { this.runs = true; return; }
      const { id, found } = data;
      const waiting = this.waiting.get(id);
      this.waiting.delete(id);
      if (found === null) waiting?.fail(new Error('This file can’t be read any more. The app may have been updated or moved since you picked it.'));
      else waiting?.done(found);
    });
    worker.addEventListener('error', () => { this.close(); });
    worker.postMessage({ apps: [this.before, this.after] } satisfies Asked);
    return worker;
  }
  edits: FindEdits = (before, after) => new Promise((done, fail) => {
    this.worker ??= this.start();
    const id = ++this.asked;
    this.waiting.set(id, { done, fail });
    this.worker.postMessage({ id, before, after } satisfies Asked);
  });
  close() {
    this.worker?.terminate();
    this.worker = null;
    // Before it runs, its script didn't load. After that, it ran out of memory.
    for (const { fail } of this.waiting.values()) fail(new Error(this.runs ? 'Your browser stopped reading this file. It may have run out of memory.' : notHere('compares lines')));
    this.waiting.clear();
  }
}

/** The lines that come with an example, in one file that's fetched when somebody first asks for them. */
export function keptEdits(url: string): FindEdits {
  let all: Promise<Record<string, Edited>> | null = null;
  return async (before, after) => {
    all ??= fetch(url).then((r) => { if (!r.ok) throw new Error(); return r.json() as Promise<Record<string, Edited>>; });
    const found = await all.catch(() => { all = null; throw new Error('These lines couldn’t be fetched. Try again in a moment.'); });
    const edited = found[(after ?? before)!.file];
    if (!edited) throw new Error('The lines of this file weren’t kept with the example.');
    return edited;
  };
}
