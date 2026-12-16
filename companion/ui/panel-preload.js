// Preload for the menu-bar panel: actions out, state in.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ntt', {
  act: (name, arg) => ipcRenderer.send('ntt:panel', name, arg),
  on: cb => ipcRenderer.on('ntt:panel-state', (e, s) => cb(s)),
});
