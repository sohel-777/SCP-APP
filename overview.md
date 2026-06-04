# Project Overview (for AI agents & developers)

> Orientation doc for any LLM/agent working on this codebase. Read this first to
> get the full picture, then dive into the files it points to. End-user docs
> (install, SSH key setup, usage) live in [README.md](README.md) — don't
> duplicate them here; link instead.

---

## What this project is

**SCP App** is a macOS desktop GUI for transferring files between the local Mac
and a remote Linux machine over **SSH/SFTP**. It's a dual-pane file manager:
local filesystem on the left, remote filesystem on the right, **drag a file or
folder from one side to the other to transfer it** (both directions, recursive
like `scp -r`), with a live progress bar.

It exists to replace repetitive manual `scp -r ./dist user@host:/path/` commands
with a point-and-drag GUI, plus a saved-connections manager for one-click
reconnects.

**Status:** working MVP. Built and installed locally as `/Applications/SCP App.app`.

---

## Tech stack

- **Electron** (electron 33, `electronVersion` 33.4.11 at build) — desktop shell.
- **`ssh2-sftp-client`** (wraps `ssh2`) — all remote SFTP operations.
- **Node `fs/promises` / `os` / `path`** — local filesystem.
- **Vanilla JS renderer** — no framework, no bundler, no build step for the UI.
  This is deliberate: it keeps `ssh2`/`fs` strictly in the main process and
  there's nothing to transpile.
- **`electron-builder`** — packages the `.app` (and optionally a `.dmg`).
- **Python + Pillow** — *build-time only*, generates the app icon
  (`assets/make_icon.py`). Not a runtime dependency.

macOS only. Last build targeted **x64** (Intel); `uname -m` was `x86_64`.

---

## Architecture

Standard hardened-Electron three-layer split. **The renderer never touches
`fs`, `ssh2`, or `ipcRenderer` directly** — every capability is an explicit,
named function exposed through a `contextBridge` preload.

```
renderer (renderer/renderer.js, sandboxed UI)
   │  calls window.api.*   (the only bridge)
   ▼
preload (src/preload.js, contextBridge → window.api)
   │  ipcRenderer.invoke(channel, args)
   ▼
main process (src/main.js, owns ALL fs + ssh)
   ├─ src/lib/localfs.js      local filesystem (fs/promises)
   ├─ src/lib/sftp.js         remote SFTP session (ssh2-sftp-client)
   ├─ src/lib/connections.js  saved connection profiles (JSON in userData)
   └─ src/lib/knownhosts.js   host-key verification vs ~/.ssh/known_hosts
```

Security settings (in `src/main.js`): `contextIsolation: true`,
`nodeIntegration: false`, `sandbox: true`. CSP is set in `renderer/index.html`
(`default-src 'self'`; inline event handlers are forbidden, so the renderer
wires everything with `addEventListener`).

---

## File map (canonical responsibilities)

| File | Responsibility |
|------|----------------|
| `package.json` | Deps, npm scripts (`start`, `build`), and the `electron-builder` `build` config (appId `io.sohel.scpapp`, productName "SCP App", mac targets `dir`+`dmg`, icon `assets/icon.icns`, output `dist/`). |
| `src/main.js` | Electron entry. Creates the `BrowserWindow`, registers **all** `ipcMain.handle` channels, owns the **serialized transfer queue** (`enqueue`/`chain`), and forwards progress via `webContents.send('transfer:progress', …)`. |
| `src/preload.js` | The `contextBridge` that exposes `window.api` (the entire renderer↔main contract). Also exposes `getPathForFile` via `webUtils.getPathForFile` (for Finder drops) and `onProgress` (subscribe to progress events). |
| `src/lib/sftp.js` | Single module-level `ssh2-sftp-client` session. Connect (with host verifier + auth-error classification), list, upload (`uploadDir` for folders / `fastPut` for files), download (`downloadDir` / `fastGet`), mkdir, remove (`rmdir`/`delete`), rename, exists. All remote paths are POSIX. |
| `src/lib/localfs.js` | Local listing (`readdir` + `stat`, dirs-first sort) and mkdir/remove/rename/isDirectory/exists. |
| `src/lib/connections.js` | Load/save/delete connection profiles as JSON in `app.getPath('userData')/connections.json`. `sanitize()` strips secrets and expands `~` in key paths. **Never persists passwords or passphrases.** |
| `src/lib/knownhosts.js` | `createVerifier(host, port)` → an ssh2 `hostVerifier` that matches the server's key against `~/.ssh/known_hosts` (+ `.old`), handling plain and hashed (`|1|salt|hash`, HMAC-SHA1) entries and `[host]:port` tokens for non-22 ports. Returns a reason string on failure. |
| `renderer/index.html` | Two-pane layout, connection bar, progress/status bar, context menu, modal overlay, toast. Sets the CSP. |
| `renderer/renderer.js` | All UI logic: pane listing/navigation, drag-and-drop, transfers, the connection-manager + prompt/confirm/secret modals, and the context menu. |
| `renderer/styles.css` | Dark theme; includes the indeterminate progress-bar animation used for folder transfers. |
| `assets/make_icon.py` | Build-time icon generator (Pillow): blue gradient squircle + white transfer double-arrow, rendered at 4× and downscaled. Produces `assets/icon.png`; `sips`+`iconutil` turn it into `assets/icon.icns`. |

---

## The IPC contract (`window.api`)

This is the surface to extend when adding features. Defined in `src/preload.js`,
handled in `src/main.js`.

- `connections.list() / save(conn) / delete(id)` — manage profiles. A `conn` is
  `{ id, name, host, port, username, authType: 'key'|'password', privateKeyPath }`.
- `connect(id, secret?) / disconnect() / status()` — `connect` returns
  `{ ok, home }` on success, or `{ ok:false, reason:'passphrase' }` (renderer
  then prompts for the passphrase and retries) or `{ ok:false, reason:'error', message }`.
- `local.{home,list,mkdir,delete,rename,exists}` and
  `remote.{home,list,mkdir,delete,rename,exists}` — symmetric file ops per side.
  `list(path)` returns `{ path, entries:[{name,isDir,size,mtime}] }`.
- `transfer.upload(localPath, remoteDir) / download(remotePath, localDir)` —
  resolve when the (queued) transfer completes.
- `onProgress(cb)` — `cb({ name, mode:'bytes'|'files', transferred, total })`.
  `bytes` mode → byte percentage (single files); `files` mode → running file
  count (folders, since the recursive SFTP methods give no byte-level callback).
- `getPathForFile(file)` — resolve the absolute path of a Finder-dragged `File`.

---

## Key flows

**Connect:** renderer `doConnect` → (password auth prompts first) →
`attemptConnect` → `window.api.connect(id, secret)` → main looks up the profile →
`sftp.connect()` reads the private key / sets password, attaches the
`knownhosts` verifier, opens the session. On `reason:'passphrase'` the renderer
prompts and recurses. Success loads the remote home into the right pane.

**Transfer (the core feature):** a row is `draggable`; `dragstart` stashes
`{side, path, isDir, name}` in `dataTransfer` as `application/x-scp-item`. The
opposite pane is the drop target. `handleDrop` reads that payload (or
`dataTransfer.files` for Finder drops, resolved via `getPathForFile`) and calls
`runTransfer`, which confirms overwrite if the name exists, shows progress, and
invokes `transfer.upload/download`. Main `enqueue`s it onto the single-connection
queue and streams `transfer:progress` events back. On completion the destination
pane refreshes.

**Host verification:** ssh2 does NOT verify host keys by default, so
`knownhosts.createVerifier` enforces parity with the user's existing
`~/.ssh/known_hosts`. A missing or mismatched key fails the connect with a clear
message.

---

## Design decisions & rationale

- **Vanilla JS renderer, no bundler** — keeps `ssh2`/`fs` out of the renderer and
  avoids build tooling. If you add a framework, preserve the main/renderer split.
- **Single SFTP connection, serialized transfers** (`enqueue`/`chain` in main) —
  simplest correct behavior for an MVP. Parallel transfers would need multiple
  connections; the progress UI assumes one active transfer.
- **No secrets in the repo or on disk** — passwords/passphrases live only in
  memory during a connect; only non-secret profile fields are saved.
- **POSIX paths for remote, native for local** — remote always uses `path.posix`;
  the renderer treats both as POSIX since macOS is also POSIX.
- **Folder progress is a file count, not a percentage** — `uploadDir`/`downloadDir`
  expose no byte-level callback; only single-file `fastPut`/`fastGet` do.

## How to add a feature (pattern)

To add a new file/remote operation, thread it through all layers:
1. Implement it in `src/lib/localfs.js` and/or `src/lib/sftp.js`.
2. Register an `ipcMain.handle('<area>:<op>', …)` in `src/main.js`.
3. Expose it on `window.api` in `src/preload.js`.
4. Call it from `renderer/renderer.js` and update the UI.

---

## Build, run, install

See [README.md](README.md) for full instructions. Quick reference:

- Run from source: `npm install` then `npm start`.
- Build the app: `npx electron-builder --mac --dir` → `dist/mac/SCP App.app`
  (or `npm run build` for `.app` + `.dmg`).
- Install: copy `dist/mac/SCP App.app` into `/Applications`.

### ⚠️ Environment gotchas for agents

- **`ELECTRON_RUN_AS_NODE=1`**: some shells/sandboxes (including the one this
  project was built in) set this, which forces Electron to run as plain Node, so
  `require('electron')` returns a path string and `app` is `undefined`
  (`TypeError: Cannot read properties of undefined (reading 'whenReady')`).
  **`unset ELECTRON_RUN_AS_NODE` before `npm start` / launching electron.** This
  is an environment issue, not a code bug.
- **Process names**: a *packaged* app's processes are named `SCP App` /
  `SCP App Helper (…)`, NOT `Electron`. Only `npm start` (dev) runs a process
  literally named `Electron`. Grep accordingly when checking if it's running.
- **Code signing**: builds are unsigned (`CSC_IDENTITY_AUTO_DISCOVERY=false`).
  Fine for personal use; macOS may need right-click → Open the first time.
- **No real host/credentials in code**: example host/username were scrubbed to
  generic values (`203.0.113.10`, `ubuntu`). Keep it that way — never hardcode
  the user's real IP, username, or any secret.

---

## Runtime data location

Saved connections: `~/Library/Application Support/scp-app/connections.json`
(Electron `userData`). Created on first save. Not in the repo.

---

## Known limitations / future ideas

- One transfer at a time (serialized over a single connection).
- No drag-*out* to Finder yet (drag-in works via `webContents.startDrag` would be
  the path to add it).
- Folder transfers show a file count rather than a byte percentage.
- Possible additions: remember last-opened folder per side, a one-click
  "push my `dist`" favorite, a menubar shortcut, parallel transfers, or shelling
  out to native `scp`/`rsync` for speed (pure-JS SFTP is slower than native).
