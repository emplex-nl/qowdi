// Connectors: remote MCP servers over Streamable HTTP, with a pasted token or OAuth 2.1 (discovery, registration, PKCE).
// Grown from groqbotz, Emplex's hosted agent chat.
import { createHash } from 'node:crypto';
import { token } from './auth.js';
import { get, parse, update } from './db.js';
import { readCapped, safeFetch } from './net.js';

const VERSION = '2025-06-18';
// How the tools of a server start: "My Mail" gives my_mail__search.
export const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24).replace(/^_|_$/g, '');
async function rpc(url, auth, session, body, timeout = 20_000) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': VERSION };
  if (auth) headers.Authorization = /^(bearer|basic) /i.test(auth) ? auth : `Bearer ${auth}`;
  if (session) headers['Mcp-Session-Id'] = session;
  const r = await safeFetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) }, true);
  const sid = r.headers.get('mcp-session-id') || session || '';
  if (body.id === undefined) return { sid };
  if (r.status === 401) throw Object.assign(new Error('This service asks you to sign in.'), { status: 401, www: r.headers.get('www-authenticate') || '' });
  if (!r.ok) throw new Error(`The service answered with ${r.status}.`);
  const text = (await readCapped(r)).toString(); let msg;
  if ((r.headers.get('content-type') || '').includes('event-stream')) { for (const line of text.split('\n')) if (line.startsWith('data:')) { const j = parse(line.slice(5).trim(), null); if (j?.id === body.id) msg = j; } } else msg = parse(text, null);
  if (!msg) throw new Error('The service sent an answer that could not be read.');
  if (msg.error) throw new Error(String(msg.error.message || 'The service reported an error.').slice(0, 300));
  return { sid, result: msg.result };
}
async function begin(url, auth) {
  const init = await rpc(url, auth, '', { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: VERSION, capabilities: {}, clientInfo: { name: 'qowdi', version: '0.1' } } });
  await rpc(url, auth, init.sid, { jsonrpc: '2.0', method: 'notifications/initialized' }).catch(() => {});
  return init.sid;
}
const KEEP = ['type', 'required', 'enum', 'format', 'default', 'minimum', 'maximum'];
function slim(s, depth = 0) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return undefined;
  if (depth > 4) return {};
  const o = {};
  for (const k of KEEP) if (s[k] !== undefined) o[k] = Array.isArray(s[k]) ? s[k].slice(0, 40) : s[k];
  if (depth && typeof s.description === 'string') o.description = s.description.slice(0, 140);
  if (s.properties) o.properties = Object.fromEntries(Object.entries(s.properties).slice(0, 30).map(([k, v]) => [k, slim(v, depth + 1) || {}]));
  if (s.items) o.items = slim(s.items, depth + 1) || {};
  for (const k of ['anyOf', 'oneOf']) if (Array.isArray(s[k])) o[k] = s[k].slice(0, 6).map((v) => slim(v, depth + 1) || {});
  if (!depth && o.type !== 'object') { o.type = 'object'; o.properties ||= {}; }
  return o;
}
export async function listTools(url, auth) {
  const sid = await begin(url, auth);
  const { result } = await rpc(url, auth, sid, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
  return (result?.tools || []).slice(0, 40).map((t) => ({ name: String(t.name), description: String(t.description || '').slice(0, 400), schema: slim(t.inputSchema) || { type: 'object', properties: {} }, read: t.annotations?.readOnlyHint === true }));
}
export async function callTool(row, name, args, most = 12_000) {
  const auth = await authFor(row); const sid = await begin(row.url, auth);
  const { result } = await rpc(row.url, auth, sid, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name, arguments: args || {} } }, 60_000);
  const text = (result?.content || []).map((c) => c.type === 'text' ? c.text : `[${c.type}]`).join('\n') || JSON.stringify(result?.structuredContent || {});
  return (result?.isError ? 'Error: ' : '') + text.slice(0, most);
}

const json = async (url) => { try { const r = await safeFetch(url, { headers: { Accept: 'application/json' } }, true); return r.ok ? parse((await readCapped(r, 200_000)).toString(), null) : null; } catch { return null; } };
export async function startOAuth(row, redirect, www = '') {
  const u = new URL(row.url); const path = u.pathname.replace(/\/$/, ''); let prm;
  for (const c of [/resource_metadata="?([^",\s]+)/.exec(www)?.[1], `${u.origin}/.well-known/oauth-protected-resource${path}`, `${u.origin}/.well-known/oauth-protected-resource`]) if (c && (prm = await json(c))) break;
  const issuer = String(prm?.authorization_servers?.[0] || u.origin).replace(/\/$/, ''); const a = new URL(issuer); const ap = a.pathname.replace(/\/$/, ''); let meta;
  for (const c of [`${a.origin}/.well-known/oauth-authorization-server${ap}`, `${issuer}/.well-known/openid-configuration`]) { const m = await json(c); if (m?.authorization_endpoint && m?.token_endpoint) { meta = m; break; } }
  if (!meta?.registration_endpoint) throw new Error('This service does not allow automatic sign-in. Paste an access token instead.');
  const sup = meta.token_endpoint_auth_methods_supported; const method = !sup || sup.includes('none') ? 'none' : 'client_secret_post';
  const r = await safeFetch(meta.registration_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Qowdi', redirect_uris: [redirect], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: method }) }, true);
  const client = parse((await readCapped(r, 100_000)).toString());
  if (!r.ok || !client.client_id) throw new Error('This service refused the automatic sign-in. Paste an access token instead.');
  const verifier = token(); const state = token(); const scope = (prm?.scopes_supported || []).join(' ');
  const q = new URL(meta.authorization_endpoint);
  if (q.protocol !== 'https:') throw new Error('This service has an unsafe sign-in address.');
  for (const [k, v] of Object.entries({ response_type: 'code', client_id: client.client_id, redirect_uri: redirect, state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', resource: prm?.resource || row.url, ...(scope && { scope }) })) q.searchParams.set(k, v);
  const oauth = { client_id: client.client_id, client_secret: client.client_secret || '', endpoint: meta.token_endpoint, redirect, resource: prm?.resource || row.url, verifier, state };
  update('connectors', row.id, { auth: JSON.stringify({ oauth }) });
  return q.href;
}
async function tokens(o, params) {
  const body = new URLSearchParams({ client_id: o.client_id, resource: o.resource, ...params }); if (o.client_secret) body.set('client_secret', o.client_secret);
  const r = await safeFetch(o.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body }, true);
  const d = parse((await readCapped(r, 100_000)).toString());
  if (!r.ok || !d.access_token) throw new Error(String(d.error_description || d.error || 'Sign-in failed.').slice(0, 200));
  return { access: d.access_token, refresh: d.refresh_token || o.refresh || '', expires: Date.now() + (Number(d.expires_in) || 3600) * 1000 };
}
export async function finishOAuth(row, code) {
  const o = parse(row.auth).oauth;
  const t = await tokens(o, { grant_type: 'authorization_code', code, redirect_uri: o.redirect, code_verifier: o.verifier });
  update('connectors', row.id, { auth: JSON.stringify({ oauth: { ...o, ...t, verifier: '', state: '' } }) });
}
export async function authFor(row) {
  const a = parse(get('SELECT auth FROM connectors WHERE id=?', row.id)?.auth || row.auth);
  if (!a.oauth) return a.token || '';
  let o = a.oauth; if (!o.access) throw new Error('Sign in to this MCP server first.');
  if (o.expires < Date.now() + 60_000 && o.refresh) { o = { ...o, ...await tokens(o, { grant_type: 'refresh_token', refresh_token: o.refresh }) }; update('connectors', row.id, { auth: JSON.stringify({ oauth: o }) }); }
  return `Bearer ${o.access}`;
}
