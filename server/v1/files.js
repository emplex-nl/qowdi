// Files, big uploads in parts, and batches that run one after the other.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { appendFile, readFile, rm, statfs, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { HOME, config, dir } from '../config.js';
import { now, run } from '../db.js';
import { textOf } from '../documents.js';
import { bad, children, drop, every, expired, meta, need, num, oid, oneOf, page, put, save, secs, str } from './common.js';

const MB = 1024 * 1024; const MAX = 100 * MB; const PURPOSES = ['assistants', 'batch', 'vision', 'user_data', 'evals'];
export const pathOf = (id) => join(dir('api-files'), id);
async function room(bytes) { const s = await statfs(HOME); if (s.bavail * s.bsize - bytes < config.keepFreeGB * 1e9) bad(`This computer keeps ${config.keepFreeGB} GB free, so there is no room for this file.`, 'file', 'storage_full'); }
const name = (n) => basename(String(n || 'file').replace(/[\0\r\n"\\]/g, '')).slice(0, 200) || 'file';
function lasts(form) { const s = num(form.get?.('expires_after[seconds]') ?? form.expires_after?.seconds, 'expires_after.seconds', 3600, 2_592_000); return s ? now() + s * 1000 : null; }
export async function keep(c, bytes, { filename, purpose, expires = null }) {
  await room(bytes.length); const id = oid('file-'); await writeFile(pathOf(id), bytes, { mode: 0o600 });
  return put('file', c, { id, object: 'file', bytes: bytes.length, created_at: secs(), expires_at: expires ? secs(expires) : undefined, filename: name(filename), purpose, status: 'processed', status_details: null }, { expires });
}
const erase = async (id) => { await rm(pathOf(id), { force: true }); await rm(`${pathOf(id)}.txt`, { force: true }); };
export async function bytesOf(c, id) { const f = need('file', c, id, 'file'); return { file: f, bytes: await readFile(pathOf(id)) }; }
export async function wordsOf(c, id) { const f = need('file', c, id, 'file'); return { file: f, text: await textOf({ path: pathOf(id), name: f.filename }) }; }

const ENDPOINTS = ['/v1/responses', '/v1/chat/completions', '/v1/completions', '/v1/embeddings', '/v1/moderations', '/v1/images/generations', '/v1/images/edits'];
const working = new Map(); let line = Promise.resolve(); let inside; export const batchesRunThrough = (fn) => { inside = fn; };
const begin = (user, b) => { const stop = new AbortController(); working.set(b.id, stop); line = line.then(() => work(user, b, stop.signal)).catch((e) => console.error('Batch:', e.message)).finally(() => working.delete(b.id)); };
const outOf = (b, kind) => join(dir('api-files'), `${b.id}.${kind}`);
async function work(user, b, signal) {
  const c = { user }; const close = async (status, field) => {
    for (const [kind, key] of [['output', 'output_file_id'], ['error', 'error_file_id']]) { const p = outOf(b, kind); if (!existsSync(p)) continue; if (!b[key]) b[key] = (await keep(c, await readFile(p), { filename: `${b.id}_${kind}.jsonl`, purpose: 'batch_output' })).id; await rm(p, { force: true }); }
    if (status === 'cancelled') b.cancelling_at ??= secs(); b.status = status; b[field] = secs(); save('batch', b);
  };
  const error = (code, message, n = null) => ({ object: 'list', data: [{ code, message, param: null, line: n }] });
  if (b.status === 'cancelling' || signal.aborted) return close('cancelled', 'cancelled_at');
  let rows; try { rows = readFileSync(pathOf(b.input_file_id), 'utf8').split('\n').filter((l) => l.trim()); } catch { b.errors = error('file_missing', 'The input file is gone.'); return close('failed', 'failed_at'); }
  if (b.status === 'validating') {
    const seen = new Set(); let wrong; if (!rows.length || rows.length > 50_000) wrong = error('invalid_file', 'A batch file holds 1 to 50,000 lines.');
    rows.every((l, i) => { let r; try { r = JSON.parse(l); } catch { /* below */ } if (!r || typeof r.custom_id !== 'string' || r.method !== 'POST' || r.url !== b.endpoint || !r.body || r.body.stream || seen.has(r.custom_id)) { wrong = error('invalid_request', `Line ${i + 1} needs its own custom_id, method POST, url ${b.endpoint} and a body without "stream".`, i + 1); return false; } return seen.add(r.custom_id); });
    if (wrong) { b.errors = wrong; return close('failed', 'failed_at'); }
    b.status = 'in_progress'; b.in_progress_at = secs(); b.request_counts.total = rows.length; save('batch', b);
  }
  // After a restart it continues with the first line that has no answer yet.
  for (let i = b.request_counts.completed + b.request_counts.failed; i < rows.length; i++) {
    if (now() > b.expires_at * 1000) return close('expired', 'expired_at');
    if (signal.aborted) return close('cancelled', 'cancelled_at');
    const r = JSON.parse(rows[i]); const a = await inside(user, 'POST', b.endpoint, r.body, signal);
    if (signal.aborted) return close('cancelled', 'cancelled_at');
    const ok = a.status < 400; await appendFile(outOf(b, ok ? 'output' : 'error'), `${JSON.stringify({ id: oid('batch_req_'), custom_id: r.custom_id, response: { status_code: a.status, request_id: a.id, body: a.data }, error: null })}\n`, { mode: 0o600 });
    b.request_counts[ok ? 'completed' : 'failed']++; save('batch', b);
  }
  b.status = 'finalizing'; b.finalizing_at = secs(); await close('completed', 'completed_at');
}
export function resumeBatches() { for (const { userId, data } of every('batch')) if (['validating', 'in_progress', 'finalizing', 'cancelling'].includes(data.status)) begin({ id: userId, key_id: data._key }, data); }
export async function sweepFiles() { for (const { userId, data } of expired('file')) { await erase(data.id); drop('file', { user: { id: userId } }, data.id); } for (const { userId, data } of expired('upload')) { for (const p of children('upload_part', { user: { id: userId } }, data.id)) { await rm(pathOf(p.id), { force: true }); drop('upload_part', { user: { id: userId } }, p.id); } drop('upload', { user: { id: userId } }, data.id); } }
const shown = ({ _key, ...b }) => b;

export const files = {
  async 'POST /v1/files'(c) {
    const form = await c.form(MAX + MB); const f = form.get('file'); if (!f?.arrayBuffer) bad("'file' is missing.", 'file', 'missing_required_parameter');
    const purpose = oneOf(form.get('purpose'), 'purpose', PURPOSES) || bad("'purpose' is missing.", 'purpose', 'missing_required_parameter');
    c.send(200, await keep(c, Buffer.from(await f.arrayBuffer()), { filename: f.name, purpose, expires: lasts(form) }));
  },
  'GET /v1/files': (c) => { const p = c.query.get('purpose'); c.send(200, page('file', c, { max: 10_000, limit: 10_000, where: (f) => !p || f.purpose === p })); },
  'GET /v1/files/:id': (c) => c.send(200, need('file', c, c.params.id, 'file')),
  async 'DELETE /v1/files/:id'(c) { need('file', c, c.params.id, 'file'); await erase(c.params.id); drop('file', c, c.params.id);
    for (const store of children('store', c, '')) if (drop('store_file', c, c.params.id, store.id)) run('DELETE FROM v1_chunks WHERE store=? AND file=?', store.id, c.params.id);
    c.send(200, { id: c.params.id, object: 'file', deleted: true }); },
  async 'GET /v1/files/:id/content'(c) { const { file, bytes } = await bytesOf(c, c.params.id); c.bytes(bytes, 'application/octet-stream', { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}` }); },

  async 'POST /v1/uploads'(c) {
    const b = await c.json(); const bytes = num(b.bytes, 'bytes', 1, 1024 * MB) || bad("'bytes' is missing.", 'bytes', 'missing_required_parameter'); await room(bytes);
    const expires = now() + 3_600_000; c.send(200, put('upload', c, { id: oid('upload_'), object: 'upload', bytes, created_at: secs(), filename: name(str(b.filename, 'filename')), purpose: oneOf(b.purpose, 'purpose', PURPOSES) || bad("'purpose' is missing.", 'purpose'), mime_type: str(b.mime_type, 'mime_type', 200), status: 'pending', expires_at: secs(expires), file: null }, { expires }));
  },
  async 'POST /v1/uploads/:id/parts'(c) {
    const u = need('upload', c, c.params.id, 'upload'); if (u.status !== 'pending') bad(`This upload is ${u.status}.`);
    const f = (await c.form(65 * MB)).get('data'); if (!f?.arrayBuffer) bad("'data' is missing.", 'data', 'missing_required_parameter');
    const bytes = Buffer.from(await f.arrayBuffer()); const have = children('upload_part', c, u.id).reduce((n, p) => n + p.size, 0); if (have + bytes.length > u.bytes) bad(`The parts are larger than the ${u.bytes} bytes you announced.`, 'data');
    const part = { id: oid('part_'), object: 'upload.part', created_at: secs(), upload_id: u.id, size: bytes.length }; await writeFile(pathOf(part.id), bytes, { mode: 0o600 }); put('upload_part', c, part, { parent: u.id });
    const { size, ...out } = part; c.send(200, out);
  },
  async 'POST /v1/uploads/:id/complete'(c) {
    const u = need('upload', c, c.params.id, 'upload'); if (u.status !== 'pending') bad(`This upload is ${u.status}.`); const b = await c.json(); const ids = Array.isArray(b.part_ids) ? b.part_ids : bad("'part_ids' must be a list.", 'part_ids');
    const parts = new Map(children('upload_part', c, u.id).map((p) => [p.id, p])); const total = ids.reduce((n, id) => n + (parts.get(id) || bad(`There is no part '${id}'.`, 'part_ids')).size, 0);
    if (new Set(ids).size !== ids.length || total !== u.bytes) bad(`The parts hold ${total} bytes, not ${u.bytes}.`, 'part_ids');
    const id = oid('file-'); const h = createHash('md5'); for (const p of ids) { const x = readFileSync(pathOf(p)); h.update(x); appendFileSync(pathOf(id), x, { mode: 0o600 }); }
    if (b.md5 && b.md5 !== h.digest('hex')) { await erase(id); bad('The md5 does not match.', 'md5'); }
    for (const p of parts.keys()) { await rm(pathOf(p), { force: true }); drop('upload_part', c, p); }
    u.file = put('file', c, { id, object: 'file', bytes: statSync(pathOf(id)).size, created_at: secs(), filename: u.filename, purpose: u.purpose, status: 'processed', status_details: null }); u.status = 'completed';
    c.send(200, save('upload', u));
  },
  async 'POST /v1/uploads/:id/cancel'(c) { const u = need('upload', c, c.params.id, 'upload'); if (u.status !== 'pending') bad(`This upload is ${u.status}.`); for (const p of children('upload_part', c, u.id)) { await rm(pathOf(p.id), { force: true }); drop('upload_part', c, p.id); } u.status = 'cancelled'; c.send(200, save('upload', u)); },

  async 'POST /v1/batches'(c) {
    const b = await c.json(); const f = need('file', c, str(b.input_file_id, 'input_file_id', 100), 'file'); if (f.purpose !== 'batch') bad("The input file needs the purpose 'batch'.", 'input_file_id');
    const endpoint = oneOf(b.endpoint, 'endpoint', ENDPOINTS) || bad("'endpoint' is missing.", 'endpoint'); if (b.completion_window !== '24h') bad("'completion_window' must be '24h'.", 'completion_window');
    const x = put('batch', c, { id: oid('batch_'), object: 'batch', endpoint, errors: null, input_file_id: f.id, completion_window: '24h', status: 'validating', output_file_id: null, error_file_id: null, created_at: secs(), in_progress_at: null, expires_at: secs() + 86_400, finalizing_at: null, completed_at: null, failed_at: null, expired_at: null, cancelling_at: null, cancelled_at: null, request_counts: { total: 0, completed: 0, failed: 0 }, metadata: meta(b.metadata), _key: c.user.key_id });
    c.send(200, shown(x)); begin(c.user, x);
  },
  'GET /v1/batches': (c) => c.send(200, page('batch', c, { show: shown })),
  'GET /v1/batches/:id': (c) => c.send(200, shown(need('batch', c, c.params.id, 'batch'))),
  'POST /v1/batches/:id/cancel': (c) => {
    const b = need('batch', c, c.params.id, 'batch'); if (!['validating', 'in_progress', 'finalizing'].includes(b.status)) bad(`This batch is ${b.status}.`);
    const busy = working.get(b.id); b.status = busy ? 'cancelling' : 'cancelled'; b.cancelling_at = secs(); if (!busy) b.cancelled_at = secs(); save('batch', b); busy?.abort(); c.send(200, shown(b));
  },
};
