'use strict';

// Persists saved connection profiles as JSON in Electron's userData dir.
// A connection NEVER contains a password or passphrase — those are prompted
// for at connect time and kept only in memory.

const fs = require('fs');
const path = require('path');
const os = require('os');

let storePath = null;

function init(userDataDir) {
  storePath = path.join(userDataDir, 'connections.json');
}

function readAll() {
  try {
    const raw = fs.readFileSync(storePath, 'utf8');
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data : [];
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

function writeAll(list) {
  fs.mkdirSync(path.dirname(storePath), { recursive: true });
  fs.writeFileSync(storePath, JSON.stringify(list, null, 2), 'utf8');
}

// Expand a leading ~ to the user's home dir (fs.readFileSync won't do it).
function expandTilde(p) {
  if (!p) return p;
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

// Strip any secret fields that should never be written to disk.
function sanitize(conn) {
  const {
    id,
    name,
    host,
    port,
    username,
    authType,
    privateKeyPath,
  } = conn;
  return {
    id,
    name: (name || '').trim() || `${username}@${host}`,
    host: (host || '').trim(),
    port: Number(port) || 22,
    username: (username || '').trim(),
    authType: authType === 'password' ? 'password' : 'key',
    privateKeyPath:
      expandTilde(privateKeyPath && privateKeyPath.trim()) ||
      path.join(os.homedir(), '.ssh', 'id_ed25519'),
  };
}

function list() {
  return readAll();
}

function save(conn) {
  const list = readAll();
  const clean = sanitize(conn);
  if (!clean.id) {
    clean.id = `c_${Date.now()}_${Math.floor(performance.now())}`;
    list.push(clean);
  } else {
    const idx = list.findIndex((c) => c.id === clean.id);
    if (idx === -1) list.push(clean);
    else list[idx] = clean;
  }
  writeAll(list);
  return clean;
}

function remove(id) {
  const list = readAll().filter((c) => c.id !== id);
  writeAll(list);
  return true;
}

module.exports = { init, list, save, remove };
