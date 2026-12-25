const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  readManifoldWasm: () => ipcRenderer.invoke('read-manifold-wasm'),
  getLaunchFile: () => ipcRenderer.invoke('get-launch-file'),
  saveFileDialog: (options) => ipcRenderer.invoke('save-file-dialog', options),
  saveDirect: (options) => ipcRenderer.invoke('save-direct', options),
  openFileDialog: (options) => ipcRenderer.invoke('open-file-dialog', options),
  openPath: (filePath) => ipcRenderer.invoke('open-path', filePath),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  setDirty: (dirty) => ipcRenderer.send('set-dirty', Boolean(dirty)),
  onOpenProjectFile: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('open-project-file', handler);
    return () => ipcRenderer.removeListener('open-project-file', handler);
  },
});
