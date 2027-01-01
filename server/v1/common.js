// What every /v1 endpoint shares: OpenAI's error shape, ids, lists, and a small store for the objects people make.
import { randomBytes } from 'node:crypto';
import { all, get, now, parse, run } from '../db.js';

run('CREATE TABLE IF NOT EXISTS v1_objects(n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL, kind TEXT NOT NULL, parent TEXT NOT NULL DEFAULT \'\', data TEXT NOT NULL, expires INTEGER, created INTEGER NOT NULL)');
run('CREATE INDEX IF NOT EXISTS v1_objects_list ON v1_objects(user_id, kind, parent, n)');
run('CREATE TABLE IF NOT EXISTS v1_requests(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, key_id TEXT, method TEXT NOT NULL, path TEXT NOT NULL, model TEXT NOT NULL DEFAULT \'\', status INTEGER NOT NULL, error TEXT NOT NULL DEFAULT \'\', input INTEGER NOT NULL DEFAULT 0, output INTEGER NOT NULL DEFAULT 0, ms INTEGER NOT NULL, created INTEGER NOT NULL)');
run('CREATE INDEX IF NOT EXISTS v1_requests_time ON v1_requests(user_id, created)');
run('CREATE TABLE IF NOT EXISTS v1_limits(key_id TEXT PRIMARY KEY, minute INTEGER NOT NULL DEFAULT 0, day INTEGER NOT NULL DEFAULT 0)');

export const oid = (prefix) => prefix + randomBytes(16).toString('hex');
export const secs = (ms = now()) => Math.floor(ms / 1000);

// param says which field is wrong, code is for programs.
export function bad(message, param = null, code = null, status = 400) { throw Object.assign(new Error(message), { status, param, code }); }
export const missing = (what, id) => bad(`No ${what} found with id '${String(id).slice(0, 80)}'.`, 'id', 'not_found', 404);
export const cannot = (message, param = null) => bad(message, param, 'not_supported');
const TYPE = { 401: 'authentication_error', 403: 'permission_error', 429: 'rate_limit_error' };
export function problem(e) {
  const status = e.status >= 400 && e.status < 600 ? e.status : 500; if (status === 500 && !e.status) console.error(e);
  const long = /exceeds? the available context|context (size|length|window)|too many tokens|maximum context/i.test(e.message);
  const message = status === 500 && !e.status ? 'Something went wrong on the server. See the terminal for details.' : e.message;
  return { status: long ? 400 : status, error: { message, type: TYPE[status] || (status < 500 || long ? 'invalid_request_error' : 'server_error'), param: e.param ?? null, code: e.code && typeof e.code === 'string' && !/^E[A-Z]+$/.test(e.code) ? e.code : long ? 'context_length_exceeded' : null } };
}

export const str = (v, name, max = 1_000_000) => { if (typeof v !== 'string' || !v.trim()) bad(`'${name}' is missing or is not text.`, name, 'missing_required_parameter'); if (v.length > max) bad(`'${name}' is longer than ${max} characters.`, name, 'string_above_max_length'); return v; };
export const num = (v, name, min, max, otherwise) => { if (v === undefined || v === null || v === '') return otherwise; const n = Number(v); if (!Number.isFinite(n) || n < min || n > max) bad(`'${name}' must be between ${min} and ${max}.`, name, 'invalid_value'); return n; };
export const oneOf = (v, name, list, otherwise) => { if (v === undefined || v === null || v === '') return otherwise; if (!list.includes(v)) bad(`'${name}' must be one of: ${list.join(', ')}.`, name, 'invalid_value'); return v; };
export function meta(m) {
  if (m === undefined || m === null) return {};
  if (typeof m !== 'object' || Array.isArray(m) || Object.keys(m).length > 16 || Object.entries(m).some(([k, v]) => k.length > 64 || typeof v !== 'string' || v.length > 512)) bad("'metadata' holds at most 16 pairs of text.", 'metadata', 'invalid_value');
  return m;
}

const alive = '(expires IS NULL OR expires>?)';
export function put(kind, c, data, { parent = '', expires = null } = {}) { run('INSERT INTO v1_objects(id,user_id,kind,parent,data,expires,created) VALUES(?,?,?,?,?,?,?)', parent && kind === 'store_file' ? `${parent}/${data.id}` : data.id, c.user.id, kind, parent, JSON.stringify(data), expires, now()); return data; }
const key = (kind, parent, id) => kind === 'store_file' ? `${parent}/${id}` : id;
export function find(kind, c, id, parent = '') { const r = get(`SELECT data,parent FROM v1_objects WHERE id=? AND user_id=? AND kind=? AND ${alive}`, key(kind, parent, id), c.user.id, kind, now()); return r && (!parent || r.parent === parent) ? parse(r.data) : null; }
export const need = (kind, c, id, what, parent) => find(kind, c, id, parent) || missing(what, id);
export const save = (kind, data, { parent = '', expires } = {}) => { const k = key(kind, parent, data.id); expires === undefined ? run('UPDATE v1_objects SET data=? WHERE id=?', JSON.stringify(data), k) : run('UPDATE v1_objects SET data=?,expires=? WHERE id=?', JSON.stringify(data), expires, k); return data; };
export const drop = (kind, c, id, parent = '') => run('DELETE FROM v1_objects WHERE id=? AND user_id=? AND kind=?', key(kind, parent, id), c.user.id, kind).changes > 0;
export const children = (kind, c, parent) => all(`SELECT data FROM v1_objects WHERE user_id=? AND kind=? AND parent=? AND ${alive} ORDER BY n`, c.user.id, kind, parent, now()).map((r) => parse(r.data));
export const every = (kind) => all(`SELECT user_id,parent,data,expires FROM v1_objects WHERE kind=? AND ${alive} ORDER BY n`, kind, now()).map((r) => ({ userId: r.user_id, parent: r.parent, data: parse(r.data) }));
export const expired = (kind) => all('SELECT user_id,parent,data FROM v1_objects WHERE kind=? AND expires<=?', kind, now()).map((r) => ({ userId: r.user_id, parent: r.parent, data: parse(r.data) }));

// A page of a list: newest first unless asked otherwise, and "after"/"before" continue from an id.
export function page(kind, c, { parent = '', order = 'desc', max = 100, limit = 20, where = () => true, show = (x) => x } = {}) {
  const q = c.query; const up = oneOf(q.get('order'), 'order', ['asc', 'desc'], order) === 'asc'; const n = Math.floor(num(q.get('limit'), 'limit', 1, max, limit));
  let list = children(kind, c, parent).filter(where); if (!up) list.reverse();
  const after = q.get('after'); const before = q.get('before');
  if (after) { const i = list.findIndex((x) => x.id === after); if (i < 0) missing('object', after); list = list.slice(i + 1); }
  if (before) { const i = list.findIndex((x) => x.id === before); if (i >= 0) list = list.slice(Math.max(0, i - n), i); }
  const data = list.slice(0, n).map(show);
  return { object: 'list', data, first_id: data[0]?.id ?? null, last_id: data.at(-1)?.id ?? null, has_more: list.length > n };
}

export function stream(c, { named = false } = {}) {
  c.res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
  // A model that is still loading sends nothing for a while. A comment line keeps the connection open.
  const beat = setInterval(() => c.res.write(': waiting\n\n'), 15_000);
  return { send: (d) => c.res.write(`${named ? `event: ${d.type}\n` : ''}data: ${JSON.stringify(d)}\n\n`), end(last) { clearInterval(beat); if (last) c.res.write(`data: ${last}\n\n`); c.res.end(); } };
}
export const who = (c) => ({ userId: c.user.id, keyId: c.user.key_id });
// Numbers for the request log.
export const tell = (c, model, input = 0, output = 0) => { if (model) c.model = model; c.in = (c.in || 0) + input; c.out = (c.out || 0) + output; };
