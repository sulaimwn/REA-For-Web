// Runs before `npm run analyze` builds anything. REA stops on a Node.js it doesn't support, but only after the
// build, and without saying why.
import { pathToFileURL } from 'node:url';

/** The same releases as `engines` in package.json, which npm only warns about. */
export function supportsRea(version) {
  const [major, minor, patch] = version.split('.').map(Number);
  const from = (m, n, p) => major === m && (minor > n || (minor === n && patch >= p));
  return from(22, 23, 4) || from(24, 22, 1) || from(26, 12, 1) || major > 26;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href && !supportsRea(process.versions.node)) {
  console.error(`This needs Node.js 24 (24.22.1 or newer) or 26 (26.12.1 or newer), and you have ${process.versions.node}. In the 22 line, 22.23.4 or newer works too.\nGet it from https://nodejs.org, then run the command again.`);
  process.exit(1);
}
