// The computers that lend their folders to agents. An app or terminal on such a computer keeps one line open to this server (link.js);
// the agent thinks here, and every file and command goes over that line. So a session can be followed and steered from any device.
import { randomBytes } from 'node:crypto';
import { connect } from 'node:net';
import { createWebSocketStream, WebSocketServer } from 'ws';
import { emit } from './bus.js';
import { get } from './db.js';
import { fail } from './fail.js';
import { PARTNERS, startPartner } from './partner.js';
import { launch, ops, SLICE, terminal } from './runner.js';

const links = new Set(); const tunnels = new Map(); const server = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024, perMessageDeflate: false });
const clean = (s, n) => String(s ?? '').replace(/[\x00-\x1f\x7f]/g, '').slice(0, n);
const within = (folder, cwd) => cwd === folder || (cwd.startsWith(folder) && /[\\/]/.test(cwd[folder.length]));
const signedIn = (l) => !!get('SELECT 1 FROM sessions WHERE hash=?', l.hash);
function find(t) { for (const l of links) if (l.userId === t.user_id && l.id === t.device_id && l.folders.some((f) => within(f, t.cwd))) { if (signedIn(l)) return l; l.ws.terminate(); } return null; }
export const online = (t) => t.place !== 'device' || !!find(t);
export const offline = (t) => Object.assign(new Error(`${t.device || 'That computer'} is offline. Open Qowdi there to go on.`), { status: 409, offline: true });
// A line that drops for a moment, such as Wi-Fi, comes back by itself.
async function found(t, signal, ms = 20_000) { for (const end = Date.now() + ms; ;) { const l = find(t); if (l) return l; signal?.throwIfAborted(); if (Date.now() >= end) throw offline(t); await new Promise((r) => setTimeout(r, 250)); } }
export const reach = (t, ms = 3000) => t.place === 'device' ? found(t, null, ms) : null;
export async function folderOn(userId, deviceId, cwd) {
  const l = [...links].find((x) => x.userId === userId && x.id === deviceId && x.folders.some((f) => within(f, cwd)));
  if (!l) fail(403, 'Open that folder in the Qowdi app or terminal on the computer it is on.');
  const real = await send(l, 'where', cwd, {}, { ms: 10_000 }).catch((e) => fail(403, e.message)); return { place: 'device', device_id: l.id, device: l.name, cwd: clean(real, 1000) };
}
export const computers = (userId) => { const seen = new Map(); for (const l of links) if (l.userId === userId) { const c = seen.get(l.id) || { id: l.id, name: l.name, folders: [], partners: [] }; c.partners = [...new Set([...c.partners, ...l.partners])]; c.folders = [...new Set([...c.folders, ...l.folders])]; seen.set(l.id, c); } return [...seen.values()]; };

const LOST = 'The connection to that computer dropped while this ran. Look at what happened before you run it again.';
function send(l, op, cwd, args, { signal, ms }) {
  return new Promise((ok, no) => {
    const id = randomBytes(8).toString('hex'); const done = (f, v) => { l.calls.delete(id); clearTimeout(timer); signal?.removeEventListener('abort', abort); f(v); };
    const abort = () => { say(l, { cancel: id }); done(no, new Error('Stopped.')); }; const timer = setTimeout(() => { say(l, { cancel: id }); done(no, new Error('That computer did not answer in time.')); }, ms);
    if (signal?.aborted) return abort(); signal?.addEventListener('abort', abort, { once: true });
    l.calls.set(id, { ok: (v) => done(ok, v), no: (e) => done(no, e) }); say(l, { id, op, cwd, args });
  });
}
const say = (l, m) => { if (l.ws.readyState === 1) l.ws.send(JSON.stringify(m)); };
async function call(t, op, args = {}, { signal } = {}) {
  const ms = (Number(args.timeout) || (op === 'run' ? 120_000 : 30_000)) + 15_000;
  for (let n = 0; ; n++) try { return await send(await found(t, signal), op, t.cwd, args, { signal, ms }); } catch (e) { if (!e.dropped) throw e; if (op === 'run' || n) throw new Error(LOST); }
}

// The same hands for every project, wherever it is. `here` is this computer.
export const here = (cwd) => ({ ...Object.fromEntries(Object.entries(ops).map(([k, f]) => [k, async (args = {}, more) => f(cwd, args, more)])), launch: (line, on) => launch(cwd, line, on), terminal: (size, on) => terminal(cwd, size, on), partner: async (kind, on, more) => startPartner(cwd, kind, on, more), connect: (at) => connect(at.port, at.host) });
export function there(t) {
  const plain = Object.fromEntries(Object.keys(ops).map((k) => [k, (args, more) => call(t, k, args, more)])); let home;
  return {
    ...plain, async bytes(a) { const r = await call(t, 'bytes', a); return r && { size: Number(r.size) || 0, data: Buffer.from(String(r.data), 'base64').subarray(0, SLICE) }; },
    async launch(line, on) {
      const l = home = await found(t); const app = randomBytes(8).toString('hex'); l.apps.set(app, on); let r; try { r = await send(l, 'start', t.cwd, { app, command: line }, { ms: 30_000 }); } catch (e) { l.apps.delete(app); throw e.dropped ? offline(t) : e; }
      const ask = (op) => send(l, op, t.cwd, { app }, { ms: 10_000 });
      return { want: Number(r.want), app, async ports() { const p = await ask('ports').catch(() => []); return Array.isArray(p) ? p.filter((x) => Number.isInteger(x?.port)).slice(0, 20).map((x) => ({ host: x.host === '::1' ? '::1' : '127.0.0.1', port: x.port })) : []; }, halt() { l.apps.delete(app); if (links.has(l)) ask('halt').catch(() => {}); } };
    },
    async partner(kind, on) {
      const l = await found(t, null, 3000); const app = randomBytes(8).toString('hex'); l.apps.set(app, on); try { await send(l, 'partner', t.cwd, { kind, app }, { ms: 15_000 }); } catch (e) { l.apps.delete(app); throw e.dropped ? offline(t) : Object.assign(e, { status: 409 }); }
      return { feed: (text) => say(l, { feed: app, text }), halt() { l.apps.delete(app); if (links.has(l)) send(l, 'halt', t.cwd, { app }, { ms: 10_000 }).catch(() => {}); } };
    },
    async terminal(size, on) {
      const l = await found(t, null, 3000); const app = randomBytes(8).toString('hex'); l.apps.set(app, on); try { await send(l, 'terminal', t.cwd, { ...size, app }, { ms: 15_000 }); } catch (e) { l.apps.delete(app); throw e.dropped ? offline(t) : Object.assign(e, { status: 409 }); }
      return { feed: (text) => say(l, { feed: app, text }), size: (s) => say(l, { feed: app, ...s }), halt() { l.apps.delete(app); if (links.has(l)) send(l, 'halt', t.cwd, { app }, { ms: 10_000 }).catch(() => {}); } };
    },
    connect: (at, app) => tunnel(home, app, at.port),
  };
}
export const hands = (t, cwd) => t.place === 'device' ? there(t) : here(cwd);

// A line to a port over there, as a stream. The other side calls back with a key that works once.
function tunnel(l, app, port) {
  return new Promise((ok, no) => {
    if (!l || !links.has(l)) return no(new Error('That computer is offline.')); const key = randomBytes(24).toString('hex');
    const timer = setTimeout(() => { tunnels.delete(key); no(new Error('That computer did not answer.')); }, 10_000);
    tunnels.set(key, { link: l, no: () => { clearTimeout(timer); no(new Error('That port is closed.')); }, take(ws) { clearTimeout(timer); const s = createWebSocketStream(ws); l.streams.add(s); s.once('close', () => l.streams.delete(s)); s.on('error', () => {}); for (const k of ['setKeepAlive', 'setNoDelay', 'setTimeout', 'ref', 'unref']) s[k] ||= () => s; ok(s); } });
    say(l, { tunnel: key, app, port });
  });
}

// Called for every WebSocket, after http.js checked where it comes from and who it is.
export function accept(user, req, socket, head) {
  const path = req.url.split('?')[0]; const key = /^\/api\/device\/tunnel\/(\w+)$/.exec(path)?.[1];
  if (key) { const t = tunnels.get(key); if (!t || t.link.userId !== user.id) return false; tunnels.delete(key); server.handleUpgrade(req, socket, head, (ws) => t.take(ws)); return true; }
  if (path !== '/api/device/link') return false;
  server.handleUpgrade(req, socket, head, (ws) => welcome(ws, user)); return true;
}
function welcome(ws, user) {
  const l = { ws, userId: user.id, hash: user.hash, id: '', name: '', folders: [], calls: new Map(), apps: new Map(), streams: new Set() }; let alive = true;
  const changed = () => { emit(l.userId, 'changed', { what: 'computers' }); emit(l.userId, 'changed', { what: 'threads' }); };
  const folders = (list) => { l.folders = (Array.isArray(list) ? list : []).filter((f) => typeof f === 'string' && f.length > 1 && f.length < 1000).slice(0, 100); };
  const beat = setInterval(() => { if (!alive || !signedIn(l)) return ws.terminate(); alive = false; ws.ping(); say(l, { ping: 1 }); }, 25_000); const late = setTimeout(() => { if (!l.id) ws.terminate(); }, 10_000);
  ws.on('pong', () => { alive = true; }); ws.on('error', () => {});
  ws.on('message', (data) => {
    alive = true; let m; try { m = JSON.parse(data); } catch { return; } if (!m || typeof m !== 'object') return;
    if (m.hello && !l.id) { const id = clean(m.hello.id, 60); if (!id || !signedIn(l)) return ws.terminate(); Object.assign(l, { id, name: clean(m.hello.name, 60).replace(/\.local$/i, '').replaceAll('-', ' ') || 'Computer', kind: clean(m.hello.kind, 20), partners: Object.keys(PARTNERS).filter((k) => Array.isArray(m.hello.partners) && m.hello.partners.includes(k)) }); folders(m.hello.folders); links.add(l); say(l, { ready: true }); return changed(); }
    if (!l.id) return;
    if (m.folders) { folders(m.folders); return changed(); }
    if (m.refused) { const t = tunnels.get(m.refused); if (t?.link === l) { tunnels.delete(m.refused); t.no(); } return; }
    if (m.app) { const on = l.apps.get(m.app); if (!on) return; if (typeof m.log === 'string') on.log(m.log); else if ('exit' in m) { l.apps.delete(m.app); on.exit(Number(m.exit) || 0); } return; }
    const c = l.calls.get(m.id); if (c) 'ok' in m ? c.ok(m.ok) : c.no(new Error(clean(m.err, 600) || 'That did not work.'));
  });
  ws.on('close', () => {
    clearInterval(beat); clearTimeout(late); if (!links.delete(l)) return;
    for (const c of [...l.calls.values()]) c.no(Object.assign(new Error(LOST), { dropped: true })); for (const on of l.apps.values()) { on.log(`\n${l.name} went offline.`); on.exit(1); } for (const s of l.streams) s.destroy(); changed();
  });
}
export const closeDevices = () => { for (const l of links) l.ws.terminate(); };
