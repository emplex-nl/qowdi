// Apps made in Code, running in their sandbox, and the address where you look at them.
// An app is told to listen on this computer only. What you open is a small gate in front of it: it has its own port, so the app can never act as
// Qowdi, it lets in only who got a ticket from Qowdi, and it only leads to ports that belong to the app itself.
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Agent, createServer, request } from 'node:http';
import { createServer as createTls } from 'node:https';
import { extname, join } from 'node:path';
import { Transform } from 'node:stream';
import { outside, HOME, allowedHosts, config } from './config.js';
import { emit } from './bus.js';
import { get, update } from './db.js';
import { online } from './devices.js';
import { fail } from './fail.js';
import { certificate, door, onClose } from './lan.js';
import { SLICE } from './runner.js';
import { single } from './shell.js';

const apps = new Map(); const MAX = 4; const IDLE = 60 * 60_000; const RANGE = 20;
const PIDS = join(HOME, 'apps.json');
const TYPES = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', mp3: 'audio/mpeg', wav: 'audio/wav', mp4: 'video/mp4', webm: 'video/webm', wasm: 'application/wasm', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8', pdf: 'application/pdf', webmanifest: 'application/manifest+json', map: 'application/json', glb: 'model/gltf-binary' };

// How to run what is in this folder: its own dev script, else its web page. Also looks one folder down.
function guess(found) {
  const at = new Map((Array.isArray(found) ? found : []).map((d) => [String(d.dir), d])); const has = (d, f) => !!at.get(d)?.has?.includes(f);
  for (const [d, { scripts }] of at) {
    const script = has(d, 'package.json') && ['dev', 'start', 'serve', 'preview'].find((s) => scripts?.includes(s)); if (!script) continue;
    const npm = has(d, 'pnpm-lock.yaml') ? 'pnpm' : has(d, 'yarn.lock') ? 'yarn' : has(d, 'bun.lock') || has(d, 'bun.lockb') ? 'bun' : 'npm';
    return { command: `${d === '.' ? '' : `cd ${single(d)} && `}([ -d node_modules ] || ${npm} install) && ${npm} run ${script}` };
  }
  for (const d of ['.', 'public', 'dist', 'build', 'docs', ...at.keys()]) if (has(d, 'index.html')) return { folder: d };
  return null;
}

const changed = (app) => emit(app.userId, 'changed', { what: 'app', threadId: app.id });
const note = (app, text) => { app.log = (app.log + String(text).replace(/\x1b\[[\d;?]*[A-Za-z]/g, '')).slice(-20_000); };
// An app on another computer is reached over the line that computer opened (see devices.js).
const route = (app, at) => app.proc?.app ? { ...at, agent: app.agent ||= Object.assign(new Agent({ keepAlive: true, maxSockets: 24 }), { createConnection(o, done) { app.on.connect({ port: o.port, host: o.host }, app.proc?.app).then((s) => done(null, s), done); } }) } : at;
const showsPage = (app, at) => new Promise((ok) => { const r = request({ ...route(app, at), path: '/', headers: { Host: `localhost:${at.port}`, Accept: 'text/html' }, timeout: 4000 }, (res) => { res.resume(); ok(/html/.test(res.headers['content-type'] || '')); }); r.once('error', () => ok(false)); r.once('timeout', () => r.destroy()); r.end(); });
async function watch(app) {
  for (let i = 0; app.state === 'starting' && i < 900; i++) {
    const list = await app.proc.ports(); let at = list.find((p) => p.port === app.want);
    // With a web page and a service next to each other, show the page. A service that is up first gets a moment of company.
    if (!at) for (const p of list) if (await showsPage(app, p)) { at = p; break; }
    if (!at && list.length) { app.early = (app.early || 0) + 1; if (app.early > 6) at = list[0]; }
    if (app.state !== 'starting') return;
    if (at) { app.at = at; app.state = 'running'; app.used = Date.now(); return settle(app); }
    await new Promise((r) => setTimeout(r, i < 40 ? 250 : 800));
  }
  if (app.state === 'starting') { note(app, '\nThe app did not open a port.'); app.why = 'It did not open a web page.'; halt(app); app.state = 'stopped'; settle(app); }
}
// What went wrong in the page, as the page itself or the app's answers tell it. Each thing once, until the page is loaded again.
function fault(app, text, path = '') {
  text = String(text).replace(/https?:\/\/[^\s/)]+:\d+(?=\/)/g, '').slice(0, 600).trim(); if (!text || app.faults.length >= 10 || app.faults.some((f) => f.text === text)) return;
  app.faults.push({ text, path: String(path).slice(0, 200) }); emit(app.userId, 'changed', { what: 'faults', threadId: app.id });
}
const fine = (app) => { if (!app.faults.length) return; app.faults = []; emit(app.userId, 'changed', { what: 'faults', threadId: app.id }); };
export const faultsOf = (app) => { const l = app.faults; fine(app); return l.map((f) => `${f.text}${f.path ? ` (on ${f.path})` : ''}`); };
export function hear(app, b) { app.used = Date.now(); if (b.fresh) return fine(app); if (typeof b.text === 'string') fault(app, b.text, typeof b.path === 'string' ? b.path : ''); }
// While an agent looks at the page itself, what it meets is not the user's news.
export const checking = (app) => { app.checking++; return () => { app.checking--; }; };
export const inside = async (app) => `http://127.0.0.1:${(await entry(app, 'http')).address().port}/__qowdi/${app.key}`;
const settle = (app) => { for (const f of app.waiting.splice(0)) f(); changed(app); };
const wait = (app, ms) => app.state !== 'starting' ? null : new Promise((ok) => { const timer = setTimeout(ok, ms); app.waiting.push(() => { clearTimeout(timer); ok(); }); });

const remember = () => writeFileSync(PIDS, JSON.stringify([...apps.values()].filter((a) => a.proc && a.born).map((a) => ({ pid: a.proc.pid, born: a.born }))), { mode: 0o600 });
const born = (pid) => { try { return execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
// After a crash an app may still be there. Its start time tells it from a stranger that got the same number.
export function cleanApps() {
  let list = []; try { list = JSON.parse(readFileSync(PIDS, 'utf8')); } catch { return; }
  for (const { pid, born: then } of list) if (Number.isInteger(pid) && pid > 1 && then && born(pid) === then) try { process.kill(-pid, 'SIGKILL'); } catch { /* gone */ }
  rmSync(PIDS, { force: true });
}
function halt(app) { const { proc } = app; if (!proc) return; app.proc = null; proc.halt(); app.agent?.destroy(); app.agent = null; remember(); }
export function stop(id) { const app = apps.get(id); if (!app) return; apps.delete(id); app.state = 'stopped'; halt(app); for (const g of Object.values(app.gates)) g.then(shut, () => {}); settle(app); }
export const stopApps = () => { const some = [...apps.values()].some((a) => a.proc && !a.proc.app); for (const id of [...apps.keys()]) stop(id); return some; };
setInterval(() => { for (const a of apps.values()) if (!a.open && a.state !== 'starting' && Date.now() - a.used > IDLE) stop(a.id); }, 60_000).unref();

// `on` reaches the project (devices.js), `command` what to run there. Without a command it finds out by itself.
export async function start(t, on, { command = '', ms = 0 } = {}) {
  command = String(command || '').trim().slice(0, 2000); const plan = command ? { command } : guess(await on.peek()) || (t.app && { command: t.app });
  if (!plan) fail(409, 'There is nothing to run yet. Make an index.html or a package.json with a dev script first, or give a command.');
  stop(t.id);
  const old = [...apps.values()].sort((a, b) => a.used - b.used); while (old.length >= MAX) stop(old.shift().id);
  const app = { id: t.id, userId: t.user_id, on, ...plan, state: 'starting', log: '', why: '', code: null, gates: {}, key: randomBytes(24).toString('base64url'), waiting: [], used: Date.now(), open: 0, faults: [], checking: 0 };
  apps.set(t.id, app);
  if (command && command !== t.app) update('threads', t.id, { app: command });
  if (plan.folder) { app.root = plan.folder; app.state = 'running'; changed(app); return app; }
  let proc; const ended = (code) => { app.gone = true; if (app.state === 'stopped') return; app.code = code; app.why = `It stopped with code ${code}.`; halt(app); app.state = 'stopped'; settle(app); };
  try { proc = await on.launch(plan.command, { log: (text) => note(app, text), exit: ended }); } catch (e) { if (apps.get(t.id) === app) stop(t.id); throw e; }
  if (apps.get(t.id) !== app || app.gone) { proc.halt(); return app; }
  app.proc = proc; app.want = proc.want; app.born = proc.pid ? born(proc.pid) : ''; remember(); changed(app); watch(app);
  if (ms) await wait(app, ms);
  return app;
}
export const appOf = (id) => apps.get(id);
export const running = (id) => ['starting', 'running'].includes(apps.get(id)?.state);

// What the screen shows. The address fits how you came in: http here, https from another device.
export async function view(t, on, { secure, host } = {}) {
  const app = apps.get(t.id); const plan = app || (on && online(t) && guess(await on.peek().catch(() => []))) || (t.app ? { command: t.app } : {}); const out = { state: app?.state || 'none', command: plan.command || '', page: !!plan.folder, log: app?.log || '', why: app?.why || '', faults: app?.faults || [], url: '', root: '', port: 0 };
  if (app?.state !== 'running' || !host) return out;
  // On the computer that runs it, the app is simply at its own address there.
  if (t.place === 'device') { out.root = app.root || ''; out.port = app.at?.port || 0; }
  const name = host.replace(/:\d+$/, '').toLowerCase();
  if (outside().includes(name)) {
    // Without a domain for apps there is still the address of this computer, which works on the same network.
    if (!names().length) { const at = door().links[0]?.url; if (!at) return { ...out, why: 'Access from other devices is off.' }; return { ...out, near: `https://${new URL(at).hostname}:${(await entry(app, 'https')).address().port}/__qowdi/${app.key}` }; }
    if (!front(app)) return { ...out, why: 'Too many apps are open. Stop another one first.' };
    app.home = name; return { ...out, url: `https://${app.host}/__qowdi/${app.key}` };
  }
  const kind = secure ? 'https' : 'http'; const server = await entry(app, kind);
  return { ...out, url: `${kind}://${name}:${server.address().port}/__qowdi/${app.key}` };
}

// From the internet an app has a name of its own instead of a port. It is never the name of Qowdi, and the gate in front is the same.
const names = () => config.previewHosts.map((h) => h.toLowerCase()); const nameOf = (req) => (req.headers.host || '').replace(/:\d+$/, '').toLowerCase();
const wild = () => names().find((h) => h.startsWith('*.'))?.slice(1);
export const isFront = (req) => { const n = nameOf(req); const w = wild(); return !outside().includes(n) && (names().includes(n) || (!!w && n.endsWith(w) && /^[a-z0-9-]+$/.test(n.slice(0, -w.length)))); };
function front(app) {
  const w = wild(); if (w) return app.host = createHash('sha256').update(app.id).digest('hex').slice(0, 12) + w; // the same for as long as the session exists
  const all = names(); if (all.includes(app.host)) return app.host; const taken = new Set([...apps.values()].map((a) => a.host)); const from = createHash('sha256').update(app.id).digest()[0];
  return app.host = all.map((_, i) => all[(from + i) % all.length]).find((h) => !taken.has(h));
}
const shown = (req) => [...apps.values()].find((a) => a.host === nameOf(req));
export function serveFront(req, res) { req.away = true; const app = shown(req); if (!app) return page(res, 404, 'This app is not running.'); handle(app, req, res).catch((e) => page(res, 500, e.status ? e.message : 'This could not be shown.')); }
export function wireFront(req, socket, head) { req.away = true; const app = shown(req); app ? wire(app, req, socket, head) : socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n'); }

const entry = (app, kind) => app.gates[kind] ||= gate(app, kind).catch((e) => { delete app.gates[kind]; throw e; });
function shut(server) { server.close(); server.closeAllConnections(); for (const s of server.wires) s.destroy(); }
onClose(() => { for (const a of apps.values()) { a.gates.https?.then(shut, () => {}); delete a.gates.https; } });
async function gate(app, kind) {
  if (kind === 'https' && !door().on) fail(409, 'Access from other devices is off.');
  const answer = (req, res) => { handle(app, req, res).catch((e) => page(res, 500, e.status ? e.message : 'This could not be shown.')); };
  const server = kind === 'https' ? createTls(certificate(), answer) : createServer(answer); server.wires = new Set();
  server.on('upgrade', (req, socket, head) => wire(app, req, socket, head)); server.on('connection', (s) => { server.wires.add(s); s.once('close', () => server.wires.delete(s)); });
  // Every session starts looking at its own port, so what one app keeps in the browser rarely ends up with another.
  const from = createHash('sha256').update(app.id).digest()[0] % RANGE; const base = config.previewPort + (kind === 'https' ? RANGE : 0);
  for (let i = 0; i < RANGE; i++) {
    const ok = await new Promise((done) => { const no = () => done(false); server.once('error', no); server.listen(base + ((from + i) % RANGE), kind === 'https' ? '0.0.0.0' : '127.0.0.1', () => { server.off('error', no); done(true); }); });
    if (ok) { server.on('error', () => {}); return server; }
  }
  return fail(503, 'No free port for the preview.');
}
const cookieName = (req) => `qw-${req.socket.localPort}`;
function allowed(app, req) {
  return (req.away ? app.host === nameOf(req) : allowedHosts().has(nameOf(req))) && apps.get(app.id) === app && !!get('SELECT 1 FROM threads WHERE id=?', app.id);
}
const signed = (app, req) => (req.headers.cookie || '').split(/;\s*/).includes(`${cookieName(req)}=${app.key}`);
const scheme = (req) => req.away || req.socket.encrypted ? 'https' : 'http';
const frame = (app, req) => req.away ? `frame-ancestors https://${app.home}` : `frame-ancestors ${scheme(req)}://${(req.headers.host || '').replace(/:\d+$/, '')}:${req.socket.encrypted ? config.lanPort : config.port}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (x) => `&#${x.charCodeAt(0)};`);
function page(res, status, text, again) { if (res.headersSent) return res.destroy(); res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><meta name=color-scheme content="light dark">${again ? '<meta http-equiv=refresh content=2>' : ''}<title>Preview</title><body style="font:15px system-ui;margin:0;min-height:100vh;display:grid;place-items:center;opacity:.6">${esc(text)}`); }

// The page says which address it is on, so the preview can show it, and what goes wrong in it, so the agent can correct that. Only Qowdi hears it.
const TAG = '<script src="/__qowdi.js"></script>';
const teller = (app, req) => `(()=>{const get=fetch,seen=new Set();const bad=(t)=>{t=String(t).slice(0,600);if(seen.size>9||seen.has(t))return;seen.add(t);get('/__qowdi/faults',{method:'POST',body:JSON.stringify({text:t,path:location.pathname}),keepalive:true}).catch(()=>{})};const str=(x)=>{if(!x||typeof x!=='object')return String(x);if(x.message){const m=(x.name||'Error')+': '+x.message,s=String(x.stack||'');return s.includes(x.message)?s:s?m+' at '+s:m}let j='{}';try{j=JSON.stringify(x)||j}catch{}return j==='{}'?String(x):j};addEventListener('error',(e)=>{const n=e.target;if(n&&n!==window&&n.tagName){const u=n.src||n.href;if(u)bad('Could not load '+u)}else bad(e.message+(e.filename?' ('+e.filename+':'+e.lineno+':'+e.colno+')':''))},true);addEventListener('unhandledrejection',(e)=>bad('Unhandled rejection: '+str(e.reason)));const ce=console.error;console.error=function(...a){bad(a.map(str).join(' '));return ce.apply(this,a)};if(parent===self)return;const to=${JSON.stringify(frame(app, req).split(' ')[1])};let was;const say=()=>{const p=location.pathname+location.search+location.hash;if(p!==was)parent.postMessage({qowdi:'page',path:was=p},to)};for(const k of['pushState','replaceState']){const f=history[k];history[k]=function(...a){const r=f.apply(this,a);say();return r}}addEventListener('popstate',say);addEventListener('hashchange',say);addEventListener('pageshow',()=>{was=null;say()});say()})()`;
const isPage = (req) => req.method === 'GET' && ['iframe', 'document'].includes(req.headers['sec-fetch-dest']);
const tagged = (html) => { const m = /<head(\s[^>]*)?>/i.exec(html) || /<html(\s[^>]*)?>/i.exec(html) || /<!doctype[^>]*>/i.exec(html); const at = m ? m.index + m[0].length : 0; return html.slice(0, at) + TAG + html.slice(at); };
// Waits for the start of the page, puts the line in and lets the rest pass as it comes.
function tag() { let first = ''; const open = (t) => { const s = first; first = null; t.push(Buffer.from(tagged(s), 'latin1')); }; return new Transform({ transform(d, _, ok) { if (first === null) return ok(null, d); first += d.toString('latin1'); if (/<head(\s[^>]*)?>/i.test(first) || first.length > 16_000) open(this); ok(); }, flush(ok) { if (first !== null) open(this); ok(); } }); }

async function handle(app, req, res) {
  if (!allowed(app, req)) return page(res, 404, 'This app is not running.');
  const [, ticket, to] = /^\/__qowdi\/([\w-]+)(?:\?to=(.*))?$/.exec(req.url) || [];
  if (ticket === app.key) { let goal = '/'; try { const u = new URL(decodeURIComponent(to || '/'), 'http://x'); if (u.host === 'x') goal = `/${(u.pathname + u.search + u.hash).replace(/^[/\\]+/, '')}`; } catch { /* the front page */ } res.writeHead(303, { Location: goal, 'Set-Cookie': `${cookieName(req)}=${app.key}; Path=/; HttpOnly; SameSite=Lax${scheme(req) === 'https' ? '; Secure' : ''}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); return res.end(); }
  if (!signed(app, req)) return page(res, 403, 'Open this preview from Qowdi.');
  // A background worker would stay in the browser and answer for the next app on this port.
  if (req.headers['service-worker']) return page(res, 404, 'Not in a preview.');
  if (req.url === '/__qowdi.js') { res.writeHead(200, { 'Content-Type': TYPES.js, 'Cache-Control': 'no-store' }); return res.end(teller(app, req)); }
  if (req.url === '/__qowdi/faults') {
    if (req.method !== 'POST' || req.headers.origin !== `${scheme(req)}://${req.headers.host}`) return page(res, 403, 'Not from here.');
    let raw = ''; for await (const d of req) { raw += d; if (raw.length > 8000) return page(res, 413, 'Too long.'); }
    try { const b = JSON.parse(raw); if (typeof b.text === 'string') fault(app, b.text, typeof b.path === 'string' ? b.path : ''); } catch { /* not ours */ }
    res.writeHead(204); return res.end();
  }
  app.used = Date.now(); if (isPage(req) && !app.checking) fine(app);
  if (app.root) return await file(app, req, res);
  if (app.state !== 'running') return page(res, 503, 'This app is not running.');
  const up = request({ ...route(app, app.at), method: req.method, path: req.url, headers: forward(app, req) }, (r) => {
    const h = back(app, req, r.headers); r.once('error', () => res.destroy()); if (r.statusCode >= 500 && !app.checking) fault(app, `${req.method} ${req.url.slice(0, 200)} answered ${r.statusCode}`);
    if (!isPage(req) || !/^text\/html/i.test(h['content-type'] || '') || h['content-encoding'] || r.statusCode === 304) { res.writeHead(r.statusCode, r.statusMessage, h); return r.pipe(res); }
    delete h['content-length']; delete h['accept-ranges']; res.writeHead(r.statusCode, r.statusMessage, h); r.pipe(tag()).pipe(res);
  });
  up.once('error', () => page(res, 502, 'The app does not answer yet.', req.method === 'GET'));
  res.once('close', () => up.destroy()); req.pipe(up);
}
// To the app everything looks as if it is opened on its own address, and Qowdi's own cookies stay out of it.
const mine = /^\s*(qowdi|qw-\d+)\s*=/i;
function forward(app, req) {
  const h = { ...req.headers, host: `localhost:${app.at.port}` }; const own = `${scheme(req)}://${req.headers.host}`; const there = `http://localhost:${app.at.port}`;
  const jar = (h.cookie || '').split(';').filter((c) => !mine.test(c)).join(';').trim(); if (jar) h.cookie = jar; else delete h.cookie;
  if (isPage(req)) delete h['accept-encoding'];
  if (req.away) for (const k of Object.keys(h)) if (/^(cf-|cdn-|x-forwarded-)/.test(k)) delete h[k];
  if (h.origin === own) h.origin = there; if (h.referer?.startsWith(own)) h.referer = there + h.referer.slice(own.length);
  return h;
}
function back(app, req, headers) {
  const h = { ...headers }; for (const k of ['x-frame-options', 'strict-transport-security', 'clear-site-data', 'public-key-pins']) delete h[k];
  if (h['set-cookie']) h['set-cookie'] = h['set-cookie'].filter((c) => !mine.test(c)).map((c) => c.replace(/;\s*domain=[^;]*/i, ''));
  // Nobody in between may keep a copy: it would be there for people without a ticket, and for the next app with this name.
  if (req.away) { if (!/no-store/i.test(h['cache-control'] || '')) h['cache-control'] = 'private, no-cache'; h['cdn-cache-control'] = 'no-store'; }
  if (h.location) h.location = h.location.replace(new RegExp(`^https?://(localhost|127\\.0\\.0\\.1|\\[::1\\]):${app.at.port}(?=/|$)`), '') || '/';
  const csp = String(h['content-security-policy'] || '').split(',').map((p) => p.split(';').filter((d) => !/^\s*frame-ancestors\b/i.test(d)).join(';').trim()).filter(Boolean);
  h['content-security-policy'] = [...csp, frame(app, req)]; return h;
}
function wire(app, req, socket, head) {
  socket.on('error', () => {});
  if (!allowed(app, req) || !signed(app, req) || app.state !== 'running' || app.root || (req.headers.origin && req.headers.origin !== `${scheme(req)}://${req.headers.host}`)) return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
  app.open++; let up; let gone = false; socket.once('close', () => { gone = true; app.open--; app.used = Date.now(); up?.destroy(); });
  const begin = () => {
    up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(forward(app, req)).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n`); if (head.length) up.write(head);
    up.pipe(socket); socket.pipe(up);
  };
  Promise.resolve(app.on.connect(app.at, app.proc.app)).then((s) => { up = s; const end = () => { up.destroy(); socket.destroy(); }; up.on('error', end); up.once('close', end); if (gone) return end(); up.connecting ? up.once('connect', begin) : begin(); }, () => socket.destroy());
}
// Plain pages need no program of their own.
async function file(app, req, res) {
  if (!['GET', 'HEAD'].includes(req.method)) return page(res, 405, 'A page cannot receive this.');
  let path; try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return page(res, 400, 'That is not an address.'); }
  const tries = [path, ...(path.endsWith('/') ? [`${path}index.html`] : extname(path) ? [] : [`${path}.html`, `${path}/index.html`])];
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''); const first = Number(m?.[1]) || 0;
  if (path.split('/').every((p) => !p.startsWith('.')) && !path.includes('\0')) for (const p of tries) {
    const piece = (from, to) => app.on.bytes({ root: app.root, path: p, from, to: Math.min(to, from + SLICE) });
    let part = await piece(first, first + SLICE); if (!part) continue;
    const { size } = part; const head = { 'Content-Type': TYPES[extname(p).slice(1).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes', 'Content-Security-Policy': frame(app, req) };
    let from = 0; let to = size - 1; let status = 200;
    if (isPage(req) && !m && size && size <= part.data.length && /^text\/html/.test(head['Content-Type'])) { const all = Buffer.from(tagged(part.data.toString('latin1')), 'latin1'); delete head['Accept-Ranges']; res.writeHead(200, { ...head, 'Content-Length': all.length }); return res.end(all); }
    if (m && (m[1] || m[2]) && size) { from = m[1] ? first : Math.max(0, size - Number(m[2])); to = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1; if (from > to) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); } status = 206; head['Content-Range'] = `bytes ${from}-${to}/${size}`; }
    res.writeHead(status, { ...head, 'Content-Length': size ? to - from + 1 : 0 });
    if (req.method === 'HEAD' || !size) return res.end();
    if (from !== first) part = null;
    while (from <= to) {
      part ||= await piece(from, to + 1); const data = part?.data.subarray(0, to + 1 - from); part = null; if (!data?.length || res.destroyed) return res.destroy();
      from += data.length; if (!res.write(data) && from <= to) await new Promise((ok) => { res.once('drain', ok); res.once('close', ok); });
    }
    return res.end();
  }
  page(res, 404, 'There is no such page.');
}
