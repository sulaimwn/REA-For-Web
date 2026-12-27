// Plain words for REA's vocabulary: what a part is, and how two parts relate.
import type { StudioEdge, StudioNode, StudioProject } from '@rea-studio/schema';
import type { Phrase, Ref, Sentence } from './types.js';

export const ref = (text: string, ids: readonly string[], code = true): Ref => ({ text, ids: [...ids], code });

/** Builds a sentence: say`It starts in ${ref(…)} and opens ${2} windows.` */
export function say(strings: TemplateStringsArray, ...values: (Phrase | Sentence | number | null)[]): Sentence {
  const out: Sentence = [];
  const add = (p: Phrase) => {
    if (p === '') return;
    const last = out.length - 1;
    if (typeof p === 'string' && typeof out[last] === 'string') out[last] = (out[last] as string) + p;
    else out.push(p);
  };
  strings.forEach((s, i) => {
    add(s);
    const v = values[i];
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) v.forEach(add);
    else add(typeof v === 'number' ? v.toLocaleString('en-US') : v);
  });
  return out;
}

/** A word for something an app or a map file names. Looked up plainly, the name `constructor` would give one of JavaScript's own functions. */
export const wordFor = <T>(words: Readonly<Record<string, T>>, name: string): T | undefined => (Object.hasOwn(words, name) ? words[name] : undefined);

/** `a, b and c`, or `a, b, c and 5 more` when there are more than `max`. */
export function list(items: readonly (Phrase | Sentence)[], max = 4, last: 'and' | 'or' = 'and'): Sentence {
  const shown = items.length > max + 1 ? items.slice(0, max) : items;
  const rest = items.length - shown.length;
  const out: Sentence = [];
  shown.forEach((item, i) => {
    if (i > 0) out.push(rest === 0 && i === shown.length - 1 ? ` ${last} ` : ', ');
    if (Array.isArray(item)) out.push(...item);
    else out.push(item);
  });
  if (rest > 0) out.push(` and ${rest.toLocaleString('en-US')} more`);
  return out;
}

/** What an app says it is. Nothing when that's only its name again, or a single word. */
export function inTheirWords({ name, about }: StudioProject['target']): Sentence[] {
  const words = about?.description?.trim().replace(/\.$/u, '') ?? '';
  const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  return !/\s/u.test(words) || [name, about?.productName ?? ''].some((n) => plain(n) === plain(words)) ? [] : [say`In its authors’ words: “${words}”.`];
}

const SMALL = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
/** `one window`, `12 windows`. */
export function count(n: number, one: string, many = `${one}s`): string {
  return `${SMALL[n] ?? n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
}
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const plainText = (s: Sentence): string => s.map((p) => (typeof p === 'string' ? p : p.text)).join('');

/** What a node is, in a word or two. */
export function typeName(n: StudioNode): string {
  switch (n.kind) {
    case 'process':
      if (n.mechanism.startsWith('editor:')) return 'Start file';
      // Those of a browser extension are named in its manifest, or opened with the browser's own functions.
      if (n.mechanism === 'manifest:background') return 'Background script';
      if (n.role === 'renderer' && /^(?:manifest:|call:\w+\.)/u.test(n.mechanism)) return 'Extension page';
      return { main: 'Main process', preload: 'Preload script', renderer: 'Page', utility: 'Helper process', 'content-script': 'Script for websites' }[n.role];
    case 'window': return 'Window';
    case 'bridge-api': return n.world === 'android-webview' ? 'WebView bridge' : 'Bridge';
    case 'ipc-channel': return n.isCommand ? 'Command' : 'Message';
    case 'ipc-handler': return n.isCommand ? 'What a command runs' : 'Message handler';
    case 'native-addon': return 'Native add-on';
    case 'endpoint': return n.endpointKind === 'route' ? 'Route' : 'Web address';
    case 'storage':
      return wordFor<string>({ 'local-storage': 'Saved setting', 'browser-storage': 'Saved setting', sqlite: 'Database', 'shared-preferences': 'Preferences file', file: 'File on disk', registry: 'Registry key' }, n.storageKind) ?? 'Saved data';
    case 'worker': return 'Worker';
    case 'link-scheme': return 'App link';
    case 'package': return n.path === '' ? 'Library' : 'Package';
    case 'file': return n.path === '' ? 'App' : n.fileKind === 'html' ? 'Page file' : 'File';
    case 'module': return n.bundler ? 'Bundled module' : 'File';
    case 'external-module': return isNodeBuiltin(n.specifier) ? 'Node.js module' : n.specifier === 'browser' ? 'The browser' : n.specifier === 'page' ? 'Website' : n.specifier === 'vscode' ? 'The editor' : n.specifier === 'computer' ? 'The computer' : n.specifier === 'web' ? 'Web request' : n.specifier.startsWith('program:') ? 'Program on the computer' : n.specifier.startsWith('extension:') ? 'Another extension' : 'Imported module';
    case 'bundle-chunk': return 'Bundle part';
    case 'source-file': return 'Original source file';
    case 'source-map': return 'Source map';
    case 'assembly': return '.NET program';
    case 'managed-type': return 'Class';
    case 'managed-method': return n.pinvoke ? 'Native method' : 'Method';
    case 'native-import': return 'System function';
    case 'external-member': return n.feature === undefined ? 'Library method' : n.feature === 'events' ? n.name.startsWith('call:') ? 'Function for other code' : n.name.startsWith('run:') ? 'Command' : n.name === 'load' ? 'The package itself' : /^(?:pre|post)?install$/u.test(n.name) ? 'Install script' : 'Event' : n.feature === 'handoffs' ? 'Request to other apps' : 'Android method';
    case 'native-function': return 'Function';
    case 'android-component':
      return { activity: 'Screen', service: 'Service', receiver: 'Receiver', provider: 'Data provider' }[n.componentType];
    case 'android-permission': return 'Permission';
    case 'browser-permission': return n.isHost ? 'Access to websites' : 'Permission';
    case 'analysis-gap': return 'Unread part';
  }
}

/** One sentence that explains a type to someone who has never met it. */
export const TYPE_MEANING: Record<string, string> = {
  'Main process': 'The program that starts the app. It opens windows and can use files, the network and the rest of the computer.',
  Page: 'A web page the app shows in a window.',
  'Helper process': 'A separate program the app starts for itself, for work it wants to keep apart from the rest.',
  'App link': 'A kind of address of its own, such as notes://, that the app registers. A click on one can open the app, or load something inside it.',
  'Preload script': 'Runs before a page loads and decides which app functions the page may call.',
  Window: 'A window the app opens.',
  Bridge: 'Functions a preload script hands to the page, so the page can ask the app to do things.',
  'WebView bridge': 'App methods that web pages inside the app can call from JavaScript.',
  'Background script': 'Works without being seen. The browser starts it when something happens that it waits for.',
  'Extension page': 'A page of the extension’s own. It may use whatever the extension may use, and websites can’t see into it.',
  'Script for websites': 'A script of the extension’s that runs in the pages of websites, and can read and change what’s on them.',
  'The browser': 'What the extension’s code asks of the browser itself.',
  Website: 'What the extension’s scripts do in the pages that they’re put into.',
  'Program on the computer': 'Another program on the computer, which this one starts or exchanges messages with.',
  'Start file': 'The file of the extension that the editor runs first. It works inside of the editor, with all of your rights.',
  Command: 'Something people can pick from the editor’s list of commands, a menu or a shortcut. Other code can start it, too.',
  'What a command runs': 'The code that runs when somebody picks the command.',
  'The editor': 'What the extension’s code asks of the editor that it’s in.',
  'Web request': 'The code asks a server for something. Which one is only known while it runs.',
  'The computer': 'Something in the extension’s code that any program could do.',
  'Another extension': 'An extension that this one sends messages to, by the name that browsers know it by.',
  'Access to websites': 'Websites that the extension may read and change.',
  Message: 'A named message from one part of the app to another.',
  'Message handler': 'The code that runs when a message arrives.',
  'Native add-on': 'Compiled code shipped with the app and loaded from JavaScript.',
  'Web address': 'An address in the code. The code mentions it; that doesn’t show a request was made.',
  Route: 'A path in the code that looks like part of a web address.',
  'Saved setting': 'A value that the app keeps under this name.',
  Database: 'A database file the app opens.',
  'Preferences file': 'Settings the app keeps on the device.',
  'File on disk': 'A file name found in the program.',
  'Registry key': 'A place in the Windows registry named in the program.',
  'Saved data': 'Something the app stores.',
  Worker: 'Code that runs in the background on its own thread.',
  Package: 'A package inside the app.',
  Library: 'Other people’s code that came with the app, in the same file.',
  App: 'The app as a whole.',
  File: 'A file shipped with the app.',
  'Page file': 'An HTML file shipped with the app.',
  'Bundled module': 'A module found inside a bundle.',
  'Node.js module': 'Part of Node.js, the runtime the app’s own code uses to reach the computer.',
  'Imported module': 'Something the code imports that isn’t a file in this app.',
  'Bundle part': 'One piece of a bundle made by a tool such as webpack or esbuild.',
  'Original source file': 'A source file named in a source map. The app ships a bundled version of it.',
  'Source map': 'Connects bundled code to the source files it came from.',
  '.NET program': 'The program file, compiled to .NET code.',
  Class: 'A class defined in the program.',
  Method: 'A method defined in the program.',
  'Native method': 'A .NET method that hands its work to a native library.',
  'System function': 'A function the program borrows from the operating system or a shared library.',
  'Library method': 'A method from .NET or another library that the program calls.',
  'Android method': 'A method of Android, of Java or of a library inside, that the app’s code calls.',
  Function: 'A function in the program, found by reading its machine code.',
  Screen: 'An activity: one screen of the app.',
  Service: 'Runs without a screen of its own.',
  Receiver: 'Wakes up when the system or another app announces something.',
  'Data provider': 'Hands out the app’s data to other parts of the app, or to other apps.',
  Permission: 'Something the app asks to be allowed.',
  'Unread part': 'REA couldn’t read this, so anything inside it is missing here.',
};

const NODE_BUILTINS = new Set([
  'assert', 'async_hooks', 'buffer', 'child_process', 'cluster', 'console', 'constants', 'crypto', 'dgram', 'diagnostics_channel', 'dns',
  'domain', 'events', 'fs', 'http', 'http2', 'https', 'inspector', 'module', 'net', 'os', 'path', 'perf_hooks', 'process', 'punycode',
  'querystring', 'readline', 'repl', 'sea', 'sqlite', 'stream', 'string_decoder', 'sys', 'test', 'timers', 'tls', 'trace_events', 'tty', 'url',
  'util', 'v8', 'vm', 'wasi', 'worker_threads', 'zlib',
]);
/** Node.js has these only with `node:` in front. Without it they're packages, which npm has too. */
const ONLY_PREFIXED = new Set(['sea', 'sqlite', 'test']);
/** `node:fs/promises` → `fs`. */
export const builtinName = (specifier: string) => specifier.replace(/^node:/u, '').split('/')[0] ?? '';
export const isNodeBuiltin = (specifier: string) => specifier !== '' && NODE_BUILTINS.has(builtinName(specifier)) && (specifier.startsWith('node:') || !ONLY_PREFIXED.has(builtinName(specifier)));

/** How a link reads in both directions, e.g. `['sends', 'sent by']`. */
export function relationWords(e: StudioEdge, from: StudioNode, to: StudioNode): [verb: string, passive: string] {
  if (to.kind === 'link-scheme') return ['registers', 'registered by'];
  switch (e.relation) {
    case 'contains':
      return from.kind === 'managed-type' || from.kind === 'android-component' || from.kind === 'assembly' ? ['has', 'part of'] : ['contains', 'inside'];
    case 'imports':
      return to.kind === 'native-import' ? ['hands over to', 'declared by'] : ['uses', 'used by'];
    case 'exposes':
      return to.kind === 'bridge-api' ? ['sets up', 'set up by'] : ['mentions', 'mentioned by'];
    case 'loads':
      if (to.kind === 'process' && to.role === 'utility') return ['starts', 'started by'];
      if (to.kind === 'worker') return ['starts', 'started by'];
      if (to.kind === 'process' && to.role === 'renderer') return ['opens', 'opened by'];
      if (to.kind === 'file' && from.kind === 'process') return ['runs', 'run by'];
      if (to.kind === 'file' && from.kind === 'managed-method') return ['shows', 'shown by'];
      return ['loads', 'loaded by'];
    case 'maps_to':
      return to.kind === 'source-map' ? ['has the source map', 'source map of'] : ['is', 'is'];
    case 'invokes':
      if (to.kind === 'ipc-channel') return ['sends', 'sent by'];
      if (to.kind === 'android-component') return ['opens', 'opened by'];
      return ['reaches', 'reached from'];
    case 'sends':
      return to.kind === 'ipc-channel' ? ['sends', 'sent by'] : ['reaches', 'reached from'];
    case 'handles':
      // Listening for a message from the app isn't answering it.
      return from.kind === 'bridge-api' || (from.kind === 'ipc-handler' && from.side === 'renderer') ? ['listens for', 'heard by'] : ['answers', 'answered by'];
    case 'calls':
      // What a message handler's code reaches, which may be several functions away.
      if (from.kind === 'ipc-handler') return to.kind === 'endpoint' ? ['mentions', 'mentioned by'] : ['uses', 'used by'];
      return to.kind === 'endpoint' ? ['mentions', 'mentioned by'] : ['calls', 'called by'];
    case 'persists_to': {
      // REA reports reading, writing and deleting alike; the call it saw tells them apart.
      const call = e.details.mechanism ?? '';
      if (from.kind === 'native-function' || from.kind === 'managed-method') return to.kind === 'storage' && (to.storageKind === 'file' || to.storageKind === 'registry') ? ['mentions', 'mentioned by'] : ['opens', 'opened by'];
      if (/\bsetItem$|\.set$/u.test(call)) return ['writes', 'written by'];
      if (/\bgetItem$|\.get$/u.test(call)) return ['reads', 'read by'];
      if (/\b(?:removeItem|clear)$/u.test(call)) return ['deletes', 'deleted by'];
      return ['uses', 'used by'];
    }
    case 'references':
      return ['refers to', 'referred to by'];
  }
}
