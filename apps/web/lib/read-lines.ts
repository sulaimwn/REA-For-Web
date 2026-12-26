// The lines that changed in a file, between two versions of an app.
import type { TextAt } from '@rea-studio/anatomy/compare';
import type { Edited } from '@rea-studio/anatomy/lines';

/** `packed`: the file has a few endless lines, so there's nothing to hold side by side. Null for a side that hasn't got the file. */
export type FindEdits = (before: TextAt | null, after: TextAt | null) => Promise<Edited | 'packed'>;
export type Asked = { apps: [before: File, after: File] } | { id: number; before: TextAt | null; after: TextAt | null };
export interface Told { id: number; found: Edited | 'packed' | null }

/** Both versions, on the visitor's own disk. A thread reads in them from the first question on, until it's closed. */
export class BothApps {
  private worker: Worker | null = null;
  private readonly waiting = new Map<number, { done: (found: Edited | 'packed') => void; fail: (e: Error) => void }>();
  private asked = 0;
  constructor(private readonly before: File, private readonly after: File) {}

  private start(): Worker {
    const worker = new Worker(new URL('./read-lines.worker.ts', import.meta.url), { type: 'module' });
    worker.addEventListener('message', ({ data: { id, found } }: MessageEvent<Told>) => {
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
    for (const { fail } of this.waiting.values()) fail(new Error('Your browser stopped reading this file. It may have run out of memory.'));
    this.waiting.clear();
  }
}

/** The lines that come with an example, in one file that's fetched when somebody first asks for them. */
export function keptEdits(url: string): FindEdits {
  let all: Promise<Record<string, Edited>> | null = null;
  return async (before, after) => {
    all ??= fetch(url).then((r) => { if (!r.ok) throw new Error(); return r.json() as Promise<Record<string, Edited>>; });
    const found = await all.catch(() => { all = null; throw new Error('These lines couldn’t be fetched. Try again in a moment.'); });
    return found[(after ?? before)!.file] ?? 'packed';
  };
}
