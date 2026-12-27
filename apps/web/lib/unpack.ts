// Opens installers, packages, archives and disk images in a thread of their own, and gives what's in them as a folder. A
// file in there is only unpacked when somebody reads it.
import type { Kind } from '@rea-studio/rea-adapter/unpack';
import type { Installer } from '@rea-studio/schema';
import { folderEntry, treeOf, type Body } from './folder-entry.ts';
import { notHere } from './not-here.ts';

export type Asked = { open: File } | { id: number; take: number };
/** What the thread found in there. `main`: the program that's the app, where there's no Electron app. */
export interface Listed { kind: Kind; root: string; files: [path: string, size: number, changed: number][]; main: string | null; isSolid: boolean; about: { name?: string | undefined; version?: string | undefined }; installing: Omit<Installer, 'file'> | null }
/** Without an `id` it's about opening it. `stuck`: why it can't be read, for whoever picked it. */
export type Told = { ready: true } | { listed: Listed | null } | { id?: number; share: number } | { id?: number; stuck: string } | { id: number; file: File };

/** `rest`: lets go of the threads until somebody asks for another file. */
/** `isPublished`: it's the archive that npm sends around for a package. */
export interface Package extends Pick<Listed, 'kind' | 'main' | 'about' | 'installing'> { folder: FileSystemDirectoryEntry; rest: () => void; isPublished?: true }
/** Its message is for whoever picked the file. */
export class Locked extends Error { override name = 'Locked'; }
const stopped = () => new DOMException('Stopped.', 'AbortError');

const start = () => new Worker(new URL('./unpack.worker.ts', import.meta.url), { type: 'module' });
let waiting: Worker | null = null;
/** Gets a thread ready, so that the next installer is opened at once, and without a connection. */
export function warmUp(): Promise<void> {
  if (waiting) return Promise.resolve();
  const worker = waiting = start();
  return new Promise((done, fail) => {
    worker.addEventListener('message', () => done(), { once: true });
    worker.addEventListener('error', () => { if (waiting === worker) waiting = null; worker.terminate(); fail(new Error('not loaded')); }, { once: true });
  });
}

interface Waiting { done: (file: File) => void; fail: (e: Error) => void }
/** One thread with one file open. */
class Thread {
  private readonly worker = waiting ?? start();
  private readonly asked = new Map<number, Waiting>();
  readonly listed: Promise<Listed | null>;
  private end: (e: Error) => void = () => {};
  private runs = waiting !== null;
  isOver = false;
  constructor(file: File, onShare?: (share: number) => void) {
    waiting = null;
    this.listed = new Promise((done, fail) => {
      this.end = fail;
      this.worker.addEventListener('message', ({ data }: MessageEvent<Told>) => {
        this.runs = true;
        if ('listed' in data) done(data.listed);
        else if ('share' in data) { if (data.id === undefined) onShare?.(data.share); }
        else if ('stuck' in data) { const e = new Locked(data.stuck); if (data.id === undefined) fail(e); else this.settle(data.id)?.fail(e); }
        else if ('file' in data) this.settle(data.id)?.done(data.file);
      });
    });
    this.listed.catch(() => { /* said by whoever waits for it */ });
    // Before it runs, its script didn't load. After that, it ran out of memory.
    this.worker.addEventListener('error', () => this.close(new Locked(this.runs ? 'Your browser couldn’t finish unpacking this. It probably ran out of memory. Unpack it yourself, then drop the folder here.' : notHere('opens installers'))));
    this.worker.postMessage({ open: file } satisfies Asked);
  }
  get busy(): number { return this.asked.size; }
  private settle(id: number): Waiting | undefined { const w = this.asked.get(id); this.asked.delete(id); return w; }
  take(index: number): Promise<File> {
    const id = index;
    return new Promise((done, fail) => { this.asked.set(id, { done, fail }); this.worker.postMessage({ id, take: index } satisfies Asked); });
  }
  close(why: Error = stopped()): void {
    this.isOver = true;
    this.worker.terminate();
    this.end(why);
    for (const { fail } of this.asked.values()) fail(why);
    this.asked.clear();
  }
}

/** A thread that nothing was asked of for so long is let go. The next question starts another one. */
const PATIENCE_MS = 15_000;
/** The threads that have one file open. Of files that are packed one by one, two can be unpacked at once. */
class Unpacker {
  private threads: Thread[];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly known = new Map<number, Promise<File>>();
  constructor(private readonly file: File, first: Thread, private readonly most: number) { this.threads = [first]; }
  take(index: number): Promise<File> {
    let file = this.known.get(index);
    if (!file) {
      this.known.set(index, file = this.unpack(index));
      // Whoever asked holds on to it for as long as it's needed. Twice at once is one question.
      void file.catch(() => {}).then(() => { this.known.delete(index); });
    }
    return file;
  }
  private async unpack(index: number): Promise<File> {
    clearTimeout(this.timer);
    this.threads = this.threads.filter((t) => !t.isOver);
    let thread = [...this.threads].sort((a, b) => a.busy - b.busy)[0];
    if (!thread || (thread.busy > 0 && this.threads.length < this.most)) this.threads.push(thread = new Thread(this.file));
    try { return await thread.take(index); } finally {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.rest(), PATIENCE_MS);
    }
  }
  rest(): void { if (this.threads.every((t) => t.busy === 0)) for (const t of this.threads.splice(0)) t.close(); }
}

/** Null when it's nothing that holds other files. `name`: what the folder is called. */
export async function openPackage(file: File, name: string, { signal, onShare }: { signal?: AbortSignal | undefined; onShare?: ((share: number) => void) | undefined } = {}): Promise<Package | null> {
  signal?.throwIfAborted();
  const thread = new Thread(file, onShare);
  const stop = () => thread.close();
  signal?.addEventListener('abort', stop);
  try {
    const listed = await thread.listed;
    if (!listed) { thread.close(); return null; }
    const unpacker = new Unpacker(file, thread, listed.isSolid ? 1 : 2);
    const inside = listed.files.flatMap(([path, size, changed], i): [string, Body][] => (path.startsWith(listed.root) ? [[path.slice(listed.root.length), { size, lastModified: changed || file.lastModified, file: () => unpacker.take(i) }]] : []));
    return { kind: listed.kind, about: listed.about, installing: listed.installing, main: listed.main?.slice(listed.root.length) ?? null, folder: folderEntry(name, treeOf(inside)), rest: () => unpacker.rest(), ...(listed.root === '' && inside.some(([path]) => path === 'package/package.json') ? { isPublished: true as const } : {}) };
  } catch (e) { thread.close(); throw e; } finally { signal?.removeEventListener('abort', stop); }
}
