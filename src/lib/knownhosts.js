'use strict';

// Builds an ssh2 `hostVerifier` that checks the server's host key against
// ~/.ssh/known_hosts — the same file your `scp`/`ssh` already trust.
// ssh2 does NOT verify host keys by default, so without this any server key
// would be accepted silently.

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

function knownHostsFiles() {
  const sshDir = path.join(os.homedir(), '.ssh');
  return [
    path.join(sshDir, 'known_hosts'),
    path.join(sshDir, 'known_hosts.old'),
  ];
}

// The host token as it appears in known_hosts: plain host for port 22,
// "[host]:port" otherwise.
function hostToken(host, port) {
  return Number(port) === 22 ? host : `[${host}]:${port}`;
}

// A single known_hosts line matches our host if a) it's a hashed entry
// (|1|salt|hash) whose HMAC-SHA1 of our token matches, or b) it's a plain,
// comma-separated host list that contains our token.
function lineMatchesHost(hostField, token) {
  if (hostField.startsWith('|1|')) {
    const parts = hostField.split('|'); // ['', '1', salt_b64, hash_b64]
    if (parts.length < 4) return false;
    try {
      const salt = Buffer.from(parts[2], 'base64');
      const expected = parts[3];
      const hmac = crypto
        .createHmac('sha1', salt)
        .update(token)
        .digest('base64');
      return hmac === expected;
    } catch {
      return false;
    }
  }
  return hostField.split(',').some((h) => h === token);
}

// Collect every host-key blob recorded for this host:port across the files.
function knownKeysFor(host, port) {
  const token = hostToken(host, port);
  const keys = [];
  for (const file of knownHostsFiles()) {
    let content;
    try {
      content = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const rawLine of content.split('\n')) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      // Format: [marker] hostfield keytype base64key [comment]
      let fields = line.split(/\s+/);
      if (fields[0] === '@cert-authority' || fields[0] === '@revoked') {
        fields = fields.slice(1);
      }
      if (fields.length < 3) continue;
      const [hostField, , keyB64] = fields;
      if (!lineMatchesHost(hostField, token)) continue;
      try {
        keys.push(Buffer.from(keyB64, 'base64'));
      } catch {
        /* skip malformed key */
      }
    }
  }
  return keys;
}

// Returns { verifier, getReason } — verifier is the ssh2 hostVerifier; if it
// rejects, getReason() explains why for a useful error message.
function createVerifier(host, port) {
  let reason = null;
  const verifier = (presentedKey) => {
    const known = knownKeysFor(host, port);
    if (known.length === 0) {
      reason =
        `Host ${host} is not in ~/.ssh/known_hosts. Run ` +
        `\`ssh ${host}\` once in a terminal to record its key, then retry.`;
      return false;
    }
    const ok = known.some((k) => k.equals(presentedKey));
    if (!ok) {
      reason =
        `Host key for ${host} does NOT match ~/.ssh/known_hosts ` +
        `(possible man-in-the-middle, or the server key changed).`;
    }
    return ok;
  };
  return { verifier, getReason: () => reason };
}

module.exports = { createVerifier };
