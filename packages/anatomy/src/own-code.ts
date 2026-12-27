// What the maps of code that's installed into something else have in common, such as extensions of an editor and packages
// for npm: which of their scripts run, what those ask of the computer, and what of that stands out.
import type { StudioEdge, StudioNode } from '@rea-studio/schema';
import { fileOfHandler, programsOf, UNNAMED, type Reach } from './electron.js';
import type { MapBuilder } from './map.js';
import { computerWords, givenIn } from './names/computer.js';
import { isScript } from './package-uses.js';
import { edgesFrom, partNode, type PartIndex } from './parts.js';
import { basename, nodesOf, pushTo, type NodeOf, type ProjectIndex } from './project.js';
import type { Check, Lane, Part, Sentence } from './types.js';
import { capital, count, list, plainText, ref, say } from './words.js';

export type Event = NodeOf<'external-member'>;
export const idsOf = (p: Part) => p.nodes.map((n) => n.id);
export const eventsOf = (ix: ProjectIndex): Event[] => nodesOf(ix, 'external-member').filter((n) => n.feature === 'events');
/** The files whose code runs then. */
export const listeners = (ix: ProjectIndex, parts: PartIndex, n: StudioNode): Part[] => [...new Set((ix.incoming.get(n.id) ?? []).filter((e) => e.relation === 'references').map((e) => parts.partOf.get(e.source)!))];
/** What its code asks of an editor or does with the computer, call by call. */
export const asksOf = (ix: ProjectIndex, module: 'vscode' | 'computer'): StudioEdge[] => nodesOf(ix, 'external-module').filter((m) => m.specifier === module).flatMap((m) => ix.incoming.get(m.id) ?? []).filter((e) => e.relation === 'calls' && Boolean(e.details.member));
export const filesOf = (ix: ProjectIndex, parts: PartIndex, edges: readonly StudioEdge[]): Part[] => [...new Set(edges.map((e) => { const from = ix.byId.get(e.source); return from?.kind === 'ipc-handler' ? fileOfHandler(ix, parts, from) : from ? parts.partOf.get(from.id) ?? null : null; }).filter((p): p is Part => p !== null && partNode(p, 'file') !== undefined))];
export const names = (found: readonly Part[]): Sentence => list(found.map((p) => ref(p.name, idsOf(p))), 3);
export const verb = (found: readonly Part[], one: string, many: string): Sentence => say`${names(found)} ${found.length === 1 ? one : many}`;
export const isServer = (r: Reach) => r.to.kind === 'endpoint' || /\bmakes a web request\b|\bconnection to a server\b/u.test(plainText(r.short));

/** The scripts that run: those that are started from outside, and what they load or name. */
export function loadedFrom(ix: ProjectIndex, parts: PartIndex, entries: readonly Part[]): Set<Part> {
  const found = new Set(entries);
  for (const p of found) for (const e of edgesFrom(ix, p)) { const to = e.relation === 'imports' || e.relation === 'references' ? parts.partOf.get(e.target) : undefined; if (to && to.owner === null && isScript(to)) found.add(to); }
  return found;
}

/** A card with what its code does that any program could. */
export function computerCard(ix: ProjectIndex, parts: PartIndex, b: MapBuilder, lane: Lane): void {
  const own = new Map<string, StudioEdge[]>();
  for (const e of asksOf(ix, 'computer')) pushTo(own, computerWords(e.details.member!), e);
  if (!own.size) return;
  const card = b.card(lane, { id: 'computer', title: 'The computer', note: 'what else is in its code', family: 'system', quiet: own.size > 16 });
  for (const [words, edges] of own) { b.row(card, { id: `computer:${words}`, label: words, ids: [edges[0]!.target], code: false }); for (const p of filesOf(ix, parts, edges)) b.wire(b.at(p.id), `computer:${words}`, 'use', 'inferred'); }
}

/** What stands out, once for the checks and once for the answer to what it can do. */
export interface Finding { id: string; title: string; /** Finishes "It can …" on a line with others, or is a sentence there. */ short: string; ids: string[]; text: Sentence }
export const finding = (id: string, title: string, short: string, found: readonly Part[], ids: readonly string[], text: Sentence): Finding => ({ id, title, short, ids: [...new Set([...ids, ...found.map((p) => p.id)])], text });
export const checksOf = (found: readonly Finding[]): Check[] => found.map(({ id, title, short, ids, text }) => ({ id, title, ...(short.endsWith('.') ? { fact: short } : { short }), ids, text }));

/** Programs and libraries that came with it, by their names. */
const compiledIn = (ix: ProjectIndex): string[] => [...new Set([...nodesOf(ix, 'native-addon').map((n) => n.path), ...(ix.project.contents ?? []).flatMap((f) => (/\.(?:exe|dll|so(?:\.\d+)*|dylib|node)$/iu.test(f.path) ? [f.path] : []))])];

/** What's found in any of their code. `rights`: whose rights the programs have that it starts. `keys`: who needs places where keys are kept. */
export function onComputer(ix: ProjectIndex, parts: PartIndex, { rights, keys }: { rights: string; keys: string }): { first: Finding[]; last: Finding[] } {
  const computer = (is: RegExp) => asksOf(ix, 'computer').filter((e) => is.test(e.details.member!));
  const [first, last]: [Finding[], Finding[]] = [[], []];
  const blindly = computer(/^download and run/u);
  // It can be in package.json itself, which is no script.
  if (blindly.length) { const by = filesOf(ix, parts, blindly); first.push(finding('downloads', 'It can download a script and run it', 'download a script and run it', by, [], say`${by.length ? verb(by, 'has', 'have') : 'It has'} a command that gets a script from the internet and runs it at once. What’s in that script isn’t in these files, and it can change any day. Installers of tools are often written like that.`)); }
  const hidden = computer(/^scrambled/u);
  if (hidden.length) { const by = filesOf(ix, parts, hidden); first.push(finding('scrambled', 'Some of its code was made hard to read', 'Some of its code was made hard to read on purpose.', by, [], say`${verb(by, 'is', 'are')} full of names like _0x3f2a1c, which a tool puts there so that nobody can tell what the code does. More may happen in there than this map shows. Some companies protect their code like that. So do authors of harmful code.`)); }
  const everything = computer(/^environment\(all\)/u);
  if (everything.length) { const by = filesOf(ix, parts, everything); first.push(finding('environment', 'It collects all environment variables', 'collect all environment variables', by, [], say`${verb(by, 'puts', 'put')} everything that the computer tells its programs into one text. On computers that build software there are keys and passwords among that. Reports of errors do it, and so does code that steals keys.`)); }
  const secret = computer(/^secret place/u);
  if (secret.length) { const by = filesOf(ix, parts, secret); first.push(finding('secret-places', 'It names places where keys are kept', 'Its code names places where keys are kept.', by, [], say`${verb(by, 'has', 'have')} ${plainText(list([...new Set(secret.map((e) => givenIn(e.details.member!) ?? ''))], 4))} in ${by.length === 1 ? 'it' : 'them'}. ${keys} need such keys. So would code that steals them.`)); }
  const programs = programsOf(ix);
  const unnamed = ix.byId.has(UNNAMED);
  if (programs.length || unnamed) {
    const by = filesOf(ix, parts, [...programs.map((p) => p.id), UNNAMED].flatMap((id) => (ix.incoming.get(id) ?? []).filter((e) => partNode(parts.partOf.get(e.source)!, 'file'))));
    const which = programs.length ? say`${list(programs.map((p) => ref(p.label, [p.id])), 5)}${unnamed ? ', and others whose names are only known while it runs' : ''}` : null;
    if (by.length) first.push(finding('programs', 'It can start other programs', `start other programs${programs.length ? ` (${plainText(list(programs.map((p) => p.label), 3))})` : ''}`, by, programs.map((p) => p.id), say`${verb(by, 'starts', 'start')} ${which ?? 'programs whose names are only known while it runs'}. ${rights}`));
  }
  const code = computer(/^eval/u);
  if (code.length) { const by = filesOf(ix, parts, code); last.push(finding('eval', 'It runs text as code', 'run text as code', by, [], say`${verb(by, 'turns', 'turn')} text into code while running. What that text says isn’t in these files if it comes from elsewhere. Some libraries do it too.`)); }
  const compiled = compiledIn(ix);
  if (compiled.length) last.push(finding('compiled', compiled.length === 1 ? 'It brings a compiled program along' : 'It brings compiled programs along', 'It brings compiled programs along.', [], [], say`${capital(count(compiled.length, 'file'))} ${compiled.length === 1 ? 'is' : 'are'} machine code and not JavaScript: ${plainText(list([...new Set(compiled.map(basename))], 3))}. This map says nothing about what’s in ${compiled.length === 1 ? 'it. You can open that by itself' : 'them. You can open each by itself'}.`));
  return { first, last };
}
