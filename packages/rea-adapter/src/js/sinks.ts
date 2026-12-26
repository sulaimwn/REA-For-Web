// The calls that lead out of an app's own code and say something with the text they're given: the name of a message,
// a key to keep something under, an address to ask.
import type { IpcOperation, IpcSide, IpcVariant } from '@rea-studio/schema';
import type { Value } from './values.js';

export interface MessageCall { what: 'message'; side: IpcSide; operation: IpcOperation; variant?: IpcVariant }
/** `by`: the function, the way a reader knows it: `localStorage.getItem`, `fetch`. */
export interface Keeps { what: 'setting'; by: string; kept: 'local-storage' | 'settings-file' }
export interface Asks { what: 'address'; by: string }
export type Sink = MessageCall | Keeps | Asks;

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
  if (STORES.has(callee.module) && !isNew && callee.path.length === 1 && STORE_CALLS.test(first!)) return { what: 'setting', by: `${callee.module} ${first}`, kept: 'settings-file' };
  if (isNew ? SOCKETS.has(callee.module) && !callee.path.length : ASKING.has(callee.module) && callee.path.length < 2 && VERBS.test(first ?? '')) return { what: 'address', by: [callee.module, first].filter(Boolean).join('.') };
  return null;
}

/** Tells sinks apart, for a function that hands one parameter to several. */
export const sinkKey = (s: Sink) => (s.what === 'message' ? `${s.side} ${s.operation}` : `${s.what} ${s.by}`);
