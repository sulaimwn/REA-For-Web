// Reads an app in a thread of its own, so the page stays quick. Whatever goes wrong with a file ends here with it.
import { loadReaders, readApp } from './read-app';
import type { Around, Asked, News } from './read-here';

const tell = (news: News) => { (globalThis as unknown as { postMessage(news: News): void }).postMessage(news); };
let give: (around: Around | null) => void = () => {};
const around = new Promise<Around | null>((ok) => { give = ok; });
globalThis.addEventListener('message', ({ data }: MessageEvent<Asked>) => {
  // Nothing to read yet: only get ready.
  if (data === null) { void loadReaders().then(() => tell({ ready: true })); return; }
  if ('around' in data) { give(data.around); return; }
  tell({ ready: true });
  void readApp({ ...data, around: data.hasMore ? around : null }, (share) => tell({ share })).then(tell);
});
