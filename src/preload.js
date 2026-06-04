'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

// The ONLY surface the renderer can touch. No fs, no ssh2, no ipcRenderer
// directly — every capability is an explicit, named function.
contextBridge.exposeInMainWorld('api', {
  connections: {
    list: () => ipcRenderer.invoke('connections:list'),
    save: (conn) => ipcRenderer.invoke('connections:save', conn),
    delete: (id) => ipcRenderer.invoke('connections:delete', id),
  },

  connect: (id, secret) => ipcRenderer.invoke('connect', { id, secret }),
  disconnect: () => ipcRenderer.invoke('disconnect'),
  status: () => ipcRenderer.invoke('status'),

  local: {
    home: () => ipcRenderer.invoke('local:home'),
    list: (p) => ipcRenderer.invoke('local:list', p),
    mkdir: (dir, name) => ipcRenderer.invoke('local:mkdir', { dir, name }),
    delete: (p) => ipcRenderer.invoke('local:delete', p),
    rename: (p, name) => ipcRenderer.invoke('local:rename', { path: p, name }),
    exists: (p) => ipcRenderer.invoke('local:exists', p),
  },

  remote: {
    home: () => ipcRenderer.invoke('remote:home'),
    list: (p) => ipcRenderer.invoke('remote:list', p),
    mkdir: (dir, name) => ipcRenderer.invoke('remote:mkdir', { dir, name }),
    delete: (p) => ipcRenderer.invoke('remote:delete', p),
    rename: (p, name) => ipcRenderer.invoke('remote:rename', { path: p, name }),
    exists: (p) => ipcRenderer.invoke('remote:exists', p),
  },

  transfer: {
    upload: (localPath, remoteDir) =>
      ipcRenderer.invoke('transfer:upload', { localPath, remoteDir }),
    download: (remotePath, localDir) =>
      ipcRenderer.invoke('transfer:download', { remotePath, localDir }),
  },

  // Subscribe to transfer progress. Returns an unsubscribe function.
  onProgress: (cb) => {
    const listener = (_e, payload) => cb(payload);
    ipcRenderer.on('transfer:progress', listener);
    return () => ipcRenderer.removeListener('transfer:progress', listener);
  },

  // Resolve the absolute path of a File dragged in from Finder
  // (File.path was removed in recent Electron).
  getPathForFile: (file) => webUtils.getPathForFile(file),
});
