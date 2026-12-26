// The reading of an app's code, in a thread of its own. See withAppCode in app-files.ts.
import { parentPort, workerData } from 'node:worker_threads';
import type { StudioProject } from '@rea-studio/schema';
import { openListed } from './app-files.js';
import { aroundApp, type FoundApp } from './app-folder.js';
import { withCode } from './code.js';

const { project, path, room, home } = workerData as { project: StudioProject; path: string; room: number; home: FoundApp['home'] };
const files = await openListed(path);
try { parentPort!.postMessage(await withCode(project, files, { room }, await aroundApp({ path, home }))); } finally { await files.close(); }
