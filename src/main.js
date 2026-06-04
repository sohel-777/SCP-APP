'use strict';

const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

const connections = require('./lib/connections');
const localfs = require('./lib/localfs');
const sftp = require('./lib/sftp');

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 760,
    minWidth: 800,
    minHeight: 500,
    title: 'SCP App',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

// ---- Transfer queue: one SFTP connection => serialize transfers ----
let chain = Promise.resolve();
function enqueue(fn) {
  const run = chain.then(() => fn(), () => fn());
  chain = run.then(() => {}, () => {});
  return run;
}

function sendProgress(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('transfer:progress', payload);
  }
}

function registerIpc() {
  // ---- Connection profiles ----
  ipcMain.handle('connections:list', () => connections.list());
  ipcMain.handle('connections:save', (_e, conn) => connections.save(conn));
  ipcMain.handle('connections:delete', (_e, id) => connections.remove(id));

  // ---- Connect / disconnect ----
  ipcMain.handle('connect', async (_e, { id, secret }) => {
    const profile = connections.list().find((c) => c.id === id);
    if (!profile) return { ok: false, reason: 'error', message: 'Unknown connection.' };
    try {
      await sftp.connect(profile, secret);
      const home = await sftp.home();
      return { ok: true, home };
    } catch (err) {
      if (err.kind === 'passphrase') {
        return { ok: false, reason: 'passphrase', message: err.message };
      }
      return { ok: false, reason: 'error', message: err.message };
    }
  });
  ipcMain.handle('disconnect', () => sftp.disconnect());
  ipcMain.handle('status', () => ({ connected: sftp.isConnected() }));

  // ---- Local pane ----
  ipcMain.handle('local:home', () => localfs.home());
  ipcMain.handle('local:list', (_e, p) => localfs.list(p));
  ipcMain.handle('local:mkdir', (_e, { dir, name }) => localfs.mkdir(dir, name));
  ipcMain.handle('local:delete', (_e, p) => localfs.remove(p));
  ipcMain.handle('local:rename', (_e, { path: p, name }) => localfs.rename(p, name));
  ipcMain.handle('local:exists', (_e, p) => localfs.exists(p));

  // ---- Remote pane ----
  ipcMain.handle('remote:home', () => sftp.home());
  ipcMain.handle('remote:list', (_e, p) => sftp.list(p));
  ipcMain.handle('remote:mkdir', (_e, { dir, name }) => sftp.mkdir(dir, name));
  ipcMain.handle('remote:delete', (_e, p) => sftp.remove(p));
  ipcMain.handle('remote:rename', (_e, { path: p, name }) => sftp.rename(p, name));
  ipcMain.handle('remote:exists', (_e, p) => sftp.exists(p));

  // ---- Transfers (queued) ----
  ipcMain.handle('transfer:upload', (_e, { localPath, remoteDir }) =>
    enqueue(() => sftp.upload(localPath, remoteDir, sendProgress)).then(
      (dest) => ({ ok: true, dest })
    )
  );
  ipcMain.handle('transfer:download', (_e, { remotePath, localDir }) =>
    enqueue(() => sftp.download(remotePath, localDir, sendProgress)).then(
      (dest) => ({ ok: true, dest })
    )
  );
}

app.whenReady().then(() => {
  connections.init(app.getPath('userData'));
  registerIpc();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', async () => {
  await sftp.disconnect();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', async () => {
  await sftp.disconnect();
});
