import { BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import labels, { Events, Names } from './lib/names.js';
import { answer, answerX, listen, tell, tellAll } from './lib/ipc.js';

const window = new BrowserWindow({ width: 800, webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false } });

// Written out, one after another.
ipcMain.handle('app:version', () => '1.0');
ipcMain.once('page:ready', () => window.webContents.send('page:show'));

// Through functions of its own, with names kept elsewhere.
async function save(event, note) {
  await keep(note);
  tellAll(Events.Opened, note);
}
const keep = (note) => writeFile('notes.json', JSON.stringify(note));
answer(Names.Save, save);
answer(Names['Load'], async () => dialog.showOpenDialog({}));
listen('minimize', () => tell(window.webContents, labels.theme, 'dark'));
answerX('one', () => tell(window.webContents, Events.Closed));
answerX('x-two', () => {});

// In tables.
const files = { 'files:list': async () => [], 'files:remove': (event, path) => shell.trashItem(path) };
for (const [name, run] of Object.entries(files)) ipcMain.handle(name, run);
[{ name: 'window:min', run: () => {} }, { name: 'window:max', run: () => {} }].forEach(({ name, run }) => ipcMain.on(name, run));
