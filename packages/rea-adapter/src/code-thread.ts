// The reading of an app's code, in a thread of its own. See withAppCode in app-files.ts.
import { parentPort, workerData } from 'node:worker_threads';
import type { StudioProject } from '@rea-studio/schema';
import { openApp } from './app-files.js';
import { withCode } from './code.js';

const { project, path } = workerData as { project: StudioProject; path: string };
const files = await openApp(path);
try { parentPort!.postMessage(await withCode(project, files)); } finally { await files.close(); }
