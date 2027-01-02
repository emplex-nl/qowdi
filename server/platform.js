// The OpenAI-compatible API under /v1. Any tool that lets you change the base address can use it.
// Every request passes through `answer`: it finds the endpoint, checks the limits of the key, speaks OpenAI's error language and writes one line in the log.
import { isCloud } from './services.js';
import { config } from './config.js';
import { all, get, insert, now, run } from './db.js';
import { modelName } from './provider.js';
import { able, resolve } from './uses.js';
import { bad, oid, problem } from './v1/common.js';
import { chat } from './v1/chat.js';
import { batchesRunThrough, files, resumeBatches, sweepFiles } from './v1/files.js';
import { media } from './v1/media.js';
import { failLost, responses } from './v1/responses.js';
import { resumeStores, sweepStores, vector } from './v1/vectors.js';

const KINDS = ['chat', 'embedding', 'image', 'speech', 'transcribe'];
const engineOf = (kind) => kind === 'embedding' ? config.engine : resolve(kind).engine;
const models = () => KINDS.filter((k) => isCloud(engineOf(k)) || (k === 'embedding' ? config.local[k] : able(k))).map((kind) => ({ id: modelName(kind), object: 'model', created: 0, owned_by: engineOf(kind) === 'local' ? 'this-computer' : engineOf(kind), kind }));
const routes = {
  'GET /v1/models': (c) => c.send(200, { object: 'list', data: models() }),
  'GET /v1/models/(.+)': (c) => { let id = c.params[0]; try { id = decodeURIComponent(id); } catch { /* as it is */ } const m = models().find((x) => x.id === id); if (!m) bad(`The model '${id.slice(0, 100)}' does not exist.`, 'model', 'model_not_found', 404); c.send(200, m); },
  ...chat, ...responses, ...media, ...vector, ...files,
};
const table = Object.entries(routes).map(([key, handler]) => { const [method, path] = key.split(' '); return { method, handler, names: [...path.matchAll(/:(\w+)/g)].map((m) => m[1]), re: new RegExp(`^${path.replace(/:\w+/g, '([\\w-]+)')}$`) }; });
// What this computer cannot do, said plainly instead of pretended.
const ABSENT = { fine_tuning: 'Fine-tuning', videos: 'Video', containers: 'Hosted containers', realtime: 'Realtime', evals: 'Evals', assistants: 'The Assistants API (OpenAI replaced it with Responses)', threads: 'The Assistants API (OpenAI replaced it with Responses)', organization: 'The admin API', projects: 'The admin API', chatkit: 'ChatKit', skills: 'Hosted skills' };

function pick(method, path) {
  let seen = false; for (const r of table) { const m = r.re.exec(path); if (!m) continue; seen = true; if (r.method === method) return { handler: r.handler, params: r.names.length ? Object.fromEntries(r.names.map((n, i) => [n, m[i + 1]])) : m.slice(1) }; }
  if (seen) bad('That method is not allowed here.', null, 'method_not_allowed', 405);
  const gone = ABSENT[path.split('/')[2]]; if (gone) bad(`${gone} is not available on this computer.`, null, 'not_available', 404); return bad(`There is no endpoint ${method} ${path.slice(0, 120)}.`, null, 'unknown_url', 404);
}
const WORK = /^\/v1\/(chat|completions|responses|images|audio|embeddings|moderations|batches|vector_stores)/;
function within(c, path) {
  if (c.req?.method !== 'POST' || !c.user.key_id || !WORK.test(path)) return; const l = get('SELECT minute,day FROM v1_limits WHERE key_id=?', c.user.key_id); if (!l) return;
  const over = (what, wait) => { c.res?.setHeader('Retry-After', String(wait)); bad(`This key has reached its limit of ${what}.`, null, 'rate_limit_exceeded', 429); };
  if (l.minute && c.res && get('SELECT COUNT(*) n FROM v1_requests WHERE key_id=? AND created>? AND status<>429', c.user.key_id, now() - 60_000).n >= l.minute) over(`${l.minute} requests a minute`, 60);
  const day = new Date().setHours(0, 0, 0, 0); if (l.day && get("SELECT COALESCE(SUM(input+output),0) n FROM usage WHERE key_id=? AND created>=? AND kind IN ('chat','embedding')", c.user.key_id, day).n >= l.day) over(`${l.day} tokens a day`, Math.ceil((day + 86_400_000 - now()) / 1000));
}
async function answer(c, path = c.url.pathname) {
  const id = oid('req_'); const began = now(); let status = 200; let error = ''; c.res.setHeader('x-request-id', id); c.res.setHeader('openai-version', '2020-10-01');
  try { const hit = pick(c.req.method, path); within(c, path); c.params = hit.params; await hit.handler(c); if (c.late) ({ status, error: { message: error } } = problem(c.late)); } catch (e) {
    if (c.signal.aborted) { status = 499; c.res.destroy(); } else { const p = problem(e); status = p.status; error = p.error.message; if (c.res.headersSent) c.res.end(); else c.send(p.status, { error: p.error }); }
  }
  note(c, { id, method: c.req.method, path, status: c.signal.aborted ? 499 : status, error, began });
}
// Reading lists is not worth a line, unless it goes wrong.
function note(c, { id, method, path, status, error, began }) { if (method === 'GET' && status < 400) return; insert('v1_requests', { id, user_id: c.user.id, key_id: c.user.key_id || null, method, path: path.slice(0, 200), model: c.model || '', status, error: error.slice(0, 300), input: c.in || 0, output: c.out || 0, ms: now() - began, created: now() }); }

// A batch line goes the same way, without a connection.
batchesRunThrough(async (user, method, path, body, signal) => {
  const id = oid('req_'); const began = now(); let out = { status: 500, data: null }; const c = { user, signal, query: new URLSearchParams(), req: { method, headers: {} }, json: async () => body, send: (status, data) => { out = { status, data }; } };
  try { const hit = pick(method, path); within(c, path); c.params = hit.params; await hit.handler(c); } catch (e) { const p = problem(e); out = { status: p.status, data: { error: p.error } }; }
  note(c, { id, method, path, status: out.status, error: out.data?.error?.message || '', began }); return { id, ...out };
});
const tidyUp = async () => { await sweepFiles(); sweepStores(); run('DELETE FROM v1_objects WHERE expires<=?', now()); run('DELETE FROM v1_requests WHERE created<?', now() - 30 * 86_400_000); };
setTimeout(() => { failLost(); resumeBatches(); resumeStores(); tidyUp().catch((e) => console.error(e)); }, 3000).unref();
setInterval(() => tidyUp().catch((e) => console.error(e)), 3_600_000).unref();

const methods = ['GET', 'POST', 'DELETE', 'PUT', 'PATCH'];
export const platform = { 'POST /v1/chat/completions': (c) => answer(c, '/v1/chat/completions'), ...Object.fromEntries(methods.map((m) => [`${m} /v1/(.*)`, (c) => answer(c)])) };

// The same for the web app, signed in with its cookie. Add these to the table in api.js.
const count = (v) => { const n = Math.floor(Number(v) || 0); if (n < 0 || n > 1e9) bad('A limit is a number from 0 to 1,000,000,000.'); return n; };
export const platformApi = {
  ...Object.fromEntries(methods.map((m) => [`${m} /api/platform(/v1/.*)`, (c) => answer(c, c.url.pathname.slice('/api/platform'.length))])),
  'GET /api/platform/logs': (c) => { const n = Math.min(200, Number(c.query.get('limit')) || 50); const before = Number(c.query.get('before')) || now() + 1; const wrong = c.query.get('errors') === '1' ? 'AND r.status>=400' : ''; c.send(200, all(`SELECT r.*, k.name key_name FROM v1_requests r LEFT JOIN api_keys k ON k.id=r.key_id WHERE r.user_id=? AND r.created<? ${wrong} ORDER BY r.created DESC LIMIT ?`, c.user.id, before, n).map(({ user_id, ...r }) => r)); },
  'GET /api/platform/limits': (c) => c.send(200, Object.fromEntries(all('SELECT l.* FROM v1_limits l JOIN api_keys k ON k.id=l.key_id WHERE k.user_id=?', c.user.id).map((l) => [l.key_id, { minute: l.minute, day: l.day }]))),
  async 'PUT /api/platform/limits/:id'(c) { const b = await c.json(); if (!get('SELECT 1 FROM api_keys WHERE id=? AND user_id=?', c.params.id, c.user.id)) bad('There is no such key.', null, null, 404); run('INSERT INTO v1_limits(key_id,minute,day) VALUES(?,?,?) ON CONFLICT(key_id) DO UPDATE SET minute=excluded.minute, day=excluded.day', c.params.id, count(b.minute), count(b.day)); c.send(200, { ok: true }); },
};
