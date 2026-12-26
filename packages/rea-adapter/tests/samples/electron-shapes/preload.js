const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('shapes', {
  save: (text) => ipcRenderer.invoke('in-place', text),
  start: () => ipcRenderer.send('outer'),
  name: () => ipcRenderer.sendSync('right-away'),
  ready: () => ipcRenderer.send('one-time'),
  first: () => ipcRenderer.invoke('one-answer'),
  port: (port) => ipcRenderer.postMessage('port', null, [port]),
  tellHost: (text) => ipcRenderer.sendToHost('to-host', text),
  onNews: (tell) => ipcRenderer.on('news', (_event, text) => tell(text)),
  onNextNews: (tell) => ipcRenderer.once('news', (_event, text) => tell(text)),
});
