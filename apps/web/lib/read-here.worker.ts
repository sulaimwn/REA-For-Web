// Reads an app in a thread of its own, so the page stays quick. Whatever goes wrong with a file ends here with it.
import { readApp } from './read-app';
import type { Job, News } from './read-here';

const tell = (news: News) => { (globalThis as unknown as { postMessage(news: News): void }).postMessage(news); };
globalThis.addEventListener('message', (e: MessageEvent<Job>) => { void readApp(e.data, (share) => tell({ share })).then(tell); });
