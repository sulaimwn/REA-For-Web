// What one function of Node.js or Electron does when code calls it, for the last step of a path: "writes a file".
// Judged by its documented name.

interface Doing {
  does: string;
  /** Lower is more telling: writing a file says more about an app than checking that one exists. */
  rank: number;
}
type Row = [module: RegExp, member: RegExp, does: string, rank: number];

const ROWS: Row[] = [
  [/^fs$/u, /^(?:write|append|createWriteStream|f?truncate|cp$|cpSync|copyFile)/u, 'writes a file', 1],
  [/^fs$/u, /^(?:rm|unlink|rmdir)/u, 'deletes files', 1],
  [/^fs$/u, /^rename/u, 'moves or renames a file', 2],
  [/^fs$/u, /^mk(?:dir|dtemp)/u, 'makes a folder', 3],
  [/^fs$/u, /^watch/u, 'watches files for changes', 3],
  [/^fs$/u, /^(?:readdir|opendir)/u, 'lists a folder', 4],
  [/^fs$/u, /^(?:read|createReadStream|open)/u, 'reads a file', 3],
  [/^fs$/u, /^(?:f?l?stat|exists|access|realpath|readlink)/u, 'checks a file', 6],
  [/^child_process$/u, /^fork/u, 'runs a script of its own apart from the rest', 2],
  [/^child_process$/u, /^(?:exec|spawn)/u, 'starts another program', 1],
  [/^child_process$/u, /^kill/u, 'stops another program', 2],
  [/^(?:https?|http2)$/u, /^(?:request|get|connect)/u, 'makes a web request', 1],
  [/^(?:https?|http2|net|tls)$/u, /^create(?:Secure)?Server/u, 'accepts connections', 1],
  [/^(?:net|tls)$/u, /^(?:connect|createConnection|Socket)/u, 'opens a network connection', 1],
  [/^web$/u, /^(?:WebSocket|EventSource)/u, 'keeps a connection to a server', 1], [/^web$/u, /./u, 'makes a web request', 1],
  [/^dgram$/u, /./u, 'sends or receives network messages', 1],
  [/^dns$/u, /./u, 'looks up an internet address', 3],
  [/^crypto$/u, /^(?:create)?hash/iu, 'makes a fingerprint of some data', 5],
  [/^crypto$/u, /cipher|encrypt|decrypt/iu, 'encrypts or decrypts data', 2],
  [/^crypto$/u, /^random/u, 'makes random values', 6],
  [/^crypto$/u, /./u, 'uses encryption', 5],
  [/^os$/u, /./u, 'asks about this computer', 5],
  [/^electron$/u, /^shell\.openExternal/u, 'opens a link in the browser', 1],
  [/^electron$/u, /^shell\.openPath/u, 'opens a file in its usual program', 1],
  [/^electron$/u, /^shell\.showItemInFolder/u, 'shows a file in its folder', 3],
  [/^electron$/u, /^shell\.trashItem/u, 'moves a file to the bin', 1],
  [/^electron$/u, /^dialog\.showOpenDialog/u, 'asks the user to pick a file', 2],
  [/^electron$/u, /^dialog\.showSaveDialog/u, 'asks the user where to save', 2],
  [/^electron$/u, /^dialog\./u, 'shows a message box', 3],
  [/^electron$/u, /^clipboard\.write/u, 'puts something on the clipboard', 2],
  [/^electron$/u, /^clipboard\.read/u, 'reads the clipboard', 2],
  [/^electron$/u, /^clipboard\./u, 'uses the clipboard', 3],
  [/^electron$/u, /^app\.(?:quit|exit)/u, 'quits the app', 2],
  [/^electron$/u, /^app\.relaunch/u, 'restarts the app', 2],
  [/^electron$/u, /^app\.(?:setLoginItemSettings|setAsDefaultProtocolClient)/u, 'registers the app with the system', 2],
  [/^electron$/u, /^app\.getPath/u, 'looks up a system folder', 6],
  [/^electron$/u, /^(?:Notification|new Notification)/u, 'shows a notification', 3],
  [/^electron$/u, /^(?:BrowserWindow|BaseWindow|new BrowserWindow)(?:$|\.constructor)/u, 'opens a window', 2],
  [/^electron$/u, /^(?:BrowserWindow|BaseWindow)\.(?:focus|show|moveTop|restore)/u, 'brings a window to the front', 3],
  [/^electron$/u, /^(?:BrowserWindow|BaseWindow)\.(?:close|destroy|hide)/u, 'closes or hides a window', 3],
  [/^electron$/u, /^(?:BrowserWindow|BaseWindow)\.(?:loadURL|loadFile|reload)/u, 'shows another page in a window', 3],
  [/^electron$/u, /^(?:BrowserWindow|BaseWindow)\.(?:minimize|maximize|unmaximize|setFullScreen|setSize|setBounds|setPosition|center)/u, 'moves or resizes a window', 4],
  [/^electron$/u, /webContents\.(?:send|postMessage)/u, 'sends a message to a page', 3],
  [/^electron$/u, /webContents\.(?:print|printToPDF)/u, 'prints a page', 2],
  [/^electron$/u, /webContents\.capturePage|\.capturePage/u, 'takes a picture of a page', 2],
  [/^electron$/u, /^shell\.beep/u, 'makes a sound', 4],
  [/^electron$/u, /^utilityProcess\.fork/u, 'starts a helper process', 2],
  [/^electron$/u, /^Tray/u, 'puts an icon in the tray', 3],
  [/^electron$/u, /^Menu\./u, 'changes a menu', 4],
  [/^keytar$/u, /^set/u, 'saves a password in the system’s own store', 1],
  [/^keytar$/u, /^(?:get|find)/u, 'reads a password from the system’s own store', 1],
  [/^keytar$/u, /^delete/u, 'deletes a password from the system’s own store', 1],
  [/^(?:electron-store|conf|electron-settings|electron-json-storage)$/u, /^(?:set|delete|clear|reset|remove)/u, 'changes a saved setting', 2],
  [/^(?:electron-store|conf|electron-settings|electron-json-storage)$/u, /^(?:get|has|store)/u, 'reads a saved setting', 3],
  [/^(?:axios|got|node-fetch|undici|needle|superagent|request|cross-fetch|ky)$/u, /./u, 'makes a web request', 1],
  [/^electron$/u, /^safeStorage\./u, 'uses the system’s own encrypted storage', 2],
  [/^electron$/u, /^autoUpdater\./u, 'updates the app', 2],
  [/^electron$/u, /^net\.(?:request|fetch)/u, 'makes a web request', 1],
  [/^electron$/u, /^(?:desktopCapturer)\./u, 'captures the screen', 1],
  [/^electron$/u, /^globalShortcut\./u, 'sets a shortcut that works everywhere', 2],
  [/^electron$/u, /^session\..*\bcookies\.(?:get|on)/u, 'reads cookies', 3],
  [/^electron$/u, /^session\..*\bcookies\./u, 'changes cookies', 3],
  [/^electron$/u, /^session\..*\b(?:clear\w+|flushStorageData)$/u, 'clears data that web pages kept', 3],
  [/^electron$/u, /^session\..*\.(?:get|is|resolve)[A-Z]\w*$/u, 'reads web settings', 4],
  [/^electron$/u, /^session\..*\.(?:set|enable|disable|on$|load|remove|add|register|allow)\w*/u, 'changes web settings', 3],
  [/^electron$/u, /^systemPreferences\.askForMediaAccess/u, 'asks to use the camera or microphone', 1],
  [/^electron$/u, /^systemPreferences\.set/u, 'changes a system setting', 2],
  [/^electron$/u, /^systemPreferences\./u, 'reads system settings', 4],
  [/^electron$/u, /^powerSaveBlocker\./u, 'keeps the computer awake', 3],
];

/** Null for calls that say nothing worth a sentence, such as `path.join`. */
export function memberDoing(module: string, member: string): Doing | null {
  const plain = member.replace(/^promises\./u, '');
  const row = ROWS.find(([m, name]) => m.test(module) && name.test(plain));
  return row ? { does: row[2], rank: row[3] } : null;
}
