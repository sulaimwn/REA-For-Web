import { BrowserWindow, ipcMain } from 'electron';
import { PREFIX } from './names.js';

export function answer(name, run) {
  ipcMain.handle(name, run);
}
export const listen = (name, run) => {
  ipcMain.on(`${PREFIX}${name}`, (event, ...args) => run(...args));
};
const withPrefix = (name) => (name.startsWith('x-') ? name : `x-${name}`);
export const answerX = (name, run) => ipcMain.handle(withPrefix(name), run);

/** Sends to one page. A socket has a `send` too, so what it's given decides. */
export function tell(contents, name, ...rest) {
  contents.send(name, ...rest);
}
export function tellAll(name, value) {
  for (const window of BrowserWindow.getAllWindows()) tell(window.webContents, name, value);
}
