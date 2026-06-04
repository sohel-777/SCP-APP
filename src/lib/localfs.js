'use strict';

// Local (Mac) filesystem operations. Runs in the main process only.

const fs = require('fs/promises');
const fssync = require('fs');
const path = require('path');
const os = require('os');

function home() {
  return os.homedir();
}

// List a directory as [{ name, isDir, size, mtime }], dirs first then files,
// each alphabetically. Entries we can't stat (broken symlinks, no perms) are
// still listed with best-effort metadata rather than dropped.
async function list(dirPath) {
  const abs = path.resolve(dirPath);
  const entries = await fs.readdir(abs, { withFileTypes: true });
  const out = [];
  for (const ent of entries) {
    const full = path.join(abs, ent.name);
    let isDir = ent.isDirectory();
    let size = 0;
    let mtime = 0;
    try {
      const st = await fs.stat(full); // follows symlinks
      isDir = st.isDirectory();
      size = st.size;
      mtime = st.mtimeMs;
    } catch {
      isDir = ent.isDirectory();
    }
    out.push({ name: ent.name, isDir, size, mtime });
  }
  out.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return { path: abs, entries: out };
}

async function mkdir(dirPath, name) {
  const target = path.join(path.resolve(dirPath), name);
  await fs.mkdir(target, { recursive: false });
  return target;
}

async function remove(targetPath) {
  await fs.rm(path.resolve(targetPath), { recursive: true, force: false });
  return true;
}

async function rename(oldPath, newName) {
  const abs = path.resolve(oldPath);
  const dest = path.join(path.dirname(abs), newName);
  await fs.rename(abs, dest);
  return dest;
}

async function isDirectory(targetPath) {
  const st = await fs.stat(path.resolve(targetPath));
  return st.isDirectory();
}

function exists(targetPath) {
  return fssync.existsSync(path.resolve(targetPath));
}

module.exports = { home, list, mkdir, remove, rename, isDirectory, exists };
