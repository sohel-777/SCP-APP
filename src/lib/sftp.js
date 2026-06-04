'use strict';

// Wraps a single ssh2-sftp-client session (held in the main process) and
// exposes the operations the UI needs. All remote paths are POSIX.

const fs = require('fs');
const path = require('path');
const posix = path.posix;
const SftpClient = require('ssh2-sftp-client');
const localfs = require('./localfs');
const { createVerifier } = require('./knownhosts');

let client = null;
let connected = false;

function isConnected() {
  return connected;
}

// Classify a connect failure so the renderer can decide whether to prompt for
// a passphrase / password and retry, vs. show a fatal error.
function classifyConnectError(err) {
  const msg = String((err && err.message) || err || '').toLowerCase();
  if (
    msg.includes('encrypted') ||
    msg.includes('passphrase') ||
    msg.includes('bad decrypt') ||
    msg.includes('cannot parse privatekey')
  ) {
    return 'passphrase';
  }
  if (
    msg.includes('all configured authentication methods failed') ||
    msg.includes('authentication') ||
    msg.includes('permission denied')
  ) {
    return 'auth';
  }
  return 'fatal';
}

async function connect(profile, secret) {
  await disconnect();

  const config = {
    host: profile.host,
    port: Number(profile.port) || 22,
    username: profile.username,
    readyTimeout: 20000,
    keepaliveInterval: 10000,
  };

  const { verifier, getReason } = createVerifier(config.host, config.port);
  config.hostVerifier = verifier;

  if (profile.authType === 'password') {
    config.password = secret || '';
  } else {
    // Key auth (default).
    config.privateKey = fs.readFileSync(profile.privateKeyPath);
    if (secret) config.passphrase = secret;
  }

  client = new SftpClient();
  try {
    await client.connect(config);
    connected = true;
    return { ok: true };
  } catch (err) {
    client = null;
    connected = false;
    const reason = getReason();
    if (reason) {
      // Host-key check failed — always fatal, never retry silently.
      const e = new Error(reason);
      e.kind = 'fatal';
      throw e;
    }
    err.kind = classifyConnectError(err);
    throw err;
  }
}

async function disconnect() {
  if (client) {
    try {
      await client.end();
    } catch {
      /* ignore */
    }
  }
  client = null;
  connected = false;
}

function requireClient() {
  if (!client || !connected) {
    const e = new Error('Not connected to a remote host.');
    e.kind = 'disconnected';
    throw e;
  }
  return client;
}

async function home() {
  return requireClient().realPath('.');
}

async function list(remotePath) {
  const c = requireClient();
  const abs = await c.realPath(remotePath);
  const raw = await c.list(abs);
  const entries = raw
    .filter((e) => e.name !== '.' && e.name !== '..')
    .map((e) => ({
      name: e.name,
      isDir: e.type === 'd',
      size: e.size,
      mtime: e.modifyTime,
    }));
  entries.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return { path: abs, entries };
}

// Upload a local file or folder into remoteDir. onProgress receives
// { name, mode: 'bytes'|'files', transferred, total }.
async function upload(localPath, remoteDir, onProgress) {
  const c = requireClient();
  const name = path.basename(localPath);
  const dest = posix.join(remoteDir, name);
  const isDir = await localfs.isDirectory(localPath);

  if (isDir) {
    let count = 0;
    const onFile = () => {
      count += 1;
      onProgress({ name, mode: 'files', transferred: count, total: 0 });
    };
    c.on('upload', onFile);
    try {
      await c.uploadDir(localPath, dest);
    } finally {
      c.removeListener('upload', onFile);
    }
  } else {
    await c.fastPut(localPath, dest, {
      step: (transferred, _chunk, total) =>
        onProgress({ name, mode: 'bytes', transferred, total }),
    });
  }
  return dest;
}

// Download a remote file or folder into localDir.
async function download(remotePath, localDir, onProgress) {
  const c = requireClient();
  const name = posix.basename(remotePath);
  const dest = path.join(localDir, name);
  const type = await c.exists(remotePath); // 'd' | '-' | 'l' | false

  if (type === 'd') {
    let count = 0;
    const onFile = () => {
      count += 1;
      onProgress({ name, mode: 'files', transferred: count, total: 0 });
    };
    c.on('download', onFile);
    try {
      await c.downloadDir(remotePath, dest);
    } finally {
      c.removeListener('download', onFile);
    }
  } else {
    await c.fastGet(remotePath, dest, {
      step: (transferred, _chunk, total) =>
        onProgress({ name, mode: 'bytes', transferred, total }),
    });
  }
  return dest;
}

async function exists(remotePath) {
  return requireClient().exists(remotePath);
}

async function mkdir(remoteDir, name) {
  const target = posix.join(remoteDir, name);
  await requireClient().mkdir(target, false);
  return target;
}

async function remove(remotePath) {
  const c = requireClient();
  const type = await c.exists(remotePath);
  if (type === 'd') await c.rmdir(remotePath, true);
  else await c.delete(remotePath);
  return true;
}

async function rename(remotePath, newName) {
  const c = requireClient();
  const dest = posix.join(posix.dirname(remotePath), newName);
  await c.rename(remotePath, dest);
  return dest;
}

module.exports = {
  isConnected,
  connect,
  disconnect,
  home,
  list,
  upload,
  download,
  exists,
  mkdir,
  remove,
  rename,
};
