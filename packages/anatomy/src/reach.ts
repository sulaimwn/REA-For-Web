// The parts of Node.js and Electron that reach outside an app, by the names its code loads them under.

/** Node.js modules, most telling first. Helpers such as `path` and `util` aren't listed. */
export const NODE_REACH: [module: string, what: string][] = [
  ['child_process', 'other programs'], ['fs', 'files'], ['https', 'web requests'], ['http', 'web requests'], ['http2', 'web requests'], ['net', 'network'],
  ['tls', 'network'], ['dgram', 'network'], ['dns', 'network'], ['crypto', 'encryption'], ['os', 'system details'], ['worker_threads', 'threads'],
  ['cluster', 'processes'], ['vm', 'runs code'], ['sqlite', 'database'], ['inspector', 'debugging'],
];

/** Electron features worth naming, by the name code imports. `app`, `BrowserWindow` and the IPC modules are the lanes themselves. */
export const ELECTRON_REACH: Record<string, string> = {
  shell: 'opens links, files', clipboard: 'clipboard', dialog: 'file dialogs', Notification: 'notifications', Tray: 'tray icon', autoUpdater: 'updates itself',
  safeStorage: 'encrypted storage', desktopCapturer: 'screen capture', globalShortcut: 'global shortcuts', powerMonitor: 'power state', powerSaveBlocker: 'keeps awake',
  protocol: 'custom links', session: 'cookies, sessions', net: 'web requests', netLog: 'network log', screen: 'displays', systemPreferences: 'system settings', nativeTheme: 'light or dark mode',
  crashReporter: 'crash reports', inAppPurchase: 'purchases', pushNotifications: 'push messages', utilityProcess: 'helper processes', WebContentsView: 'embedded views', BrowserView: 'embedded views',
};

/** What an update that starts to use them is worth a sentence for. Finishes "Its code can now also …". */
export const TELLING_REACH: Record<string, string> = {
  child_process: 'start other programs', desktopCapturer: 'record the screen', globalShortcut: 'listen for keys in other programs', clipboard: 'use the clipboard', inspector: 'debug itself while it runs', vm: 'run code that it’s given',
};
