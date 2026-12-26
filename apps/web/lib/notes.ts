// The analyzer repeats some notes once per file, hundreds of times over. This says each once, with a count, and puts
// the ones people see first into plain words.
import { upTo } from '@rea-studio/anatomy';

export interface NoteGroup {
  /** The note as REA wrote it; for a group, the first of them. */
  text: string;
  /** How many notes say the same thing about different files or numbers. */
  count: number;
}

const shapeOf = (note: string) => note
  .replace(/[^\s:;,'"()]+\.(?:[cm]?js|[cm]?ts|jsx|tsx|node|json|map|html?|css)\b/giu, '¶')
  .replace(/\d[\d.,]*/gu, '#');

export function groupNotes(notes: readonly string[]): NoteGroup[] {
  const groups = new Map<string, NoteGroup>();
  for (const text of notes) {
    const shape = shapeOf(text);
    const known = groups.get(shape);
    if (known) known.count++;
    else groups.set(shape, { text, count: 1 });
  }
  return [...groups.values()];
}

const REASONS: [RegExp, string][] = [
  [/semantic analysis of .* was not started|semantic graph .* exceeds/iu, 'Read, but not in depth: REA had used up its room for detail'],
  [/exceeds? the parent's (?:remaining )?result budget/iu, 'REA ran out of room before it could record how these are joined up'],
  [/exhausted its heap|out of memory/iu, 'REA ran out of memory on these'],
  [/timed? ?out|deadline/iu, 'REA ran out of time on these'],
];

const n = (v: string) => Number(v.replaceAll(',', '')).toLocaleString('en-US');
const one = (v: string, single: string, many: string) => (n(v) === '1' ? single : `${n(v)} ${many}`);
const names = (list: string, max = 5) => {
  const all = list.split(/,\s*/u);
  return all.length > max + 1 ? `${all.slice(0, max).join(', ')} and ${all.length - max} more` : all.join(', ');
};
const ROLES: Record<string, [string, string]> = { main: ['One main process.', 'main processes.'], preload: ['One preload script.', 'preload scripts.'], renderer: ['One page.', 'pages.'], utility: ['One helper process.', 'helper processes.'] };
/** The adapter writes its notes for people who work on this site. These say the same to everyone else. */
const NOTES: [RegExp, (...parts: string[]) => string][] = [
  [/^None found\./u, () => 'None found, though there may still be some.'],
  [/^([\d,]+) declared exported\b/u, (a) => `${one(a!, 'One is', 'are')} open to other apps, though some may ask for a permission first.`],
  [/^Launcher: (.+)$/u, (a) => `The icon on the home screen opens ${a}.`],
  [/^minSdk (\d+), targetSdk (\d+)$/u, (a, b) => `Runs on ${upTo(Number(a))!.slice(6)} and newer. Made with ${upTo(Number(b))!.slice(6)} in mind.`],
  [/^Read from REA’s decompiled Java/u, () => 'This site worked these out from REA’s readable copy of the code, so they’re guesses.'],
  [/^([\d,]+) app classes inspected/u, (a) => `${one(a!, 'One of the app’s own classes was', 'of the app’s own classes were')} read. Those of its libraries are left out.`],
  [/^JADX lists ([\d,]+) more classes under/u, (a) => `${one(a!, 'One more class has', 'more classes have')} lost ${n(a!) === '1' ? 'its place and often its name' : 'their places and often their names'}, as happens when code is packed small. The map leaves ${n(a!) === '1' ? 'it' : 'them'} out.`],
  [/^([\d,]+) without a decompiled body/u, (a) => `REA couldn’t turn ${one(a!, 'one', 'of them')} back into readable code.`],
  [/^([\d,]+) with bytecode only/u, (a) => `${one(a!, 'One was', 'were')} read only as the phone’s own instructions.`],
  [/^([\d,]+) proven empty initializers/u, (a) => `${one(a!, 'One that the compiler probably made is', 'that the compiler probably made are')} left out.`],
  [/^([\d,]+) have compiler-style names/u, (a) => `${one(a!, 'One was', 'were')} probably made by the compiler, judging by the name.`],
  [/^([\d,]+) files? lost relationship details/u, (a) => `There was no room left for ${one(a!, 'one file', 'files')}, so ${n(a!) === '1' ? 'its' : 'their'} links are missing.`],
  [/^([\d,]+) (main|preload|renderer|utility)$/u, (a, b) => one(a!, ...ROLES[b!]!)],
  [/^([\d,]+) IPC operations? uses? dynamic channel names?/u, (a) => `${one(a!, 'One message has a name', 'messages have names')} that the app puts together while it runs.`],
  [/^([\d,]+) of ([\d,]+) renderer messages? paired/u, (a, b) => (a === b ? `The code that answers ${n(a!) === '1' ? 'the one message' : `all ${n(a!)} messages`} that pages send was found.` : `The code that answers was found for ${n(a!) === '0' ? 'none' : n(a!)} of the ${n(b!)} messages that pages send.`)],
  [/^([\d,]+) read by Studio in the app’s own code/u, (a) => `This site found ${n(a!) === '1' ? 'one of them' : `${n(a!)} of them`} by reading the app’s own code, where REA stops.`],
  [/^IPC operation counts and pairing above/u, () => 'These counts are from REA’s first pass over the whole app.'],
  [/^([\d,]+) looks? like (?:a )?real network endpoints?/u, (a) => (n(a!) === '0' ? 'By this site’s guess, none of them is a real address.' : `By this site’s guess, ${one(a!, 'one is a real address', 'are real addresses')}.`)],
  [/^([\d,]+) unlikely REA candidates?/u, (a) => `${one(a!, 'One more piece of text only looks', 'more pieces of text only look')} like an address. This site lists ${n(a!) === '1' ? 'it' : 'them'} last.`],
  [/^([\d,]+) source maps? referenced but not shipped/u, (a) => `${one(a!, 'One source map is', 'source maps are')} mentioned, but not in the app.`],
  [/^([\d,]+) imported modules? not found/u, (a) => `${one(a!, 'One module that it imports isn’t', 'modules that it imports aren’t')} in the app.`],
  [/^([\d,]+) named by symbols; the rest/u, (a) => `${one(a!, 'One kept its name', 'kept their names')}. The rest are called FUN_ and their address, because the program doesn’t hold their names.`],
  [/^Libraries: (.+)$/u, (a) => `From ${names(a!)}.`],
  [/^Recognized: (.+) \(code fingerprints\)$/u, (a) => `Recognised by what their code looks like: ${names(a!)}.`],
  [/^([\d,]+) declared as calls into native code/u, (a) => `${one(a!, 'One hands', 'hand')} over to code outside .NET.`],
  [/^REA proves the declarations only/u, () => 'The program says that it calls these. Nobody checked that the libraries have them.'],
  [/^Methods outside the app that its code calls/u, () => 'Methods of other libraries that its code calls.'],
  [/^URLs found as strings in the program/u, () => 'Found as pieces of text in the program.'],
  [/^Registry paths and data-file names found as strings/u, () => 'Registry paths and file names, found as pieces of text.'],
  [/^Imported symbols; providing libraries are not recorded/u, () => 'The program names each function, but not the library it comes from.'],
];

/** One of the adapter's notes in plain words. A note this doesn't know stays as it is. */
export function plainNote(note: string): string {
  for (const [pattern, say] of NOTES) {
    const m = pattern.exec(note);
    if (m) return say(...m.slice(1));
  }
  return note;
}

/** Why REA couldn't read something. Reasons it gives often are put in plain words; others stay as REA wrote them. */
export const reasonWords = (message: string | null | undefined): string => (message ? REASONS.find(([p]) => p.test(message))?.[1] ?? message : 'REA didn’t give a reason');
