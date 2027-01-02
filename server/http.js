import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream';
import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { createServer as createTls } from 'node:https';
import { extname, join, normalize, sep } from 'node:path';
import { keyUser, sessionUser } from './auth.js';
import { ROOT, allowedHosts, built, config, outside } from './config.js';
import { WEB } from './updates.js';
import { api, open } from './api.js';
import { isFront, serveFront, wireFront } from './apps.js';
import { accept } from './devices.js';
import { fail } from './fail.js';
import { platform } from './platform.js';

const RELEASES = join(ROOT, 'build', 'release');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.sh': 'text/plain; charset=utf-8', '.m4a': 'audio/mp4', '.diff': 'text/plain; charset=utf-8' };
const SAFE = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cross-Origin-Resource-Policy': 'same-origin', 'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), geolocation=(), microphone=(self)',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};
const LOOSE = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'self'";
async function body(req, max) {
  const parts = []; let size = 0;
  for await (const p of req) { size += p.length; if (size > max) fail(413, 'That is too large.'); parts.push(p); }
  return Buffer.concat(parts);
}
// An app in the preview shares our host name and could leave a cookie with our name. Only the real one belongs to somebody.
const cookie = (req) => { const all = [...(req.headers.cookie || '').matchAll(/(?:^|;\s*)qowdi=([\w-]+)/g)].slice(0, 5).map((m) => m[1]); return all.find((t) => sessionUser(t)) || all[0]; };

// Match "GET /api/agents/:id" style keys.
const compile = (table) => Object.entries(table).map(([key, handler]) => { const [method, path] = key.split(' '); return { method, handler, names: [...path.matchAll(/:(\w+)/g)].map((m) => m[1]), re: new RegExp(`^${path.replace(/:\w+/g, '([\\w-]+)')}$`) }; });
const tables = { open: compile(open), api: compile(api), platform: compile(platform) };
const find = (list, method, path) => { let seen = false; for (const r of list) { const m = r.re.exec(path); if (!m) continue; seen = true; if (r.method === method) return { handler: r.handler, params: Object.fromEntries(r.names.map((n, i) => [n, m[i + 1]])) }; } return seen ? 405 : null; };

const hostOf = (req) => (req.headers.host || '').replace(/:\d+$/, '').toLowerCase();
// Who is asking. A name of yours on the internet reaches us through a tunnel on this computer, so the line itself always looks like home there.
// Such a visitor is never 'home', came over https, and the tunnel says from which address.
function came(req) {
  const out = outside().includes(hostOf(req)); const from = req.socket.remoteAddress || '';
  const real = out && String(req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',').at(-1)).trim();
  // One home or phone has a whole block of the newer addresses.
  const address = out ? (real && isIP(real) === 6 ? real.split(':').slice(0, 4).join(':') : real) || 'away' : from;
  return { address, out, secure: out || !!req.socket.encrypted, home: !out && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(from) && !req.headers['x-forwarded-for'] && !req.headers['cf-connecting-ip'] };
}
// A file of the web app, or the page that stands for every address of it
async function page({ req, res }, path, start, folder = WEB) {
  if (!['GET', 'HEAD'].includes(req.method)) fail(405, 'That method is not allowed here.');
  if (!built()) fail(503, 'The web app is not built yet. Run: npm run build');
  let file; try { file = normalize(join(folder, decodeURIComponent(path))); } catch { fail(400, 'That address is not valid.'); } let info;
  if (file.startsWith(folder + sep)) info = await stat(file).catch(() => null);
  if (!info?.isFile()) { if (!start || extname(path)) fail(404, 'There is no such file.'); file = join(WEB, start); info = await stat(file); }
  // The build leaves a compressed copy next to each large text file.
  const type = TYPES[extname(file)]; const small = await stat(`${file}.br`).catch(() => null);
  if (small) { res.appendHeader('Vary', 'Accept-Encoding'); if (/\bbr\b(?!\s*;\s*q=0(\.0*)?\s*(,|$))/.test(req.headers['accept-encoding'] || '')) { file += '.br'; info = small; res.setHeader('Content-Encoding', 'br'); } }
  res.writeHead(200, { 'Content-Type': type || 'application/octet-stream', 'Content-Length': info.size, 'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
  req.method === 'HEAD' ? res.end() : pipeline(createReadStream(file), res, () => {});
}
// The demo is only files: nobody is signed in there, and no address reaches the app itself.
async function demo(c) {
  const { res } = c; const path = c.url.pathname; const made = /^\/api\/(files|previews|studio\/thumb)\/([\w-]+)$/.exec(path);
  if (made) { if (made[1] === 'previews') { res.setHeader('X-Frame-Options', 'SAMEORIGIN'); res.setHeader('Content-Security-Policy', LOOSE); } return page(c, made[1] !== 'previews' ? `/demo/files/${made[2]}.jpg` : `/demo/${made[2]}.html`); }
  if (/^\/(api|v1)\//.test(path)) fail(404, 'The demo has no server.');
  if (path.startsWith('/demo/')) { res.setHeader('X-Frame-Options', 'SAMEORIGIN'); res.setHeader('Content-Security-Policy', SAFE['Content-Security-Policy'].replace("frame-ancestors 'none'", "frame-ancestors 'self'")); }
  return page(c, path === '/index.html' ? '/demo.html' : path, 'demo.html');
}
const originHost = (o) => { try { return new URL(o).host; } catch { return ''; } };
async function handle(req, res) {
  if (isFront(req)) return serveFront(req, res);
  for (const [k, v] of Object.entries(SAFE)) res.setHeader(k, v);
  let url; try { url = new URL(req.url, 'http://x'); } catch { return res.writeHead(400).end(); }
  const isV1 = url.pathname.startsWith('/v1/');
  const abort = new AbortController(); res.on('close', () => { if (!res.writableEnded) abort.abort(); });
  const c = {
    req, res, url, signal: abort.signal, query: url.searchParams, ...came(req),
    async json(max = 1_000_000) { const b = await body(req, max); if (!b.length) return {}; try { const j = JSON.parse(b); if (j && typeof j === 'object' && !Array.isArray(j)) return j; } catch { /* below */ } return fail(400, 'The request is not valid JSON.'); },
    raw: (max) => body(req, max),
    async form(max) { const b = await body(req, max); try { return await new Response(b, { headers: { 'Content-Type': req.headers['content-type'] || '' } }).formData(); } catch { return fail(400, 'Send this as multipart/form-data.'); } },
    send(status, data) { const b = Buffer.from(JSON.stringify(data)); res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': b.length, 'Cache-Control': 'no-store' }); res.end(b); },
    bytes(b, type, extra) { res.writeHead(200, { 'Content-Type': type, 'Content-Length': b.length, 'Cache-Control': 'no-store', ...extra }); res.end(b); },
  };
  try {
    // A strange Host header means another site is pointing its name at this computer.
    const host = hostOf(req); if (c.out) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    if (!allowedHosts().has(host)) fail(421, `This server does not answer to "${host.slice(0, 80)}". Add it with: qowdi host add ${host.replace(/[^\w.-]/g, '').slice(0, 80)}`);
    // Our pages may show a preview: an app on another port of this same host.
    if (/^[\w.-]+$/.test(host)) res.setHeader('Content-Security-Policy', `${SAFE['Content-Security-Policy']}; frame-src 'self' ${c.secure ? 'https' : 'http'}://${host}:*${c.out ? config.previewHosts.map((h) => ` https://${h}`).join('') : ''}`);
    if (config.demoHost && host === config.demoHost.toLowerCase()) return await demo(c);
    const bearer = /^Bearer (\S+)$/.exec(req.headers.authorization || '')?.[1];
    if (isV1) {
      c.user = keyUser(bearer); if (!c.user) fail(401, 'Send a valid API key as "Authorization: Bearer qw-…".');
      const hit = find(tables.platform, req.method, url.pathname); if (hit === 405) fail(405, 'That method is not allowed here.'); if (!hit) fail(404, 'There is no such endpoint.');
      return await hit.handler(c);
    }
    if (url.pathname.startsWith('/api/')) {
      // Cookies are only trusted for requests that come from our own pages.
      const origin = req.headers.origin; const site = req.headers['sec-fetch-site'];
      if (!bearer && ((origin && originHost(origin) !== req.headers.host) || (site && !['same-origin', 'none'].includes(site) && !url.pathname.startsWith('/api/oauth/')) || (!['GET', 'HEAD'].includes(req.method) && req.headers['x-qowdi'] !== '1'))) fail(403, 'This request came from another site.');
      const pub = find(tables.open, req.method, url.pathname);
      if (pub?.handler) { Object.assign(c, pub); return await pub.handler(c); }
      c.token = bearer || cookie(req); c.user = sessionUser(c.token); if (!c.user) fail(401, 'Sign in first.');
      const hit = find(tables.api, req.method, url.pathname); if (hit === 405) fail(405, 'That method is not allowed here.'); if (!hit) fail(404, 'There is no such page.');
      c.params = hit.params; return await hit.handler(c);
    }
    // What people install comes from here too: the files that `node tools/release.js` made.
    if (config.site && /^\/releases\/[\w.-]+$/.test(url.pathname)) return await page(c, url.pathname.slice(9), '', RELEASES);
    // Visitors from the internet get the page about Qowdi, when this server is the one that shows it. Our own apps never do.
    if (config.site && c.out && url.pathname === '/' && !/Qowdi/.test(req.headers['user-agent'] || '')) { res.appendHeader('Vary', 'Cookie'); if (!sessionUser(cookie(req))) { res.setHeader('X-Qowdi-Site', '1'); return await page(c, '/site.html', 'site.html'); } }
    await page(c, url.pathname, 'index.html');
  } catch (e) {
    if (abort.signal.aborted) return res.destroy();
    const status = e.status >= 400 && e.status < 600 ? e.status : 500; if (status === 500) console.error(e);
    const message = status === 500 ? 'Something went wrong on the server. See the terminal for details.' : e.message;
    if (res.headersSent) return res.end();
    c.send(status, { error: isV1 ? { message, type: status === 401 ? 'authentication_error' : status < 500 ? 'invalid_request_error' : 'server_error', param: null, code: status === 401 ? 'invalid_api_key' : status } : message });
  }
}
// The line from a computer that lends its folders. Only our own apps send that header; a web page cannot.
function upgrade(req, socket, head) {
  if (isFront(req)) return wireFront(req, socket, head);
  socket.on('error', () => {}); const no = (status) => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
  if (!allowedHosts().has(hostOf(req)) || hostOf(req) === config.demoHost?.toLowerCase() || req.headers['x-qowdi'] !== '1' || (req.headers.origin && originHost(req.headers.origin) !== req.headers.host)) return no('403 Forbidden');
  const user = sessionUser(/^Bearer (\S+)$/.exec(req.headers.authorization || '')?.[1] || cookie(req)); if (!user) return no('401 Unauthorized');
  if (!accept(user, req, socket, head)) no('404 Not Found');
}
const listen = (server, port, host) => new Promise((ok, no) => { server.on('upgrade', upgrade); server.requestTimeout = 120_000; server.once('error', no); server.listen(port, host, () => ok(server)); });
// Plain http stays on this computer. Other devices only get https.
export const serve = () => listen(createServer(handle), config.port, '127.0.0.1');
export const serveLan = ({ cert, key }) => listen(createTls({ cert, key }, handle), config.lanPort, '0.0.0.0');
