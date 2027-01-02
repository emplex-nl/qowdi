// The picture of a person. The browser makes it small; here it is checked, kept like other private files, and shown only to who is signed in on this server.
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { emit } from './bus.js';
import { dir } from './config.js';
import { get, id, update } from './db.js';
import { fail } from './fail.js';
import { sniff } from './files.js';

const MAX = 2_000_000; const KINDS = ['image/jpeg', 'image/png', 'image/webp'];
const keyOf = (userId) => get('SELECT avatar FROM users WHERE id=?', userId)?.avatar || ''; const at = (key) => join(dir('avatars'), key);
// Every picture has a name of its own, so the address changes with it and a browser never shows the old one.
export const avatarOf = (userId) => { const key = keyOf(userId); return key ? `/api/avatar/${key}` : ''; };
async function put(userId, key) { const old = keyOf(userId); update('users', userId, { avatar: key }); if (old) await rm(at(old), { force: true }); emit(userId, 'changed', { what: 'status' }); }

// Only behind the sign-in of the app: http.js lets no API key in here, and agents have no tool for it.
export const avatarApi = {
  async 'POST /api/avatar'(c) {
    const b = await c.raw(MAX); const kind = sniff(b); if (!KINDS.includes(kind) || (kind === 'image/jpeg' && b[2] !== 0xff)) fail(400, 'Use a JPEG, PNG or WebP picture.');
    const key = id(); await writeFile(at(key), b, { mode: 0o600 }); await put(c.user.id, key); c.send(200, { avatar: avatarOf(c.user.id) });
  },
  async 'DELETE /api/avatar'(c) { await put(c.user.id, ''); c.send(200, { avatar: '' }); },
  async 'GET /api/avatar/:id'(c) {
    const key = get('SELECT avatar FROM users WHERE avatar=?', c.params.id)?.avatar; const b = key && await readFile(at(key)).catch(() => null); if (!b) fail(404, 'There is no picture.');
    c.bytes(b, sniff(b) || 'application/octet-stream', { 'Cache-Control': 'private, max-age=31536000, immutable', 'Content-Security-Policy': "sandbox; default-src 'none'" });
  },
};
