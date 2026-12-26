// Never run. Names that are easy to mix up: exports under another key, one name in two places, a handler that is set up
// rather than run. Each message's name says what its handler shows; handler-reach.test.ts says where each one leads.
const { ipcMain } = require('electron');
var fs = require('fs');
const os = require('os');
const { EventEmitter } = require('events');
const { spawn } = require('child_process');
const { Log, Files } = require('./classes');
var fs = require('fs');
let logger = require('electron-log');
logger = { info() {} };

// The keys of an exported object.
const alone = require('./keys/alone');
const same = require('./keys/same');
const other = require('./keys/other');
const swapped = require('./keys/swapped');
const mixed = require('./keys/mixed');
const inner = require('./keys/inner');
const tight = require('./keys/tight');
ipcMain.handle('alone', () => alone.save());
ipcMain.handle('same', () => same.save());
ipcMain.handle('other', () => other.get());
ipcMain.handle('other-raw', () => other.rawGet());
ipcMain.handle('swapped', () => swapped.save());
ipcMain.handle('mixed-list', () => mixed.list());
ipcMain.handle('mixed-save', () => mixed.save());
ipcMain.handle('inner', () => inner.save());
ipcMain.handle('tight', () => tight.save());
ipcMain.handle('tight-last', () => tight.db());

// What comes along with another module.
const index = require('./modules');
const settings = require('./modules/settings');
const spread = require('./modules/spread');
const twice = require('./modules/twice');
import('./modules/barrel.mjs').then((barrel) => barrel.mix());
ipcMain.handle('index', () => index.utils.clean());
ipcMain.handle('settings', () => settings.reset());
ipcMain.handle('spread', () => spread.clean());
ipcMain.handle('spread-last-wins', () => spread.both());
ipcMain.handle('twice', () => twice.run());

// Set up or taken away, but not run.
function wipe() { fs.rmSync('all'); }
function setUp() { ipcMain.handle('through', wipe); }
const watcher = new EventEmitter();
watcher.on('change', wipe);
ipcMain.on('sets-up-by-name', () => { ipcMain.handle('late', wipe); });
ipcMain.on('sets-up-further-on', () => setUp());
ipcMain.on('stops', () => watcher.off('change', wipe));
ipcMain.on('starts', () => watcher.on('change', wipe));

// Something else with the same name, or with a name it gets later.
const log = new Log();
const files = new Files();
const eraser = { eraser: () => fs.unlinkSync('a') };
ipcMain.handle('static-or-not', () => files.open());
ipcMain.handle('this-of-another-object', () => log.stream());
ipcMain.handle('object-with-its-own-name', () => JSON.stringify(eraser));
ipcMain.handle('replaced', () => logger.info('a'));
ipcMain.handle('loaded-twice', () => fs.mkdirSync('a'));

// What a call gave back.
const info = os.userInfo();
const child = spawn('a');
ipcMain.handle('plain-data', () => info.username.toUpperCase());
ipcMain.handle('from-a-call', () => child.kill());
