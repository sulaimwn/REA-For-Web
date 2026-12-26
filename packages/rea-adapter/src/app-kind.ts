// Electron, or JavaScript that runs somewhere else? REA calls the `main` of any package.json an Electron main
// process and any HTML page with scripts a renderer, so a plain Express server has both. This asks for something
// that only makes sense in Electron.
import type { StudioNode, TargetInfo } from '@rea-studio/schema';

const inPackage = (path: string) => /(^|\/)node_modules\//u.test(path);

function onlyInElectron(n: StudioNode): boolean {
  switch (n.kind) {
    case 'window':
    case 'bridge-api':
    case 'ipc-channel':
    case 'ipc-handler':
      return true;
    case 'process':
      return n.role === 'preload' || n.role === 'utility';
    // Packages can carry a file that imports electron without the app using it (Playwright does), so only its own code counts.
    case 'external-module':
      return /^electron(\/|$)/u.test(n.specifier) && n.evidence.some((e) => e.location === null || !inPackage(e.location.file));
    default:
      return false;
  }
}

export function javascriptAppKind(format: TargetInfo['format'], nodes: readonly StudioNode[]): 'electron' | 'javascript' {
  if (nodes.some(onlyInElectron)) return 'electron';
  // Only Electron reads .asar archives. One can hold just the pages, as Obsidian's obsidian.asar does.
  return format === 'asar' && nodes.some((n) => n.kind === 'process') ? 'electron' : 'javascript';
}
