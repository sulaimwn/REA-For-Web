// Reads an app in a thread of its own, so the page stays quick. Whatever goes wrong with a file ends here with it.
import { loadReaders, readApp } from './read-app';
import type { Job, News } from './read-here';

const tell = (news: News) => { (globalThis as unknown as { postMessage(news: News): void }).postMessage(news); };
globalThis.addEventListener('message', ({ data }: MessageEvent<Job | null>) => {
  // Nothing to read yet: only get ready.
  if (data === null) { void loadReaders().then(() => tell({ ready: true })); return; }
  tell({ ready: true });
  void readApp(data, (share) => tell({ share })).then(tell);
});
