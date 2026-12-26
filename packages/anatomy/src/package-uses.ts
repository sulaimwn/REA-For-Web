// Which packages the app's own scripts import. Apart from the drawing of Electron apps, because the checks ask it too.
import { edgesFrom, type PartIndex } from './parts.js';
import type { ProjectIndex } from './project.js';
import { table } from './tables.js';
import type { Part } from './types.js';
import { builtinName, isNodeBuiltin } from './words.js';

/** TypeScript that was shipped along: Electron can't run it, so it says what the authors wrote, not what the app does. */
export const isTypeScript = (p: Part) => p.nodes.some((n) => 'path' in n && /\.[cm]?tsx?$/u.test(n.path ?? ''));
export const isCode = (p: Part) => p.nodes.some((n) => n.kind === 'module' || (n.kind === 'file' && n.fileKind === 'javascript'));
export const isScript = (p: Part) => isCode(p) && !isTypeScript(p);

/** Files, and what bundlers call the pieces they cut an app into: `6560`, `chunk:mode/yaml`. Not packages. */
const OWN_PIECE = /^[./#]|^\d+$|^(?:chunk|module|webpack|vite|data|blob|https?):/u;
/** `node:fs`, `electron`, or a package's name. Null for the app's own pieces and unreadable specifiers. */
export function importKey(specifier: string): string | null {
  if (!specifier || OWN_PIECE.test(specifier)) return null;
  if (specifier === 'electron' || specifier.startsWith('electron/')) return 'electron';
  // Electron's name for Node.js's own fs, without Electron's reading of .asar archives.
  if (specifier === 'original-fs') return 'node:fs';
  if (isNodeBuiltin(specifier)) return `node:${builtinName(specifier)}`;
  const name = specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0]!;
  return table('node').platformVariantOf(name) ?? name;
}

/** Packages the app's own code imports, whether they ship inside it or not: which files use each, and its nodes. */
export function packageUses(ix: ProjectIndex, parts: PartIndex): Map<string, { by: Part[]; ids: string[] }> {
  const out = new Map<string, { by: Part[]; ids: string[] }>();
  for (const p of parts.parts) {
    if (p.owner !== null || !isScript(p)) continue;
    for (const e of edgesFrom(ix, p)) {
      if (e.relation !== 'imports') continue;
      const to = ix.byId.get(e.target)!;
      const key = to.kind === 'external-module' ? importKey(to.specifier) : parts.partOf.get(to.id)!.owner;
      if (!key || key === 'electron' || key.startsWith('node:')) continue;
      const known = out.get(key) ?? { by: [], ids: [] };
      if (!known.by.includes(p)) known.by.push(p);
      if (!known.ids.includes(to.id)) known.ids.push(to.id);
      out.set(key, known);
    }
  }
  return out;
}
