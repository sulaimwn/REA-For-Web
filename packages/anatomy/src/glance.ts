// What one of many extensions can do, in the few words that fit on a line of a list with all that somebody has. For a
// browser's the manifest says how far each may go. For an editor's nothing does: they may do everything, so there it's
// about when each of them runs. Reading their code adds what it was seen to do.
import { BRINGS, startOf } from './names/editor.js';
import { siteOf } from './names/extension.js';
import { readableName } from './text.js';
import { capital, count, list, plainText } from './words.js';

interface Named { name: string | null; version: string | null }
/** As much of a browser extension's manifest as this looks at. */
export interface Asks extends Named {
  generation: number;
  isForFirefox: boolean;
  content: { scripts: readonly string[]; matches: readonly string[] }[];
  permissions: { name: string; isOptional: boolean }[];
  /** Websites, as patterns. */
  hosts: { name: string; isOptional: boolean }[];
}
/** The same for one of a code editor. */
export interface EditorAsks extends Named { starts: readonly string[]; main: string | null; browser: string | null; brings: { kind: string; names: readonly string[] }[] }
/** The same for a package for npm. */
export interface PackageAsks extends Named { installs: readonly { command: string }[]; /** The name that npm put it under, where the package calls itself something else. */ as?: string }
type AnyAsks = Asks | EditorAsks | PackageAsks;
const isEditors = (asks: AnyAsks): asks is EditorAsks => 'starts' in asks;
const isPackages = (asks: AnyAsks): asks is PackageAsks => 'installs' in asks;

/** What was found in the code of one, the way its map's own checks have it: undefined before that's read, and null when it couldn't be. */
export type Seen = readonly { id: string; short?: string | undefined; fact?: string | undefined }[] | null | undefined;
export type Reach = 'none' | 'asked' | 'some' | 'every' | 'always' | 'needed' | 'nothing' | 'installs' | 'used';
export interface Glance {
  /** Which websites it can read and change: none, the one where it's used, some, or every one. In an editor: whether it always runs, when it's needed, or has nothing to run. */
  reach: Reach;
  /** Which websites or what else that is, as a sentence. */
  on: string | null;
  /** To finish "It can also …", what says the most about it first. */
  also: string[];
  /** Whole sentences that come after. */
  more: string[];
}
/** Each kind of reach, the furthest first, and what's said of one and of several that have it. */
const TITLES: [reach: Reach, one: string, many: string][] = [
  ['every', 'can read and change every website you open', 'can read and change every website you open'], ['some', 'can read and change some websites', 'can read and change some websites'],
  ['asked', 'can read and change only the page you use it on', 'can read and change only the page you use them on'], ['none', 'can’t read any website', 'can’t read any website'],
  ['always', 'starts with the editor', 'start with the editor'], ['needed', 'starts when it’s needed', 'start when they’re needed'], ['nothing', 'has no code that runs', 'have no code that runs'],
  ['installs', 'runs something when it’s installed', 'run something when they’re installed'], ['used', 'runs only when something uses it', 'run only when something uses them'],
];

/** Found in the code of a browser's extension, by the ids that the map's own checks have. */
const SEEN: [id: string, does: string][] = [
  ['passwords', 'look for password fields'], ['keys', 'notice what you type'], ['visits', 'contact a server when you open a page'],
];
/** What it asks the browser for. Whatever most of them ask for says nothing about one of them, so that isn't here. */
const ALLOWED: [name: string, does: string][] = [
  ['debugger', 'take over tabs'], ['proxy', 'send what the browser loads through another server'], ['cookies', 'read cookies'], ['history', 'read your browsing history'],
  ['nativeMessaging', 'talk to a program on your computer'], ['management', 'switch off other extensions'], ['webRequestBlocking', 'change what pages load'], ['webRequest', 'watch what pages load'],
  ['clipboardRead', 'read what you’ve copied'], ['geolocation', 'find out where you are'], ['audioCapture', 'use the microphone'], ['videoCapture', 'use the camera'], ['desktopCapture', 'record the screen'],
  ['tabCapture', 'record tabs'], ['pageCapture', 'save whole pages'], ['identity.email', 'see the address of your account'], ['bookmarks', 'read your bookmarks'], ['topSites', 'see which websites you visit most'],
  ['sessions', 'see tabs that you closed'], ['browsingData', 'delete browsing data'], ['privacy', 'change privacy settings'], ['contentSettings', 'change what websites may do'], ['downloads.open', 'open downloaded files'],
  ['userScripts', 'run scripts that you give it'], ['background', 'keep the browser running'], ['enterprise.deviceAttributes', 'read which of a company’s computers this is'],
];
/** What a list is of. */
export type Kind = 'browser' | 'editor' | 'package';
/** The same for all of them together: those of a browser, those of an editor, and packages for npm. */
const TOLD: Record<Kind, [id: string, one: string, many: string][]> = {
  package: [['downloads', 'can download a script and run it', 'can download a script and run it'], ['scrambled', 'hides what some of its code does', 'hide what some of their code does'], ['environment', 'collects all environment variables', 'collect all environment variables'],
    ['secret-places', 'names places where keys are kept', 'name places where keys are kept'], ['home', 'contacts a server as soon as it’s loaded', 'contact a server as soon as they’re loaded'], ['programs', 'can start other programs', 'can start other programs'], ['eval', 'runs text as code', 'run text as code'], ['compiled', 'brings compiled programs along', 'bring compiled programs along'],
    ['alias', 'calls itself something else', 'call themselves something else'], ['elsewhere', 'needs something that doesn’t come from npm’s registry', 'need something that doesn’t come from npm’s registry'], ['unread', 'wasn’t read in full', 'weren’t read in full']],
  browser: [['passwords', 'looks for password fields', 'look for password fields'], ['keys', 'notices what you type', 'notice what you type'], ['visits', 'can contact a server when you open a page', 'can contact a server when you open a page']],
  editor: [['programs', 'can start other programs', 'can start other programs'], ['downloads', 'can download a script and run it', 'can download a script and run it'], ['secret-places', 'names places where keys are kept', 'name places where keys are kept'],
    ['visits', 'can contact a server while you work', 'can contact a server while you work'], ['keys', 'sees what you type', 'see what you type'], ['copied', 'can read what you’ve copied', 'can read what you’ve copied']],
};
/** Checks of an editor's extension that the list says in another way, or that say little about one of many. */
const LEFT_OUT = new Set(['always', 'untrusted']);

function browserGlance({ generation, isForFirefox, content, permissions, hosts }: Asks, seen: Seen): Glance {
  const has = (id: string) => seen?.some((s) => s.id === id) ?? false;
  const asked = new Set(permissions.filter((p) => !p.isOptional).map((p) => p.name));
  // A style changes how a page looks. It takes a script to read one.
  const sites = [...new Map([...content.filter((c) => c.scripts.length).flatMap((c) => c.matches), ...hosts.filter((h) => !h.isOptional).map((h) => h.name)].map(siteOf).filter((s) => !s.isFiles).map((s) => [s.name, s])).values()];
  const reach = sites.some((s) => s.isAll) ? 'every' : sites.length ? 'some' : asked.has('activeTab') ? 'asked' : 'none';
  const isLater = reach !== 'every' && hosts.some((h) => h.isOptional && siteOf(h.name).isAll);
  return {
    reach, on: reach === 'some' ? `On ${plainText(list(sites.map((s) => readableName(s.name)), 2))}.` : null,
    also: [
      ...SEEN.filter(([id]) => has(id)).map(([, does]) => does),
      // Whoever reads every page knows that anyway.
      ...(reach !== 'every' && (asked.has('tabs') || asked.has('webNavigation')) ? ['see which pages you open'] : []),
      ...ALLOWED.filter(([name]) => asked.has(name)).map(([, does]) => does),
      ...(isLater ? ['ask to read every website'] : []),
    ],
    more: [...(has('updates') ? ['Its updates come from outside the store.'] : []), ...(generation < 3 && !isForFirefox ? ['Chrome no longer runs it.'] : [])],
  };
}
function editorGlance({ starts, main, browser, brings }: EditorAsks, seen: Seen): Glance {
  const reach = main === null && browser === null ? 'nothing' : starts.some((s) => startOf(s)?.always) ? 'always' : 'needed';
  const brought = brings.flatMap(({ kind, names }) => { const words = Object.hasOwn(BRINGS, kind) ? BRINGS[kind] : undefined; return words && names.length ? [count(names.length, words[0], words[1])] : []; });
  return { reach, on: reach === 'nothing' && brought.length ? `Brings ${plainText(list(brought, 4))}.` : null, also: (seen ?? []).flatMap((s) => (s.short === undefined || LEFT_OUT.has(s.id) ? [] : [s.short])), more: (seen ?? []).flatMap((s) => (s.fact === undefined ? [] : [s.fact])) };
}
function packageGlance({ installs, as, name }: PackageAsks, seen: Seen): Glance {
  const read = seen?.find((s) => s.id === 'installs')?.fact;
  return {
    reach: installs.length ? 'installs' : 'used', on: read ?? (installs.length ? `When it’s installed it runs ${plainText(list(installs.map((i) => readableName(i.command)), 3))}.` : null),
    also: (seen ?? []).flatMap((s) => (s.short === undefined ? [] : [s.short])), more: [...(as ? [`It calls itself ${readableName(name ?? 'nothing')}.`] : []), ...(seen ?? []).flatMap((s) => (s.fact === undefined || s.id === 'installs' || s.id === 'alias' ? [] : [s.fact]))],
  };
}
/** `seen`: what was found in its code, once that's read. */
export const glanceAt = (asks: AnyAsks, seen?: Seen): Glance => (isEditors(asks) ? editorGlance(asks, seen) : isPackages(asks) ? packageGlance(asks, seen) : browserGlance(asks, seen));

export interface Group<T> { reach: Reach; title: string; all: T[] }
/** All of them by how far they get, those that ask for more first. What's found in their code later doesn't move them. */
export function groupsOf<T extends { asks: AnyAsks }>(all: readonly T[]): Group<T>[] {
  const known = all.map((one) => ({ one, ...glanceAt(one.asks) })).sort((x, y) => y.also.length - x.also.length);
  return TITLES.flatMap(([reach, one, many]) => { const group = known.filter((x) => x.reach === reach).map((x) => x.one); return group.length ? [{ reach, title: capital(count(group.length, one, many)), all: group }] : []; });
}

export interface Line { name: string; version: string; on: string | null; can: string | null; plain: string | null; more: string[] }
/** A project has hundreds of packages that do nothing worth a line, and dozens with nothing but the compiled part of another one. */
export const isQuiet = (asks: AnyAsks, seen: Seen): boolean => isPackages(asks) && !asks.installs.length && Boolean(seen) && seen!.every((s) => s.id === 'compiled' || (s.short === undefined && s.fact === undefined));
/** What's said of all that are quiet together. `all`: how many are listed with them. */
export function quietWords(quiet: readonly Seen[], all: number): string | null {
  if (!quiet.length) return null;
  const compiled = quiet.filter((s) => s?.some((x) => x.id === 'compiled')).length;
  return `Nothing stands out in ${quiet.length === all ? 'any of them' : `the other ${quiet.length === 1 ? 'one' : quiet.length.toLocaleString('en-US')}`}${compiled ? `, but ${count(compiled, 'brings', 'bring')} compiled programs along` : ''}.`;
}
/** The line of one of them. `can`: what about it stands out. `plain`: that nothing does, once its code is read. `more`: whole sentences that come after. */
export function lineOf(asks: AnyAsks, seen: Seen): Line {
  const { reach, on, also, more } = glanceAt(asks, seen);
  return { plain: seen && !also.length && !more.length && reach !== 'nothing' ? 'Nothing else stands out.' : null, name: readableName((isPackages(asks) ? asks.as : undefined) ?? asks.name ?? 'An extension without a name'), version: readableName(asks.version ?? ''), on, can: also.length ? `Can ${plainText(list(also, 9))}.` : null, more: [...more, ...(seen === null ? ['Its code couldn’t be read.'] : [])] };
}

/** What reading their code brought to light. */
export function toldOf(all: readonly Seen[], of: Kind): string {
  const told = TOLD[of].flatMap(([id, one, many]) => { const n = all.filter((seen) => seen?.some((s) => s.id === id)).length; return n ? [count(n, one, many)] : []; });
  return told.length ? `Their code was read as well: ${plainText(list(told, 6))}.` : 'Their code was read as well, and nothing in it stands out.';
}
/** For whoever looks at all of that. */
export const NO_HARM: Record<Kind, string> = {
  package: 'None of this means that a package does harm. Many get their compiled part when they’re installed, and tools have to start other programs. npm 12 and later run nothing of it when it’s installed, until you allow that for each: npm approve-scripts and its name.',
  browser: 'None of this means that an extension does harm. An ad blocker has to see every page, and shortcuts need to know which keys you press.',
  editor: 'Nothing limits what an extension of a code editor may do: it has all of your rights. None of this means that one does harm. Tools for a language have to start its programs, and whatever completes code sees what you type.',
};
/** Which kind of list one is in. */
export const kindOf = (asks: AnyAsks): Kind => (isEditors(asks) ? 'editor' : isPackages(asks) ? 'package' : 'browser');
