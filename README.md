# SCP App

A dual-pane, drag-and-drop file manager for moving files between your **Mac** and a **remote Linux machine** over SSH/SFTP — a GUI replacement for typing `scp -r ./dist user@host:/path/` over and over.

Your Mac is on the left, the remote machine is on the right. Drag a file or folder from one side to the other to transfer it (both directions, recursive like `scp -r`), with a live progress bar.

![icon](assets/icon.png)

---

## Features

- **Side-by-side panes** — local Mac (left) and remote Linux (right), each browsable independently.
- **Drag-and-drop transfers**
  - Local → Remote (upload) and Remote → Local (download).
  - Whole **folders transfer recursively** (like `scp -r`).
  - Drag straight from **Finder** onto the Remote side to upload.
- **Saved connections manager** — store multiple hosts (host / port / user / key) and connect in one click.
- **Live progress** — byte-percentage for single files, file-count for folders.
- **Basic file ops** — New Folder, Rename, Delete (right-click a row) on either side.
- **SSH-key auth by default** (passphrase prompt if your key is encrypted) or password auth.
- **Host-key verification** against your existing `~/.ssh/known_hosts` — the same trust your `scp`/`ssh` already use.

---

## Requirements

- macOS (built and tested on Intel / x64; for Apple Silicon see [Building](#building-the-app)).
- [Node.js](https://nodejs.org) 18+ and npm (developed on Node 24 / npm 11).
- An SSH key (default `~/.ssh/id_ed25519`) or a password for the remote host.

---

## How it works & one-time SSH setup

### How the app works

The app is an **SSH/SFTP client** with a graphical front-end. To browse and transfer files on your remote Linux machine, it logs in over SSH — exactly the same way `ssh` and `scp` do from your terminal. Nothing extra is installed on the remote machine; it just needs a normal SSH server (`sshd`), which Linux servers run by default.

When you connect, two things have to be true:

1. **The remote must accept your login.** You authenticate either with an **SSH key** (recommended — no password every time) or a **password**.
2. **Your Mac must already trust the remote's identity.** On the first-ever SSH connection to a host, its "host key" is saved to `~/.ssh/known_hosts`. This app verifies the remote against that file (same as `ssh`/`scp`), so the host must be recorded there once before the app will connect.

With **SSH-key auth**, you have a *key pair*: a **private key** (`~/.ssh/id_ed25519`, stays secret on your Mac — never share it) and a **public key** (`~/.ssh/id_ed25519.pub`, safe to share). The remote machine keeps a copy of your *public* key; the app proves it holds the matching *private* key. That's what lets you log in without a password.

> Prefer not to set up keys? You can use **Password** auth in the connection form instead and skip Steps 2–3 below — but you'll still need Step 4 (recording the host key), and key auth is more convenient and secure.

### First-time setup (do this once, in Terminal)

In the commands below, replace `ubuntu@203.0.113.10` with your real remote **username@host**.

**Step 1 — Check whether you already have an SSH key.**

```bash
ls -l ~/.ssh/id_ed25519 ~/.ssh/id_ed25519.pub
```

If both files are listed, you already have a key — **skip to Step 3**. If you see "No such file or directory", do Step 2.

**Step 2 — Generate a key pair.**

```bash
ssh-keygen -t ed25519 -C "your_email@example.com"
```

- When asked for a file location, press **Enter** to accept the default (`~/.ssh/id_ed25519`).
- When asked for a passphrase, you can press **Enter** twice for none, or set one for extra security (the app will prompt you for it each time you connect).

**Step 3 — Copy your *public* key to the remote machine.**

The easy way (you'll enter the remote password one last time):

```bash
ssh-copy-id ubuntu@203.0.113.10
```

If `ssh-copy-id` isn't installed, do it manually (one line):

```bash
cat ~/.ssh/id_ed25519.pub | ssh ubuntu@203.0.113.10 \
  "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
```

This appends your public key to the remote's `~/.ssh/authorized_keys` and sets the permissions SSH requires.

**Step 4 — Verify login and record the host key.**

```bash
ssh ubuntu@203.0.113.10
```

- The **first time**, SSH asks: *"The authenticity of host '…' can't be established … Are you sure you want to continue connecting?"* — type **`yes`** and press Enter. This saves the host's key to `~/.ssh/known_hosts`. **This step is required** — if you skip it, the app refuses to connect and tells you to run `ssh` once.
- If your key is set up correctly, you'll log in **without being asked for a password**. Type `exit` to disconnect.

If it still asks for a password, key auth isn't working yet — recheck Step 3 (the public key must be in the remote's `~/.ssh/authorized_keys`).

**Step 5 — You're ready.** Open the app and add the connection (see [Add a connection](#1-add-a-connection) below), then click **Connect**.

> **Server changed / "host key does NOT match"?** If the remote was rebuilt and its key changed, remove the stale entry first with `ssh-keygen -R 203.0.113.10`, then redo Step 4.

---

## Quick start (run from source)

```bash
npm install
npm start
```

A window opens with your Mac's home folder on the left. Add a connection (below), connect, and start dragging.

---

## Usage guide

### 1. Add a connection

Click **⚙ Manage → Add new** and fill in:

| Field | Example | Notes |
|-------|---------|-------|
| Name | `Remote desktop` | Any label you like. |
| Host / IP | `203.0.113.10` | The server address (IP or hostname). |
| Port | `22` | Default SSH port. |
| Username | `ubuntu` | Your remote user. |
| Authentication | `SSH key` | Or `Password`. |
| Private key path | `~/.ssh/id_ed25519` | Only for key auth. `~` is expanded automatically. |

Click **Save**, then **Close**. Connections are stored as JSON in
`~/Library/Application Support/scp-app/connections.json`.
**Passwords and passphrases are never saved** — they're prompted for at connect time and kept only in memory.

### 2. Connect

Pick the connection in the dropdown and click **Connect**.

- If your SSH key is encrypted, you'll be prompted for its **passphrase**.
- If you chose **Password** auth, you'll be prompted for the password.

On success the right pane fills with the remote home directory.

### 3. Navigate

In either pane:

- **Double-click** a folder to open it.
- **↑ Up** — go to the parent folder.
- **Home** — jump to the home directory.
- **⟳** — refresh the listing.
- Type a path into the path bar and press **Enter** to jump there.

### 4. Transfer

- **Upload:** drag a file/folder from the **left** pane onto the **right** pane.
- **Download:** drag from the **right** pane onto the **left** pane.
- **From Finder:** drag files from a Finder window onto the **right** pane to upload them.

The destination is whatever folder that pane is currently showing. A progress bar appears at the bottom; the destination refreshes when the transfer completes. If a name already exists at the destination, you'll be asked to confirm before overwriting/merging.

### 5. Manage files

Right-click any row for **Rename** or **Delete**. Use **New Folder** in a pane's header to create a directory on that side.

---

## Building the `.app`

Produce a double-clickable macOS app:

```bash
npm run build        # → dist/mac/SCP App.app  (+ a .dmg)
```

To build just the unpacked app (faster, no `.dmg`):

```bash
npx electron-builder --mac --dir
```

> **Apple Silicon:** the build targets the host architecture by default. On an M-series Mac it will produce an arm64 build automatically. To cross-build, pass `--x64` / `--arm64` / `--universal`.

> **Code signing:** builds are unsigned by default (fine for personal use). If electron-builder tries to sign and you don't have a certificate, set `CSC_IDENTITY_AUTO_DISCOVERY=false`.

### Install into /Applications

```bash
rm -rf "/Applications/SCP App.app"
cp -R "dist/mac/SCP App.app" /Applications/
open "/Applications/SCP App.app"
```

Then launch it from Spotlight, Launchpad, the Dock, or Finder like any other app.

### Updating after you change the code

While developing, you **don't** need to rebuild to try a change — just run `npm start`, which launches the current source directly.

When you're happy with a change and want to refresh the installed `/Applications` copy, run these three steps:

```bash
# 1. (optional) test the change live
npm start

# 2. rebuild the .app
npx electron-builder --mac --dir

# 3. replace the installed app, then relaunch
rm -rf "/Applications/SCP App.app" \
  && cp -R "dist/mac/SCP App.app" /Applications/ \
  && open "/Applications/SCP App.app"
```

If you changed the icon, regenerate it (see [Regenerating the icon](#regenerating-the-icon)) **before** step 2 so the new icon is baked into the build.

---

## Regenerating the icon

The icon is generated from a Python script using [Pillow](https://python-pillow.org). It draws a blue gradient squircle with a white transfer double-arrow at 4× resolution and downscales for crisp edges, then `sips` + `iconutil` assemble the `.icns`.

```bash
python3 -m venv /tmp/iconvenv
/tmp/iconvenv/bin/pip install pillow
/tmp/iconvenv/bin/python assets/make_icon.py     # → assets/icon.png

rm -rf assets/icon.iconset && mkdir -p assets/icon.iconset
for spec in "16:16x16" "32:16x16@2x" "32:32x32" "64:32x32@2x" \
            "128:128x128" "256:128x128@2x" "256:256x256" "512:256x256@2x" "512:512x512"; do
  px=${spec%%:*}; name=${spec##*:}
  sips -z $px $px assets/icon.png --out "assets/icon.iconset/icon_${name}.png" >/dev/null
done
cp assets/icon.png assets/icon.iconset/icon_512x512@2x.png
iconutil -c icns assets/icon.iconset -o assets/icon.icns
```

Edit `assets/make_icon.py` (colors `TOP`/`BOTTOM`, arrow geometry) to change the look.

---

## Architecture (internals)

Electron app with a strict main/renderer split:

- **Main process** owns all filesystem and SSH access. The renderer never touches `fs` or `ssh2` directly.
- **Renderer** (the UI) is sandboxed (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`) and talks to the main process only through a narrow `window.api` exposed by a `contextBridge` preload script.
- **Remote transfers** use [`ssh2-sftp-client`](https://www.npmjs.com/package/ssh2-sftp-client): `fastPut`/`fastGet` for single files (with a byte-level progress callback) and `uploadDir`/`downloadDir` for recursive folders.
- **Local listings** use Node's `fs/promises`.
- **Host-key verification** parses `~/.ssh/known_hosts` (including hashed `|1|…` entries) and matches the server's key, so connections fail loudly on a key mismatch.
- Transfers are **serialized through one connection** for simplicity.

### Project structure

```
scp_app/
├── package.json              # deps, scripts, electron-builder config
├── src/
│   ├── main.js               # Electron entry: window + all IPC handlers
│   ├── preload.js            # contextBridge — exposes window.api to the UI
│   └── lib/
│       ├── sftp.js           # remote SFTP session wrapper (ssh2-sftp-client)
│       ├── localfs.js        # local filesystem ops (fs/promises)
│       ├── connections.js    # load/save connection profiles (JSON in userData)
│       └── knownhosts.js     # hostVerifier against ~/.ssh/known_hosts
├── renderer/
│   ├── index.html            # two-pane layout
│   ├── renderer.js           # listings, navigation, drag-and-drop, modals
│   └── styles.css            # UI styling
└── assets/
    ├── make_icon.py          # icon generator
    ├── icon.png              # 1024×1024 source icon
    └── icon.icns             # packaged icon
```

---

## Troubleshooting

**`TypeError: Cannot read properties of undefined (reading 'whenReady')` when running `npm start`.**
Your shell has `ELECTRON_RUN_AS_NODE=1` set, which forces Electron to run as plain Node. Clear it:
```bash
unset ELECTRON_RUN_AS_NODE
npm start
```

**"Host key does NOT match known_hosts" on connect.**
The server's key isn't in (or differs from) `~/.ssh/known_hosts`. Connect once over the terminal to record/refresh it:
```bash
ssh user@host
```
If the key legitimately changed, remove the stale entry with `ssh-keygen -R host` first.

**macOS says the app is from an "unidentified developer".**
It's unsigned. Right-click the app → **Open** once to trust it.

**The Dock/Finder shows a generic icon.**
That's macOS's icon cache. It refreshes on its own; logging out and back in forces it.

**Transfers feel slow.**
`ssh2-sftp-client` is pure-JS SFTP — slower than native `scp`. Options if it matters: enable SSH compression, parallelize chunked transfers, or shell out to the system `scp`/`rsync` for the byte-pushing while keeping this GUI as the front-end.

---

## Known limitations / ideas

- One transfer at a time (serialized over a single connection).
- No drag *out* to Finder yet (drag in works).
- Folder transfers show a file count rather than a byte percentage (the recursive SFTP methods don't expose byte-level progress).

Possible additions: remembering the last-opened folder per side, a one-click "push my `dist`" favorite, a menubar shortcut, or parallel transfers.
