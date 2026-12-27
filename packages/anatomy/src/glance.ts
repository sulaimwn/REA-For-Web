// What one of many browser extensions can do, in the few words that fit on a line of a list with all that somebody has.
// The manifest says how far it may go, and that's there at once. Reading its code adds what it was seen to do.
import { siteOf } from './names/extension.js';
import { readableName } from './text.js';
import { capital, count, list, plainText } from './words.js';

/** As much of a manifest as this looks at. */
export interface Asks {
  name: string | null;
  version: string | null;
  generation: number;
  isForFirefox: boolean;
  content: { scripts: readonly string[]; matches: readonly string[] }[];
  permissions: { name: string; isOptional: boolean }[];
  /** Websites, as patterns. */
  hosts: { name: string; isOptional: boolean }[];
}
export interface Glance {
  /** Which websites it can read and change: none, the one where it's used, some, or every one. */
  reach: 'none' | 'asked' | 'some' | 'every';
  /** The same for people, to finish "It can read …". */
  reads: string;
  /** To finish "It can also …", what says the most about it first. */
  also: string[];
  /** The browser that it's in no longer runs it. */
  isOff: boolean;
}
/** Each kind of reach, the furthest first, and what's said of one and of several that have it. */
const TITLES: [reach: Glance['reach'], one: string, many: string][] = [
  ['every', 'can read and change every website you open', 'can read and change every website you open'], ['some', 'can read and change some websites', 'can read and change some websites'],
  ['asked', 'can read and change only the page you use it on', 'can read and change only the page you use them on'], ['none', 'can’t read any website', 'can’t read any website'],
];

/** Found in its code, by the ids that the map's own checks have. */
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

/** The same for all of them together. */
const TOLD: [id: string, one: string, many: string][] = [
  ['passwords', 'looks for password fields', 'look for password fields'], ['keys', 'notices what you type', 'notice what you type'], ['visits', 'can contact a server when you open a page', 'can contact a server when you open a page'],
];

/** `seen`: the ids of what was found in its code, once that's read. */
export function glanceAt({ generation, isForFirefox, content, permissions, hosts }: Asks, seen: readonly string[] = []): Glance {
  const asked = new Set(permissions.filter((p) => !p.isOptional).map((p) => p.name));
  // A style changes how a page looks. It takes a script to read one.
  const sites = [...new Map([...content.filter((c) => c.scripts.length).flatMap((c) => c.matches), ...hosts.filter((h) => !h.isOptional).map((h) => h.name)].map(siteOf).filter((s) => !s.isFiles).map((s) => [s.name, s])).values()];
  const reach = sites.some((s) => s.isAll) ? 'every' : sites.length ? 'some' : asked.has('activeTab') ? 'asked' : 'none';
  const isLater = reach !== 'every' && hosts.some((h) => h.isOptional && siteOf(h.name).isAll);
  return {
    reach,
    reads: { every: 'Every website', some: plainText(list(sites.map((s) => readableName(s.name)), 2)), asked: 'The page you use it on', none: 'No website' }[reach],
    also: [
      ...SEEN.filter(([id]) => seen.includes(id)).map(([, does]) => does),
      // Whoever reads every page knows that anyway.
      ...(reach !== 'every' && (asked.has('tabs') || asked.has('webNavigation')) ? ['see which pages you open'] : []),
      ...ALLOWED.filter(([name]) => asked.has(name)).map(([, does]) => does),
      ...(isLater ? ['ask to read every website'] : []),
    ],
    isOff: generation < 3 && !isForFirefox,
  };
}

export interface Group<T> { reach: Glance['reach']; title: string; all: T[] }
/** All of them by how far they get, those that ask for more first. What's found in their code later doesn't move them. */
export function groupsOf<T extends { asks: Asks }>(all: readonly T[]): Group<T>[] {
  const known = all.map((one) => ({ one, ...glanceAt(one.asks) })).sort((x, y) => y.also.length - x.also.length);
  return TITLES.flatMap(([reach, one, many]) => { const group = known.filter((x) => x.reach === reach).map((x) => x.one); return group.length ? [{ reach, title: capital(count(group.length, one, many)), all: group }] : []; });
}

/** What was found in the code of one: undefined before that's read, and null when it couldn't be. */
export type Seen = readonly string[] | null | undefined;
/** The line of one of them. `can`: null when nothing about it stands out. `more`: whole sentences that come after. */
export function lineOf(asks: Asks, seen: Seen): { name: string; version: string; on: string | null; can: string | null; more: string[] } {
  const { reach, reads, also, isOff } = glanceAt(asks, seen ?? []);
  return { name: readableName(asks.name ?? 'An extension without a name'), version: readableName(asks.version ?? ''), on: reach === 'some' ? `On ${reads}.` : null, can: also.length ? `Can ${plainText(list(also, 9))}.` : null, more: [...(seen?.includes('updates') ? ['Its updates come from outside the store.'] : []), ...(isOff ? ['Chrome no longer runs it.'] : []), ...(seen === null ? ['Its code couldn’t be read.'] : [])] };
}

/** What reading their code brought to light. */
export function toldOf(all: readonly Seen[]): string {
  const told = TOLD.flatMap(([id, one, many]) => { const n = all.filter((seen) => seen?.includes(id)).length; return n ? [count(n, one, many)] : []; });
  return told.length ? `Their code was read as well: ${plainText(list(told))}.` : 'Their code was read as well, and nothing in it stands out.';
}
/** For whoever looks at all of that. */
export const NO_HARM = 'None of this means that an extension does harm. An ad blocker has to see every page, and shortcuts need to know which keys you press.';
