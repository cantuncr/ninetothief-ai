// Preload for the settings page: a fixed set of calls into the main process.
const { contextBridge, ipcRenderer } = require('electron');
const call = (name, ...a) => ipcRenderer.invoke('ntt:settings', name, ...a);
contextBridge.exposeInMainWorld('ntt', {
  get: () => call('get'),
  save: patch => call('save', patch),
  plan: (id, remove) => call('plan', id, remove),
  apply: (id, remove) => call('apply', id, remove),
});
