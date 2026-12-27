// @rea-studio/anatomy: retells a StudioProject the way a person would explain the app. See types.ts.
import type { StudioProject } from '@rea-studio/schema';
import { buildChecks } from './checks.js';
import { knownPurpose } from './known.js';
import { buildParts, type PartIndex } from './parts.js';
import { displayName, indexProject, isUnlikelyEndpoint, nodesOf, type ProjectIndex } from './project.js';
import { drawingOf, tableIf } from './tables.js';
import type { Anatomy } from './types.js';
import { count, list, say } from './words.js';

export * from './types.js';
export * from './project.js';
export { buildParts, partRank, type PartIndex } from './parts.js';
export { buildAround, type Around } from './around.js';
export type { Deed } from './installing.js';
export { topicsOf, type Topic } from './topics.js';
export { codeIn, codeText, type CodeLine, type FindCode, type Snippet, type SourceRange } from './code.js';
export { capital, count, isNodeBuiltin, list, plainText, ref, relationWords, say, TYPE_MEANING, typeName, wordFor } from './words.js';
export { permissionMeaning, upTo } from './android-words.js';
export { knownPurpose } from './known.js';
export { ownerWords, purposeOf } from './plain.js';
export { PURPOSES, type Purpose } from './purposes.js';
export { prepareAnatomy, prepareFor, prepareInstalling } from './tables.js';
export { readableName, visible } from './text.js';
export { importPurposes, memberPurpose, type MemberPurpose, type NamePurpose } from './purposes.js';

/**
 * Builds the anatomy. Await `prepareFor(project)` before. Pass indexes you already have to avoid building
 * them twice.
 */
export function buildAnatomy(project: StudioProject, ix: ProjectIndex = indexProject(project), parts: PartIndex = buildParts(ix)): Anatomy {
  const { b, paths, summary, borrowing = [], phone = [], checks = [], sees = [], asksFor = [] } = drawingOf(project.target.appKind)(ix, parts);
  // Where each step's code is, so following a path shows the file as well.
  const files = new Map<string, string>();
  for (const p of parts.parts) {
    const placed = p.nodes.find((x) => b.places.has(x.id));
    if (placed) for (const n of p.nodes) if ((n.kind === 'process' || n.kind === 'file' || n.kind === 'module') && !files.has(n.path)) files.set(n.path, b.places.get(placed.id)!);
  }
  for (const s of paths.flatMap((p) => p.steps)) {
    const file = s.range && files.get(s.range.file);
    if (file && file !== s.at && file !== s.from) s.file = file;
  }
  const installing = (project.installer && tableIf('installing')?.buildInstalling(project.installer)) ?? [];
  const further = installing.filter((d) => d.isNotable).map((d) => d.title[0]!.toLowerCase() + d.title.slice(1));
  if (further.length) summary.push(say`Installing it does more than copy its files: ${list(further.length > 3 ? [...further.slice(0, 2), count(further.length - 2, 'more thing')] : further)}.`);
  return {
    appKind: project.target.appKind, lanes: b.lanes, wires: b.wires(), paths, summary, checks: [...checks, ...buildChecks(ix, parts)], questions: questionsFor(ix, parts, paths), places: b.places, borrowing, phone, sees, asksFor, installing,
  };
}

/** Questions with this app's own names in them; each has evidence behind it. */
function questionsFor(ix: ProjectIndex, parts: PartIndex, paths: Anatomy['paths']): string[] {
  const kind = ix.project.target.appKind;
  const own = (id: string) => parts.partOf.get(id)?.owner === null;
  const out = ['How is this app put together?'];
  if (kind === 'android' && ix.reader !== 'REA') out.push('Does it have ads or trackers?', 'What does it do with the camera, the microphone and the location?');
  // Android's paths are named for what they show, so the page offers them by themselves.
  const path = paths.find((p) => p.code && kind !== 'android');
  if (kind === 'extension') out.push('What can it see of the websites I visit?');
  if (kind === 'editor-extension') out.push('What can it do with my computer?');
  if (kind === 'npm-package') out.push(...(ix.project.npm?.installs.length ? ['What happens when I install it?'] : []), 'What can it do with my computer?');
  if (path && kind === 'electron') out.push(`What happens when the page ${path.title.endsWith('()') ? 'calls' : 'sends'} ${path.title}?`);
  else if (path && kind === 'extension') out.push(`What happens when it sends ${path.title}?`);
  else if (path) out.push(`What does ${path.title} do?`);
  if (ix.project.installer?.acts.length) out.push('What does installing it do to the computer?');
  const addresses = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e));
  if (addresses.length) out.push('Which servers does it mention, and from which code?');
  if (nodesOf(ix, 'android-permission').length || nodesOf(ix, 'browser-permission').length) out.push('Why might it need the permissions it asks for?');
  if (nodesOf(ix, 'window').length) out.push('How are its windows set up?');
  if (nodesOf(ix, 'storage').length) out.push('What does it store, and which code writes it?');
  const addon = nodesOf(ix, 'native-addon').find((n) => own(n.id) && knownPurpose(displayName(n)) !== null);
  if (addon) out.push(`What is ${displayName(addon)} likely to be for?`);
  if (kind === 'native') out.push('What does it do with files and the network?');
  if (kind === 'dotnet') out.push('Which of its methods touch files or the network?');
  if (kind === 'web' && nodesOf(ix, 'external-module').length) out.push('Which libraries is this page built with?');
  return [...new Set(out)].slice(0, kind === 'android' ? 6 : 5);
}
