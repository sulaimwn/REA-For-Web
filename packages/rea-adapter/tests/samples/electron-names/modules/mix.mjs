import { ipcMain } from 'electron';
import { mix as mixed } from './barrel.mjs';
import path from 'node:path';

export const mix = () => path.relative('a', 'b');
ipcMain.handle('barrel', () => mixed());
