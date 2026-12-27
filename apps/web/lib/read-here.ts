// Maps of apps made in the visitor's own browser: in seconds, and without the app leaving their device.
import type { Unread } from '@rea-studio/rea-adapter/look';
import type { StudioProject } from '@rea-studio/schema';
import { notHere } from './not-here';

export interface Around { list: { path: string; bytes: number }[]; hushed: number; isCut: boolean; addons: { path: string; file: File }[]; engines: { path: string; file: File }[]; snapshot?: { path: string; file: File } | null; info: File | null }
export interface Job {
  app: File;
  /** What the visitor knows it as, where the file itself had to be given an ending. */
  name?: string;
  /** A map that REA made of this very app, to add the code to. Without one, the map is made here. */
  project?: StudioProject;
  /** The app came as a folder and was put together here. */
  folder?: boolean;
  /** It was where only packages for npm are. */
  isPackage?: boolean | undefined;
  /** The name that npm put that under. */
  installedAs?: string | undefined;
  /** Files of that folder that say nothing to a reader of code, for the list of what was shipped. `hushed`: how many of them aren't named. */
  beside?: { path: string; bytes: number }[];
  hushed?: number;
  /** What's in the folder that a desktop app is installed in, outside its own code. `engines`: the programs that may have Electron in them. */
  around?: Around | Promise<Around | null> | null;
  /** Characters of code there's memory for. The reader has a number of its own when this says nothing. */
  room?: number | undefined;
}
/** What the thread is told: to get ready, to read, and what's around the app, which it can start without. */
export type Asked = null | (Omit<Job, 'around'> & { hasMore: boolean }) | { around: Around | null };
type Problem = 'other-app' | Unread;
/** `ready`: the thread's own script is there and runs. */
export type News = { ready: true } | { share: number } | { project: StudioProject } | { problem: Problem };

/** Its message is for whoever picked the app. */
export class ReadHereError extends Error {
  constructor(readonly problem: Problem | 'slow' | 'stopped' | 'broken' | 'not-loaded') {
    const stuck = whyNot(problem);
    super(stuck ? `${stuck.title}. ${stuck.message}` : problem === 'other-app' ? 'This map wasn’t made from this app. An app that updates itself can change between the two: make the map again, then open both.' : problem === 'stopped' ? 'Stopped.' : notHere('reads apps'));
  }
}

/** Nobody waits longer than this for something that usually takes seconds. */
const PATIENCE_MS = 3 * 60_000;
/** Every million characters take about 60 MB. Browsers that don't say how much there is get the usual room. */
const roomHere = (): number | undefined => { const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8; return memory < 8 ? 6_000_000 : memory < 16 ? undefined : 24_000_000; };

const start = () => new Worker(new URL('./read-here.worker.ts', import.meta.url), { type: 'module' });
let waiting: Worker | null = null;
/** Gets a thread ready with everything it may need, so that the next app is read at once, and without a connection. */
export function warmUp(): Promise<void> {
  if (waiting) return Promise.resolve();
  const worker = waiting = start();
  return new Promise((done, fail) => {
    worker.addEventListener('message', () => done(), { once: true });
    worker.addEventListener('error', () => { if (waiting === worker) waiting = null; worker.terminate(); fail(new ReadHereError('not-loaded')); }, { once: true });
    worker.postMessage(null);
  });
}

/** Threads that are done with one of many apps and can take the next. Getting one ready takes longer than most packages do. */
const kept: { worker: Worker; read: number }[] = [];
/** After this many bytes a thread has had enough. The memory it took only comes back when it ends. */
const ENOUGH = 40_000_000;
/** Ends the threads that were kept for more. */
export const letGo = (): void => { for (const { worker } of kept.splice(0)) worker.terminate(); };

/** Reads an app in a thread of its own, which ends as soon as it's done, stopped or out of time. `isOneOfMany`: it's kept for the next one, until `letGo`. */
export function readHere(job: Job, { signal, onShare, isOneOfMany = false }: { signal?: AbortSignal; onShare?: (share: number) => void; isOneOfMany?: boolean } = {}): Promise<StudioProject> {
  return new Promise((done, fail) => {
    const before = isOneOfMany ? kept.pop() : undefined;
    const worker = before?.worker ?? waiting ?? start();
    if (!before) waiting = null;
    const hears = new AbortController();
    let runs = false;
    const end = (result: StudioProject | ReadHereError) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      hears.abort();
      const read = (before?.read ?? 0) + job.app.size;
      // One that got into trouble with an app isn't given another.
      if (isOneOfMany && !(result instanceof ReadHereError) && read < ENOUGH) kept.push({ worker, read }); else worker.terminate();
      if (result instanceof ReadHereError) fail(result); else done(result);
    };
    const stop = () => end(new ReadHereError('stopped'));
    const timer = setTimeout(() => end(new ReadHereError(runs ? 'slow' : 'not-loaded')), PATIENCE_MS);
    if (signal?.aborted) { stop(); return; }
    signal?.addEventListener('abort', stop);
    worker.addEventListener('message', ({ data }: MessageEvent<News>) => {
      if ('ready' in data) runs = true;
      else if ('share' in data) onShare?.(data.share);
      else end('project' in data ? data.project : new ReadHereError(data.problem));
    }, { signal: hears.signal });
    // Before it runs, its script didn't load. After that, it ran out of memory.
    worker.addEventListener('error', () => end(new ReadHereError(runs ? 'broken' : 'not-loaded')), { signal: hears.signal });
    const { around, ...rest } = job;
    worker.postMessage({ room: roomHere(), ...rest, hasMore: Boolean(around) } satisfies Asked);
    // Looking through a big folder and unpacking an installer take their time. The code can be read meanwhile.
    if (around) Promise.resolve(around).catch(() => null).then((more) => worker.postMessage({ around: more } satisfies Asked), () => {});
  });
}

/** Why there's no map, for whoever picked the app. `rea`: that REA may do better, on the server or on the visitor's own computer, for where it can be asked to. */
export interface Stuck { title: string; message: string; rea: string | null }
const STUCK: Record<Unread | 'slow' | 'broken', Stuck> = {
  processor: { title: 'Your browser can’t read this one', message: 'It’s made for a processor that this site’s own reader doesn’t know.', rea: 'REA may.' },
  'no-code': { title: 'There’s no code in this file', message: 'It holds only pictures, texts and the like. Look for the app’s own program.', rea: null },
  damaged: { title: 'This file is damaged or cut short', message: 'Copy or download it again. If the app is running, close it first.', rea: null },
  'too-big': { title: 'This program is too big for a browser to hold', message: 'No tab gets enough memory for it.', rea: 'REA can read it on your own computer.' },
  encrypted: { title: 'This app is encrypted', message: 'Apple encrypts what’s in its App Store. Only the iPhone or iPad that it was downloaded for can read it.', rea: null },
  slow: { title: 'This app takes too long to read in a browser', message: 'It was stopped after three minutes.', rea: 'REA can take more time over it.' },
  broken: { title: 'Your browser couldn’t finish reading this app', message: 'It probably ran out of memory. Closing other tabs may help.', rea: 'REA can still read it.' },
};
export const whyNot = (problem: ReadHereError['problem']): Stuck | null => (Object.hasOwn(STUCK, problem) ? STUCK[problem as keyof typeof STUCK] : null);
