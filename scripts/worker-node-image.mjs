import { readFile } from 'node:fs/promises';

// Keep CI preparation and the offline ownership probe on the same Dockerfile pin.
const dockerfile = await readFile(new URL('../apps/worker/Dockerfile', import.meta.url), 'utf8');
const from = dockerfile.match(/^[ \t]*FROM[ \t]+(\S+)/imu);
export const workerNodeImage = from?.[1];
if (!workerNodeImage || !/^node:[a-zA-Z0-9._-]+@sha256:[a-f0-9]{64}$/u.test(workerNodeImage)) {
  throw new Error('Expected the first FROM in apps/worker/Dockerfile to pin a Node image by SHA-256.');
}

if (import.meta.main) console.log(workerNodeImage);
