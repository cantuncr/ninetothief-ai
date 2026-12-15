// Preload for the game shell: a minimal, fixed bridge (no Node access in the page, the game iframe gets nothing).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ntt', {
  on: cb => ipcRenderer.on('ntt:game', (e, m) => cb(m)),
  send: what => ipcRenderer.send('ntt:game-ui', what),
  report: (type, data) => ipcRenderer.send('ntt:game-report', { type, data }),
});
