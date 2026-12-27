// Settings and facts a reader may want to look at. Each one is something REA read in the app, with a plain
// explanation of what it means. None of them says the app is unsafe.
import { openParts, permissionMeaning } from './android-words.js';
import { abilitiesOf } from './machine.js';
import { packageUses } from './package-uses.js';
import type { PartIndex } from './parts.js';
import { basename, displayName, isUnlikelyEndpoint, nodesOf, onWindow, pushTo, spotIn, type NodeOf, type ProjectIndex } from './project.js';
import { importPurposes } from './purposes.js';
import { isLoader, isSystemLibrary } from './system-libraries.js';
import { table } from './tables.js';
import type { Check, Part, Sentence } from './types.js';
import { capital, count, list, ref, say } from './words.js';

const setting = (w: NodeOf<'window'>, name: string) => w.webPreferences.find((p) => p.name === name)?.value;

function windowChecks(ix: ProjectIndex, parts: PartIndex): Check[] {
  const found = new Map<string, { title: string; windows: NodeOf<'window'>[]; text: (at: Sentence, s: '' | 's') => Sentence }>();
  for (const w of nodesOf(ix, 'window')) {
    const add = (name: string, title: string, text: (at: Sentence, s: '' | 's') => Sentence) => { const known = found.get(name); if (known) known.windows.push(w); else found.set(name, { title, windows: [w], text }); };
    const set = (name: string) => ref(name, [w.id]);
    const node = setting(w, 'nodeIntegration');
    const isolation = setting(w, 'contextIsolation');
    if (node === true && isolation === false) add('node', 'A page can use Node.js', (at, s) => say`${at} turn${s} on ${set('nodeIntegration')} and turn${s} off ${set('contextIsolation')}. Code on the page can then read files and start programs.`);
    else if (node === true) add(`node-${String(isolation)}`, 'Node.js is on for a window', (at, s) => say`${at} turn${s} on ${set('nodeIntegration')}. ${isolation === true ? `${s ? "It" : "They"} also keep${s} context isolation on, which stops the page’s own scripts from using Node.js.` : 'Whether the page’s own scripts can use Node.js depends on context isolation, which isn’t set here. Electron 12 and later turn it on by default.'}`);
    if (isolation === false && node !== true) add('isolation', 'The page and preload script share one world', (at, s) => say`${at} turn${s} off ${set('contextIsolation')}, so code on the page can reach what the preload script set up.`);
    if (setting(w, 'sandbox') === false) add('sandbox', 'A window runs outside the sandbox', (at, s) => say`${at} turn${s} off ${set('sandbox')}. Electron 20 and later turn it on by default.`);
    if (setting(w, 'webSecurity') === false) add('websecurity', 'A window ignores the same-origin rule', (at, s) => say`${at} turn${s} off ${set('webSecurity')}, so ${s ? 'its' : 'their'} pages may read data from other sites.`);
    if (setting(w, 'allowRunningInsecureContent') === true) add('insecure', 'Secure pages may load insecure code', (at, s) => say`${at} turn${s} on ${set('allowRunningInsecureContent')}.`);
    if (setting(w, 'webviewTag') === true) add('webview', 'Pages may embed other sites', (at, s) => say`${at} turn${s} on ${set('webviewTag')}.`);
  }
  return [...found].map(([name, { title, windows, text }]) => {
    const places = windows.map((w) => { const owner = parts.partOf.get(w.id)!.owner; return say`${ref(spotIn(basename(w.sourcePath), w.evidence), [w.id])}${owner ? ` in the package ${owner}` : ''}`; });
    return { id: `${name}:${windows[0]!.id}`, title, text: text(say`The ${windows.length === 1 ? 'window' : 'windows'} opened at ${list(places, 3)}`, windows.length === 1 ? 's' : ''), ids: windows.map((w) => w.id) };
  });
}

/** Own files whose links REA had to leave out, starting with the ones the app runs from. Silence about them means nothing. */
function unreadChecks(ix: ProjectIndex, parts: PartIndex): Check[] {
  // Packages say that in a way of their own.
  if (ix.project.target.appKind === 'npm-package') return [];
  const weight = (p: Part) => (p.nodes.some((n) => n.kind === 'process' && n.role === 'main') ? 0 : p.nodes.some((n) => n.kind === 'process') ? 1 : (parts.incoming.get(p.id) ?? []).some((l) => l.verb === 'runs') ? 2 : 3);
  const files = [...new Set(nodesOf(ix, 'file').filter((f) => f.analysisIssue).map((f) => parts.partOf.get(f.id)!))].filter((p) => p.owner === null).sort((x, y) => weight(x) - weight(y));
  const central = files.filter((p) => weight(p) < 3);
  if (!central.length) return [];
  // Code that isn't JavaScript as we know it is another trouble than too much of it.
  const isOdd = (p: Part) => p.nodes.some((n) => n.kind === 'file' && n.analysisIssue?.category === 'syntax');
  const [odd, big] = [central.filter(isOdd), central.filter((p) => !isOdd(p))];
  const names = (found: Part[]) => list(found.map((p) => ref(p.name, [p.id])), 3);
  return [{ id: 'unread', title: 'Some of its main code wasn’t read in full', fact: 'Its main code is too big to be read here.', ids: central.map((p) => p.id), text: say`${capital(ix.reader)} ${big.length ? say`ran out of room on ${names(big)}` : ''}${big.length && odd.length ? ' and ' : ''}${odd.length ? say`couldn’t make sense of the code in ${names(odd)}` : ''}. What ${central.length === 1 ? 'it does' : 'they do'} may be missing from this map.` }];
}

/** Things an Electron app does that this map can't follow, or that open it up more than usual. */
function electronChecks(ix: ProjectIndex, parts: PartIndex): Check[] {
  const out: Check[] = [];
  const uses = packageUses(ix, parts);
  const remote = uses.get('@electron/remote');
  if (remote) out.push({ id: 'remote', title: 'Pages can reach the main process directly', ids: remote.by.map((p) => p.id), text: say`${list(remote.by.map((p) => ref(p.name, [p.id])), 3)} ${remote.by.length === 1 ? 'uses' : 'use'} ${ref('@electron/remote', remote.ids)}, which lets a page work with the main process’s objects without a message for each.` });
  const carriers = [...table('node').IPC_LIBRARIES].flatMap((name) => { const u = uses.get(name); return u ? [{ name, ...u }] : []; });
  if (carriers.length) out.push({ id: 'ipc-library', title: 'Some messages aren’t on this map', ids: carriers.flatMap((c) => c.by.map((p) => p.id)), text: say`Its own messages go through ${list(carriers.map((c) => ref(c.name, c.ids)), 2)}. ${capital(ix.reader)} can’t follow that package, so their names are missing here.` });
  for (const api of nodesOf(ix, 'bridge-api')) {
    const open = (ix.outgoing.get(api.id) ?? []).filter((e) => e.relation === 'sends' || e.relation === 'invokes').map((e) => ix.byId.get(e.target)).find((n) => n?.kind === 'ipc-channel' && n.channel === null);
    if (open && parts.partOf.get(api.id)!.owner === null) out.push({ id: `open-bridge:${api.id}`, title: 'A bridge function may send any message', ids: [api.id, open.id], text: say`${ref(onWindow(api.apiKey), [api.id])} has a function that sends a ${ref('message whose name isn’t fixed', [open.id], false)}. It’s worth checking that it only accepts names it knows.` });
  }
  const links = nodesOf(ix, 'link-scheme').filter((l) => l.scheme !== '' && l.roles?.includes('os-default-client') && parts.partOf.get(l.id)!.owner === null);
  if (links.length) out.push({ id: 'links', title: 'A link can open it', ids: links.map((l) => l.id), text: say`It registers itself for links that start with ${list(links.map((l) => ref(displayName(l), [l.id])), 3)}. Any website can offer such a link, so whatever comes after that part is input from outside.` });
  const sources = nodesOf(ix, 'source-file').filter((s) => s.contentAvailable && parts.partOf.get(s.id)!.owner === null);
  if (sources.length > 5) out.push({ id: 'sources', title: 'Its original source code is inside', ids: sources.slice(0, 200).map((s) => s.id), text: say`The app ships source maps that hold the code of ${ref(sources.length > 40 ? 'many of its files' : count(sources.length, 'file'), sources.slice(0, 200).map((s) => s.id), false)} as its authors wrote it.` });
  return out;
}

/** What functions a native program borrows let it do. Each is ordinary somewhere, and the text says where. */
const ABILITIES: Record<string, [title: string, text: string]> = {
  'starts-programs': ['It can start other programs', 'Many ordinary programs do.'],
  'other-programs-memory': ['It can read or change another program’s memory', 'Debuggers and profilers do this, and so do programs that inject code.'],
  'installs-service': ['It can install a Windows service', 'A service keeps running in the background, even when nobody is signed in.'],
  listens: ['It can accept connections from other computers', 'Servers do this, and so do tools that sync or share.'],
  'keyboard-hooks': ['It can watch keys or the mouse outside its own window', 'Games and shortcut tools use this, and so do key loggers.'],
  'sends-input': ['It can press keys or move the mouse itself', 'Automation and accessibility tools do this.'],
  'saved-passwords': ['It can use passwords saved in the system', 'Apps that keep you signed in often do.'],
  'unlocks-data': ['It can unlock data that Windows locked for this user', 'Many apps lock data of their own that way. Browsers also keep saved passwords like that.'],
  'shuts-down': ['It can shut down or restart the computer', 'Installers and updaters do this.'],
};
function nativeChecks(ix: ProjectIndex): Check[] {
  const { notableFor } = table('native');
  const imports = nodesOf(ix, 'native-import');
  const purposes = importPurposes(imports);
  const by = new Map<string, NodeOf<'native-import'>[]>();
  for (const i of imports) if (!purposes.get(i.id)?.runtime) for (const id of notableFor(i.library, i.entryPoint)) pushTo(by, id, i);
  return Object.entries(ABILITIES).flatMap(([id, [title, text]]) => {
    const found = by.get(id);
    return found ? [{ id, title, ids: found.map((n) => n.id), text: say`It borrows ${list(found.map((n) => ref(displayName(n), [n.id])), 4)}. ${text}` }] : [];
  });
}

/** The same for machine code inside an app. What a program may well do by itself is worth a word when a web page's app brings it along. */
function insideChecks(ix: ProjectIndex): Check[] {
  const files = new Map(nodesOf(ix, 'native-addon').map((n) => [`${basename(n.path)} ${n.bytes}`, { n, can: abilitiesOf(n)?.can ?? [] }]));
  return Object.entries(ABILITIES).filter(([id]) => id !== 'starts-programs').flatMap(([id, [title, text]]) => {
    const found = [...files.values()].flatMap(({ n, can }) => { const a = can.find((x) => x.id === id); return a ? [{ n, a }] : []; });
    return found.length ? [{
      id: `inside-${id}`, title: title.replace(/^It can/u, 'Its machine code can'), ids: found.map(({ n }) => n.id),
      text: say`${list(found.map(({ n, a }) => say`${ref(basename(n.path), [n.id])} borrows ${ref(a.names[0]!, [n.id])}`), 3)}. ${text}`,
    }] : [];
  });
}

/** This computer, a home network, or a cloud's own: nothing sent there passes strangers on its way. */
const NEARBY = /^\w+:\/\/(?:(?:[\w-]+\.)*localhost|127\.|\[::1\]|0\.0\.0\.0|10\.\d|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.|[\w.-]+\.(?:internal|local|test)(?=[:/?#]|$))/iu;

export function buildChecks(ix: ProjectIndex, parts: PartIndex): Check[] {
  const kind = ix.project.target.appKind;
  const out = [...unreadChecks(ix, parts), ...windowChecks(ix, parts), ...(kind === 'electron' || kind === 'javascript' ? [...electronChecks(ix, parts), ...insideChecks(ix)] : []), ...(kind === 'native' ? nativeChecks(ix) : [])];
  if (kind === 'native') {
    const files = [...new Map(nodesOf(ix, 'native-import').filter((i) => isSystemLibrary(i.library) === false && !isLoader(i.library)).map((i) => [basename(i.library).toLowerCase(), i])).values()];
    if (files.length) out.push({ id: 'other-libraries', title: 'Part of it is in other files', ids: files.map((i) => i.id), text: say`It borrows functions from ${list(files.map((i) => ref(basename(i.library), [i.id])), 4)}, which ${files.length === 1 ? 'doesn’t' : 'don’t'} come with ${{ pe: 'Windows', macho: 'macOS' }[ix.project.target.format as string] ?? 'every system'}. ${capital(ix.reader)} hasn’t read ${files.length === 1 ? 'that file' : 'those files'} here.` });
  }
  if (kind === 'dotnet') {
    const odd = nodesOf(ix, 'native-import').filter((i) => i.library && !isSystemLibrary(i.library));
    if (odd.length) out.push({ id: 'other-dlls', title: 'Part of it is in other files', ids: odd.map((i) => i.id), text: say`It calls ${list(odd.map((i) => say`${ref(i.entryPoint, [i.id])} in ${ref(basename(i.library), [i.id])}`), 3)}. ${capital(ix.reader)} hasn’t read ${new Set(odd.map((i) => i.library.toLowerCase())).size === 1 ? 'that file' : 'those files'} here.` });
  }
  // Addresses the app opens itself for are links it recognizes, not places it sends things to.
  const opened = new Set(nodesOf(ix, 'android-component').flatMap((c) => c.opens ?? []));
  const plain = nodesOf(ix, 'endpoint').filter((e) => !isUnlikelyEndpoint(e) && parts.partOf.get(e.id)!.owner === null && /^(http|ws):\/\//iu.test(e.value) && !/^(http|ws):\/\/(www\.w3\.org|schemas\.)/iu.test(e.value) && !NEARBY.test(e.value) && !opened.has(/^\w+:\/\/[^/?#]*/u.exec(e.value)![0])
    // Names that stand for any address. `api.example.com` is what our own samples ask, so only the bare ones count.
    && !/^\w+:\/\/(?:www\.)?(?:example\.(?:com|org|net)|com|foo\.com|test\.com|yourdomain\.com)(?=[:/?#]|$)/iu.test(e.value));
  if (plain.length) out.push({ id: 'http', title: 'Addresses without encryption', ids: plain.map((e) => e.id), text: say`${list(plain.map((e) => ref(e.value, [e.id])), 3)} ${plain.length === 1 ? 'starts' : 'start'} with http:// rather than https://. If the app sends anything there, it could be read on the way.` });

  // Whoever wrote them: malware likes to name its parts after well-known libraries.
  // A part that asks its callers for a permission is only as open as that permission.
  const { free: components, guarded } = openParts(ix);
  const exported = [...components, ...guarded];
  const sure = components.every((c) => c.permission === null);
  const asks = guarded.length ? say` ${capital(count(guarded.length, components.length ? 'other part' : 'part'))} ${guarded.length === 1 ? 'asks' : 'ask'} the caller for a permission first: ${list(guarded.map((c) => ref(displayName(c), [c.id])), 3)}.` : '';
  if (components.length) out.push({ id: 'exported', title: 'Parts any app can open', ids: exported.map((c) => c.id), text: say`${capital(count(components.length, 'part'))} of this app ${components.length === 1 ? 'is' : 'are'} open to every other app on the phone: ${list(components.map((c) => ref(displayName(c), [c.id])), 4)}.${sure ? '' : ' The manifest may still ask callers for a permission.'}${asks}` });
  const strong = nodesOf(ix, 'android-permission').filter((p) => /\.(SYSTEM_ALERT_WINDOW|MANAGE_EXTERNAL_STORAGE|REQUEST_INSTALL_PACKAGES|PACKAGE_USAGE_STATS|QUERY_ALL_PACKAGES|ACCESS_BACKGROUND_LOCATION|READ_SMS|READ_CALL_LOG|WRITE_SETTINGS)$/u.test(p.name));
  if (strong.length) out.push({ id: 'permissions', title: 'Far-reaching permissions', ids: strong.map((p) => p.id), text: say`It asks for ${list(strong.map((p) => ref(permissionMeaning(p.name)?.label ?? displayName(p), [p.id], false)), 4)}. Few apps need ${strong.length === 1 ? 'this' : 'these'}.` });

  return out;
}
