import { contextBridge, ipcRenderer } from 'electron';
import { Events, Names } from './lib/names.js';

// A function that makes functions. One that nobody calls sends nothing.
const message = (name) => (...args) => ipcRenderer.invoke(name, ...args);
const list = message('files:list');
const forgotten = message('never:sent');

class Bus {
  #prefix = 'app-';
  send(name, value) { ipcRenderer.send('app-'.concat(name), value); }
  both(name) { this.send(name, 1); }
}
const bus = new Bus();
const passOn = (...args) => ipcRenderer.sendSync.apply(ipcRenderer, args);

contextBridge.exposeInMainWorld('api', {
  list,
  invoke: (name, ...args) => ipcRenderer.invoke(name, ...args),
  on: (name, run) => { ipcRenderer.on(name, (event, ...args) => run(...args)); },
  save(note) { return ipcRenderer.invoke(Names.Save, note); },
  window: { minimize: () => bus.both('minimize'), max: () => ipcRenderer.send('window:max'), min: () => passOn('window:min') },
});
ipcRenderer.on(Events.Opened, () => {});
ipcRenderer.send('page:ready');
