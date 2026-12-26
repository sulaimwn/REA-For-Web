import { ipcMain } from 'electron';
import fs, { existsSync } from 'node:fs';
import * as os from 'node:os';

ipcMain.handle('es-module', () => existsSync('a') && fs.statSync('a') && os.homedir());
ipcMain.handle('es-dynamic', async () => (await import('node:zlib')).gzipSync('a'));
