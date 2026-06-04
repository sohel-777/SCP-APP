'use strict';

// ============================================================================
// State & small helpers
// ============================================================================
const state = {
  connections: [],
  connLabel: '',
  local: { path: null, entries: [] },
  remote: { path: null, entries: [], connected: false },
};
let ctxTarget = null;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const filelistEl = (side) => $(`.filelist[data-side="${side}"]`);
const pathbarEl = (side) => $(`.pathbar[data-side="${side}"]`);
const apiFor = (side) => (side === 'local' ? window.api.local : window.api.remote);

// Both Mac and Linux use POSIX-style absolute paths, so one set of helpers works.
function joinPath(dir, name) {
  if (!dir || dir === '/') return '/' + name;
  return dir.replace(/\/+$/, '') + '/' + name;
}
function parentPath(p) {
  const t = (p || '').replace(/\/+$/, '');
  const i = t.lastIndexOf('/');
  return i <= 0 ? '/' : t.slice(0, i);
}
function baseName(p) {
  const t = (p || '').replace(/\/+$/, '');
  const i = t.lastIndexOf('/');
  return i < 0 ? t : t.slice(i + 1);
}

function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );
}

function fmtSize(b) {
  if (b == null) return '';
  if (b < 1024) return `${b} B`;
  const u = ['KB', 'MB', 'GB', 'TB'];
  let n = b;
  let i = -1;
  do {
    n /= 1024;
    i++;
  } while (n >= 1024 && i < u.length - 1);
  return `${n.toFixed(n < 10 ? 1 : 0)} ${u[i]}`;
}
function fmtDate(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

let toastTimer = null;
function toast(msg, isErr = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.toggle('err', isErr);
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), isErr ? 6000 : 3000);
}

function setStatus(kind, text) {
  const dot = $('#statusDot');
  dot.className = `dot ${kind}`;
  $('#statusText').textContent = text;
}

// ============================================================================
// Pane listing & navigation
// ============================================================================
async function loadPane(side, dirPath) {
  if (!dirPath) return;
  if (side === 'remote' && !state.remote.connected) return;
  try {
    const res = await apiFor(side).list(dirPath);
    state[side].path = res.path;
    state[side].entries = res.entries;
    renderPane(side);
  } catch (err) {
    toast(`Can't open ${dirPath}: ${err.message}`, true);
    pathbarEl(side).value = state[side].path || '';
  }
}

function renderPane(side) {
  const ul = filelistEl(side);
  ul.innerHTML = '';
  pathbarEl(side).value = state[side].path || '';
  const { entries } = state[side];
  if (!entries.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = '(empty folder)';
    ul.appendChild(li);
    return;
  }
  for (const en of entries) {
    const li = document.createElement('li');
    li.className = 'row';
    li.draggable = true;
    li.dataset.name = en.name;
    li.dataset.isdir = en.isDir ? '1' : '0';
    li.innerHTML =
      `<span class="ic">${en.isDir ? '📁' : '📄'}</span>` +
      `<span class="nm"></span>` +
      `<span class="sz">${en.isDir ? '' : fmtSize(en.size)}</span>` +
      `<span class="dt">${fmtDate(en.mtime)}</span>`;
    li.querySelector('.nm').textContent = en.name;
    ul.appendChild(li);
  }
}

async function paneAction(side, act) {
  if (side === 'remote' && !state.remote.connected) {
    toast('Connect to a remote host first.', true);
    return;
  }
  if (act === 'up') return loadPane(side, parentPath(state[side].path));
  if (act === 'refresh') return loadPane(side, state[side].path);
  if (act === 'home') {
    const home = await apiFor(side).home();
    return loadPane(side, home);
  }
  if (act === 'newfolder') return newFolder(side);
}

async function newFolder(side) {
  const name = await promptModal('New folder', 'Folder name', '');
  if (!name) return;
  try {
    await apiFor(side).mkdir(state[side].path, name);
    await loadPane(side, state[side].path);
  } catch (err) {
    toast(`Could not create folder: ${err.message}`, true);
  }
}

// ============================================================================
// Drag & drop
// ============================================================================
function wirePane(side) {
  const ul = filelistEl(side);

  // Selection + open
  ul.addEventListener('click', (e) => {
    const li = e.target.closest('.row');
    $$('.row.selected', ul).forEach((r) => r.classList.remove('selected'));
    if (li) li.classList.add('selected');
  });
  ul.addEventListener('dblclick', (e) => {
    const li = e.target.closest('.row');
    if (li && li.dataset.isdir === '1') {
      loadPane(side, joinPath(state[side].path, li.dataset.name));
    }
  });
  ul.addEventListener('contextmenu', (e) => {
    const li = e.target.closest('.row');
    if (!li) return;
    e.preventDefault();
    ctxTarget = {
      side,
      name: li.dataset.name,
      path: joinPath(state[side].path, li.dataset.name),
      isDir: li.dataset.isdir === '1',
    };
    showCtx(e.clientX, e.clientY);
  });

  // Drag source
  ul.addEventListener('dragstart', (e) => {
    const li = e.target.closest('.row');
    if (!li) return;
    const item = {
      side,
      name: li.dataset.name,
      path: joinPath(state[side].path, li.dataset.name),
      isDir: li.dataset.isdir === '1',
    };
    e.dataTransfer.setData('application/x-scp-item', JSON.stringify(item));
    e.dataTransfer.effectAllowed = 'copy';
    li.classList.add('dragging');
  });
  ul.addEventListener('dragend', (e) => {
    const li = e.target.closest('.row');
    if (li) li.classList.remove('dragging');
  });

  // Drop target
  ul.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    ul.classList.add('dragover');
  });
  ul.addEventListener('dragleave', (e) => {
    if (!ul.contains(e.relatedTarget)) ul.classList.remove('dragover');
  });
  ul.addEventListener('drop', (e) => handleDrop(side, e, ul));
}

async function handleDrop(targetSide, e, ul) {
  e.preventDefault();
  ul.classList.remove('dragover');

  // 1) Internal drag between panes
  const raw = e.dataTransfer.getData('application/x-scp-item');
  if (raw) {
    let item;
    try {
      item = JSON.parse(raw);
    } catch {
      return;
    }
    if (item.side === targetSide) return; // same side — nothing to do
    if (item.side === 'local' && targetSide === 'remote') {
      if (!state.remote.connected) return toast('Connect to a remote host first.', true);
      return runTransfer('upload', item.path, state.remote.path, item.name, 'remote');
    }
    if (item.side === 'remote' && targetSide === 'local') {
      return runTransfer('download', item.path, state.local.path, item.name, 'local');
    }
    return;
  }

  // 2) Files dragged in from Finder
  const files = Array.from(e.dataTransfer.files || []);
  if (files.length) {
    if (targetSide !== 'remote') {
      return toast('Drop Finder files onto the Remote side to upload them.', true);
    }
    if (!state.remote.connected) return toast('Connect to a remote host first.', true);
    for (const f of files) {
      const p = window.api.getPathForFile(f);
      if (!p) continue;
      await runTransfer('upload', p, state.remote.path, baseName(p), 'remote');
    }
  }
}

// ============================================================================
// Transfers
// ============================================================================
async function runTransfer(kind, src, destDir, name, destSide) {
  // Overwrite / merge confirmation when the destination already has the name.
  if (state[destSide].entries.some((en) => en.name === name)) {
    const ok = await confirmModal(
      `"${name}" already exists in the destination. ${
        kind === 'upload' ? 'Overwrite / merge it?' : 'Overwrite / merge it locally?'
      }`
    );
    if (!ok) return;
  }

  const verb = kind === 'upload' ? 'Uploading' : 'Downloading';
  showProgress(`${verb} ${name}…`);
  setStatus('busy', `${verb} ${name}…`);
  try {
    if (kind === 'upload') await window.api.transfer.upload(src, destDir);
    else await window.api.transfer.download(src, destDir);
    toast(`${name} transferred.`);
    await loadPane(destSide, state[destSide].path);
  } catch (err) {
    toast(`Transfer failed: ${err.message}`, true);
  } finally {
    hideProgress();
    restoreStatus();
  }
}

function onProgress({ name, mode, transferred, total }) {
  if (mode === 'bytes' && total > 0) {
    const pct = Math.min(100, Math.round((transferred / total) * 100));
    setProgress(`${name} — ${pct}%  (${fmtSize(transferred)} / ${fmtSize(total)})`, pct);
  } else {
    setProgress(`${name} — ${transferred} file(s)…`, null);
  }
}

function showProgress(label) {
  $('#progressWrap').classList.remove('hidden');
  $('#hint').classList.add('hidden');
  setProgress(label, 0);
}
function setProgress(label, pct) {
  $('#progressLabel').textContent = label;
  const bar = $('#progressBar');
  if (pct == null) {
    bar.classList.add('indet');
    bar.style.width = '';
  } else {
    bar.classList.remove('indet');
    bar.style.width = `${pct}%`;
  }
}
function hideProgress() {
  $('#progressWrap').classList.add('hidden');
  $('#hint').classList.remove('hidden');
  const bar = $('#progressBar');
  bar.classList.remove('indet');
  bar.style.width = '0%';
}
function restoreStatus() {
  if (state.remote.connected) setStatus('on', state.connLabel);
  else setStatus('off', 'Not connected');
}

// ============================================================================
// Connections
// ============================================================================
async function refreshConnections(selectId) {
  state.connections = await window.api.connections.list();
  const sel = $('#connSelect');
  sel.innerHTML = '';
  if (!state.connections.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'No saved connections — click Manage';
    sel.appendChild(opt);
  } else {
    for (const c of state.connections) {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.name}  (${c.username}@${c.host})`;
      sel.appendChild(opt);
    }
  }
  if (selectId) sel.value = selectId;
}

async function doConnect() {
  const id = $('#connSelect').value;
  if (!id) return toast('No connection selected — add one via Manage.', true);
  const conn = state.connections.find((c) => c.id === id);
  let secret;
  if (conn.authType === 'password') {
    secret = await secretModal('Password', `Password for ${conn.username}@${conn.host}`);
    if (secret === null) return;
  }
  await attemptConnect(id, secret);
}

async function attemptConnect(id, secret) {
  setStatus('busy', 'Connecting…');
  try {
    const res = await window.api.connect(id, secret);
    if (res.ok) {
      state.remote.connected = true;
      state.connLabel = `Connected: ${$('#connSelect').selectedOptions[0].textContent.trim()}`;
      setStatus('on', state.connLabel);
      $('#disconnectBtn').disabled = false;
      $('#connectBtn').disabled = true;
      await loadPane('remote', res.home);
    } else if (res.reason === 'passphrase') {
      setStatus('off', 'Not connected');
      const pass = await secretModal(
        'Key passphrase',
        'Your SSH key is encrypted. Enter its passphrase:'
      );
      if (pass === null) return;
      await attemptConnect(id, pass);
    } else {
      setStatus('off', 'Not connected');
      toast(`Connect failed: ${res.message}`, true);
    }
  } catch (err) {
    setStatus('off', 'Not connected');
    toast(`Connect failed: ${err.message}`, true);
  }
}

async function doDisconnect() {
  await window.api.disconnect();
  state.remote.connected = false;
  state.remote.path = null;
  state.remote.entries = [];
  $('#disconnectBtn').disabled = true;
  $('#connectBtn').disabled = false;
  setStatus('off', 'Not connected');
  const ul = filelistEl('remote');
  ul.innerHTML =
    '<li class="empty">Not connected. Pick a connection above and click Connect.</li>';
  pathbarEl('remote').value = '';
}

// ============================================================================
// Connection manager (modal)
// ============================================================================
async function openConnManager() {
  state.connections = await window.api.connections.list();
  const wrap = document.createElement('div');
  const rows = state.connections.length
    ? state.connections
        .map(
          (c) => `
      <li>
        <div class="meta">
          <div class="nm">${escapeHtml(c.name)}</div>
          <div class="sub">${escapeHtml(c.username)}@${escapeHtml(c.host)}:${c.port} · ${
            c.authType === 'password' ? 'password' : 'SSH key'
          }</div>
        </div>
        <button class="btn sm" data-edit="${c.id}">Edit</button>
        <button class="btn sm danger" data-del="${c.id}">Delete</button>
      </li>`
        )
        .join('')
    : '<li class="empty">No connections yet — click “Add new”.</li>';

  wrap.innerHTML = `
    <h2>Connections</h2>
    <ul class="conn-list">${rows}</ul>
    <div class="actions">
      <button class="btn" data-x="close">Close</button>
      <button class="btn primary" data-x="add">Add new</button>
    </div>`;

  $('[data-x="close"]', wrap).addEventListener('click', () => {
    hideOverlay();
    refreshConnections();
  });
  $('[data-x="add"]', wrap).addEventListener('click', () => openConnForm(null));
  $$('[data-edit]', wrap).forEach((b) =>
    b.addEventListener('click', () =>
      openConnForm(state.connections.find((c) => c.id === b.getAttribute('data-edit')))
    )
  );
  $$('[data-del]', wrap).forEach((b) =>
    b.addEventListener('click', async () => {
      const ok = await confirmModal('Delete this connection?');
      if (ok) await window.api.connections.delete(b.getAttribute('data-del'));
      openConnManager();
    })
  );
  showOverlay(wrap);
}

function openConnForm(conn) {
  const c = conn || {
    id: '',
    name: '',
    host: '',
    port: 22,
    username: '',
    authType: 'key',
    privateKeyPath: '',
  };
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <h2>${conn ? 'Edit' : 'New'} connection</h2>
    <div class="field"><label>Name</label><input data-f="name" placeholder="My remote desktop"></div>
    <div class="field"><label>Host / IP</label><input data-f="host" placeholder="e.g. 203.0.113.10 or server.example.com"></div>
    <div class="field"><label>Port</label><input data-f="port" type="number" value="22"></div>
    <div class="field"><label>Username</label><input data-f="username" placeholder="e.g. ubuntu"></div>
    <div class="field"><label>Authentication</label>
      <select data-f="authType">
        <option value="key">SSH key</option>
        <option value="password">Password</option>
      </select>
    </div>
    <div class="field" data-keyfield><label>Private key path</label>
      <input data-f="privateKeyPath" placeholder="~/.ssh/id_ed25519">
    </div>
    <div class="actions">
      <button class="btn" data-x="back">Back</button>
      <button class="btn primary" data-x="save">Save</button>
    </div>`;

  // Populate values (set via property to avoid HTML-escaping issues).
  $('[data-f="name"]', wrap).value = c.name || '';
  $('[data-f="host"]', wrap).value = c.host || '';
  $('[data-f="port"]', wrap).value = c.port || 22;
  $('[data-f="username"]', wrap).value = c.username || '';
  $('[data-f="privateKeyPath"]', wrap).value = c.privateKeyPath || '';
  const authSel = $('[data-f="authType"]', wrap);
  authSel.value = c.authType || 'key';

  const keyField = $('[data-keyfield]', wrap);
  const syncKey = () => keyField.classList.toggle('hidden', authSel.value !== 'key');
  authSel.addEventListener('change', syncKey);
  syncKey();

  $('[data-x="back"]', wrap).addEventListener('click', () => openConnManager());
  $('[data-x="save"]', wrap).addEventListener('click', async () => {
    const val = (f) => $(`[data-f="${f}"]`, wrap).value.trim();
    const payload = {
      id: c.id || undefined,
      name: val('name'),
      host: val('host'),
      port: Number(val('port')) || 22,
      username: val('username'),
      authType: authSel.value,
      privateKeyPath: val('privateKeyPath'),
    };
    if (!payload.host || !payload.username) {
      return toast('Host and username are required.', true);
    }
    const saved = await window.api.connections.save(payload);
    await refreshConnections(saved.id);
    openConnManager();
  });
  showOverlay(wrap);
}

// ============================================================================
// Context menu
// ============================================================================
function showCtx(x, y) {
  const m = $('#ctxMenu');
  m.style.left = `${x}px`;
  m.style.top = `${y}px`;
  m.classList.remove('hidden');
}
function hideCtx() {
  $('#ctxMenu').classList.add('hidden');
}
async function ctxAction(kind) {
  hideCtx();
  if (!ctxTarget) return;
  const { side, name, path } = ctxTarget;
  if (kind === 'rename') {
    const newName = await promptModal('Rename', 'New name', name);
    if (!newName || newName === name) return;
    try {
      await apiFor(side).rename(path, newName);
      await loadPane(side, state[side].path);
    } catch (err) {
      toast(`Rename failed: ${err.message}`, true);
    }
  } else if (kind === 'delete') {
    const ok = await confirmModal(`Delete "${name}"? This cannot be undone.`);
    if (!ok) return;
    try {
      await apiFor(side).delete(path);
      await loadPane(side, state[side].path);
    } catch (err) {
      toast(`Delete failed: ${err.message}`, true);
    }
  }
}

// ============================================================================
// Generic modals
// ============================================================================
function showOverlay(node) {
  const modal = $('#modal');
  modal.innerHTML = '';
  modal.appendChild(node);
  $('#modalOverlay').classList.remove('hidden');
  const firstInput = modal.querySelector('input, select');
  if (firstInput) firstInput.focus();
}
function hideOverlay() {
  $('#modalOverlay').classList.add('hidden');
  $('#modal').innerHTML = '';
}

function confirmModal(message) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <h2>Please confirm</h2>
      <div>${escapeHtml(message)}</div>
      <div class="actions">
        <button class="btn" data-x="cancel">Cancel</button>
        <button class="btn danger" data-x="ok">OK</button>
      </div>`;
    $('[data-x="cancel"]', wrap).addEventListener('click', () => {
      hideOverlay();
      resolve(false);
    });
    $('[data-x="ok"]', wrap).addEventListener('click', () => {
      hideOverlay();
      resolve(true);
    });
    showOverlay(wrap);
  });
}

function promptModal(title, label, initial = '') {
  return inputModal(title, label, initial, 'text');
}
function secretModal(title, label) {
  return inputModal(title, label, '', 'password');
}
function inputModal(title, label, initial, type) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <h2>${escapeHtml(title)}</h2>
      <div class="field"><label>${escapeHtml(label)}</label><input type="${type}"></div>
      <div class="actions">
        <button class="btn" data-x="cancel">Cancel</button>
        <button class="btn primary" data-x="ok">OK</button>
      </div>`;
    const input = $('input', wrap);
    input.value = initial;
    const ok = () => {
      const v = input.value;
      hideOverlay();
      resolve(v);
    };
    const cancel = () => {
      hideOverlay();
      resolve(null);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') ok();
      if (e.key === 'Escape') cancel();
    });
    $('[data-x="ok"]', wrap).addEventListener('click', ok);
    $('[data-x="cancel"]', wrap).addEventListener('click', cancel);
    showOverlay(wrap);
  });
}

// ============================================================================
// Init
// ============================================================================
async function init() {
  $('#connectBtn').addEventListener('click', doConnect);
  $('#disconnectBtn').addEventListener('click', doDisconnect);
  $('#manageBtn').addEventListener('click', openConnManager);

  $$('.pane-head').forEach((head) => {
    const side = head.closest('.pane').dataset.side;
    $$('[data-act]', head).forEach((btn) =>
      btn.addEventListener('click', () => paneAction(side, btn.dataset.act))
    );
  });

  $$('.pathbar').forEach((inp) =>
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') loadPane(inp.dataset.side, inp.value.trim());
    })
  );

  ['local', 'remote'].forEach(wirePane);

  $$('#ctxMenu [data-ctx]').forEach((it) =>
    it.addEventListener('click', () => ctxAction(it.dataset.ctx))
  );
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#ctxMenu')) hideCtx();
  });

  // Prevent the window from navigating when something is dropped outside a pane.
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  window.api.onProgress(onProgress);

  await refreshConnections();
  const home = await window.api.local.home();
  await loadPane('local', home);
}

window.addEventListener('DOMContentLoaded', init);
