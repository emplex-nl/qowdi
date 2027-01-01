// Agents may read the public web, never the home network or this computer's own services.
import { lookup } from 'node:dns';
import { createServer, request as http } from 'node:http';
import { request as https } from 'node:https';
import { BlockList, connect, isIP } from 'node:net';
import { pipeline, Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';

const blocked = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['2002::', 16]]) blocked.addSubnet(net, bits, 'ipv6');
export function isPrivate(ip) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (mapped) return blocked.check(mapped, 'ipv4');
  if (/^::ffff:/i.test(ip)) return true;
  const v = isIP(ip);
  return !v || blocked.check(ip, v === 6 ? 'ipv6' : 'ipv4');
}
// The check happens in the lookup that the connection itself uses. A name cannot point somewhere else a moment later.
export function publicLookup(host, options, done) {
  if (typeof options === 'function') [options, done] = [{}, options];
  lookup(host, { ...options, all: true }, (e, list) => {
    if (!e && (!list.length || list.some((a) => isPrivate(a.address)))) e = Object.assign(new Error('That address is on a private network.'), { code: 'EPRIVATE' });
    if (e) return done(e);
    options.all ? done(null, list) : done(null, list[0].address, list[0].family);
  });
}
const bare = (host) => host.replace(/^\[|\]$/g, '').toLowerCase();
const publicHost = (host) => isIP(bare(host)) ? !isPrivate(bare(host)) : new Promise((ok) => publicLookup(bare(host), {}, (e) => ok(!e)));
export async function checkUrl(raw, httpsOnly = false) {
  let u; try { u = new URL(String(raw).trim()); } catch { throw new Error('That is not a valid web address.'); }
  if (u.protocol !== 'https:' && (httpsOnly || u.protocol !== 'http:')) throw new Error(httpsOnly ? 'Only https addresses are allowed.' : 'Only http and https addresses are allowed.');
  if (u.username || u.password) throw new Error('Do not put a password in the address.');
  if (!await publicHost(u.hostname)) throw new Error('That address does not exist or is on a private network.');
  return u.href;
}
const UNPACK = { gzip: createGunzip, br: createBrotliDecompress, deflate: createInflate };
const ask = (url, { method = 'GET', headers = {}, body, signal }) => new Promise((ok, no) => {
  const data = body === undefined ? undefined : Buffer.from(String(body));
  const r = (url.startsWith('https:') ? https : http)(url, { method, signal, lookup: publicLookup, headers: { 'Accept-Encoding': 'gzip, br', ...headers, ...(data && { 'Content-Length': data.length }) } }, (res) => {
    const unpack = UNPACK[res.headers['content-encoding']]?.(); const h = new Headers();
    for (const [k, v] of Object.entries(res.headers)) for (const x of [v].flat()) h.append(k, x);
    const empty = [204, 205, 304].includes(res.statusCode); if (empty) res.resume();
    ok(new Response(empty ? null : Readable.toWeb(unpack ? pipeline(res, unpack, () => {}) : res), { status: res.statusCode, headers: h }));
  });
  r.once('error', no); r.end(data);
});
export async function safeFetch(url, init = {}, httpsOnly = false) {
  for (let i = 0; i < 6; i++) {
    url = await checkUrl(url, httpsOnly);
    const res = await ask(url, { ...init, signal: init.signal || AbortSignal.timeout(20_000) });
    const to = res.status >= 300 && res.status < 400 && res.headers.get('location');
    if (!to) return res;
    await res.body?.cancel(); if (init.stay) throw new Error(`The server redirects to ${new URL(to, url).host}${new URL(to, url).pathname}. A request with something from the vault does not follow that.`);
    if (init.method && init.method !== 'GET') throw new Error('The server redirects to another address.');
    url = new URL(to, url).href;
  }
  throw new Error('Too many redirects.');
}
export async function readCapped(res, max = 3_000_000) {
  const parts = []; let size = 0;
  for await (const c of res.body || []) { size += c.length; parts.push(c); if (size > max) break; }
  return Buffer.concat(parts).subarray(0, max);
}

// Everything the agents' browser loads goes through this small proxy, redirects and sockets included.
// `also` is one address on this computer that may be reached through it: the app that is being looked at.
let door;
export const browserProxy = () => door ||= proxyFor().then((p) => p.url);
export const proxyFor = (also = '') => new Promise((ok, no) => {
  const refuse = (host) => isIP(host) && isPrivate(host); const mine = (host) => !!also && host === also;
  const server = createServer((req, res) => {
    let u; try { u = new URL(req.url); } catch { /* not for a proxy */ }
    if (u?.protocol !== 'http:' || (refuse(bare(u.hostname)) && !mine(u.host))) return res.writeHead(403).end();
    const headers = { ...req.headers }; delete headers['proxy-connection'];
    const r = http(u, { method: req.method, headers, ...(!mine(u.host) && { lookup: publicLookup }) }, (back) => { res.writeHead(back.statusCode, back.headers); pipeline(back, res, () => {}); });
    r.on('error', () => res.headersSent ? res.destroy() : res.writeHead(502).end()); res.on('close', () => r.destroy()); pipeline(req, r, () => {});
  });
  server.on('connect', (req, socket, head) => {
    socket.on('error', () => {}); let u; try { u = new URL(`http://${req.url}`); } catch { return socket.destroy(); }
    const host = bare(u.hostname); if (refuse(host) && !mine(req.url)) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    const far = connect({ host, port: Number(/:(\d+)$/.exec(req.url)?.[1] || 443), ...(!mine(req.url) && { lookup: publicLookup }) }, () => { socket.write('HTTP/1.1 200 OK\r\n\r\n'); far.write(head); far.pipe(socket); socket.pipe(far); });
    far.on('error', () => socket.destroy()); far.on('close', () => socket.destroy()); socket.on('close', () => far.destroy());
  });
  server.once('error', no); server.listen(0, '127.0.0.1', () => { server.unref(); ok({ url: `http://127.0.0.1:${server.address().port}`, close: () => { server.close(); server.closeAllConnections(); } }); });
});
