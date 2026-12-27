// The calls that lead out of an app's own code and say something with the text they're given: the name of a message,
// a key to keep something under, an address to ask.
import type { IpcOperation, IpcSide, IpcVariant } from '@rea-studio/schema';
import type { Js } from './scope.js';
import type { Value } from './values.js';

/** `by`: the function, where it isn't one of Electron's. */
export interface MessageCall { what: 'message'; side: IpcSide; operation: IpcOperation; variant?: IpcVariant; by?: string }
/** `by`: the function, the way a reader knows it: `localStorage.getItem`, `fetch`. */
export interface Keeps { what: 'setting'; by: string; kept: 'local-storage' | 'settings-file' }
export interface Asks { what: 'address'; by: string }
/** Starts another program, by the name or the command line it's given. */
export interface Runs { what: 'program'; by: string }
export type Sink = MessageCall | Keeps | Asks | Runs;

const message = (side: IpcSide, operation: IpcOperation, variant?: IpcVariant): MessageCall => ({ what: 'message', side, operation, ...(variant ? { variant } : {}) });
const ANSWERS = {
  handle: message('main', 'handle'), handleOnce: message('main', 'handle', 'handle-once'), on: message('main', 'on'), addListener: message('main', 'on'), once: message('main', 'on', 'once'),
};
const MESSAGES: Record<string, Record<string, MessageCall>> = {
  ipcRenderer: {
    invoke: message('renderer', 'invoke'), send: message('renderer', 'send'), sendSync: message('renderer', 'send-sync'), postMessage: message('renderer', 'send', 'post-message'),
    sendToHost: message('renderer', 'send', 'send-to-host'), on: message('renderer', 'on'), addListener: message('renderer', 'on'), once: message('renderer', 'on', 'once'),
  },
  ipcMain: ANSWERS,
  /** `contents.ipc.handle(…)` answers one window only. */
  ipc: ANSWERS,
  webContents: { send: message('main', 'send'), postMessage: message('main', 'send', 'post-message') },
};
/** Names from an app are looked up with care: `constructor` is on every object. */
const own = <T>(table: Record<string, T>, key: string | undefined): T | null => (key !== undefined && Object.hasOwn(table, key) ? table[key]! : null);
/** `ipcRenderer.invoke` and its relatives. */
export const messageCall = (object: string | undefined, method: string | undefined): MessageCall | null => { const calls = own(MESSAGES, object); return calls && own(calls, method); };

const VERBS = /^(?:get|post|put|patch|delete|head|request|stream|fetch|create|extend|connect|io)?$/u;
/** Packages that ask an address, called themselves (`got(url)`) or through a function of theirs (`axios.get(url)`). */
const ASKING = new Set(['axios', 'got', 'node-fetch', 'cross-fetch', 'undici', 'superagent', 'request', 'needle', 'ky', 'phin', 'socket.io-client', 'https', 'http', 'http2']);
const SOCKETS = new Set(['ws', 'isomorphic-ws', 'reconnecting-websocket', 'eventsource']);
/** Packages that keep settings in a file, each under a name. */
const STORES = new Set(['electron-store', 'conf', 'configstore', 'electron-settings']);
const STORE_CALLS = /^(?:get|set|has|delete|reset|onDidChange|getSync|setSync|hasSync|unset|unsetSync)$/u;

/** Functions that start a program. `fork` starts Node.js once more, with a script of the app's own. */
const STARTS = /^(?:exec|spawn|execFile)(?:Sync)?$/u;
/** Packages that do the same, called themselves or through a function of theirs. */
const STARTING = new Set(['cross-spawn', 'execa', 'node-pty', '@lydell/node-pty', 'shelljs', 'tinyexec', 'nano-spawn']);
const STARTING_CALLS = /^(?:default|spawn|sync|exec|execa|execaSync|execaCommand|command|commandSync|x)?$/u;
/** An editor's commands. Extensions offer theirs under a name, and can start those of the editor and of each other. */
const COMMANDS: Record<string, MessageCall> = {
  registerCommand: { ...message('main', 'handle'), by: 'commands.registerCommand' }, registerTextEditorCommand: { ...message('main', 'handle'), by: 'commands.registerTextEditorCommand' }, executeCommand: { ...message('main', 'invoke'), by: 'commands.executeCommand' },
};

/** Functions of something that a call gave back, where what they do goes further than the call: `createTerminal().sendText`, `axios.create().post`. */
export const tellsOnWhatWasMade = (module: string, path: readonly string[]): boolean => (module === 'vscode' ? /\.(?:sendText|update|edit|sendRequest)$/u.test(path.join('.')) : ASKING.has(module) && path.length === 2 && path[1] !== '' && VERBS.test(path[1]!));

/** `a?.b()` is a call of `a.b` with something around it. */
export const bare = (e: Js): Js => (e.type === 'ChainExpression' ? e['expression'] : e);

/** A call without the detours: `send.call(this, name)` and `send.apply(this, args)` are `send(name)` and `send(...args)`. */
export function called(c: Js): { callee: Js; args: Js[] } {
  const callee = bare(c['callee']);
  const args: Js[] = c['arguments'];
  if (callee.type !== 'MemberExpression' || callee['computed'] || !args.length) return { callee, args };
  if (callee['property'].name === 'call') return { callee: bare(callee['object']), args: args.slice(1) };
  if (callee['property'].name !== 'apply' || args.length !== 2) return { callee, args };
  return { callee: bare(callee['object']), args: args[1]!.type === 'ArrayExpression' ? args[1]!['elements'] : [{ type: 'SpreadElement', argument: args[1], start: args[1]!.start, end: args[1]!.end } as unknown as Js] };
}

/** What a call to this does. `isNew`: it's called with `new`. */
export function sinkOf(callee: Value | null, isNew: boolean): Sink | null {
  if (callee?.t === 'page') {
    const [on, method, ...more] = callee.path;
    if (more.length) return null;
    if (on === 'localStorage' && !isNew && (method === 'getItem' || method === 'setItem' || method === 'removeItem')) return { what: 'setting', by: `localStorage.${method}`, kept: 'local-storage' };
    if (isNew ? (on === 'WebSocket' || on === 'EventSource') && method === undefined : (on === 'fetch' && method === undefined) || (on === 'navigator' && method === 'sendBeacon')) return { what: 'address', by: [on, method].filter(Boolean).join('.') };
    return null;
  }
  if (callee?.t !== 'outside') return null;
  const [first, last] = [callee.path[0], callee.path.at(-1)];
  if (callee.module === 'electron') {
    if (!callee.made && !isNew) {
      const known = messageCall(callee.path.at(-2), last);
      if (known) return known;
      if ((first === 'net' && (last === 'fetch' || last === 'request')) || (first === 'shell' && last === 'openExternal')) return { what: 'address', by: `${first}.${last}` };
    }
    return callee.made && first === 'BrowserWindow' && last === 'loadURL' ? { what: 'address', by: 'loadURL' } : null;
  }
  if (callee.module === 'vscode') {
    // What's typed into a terminal for somebody runs like anything they'd type there, and so do tasks.
    if (isNew ? /^(?:Shell|Process)Execution$/u.test(first ?? '') && callee.path.length === 1 : /^window\..*\.sendText$/u.test(callee.path.join('.'))) return { what: 'program', by: isNew ? first! : 'terminal.sendText' };
    // One can be opened with another program than the usual shell in it.
    if (!isNew && !callee.made && callee.path.join('.') === 'window.createTerminal') return { what: 'program', by: 'window.createTerminal' };
    return !isNew && !callee.made && first === 'commands' && callee.path.length === 2 ? own(COMMANDS, last) : null;
  }
  if (!isNew && callee.path.length < 2 && (callee.module === 'child_process' ? STARTS.test(first ?? '') : STARTING.has(callee.module) && STARTING_CALLS.test(first ?? ''))) return { what: 'program', by: [callee.module, first].filter(Boolean).join('.') };
  if (STORES.has(callee.module) && !isNew && callee.path.length === 1 && STORE_CALLS.test(first!)) return { what: 'setting', by: `${callee.module} ${first}`, kept: 'settings-file' };
  if (isNew ? SOCKETS.has(callee.module) && !callee.path.length : ASKING.has(callee.module) && callee.path.length < 2 && VERBS.test(first ?? '')) return { what: 'address', by: [callee.module, first].filter(Boolean).join('.') };
  return null;
}

/** Tells sinks apart, for a function that hands one parameter to several. */
export const sinkKey = (s: Sink) => (s.what === 'message' ? `${s.side} ${s.operation} ${s.by ?? ''}` : `${s.what} ${s.by}`);
