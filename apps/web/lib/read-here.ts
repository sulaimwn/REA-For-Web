// Maps of Electron apps made in the visitor's own browser: in seconds, and without the app leaving their computer.
import type { StudioProject } from '@rea-studio/schema';

export interface Job {
  app: File;
  /** A map that REA made of this very app, to add the code to. Without one, the map is made here. */
  project?: StudioProject;
  /** The app came as a folder and was put together here. */
  folder?: boolean;
  /** Characters of code there's memory for. The reader has a number of its own when this says nothing. */
  room?: number | undefined;
}
type Problem = 'other-app' | 'no-code' | 'other-kind' | 'unreadable';
export type News = { share: number } | { project: StudioProject } | { problem: Problem };

export class ReadHereError extends Error {
  constructor(readonly problem: Problem | 'slow' | 'stopped' | 'broken') { super(problem); }
}

/** Nobody waits longer than this for something that usually takes seconds. */
const PATIENCE_MS = 3 * 60_000;
/** Every million characters take about 60 MB. Browsers that don't say how much there is get the usual room. */
const roomHere = (): number | undefined => ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 8 ? 6_000_000 : undefined;

/** Reads an app in a worker, which ends as soon as it's done, stopped or out of time. */
export function readHere(job: Job, { signal, onShare }: { signal?: AbortSignal; onShare?: (share: number) => void } = {}): Promise<StudioProject> {
  return new Promise((done, fail) => {
    const worker = new Worker(new URL('./read-here.worker.ts', import.meta.url), { type: 'module' });
    const end = (result: StudioProject | ReadHereError) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      worker.terminate();
      if (result instanceof ReadHereError) fail(result); else done(result);
    };
    const stop = () => end(new ReadHereError('stopped'));
    const timer = setTimeout(() => end(new ReadHereError('slow')), PATIENCE_MS);
    if (signal?.aborted) { stop(); return; }
    signal?.addEventListener('abort', stop);
    worker.addEventListener('message', ({ data }: MessageEvent<News>) => {
      if ('share' in data) onShare?.(data.share);
      else end('project' in data ? data.project : new ReadHereError(data.problem));
    });
    // Its script didn't load, or it ran out of memory. There's no telling which.
    worker.addEventListener('error', () => end(new ReadHereError('broken')));
    worker.postMessage({ room: roomHere(), ...job } satisfies Job);
  });
}

/** What went wrong, for whoever picked the app. */
export function whyNot(e: unknown): string {
  switch (e instanceof ReadHereError ? e.problem : null) {
    case 'other-app': return 'This map wasn’t made from this app. An app that updates itself can change between the two: make the map again, then open both.';
    case 'no-code': return 'There’s no app code in here. Look for the file named app.asar in the app’s resources folder.';
    case 'other-kind': return 'Your browser can’t read this program by itself. It may be made for an uncommon processor, or hold no code, only pictures and the like.';
    case 'slow': return 'This app takes too long to read in a browser.';
    case 'stopped': return 'Stopped.';
    case 'broken': return 'Your browser couldn’t finish reading this app. It may have run out of memory.';
    default: return 'Your browser couldn’t read this app. The file may be damaged, or still in use by the app.';
  }
}
