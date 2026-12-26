// Never run. A small app with the ways Electron code can be written that the adapter has to get right. Each message's
// name says what its handler shows; handler-reach.test.ts says where each one leads. The files in typed/ are what
// TypeScript makes of a class and an index file.
const { app, BrowserWindow, ipcMain, protocol, shell, utilityProcess } = require('electron');
const { spawn } = require('child_process');
const Database = require('better-sqlite3');
const debounce = require('lodash.debounce');
const Store = require('electron-store');
const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');
const { hash } = require('./native/hash.node');
const shared = require('./shared');
const { Notes, exportAll } = require('./typed');
const gone = require('./gone');

const { openExternal } = shell;
const userData = app.getPath('userData');
const db = new Database('notes.db');
const notes = new Notes('notes.json');
const program = spawn('program');
const saveSoon = debounce(() => fs.writeFileSync('soon', ''), 500);
let win = null;
let server = null;
let handler = userData;
const table = { handler: () => fs.unlinkSync('table') };

// Links and helper processes.
app.setAsDefaultProtocolClient('shapes');
app.setAsDefaultProtocolClient(process.env.SCHEME);
protocol.registerSchemesAsPrivileged([{ scheme: 'assets', privileges: { secure: true } }]);
protocol.handle('assets', () => new Response(''));
utilityProcess.fork(path.join(__dirname, 'helper.js'));
utilityProcess.fork(process.argv[2]);

// Where the handler's code is.
ipcMain.handle('in-place', (_event, text) => fs.writeFileSync('a', text));
ipcMain.handle('by-name', shared.save);
ipcMain.handle('callback', () => fs.readFile('a', (_error, text) => fs.appendFile('b', text, () => {})));
ipcMain.once('one-time', () => shell.beep());
ipcMain.handleOnce('one-answer', () => fs.mkdirSync('a'));
ipcMain.on('port', (event) => event.ports[0].start());
ipcMain.on('right-away', (event) => { event.returnValue = app.getName(); });
ipcMain.on('outer', () => {
  ipcMain.once('inner', () => fs.truncateSync('a'));
});
app.whenReady().then(() => {
  const store = new Store();
  ipcMain.handle('closure', () => store.get('a'));
});

// What it goes through.
function step1() { step2(); }
function step2() { step3(); }
function step3() { step4(); }
function step4() { step5(); }
function step5() { step6(); }
function step6() { fs.copyFileSync('a', 'b'); step7(); }
function step7() { fs.renameSync('a', 'b'); }
ipcMain.handle('six-steps', () => step1());
ipcMain.handle('class', (_event, text) => notes.save(text));
ipcMain.handle('class-field', () => notes.theme());
ipcMain.handle('passed-on', () => exportAll());
ipcMain.handle('wrapped', () => saveSoon());
ipcMain.handle('wrapped-export', () => shared.clear());

// What it ends in.
function open() {
  win = new BrowserWindow({ webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  win.loadFile('page.html');
  win.webContents.send('news', 'hello');
}
ipcMain.handle('window', () => open());
ipcMain.handle('window-again', () => win.focus());
ipcMain.handle('request', () => fetch('https://api.example.com/items'));
ipcMain.handle('worker', () => new Worker('./job.js'));
ipcMain.handle('database', () => db.prepare('select 1').all());
ipcMain.handle('program', () => program.kill());
ipcMain.handle('add-on', () => hash('a'));
ipcMain.handle('taken-apart', (_event, url) => openExternal(url));
ipcMain.handle('many', () => {
  fs.accessSync(); fs.appendFileSync(); fs.chmodSync(); fs.chownSync(); fs.closeSync(); fs.copyFileSync(); fs.cpSync();
  fs.existsSync(); fs.fchmodSync(); fs.fchownSync(); fs.fdatasyncSync(); fs.fstatSync(); fs.fsyncSync(); fs.ftruncateSync();
  fs.futimesSync(); fs.lchmodSync(); fs.lchownSync(); fs.linkSync(); fs.lstatSync(); fs.lutimesSync(); fs.mkdirSync();
  fs.mkdtempSync(); fs.openSync(); fs.opendirSync(); fs.readSync(); fs.readdirSync(); fs.readFileSync(); fs.readlinkSync();
  fs.readvSync(); fs.realpathSync(); fs.renameSync(); fs.rmSync(); fs.rmdirSync(); fs.statSync(); fs.statfsSync();
  fs.symlinkSync(); fs.truncateSync(); fs.unlinkSync(); fs.utimesSync(); fs.writeFileSync(); fs.writeSync(); fs.writevSync();
});

// What the code doesn't settle, so nothing may come out.
ipcMain.handle('argument', (_event, fs) => fs.readFileSync('a'));
ipcMain.handle('text', () => userData.replace('a', 'b'));
ipcMain.handle('http-or-https-1', () => { server = http.createServer(); });
ipcMain.handle('http-or-https-2', () => { server = https.createServer(); });
ipcMain.handle('either', () => server.close());
ipcMain.handle('worked-out-earlier', () => shared.names.length + shared.places.join + program.pid);
ipcMain.handle('same-name', () => handler());
ipcMain.handle('gone', () => gone.save());
