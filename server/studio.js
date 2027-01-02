// The picture studio. Every picture is a job in the database, so it goes on when you leave the page and is still there after a restart.
import { existsSync, readdirSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import { join } from 'node:path';
import { emit } from './bus.js';
import { codexLack, codexReady, codexState, needCodex, stopCodex } from './codexpaint.js';
import { CLOUDS, hasKey, isCloud, listed } from './services.js';
import { config, dir } from './config.js';
import { all, get, id, insert, now, parse, run, update } from './db.js';
import { fail } from './fail.js';
import { fileOf, saveFile, sniff } from './files.js';
import { fit, models, openrouterPrice, paint, pick, shapeFor, tools } from './paint.js';
import { blend, canDraw, sizeOf, smaller, toSend } from './pixels.js';
import { chat, log, withEngine } from './provider.js';
import { cleanUse, localModel, resolve } from './uses.js';

run(`CREATE TABLE IF NOT EXISTS studio_jobs(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, status TEXT NOT NULL, op TEXT NOT NULL, engine TEXT NOT NULL, model TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '', agent_id TEXT NOT NULL DEFAULT '', spec TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 1, results TEXT NOT NULL DEFAULT '[]', code TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '', cost REAL NOT NULL DEFAULT 0, created INTEGER NOT NULL, started INTEGER, ended INTEGER)`);
run('CREATE INDEX IF NOT EXISTS studio_jobs_user ON studio_jobs(user_id, status, created)');
run(`CREATE TABLE IF NOT EXISTS studio_pictures(n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, root TEXT NOT NULL, parent TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, prompt TEXT NOT NULL DEFAULT '', settings TEXT NOT NULL DEFAULT '{}', width INTEGER NOT NULL DEFAULT 0, height INTEGER NOT NULL DEFAULT 0, favourite INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)`);
run('CREATE INDEX IF NOT EXISTS studio_pictures_root ON studio_pictures(user_id, root, n)');

const MAX = 40_000_000; const ACTIVE = "('queued','running')"; const live = new Map(); let closing = false;
const text = (v, max) => String(v ?? '').trim().slice(0, max); const changed = (u) => emit(u, 'changed', { what: 'studio' });
const own = (c, key = c.params.id) => get('SELECT * FROM studio_pictures WHERE id=? AND user_id=?', String(key), c.user.id) || fail(404, 'That picture is gone.');
const ownJob = (c) => get('SELECT * FROM studio_jobs WHERE id=? AND user_id=?', c.params.id, c.user.id) || fail(404, 'That is not there any more.');
const thumbs = () => dir('thumbs');

// What was made before there was a studio belongs in it too.
function adopt(userId) { run("INSERT OR IGNORE INTO studio_pictures(id,user_id,root,kind,prompt,created) SELECT id,user_id,id,'made',prompt,created FROM files WHERE user_id=? AND agent_id='' AND source='made' AND mime LIKE 'image/%' ORDER BY created", userId); }
async function measured(row) { if (row.width) return row; const f = fileOf(row.user_id, row.id); const d = f && sizeOf(await readFile(f.path).catch(() => Buffer.alloc(0))); const [width, height] = d || [1, 1]; run('UPDATE studio_pictures SET width=?,height=? WHERE id=?', width, height, row.id); return { ...row, width, height }; }
const pictureView = (r) => ({ id: r.id, root: r.root, parent: r.parent, kind: r.kind, prompt: r.prompt, settings: parse(r.settings), width: r.width, height: r.height, favourite: !!r.favourite, created: r.created, ...(r.versions && { versions: r.versions }), ...(r.name && { name: r.name, mime: r.mime, size: r.size }) });
const jobView = (j) => { const s = parse(j.spec); const l = live.get(j.id); return { id: j.id, status: j.status, op: j.op, engine: j.engine, model: j.model, name: j.name, prompt: s.prompt || '', settings: s.settings, sources: s.sources || [], parent: s.parent || '', ratio: s.ratio || 1, count: j.count, done: parse(j.results, []).length, results: parse(j.results, []), progress: l?.progress ?? null, code: j.code, error: j.error, cost: j.cost, created: j.created, started: j.started }; };
function keep(userId, file, { parent, kind, prompt = '', settings = {}, bytes }) {
  const from = parent && get('SELECT * FROM studio_pictures WHERE id=? AND user_id=?', parent, userId); const [width, height] = sizeOf(bytes) || [1, 1];
  insert('studio_pictures', { id: file.id, user_id: userId, root: from?.root || file.id, parent: from?.id || '', kind, prompt: prompt.slice(0, 8000), settings: JSON.stringify(settings), width, height, favourite: from?.favourite || 0, created: now() });
}
const nameFor = (prompt, bytes) => `${text(prompt, 40).replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'Picture'}${{ 'image/jpeg': '.jpg', 'image/webp': '.webp' }[sniff(bytes)] || '.png'}`;

const OPS = ['make', 'edit', 'upscale', 'background'];
// Checks what was asked and writes the job down. The pictures it needs are looked up again when it runs.
async function begin(userId, b, { agent, engineOnly } = {}) {
  const op = OPS.includes(b.op) ? b.op : b.sources?.length ? 'edit' : 'make'; const prompt = text(b.prompt, 32_000); const words = op === 'make' || op === 'edit'; if (words && !prompt) fail(400, op === 'edit' ? 'Say what should change.' : 'Describe the picture.');
  if (get(`SELECT COUNT(*) n FROM studio_jobs WHERE user_id=? AND status IN ${ACTIVE}`, userId).n >= 20) fail(429, 'There are already 20 pictures in the queue. Wait until some are done.');
  const sources = (Array.isArray(b.sources) ? b.sources : []).slice(0, 16).map(String); for (const s of sources) { const f = fileOf(userId, s); if (!f?.mime.startsWith('image/')) fail(404, 'One of the pictures is gone.'); } if (op !== 'make' && !sources.length) fail(400, 'Choose a picture first.');
  const mask = op === 'edit' && b.mask ? String(b.mask) : ''; if (mask) { if (fileOf(userId, mask)?.mime !== 'image/png') fail(400, 'That selection is gone. Draw it again.'); if (!canDraw()) fail(400, 'Changing only a part needs ffmpeg on the computer that runs Qowdi. On a Mac: brew install ffmpeg'); }
  const asked = b.engine ? cleanUse('image', { engine: b.engine, model: isCloud(b.engine) ? '' : b.model }) : resolve('image', { agent }); let who; let set = {}; let price = null; let ratio = 1;
  const first = sources[0] && sizeOf(await readFile(fileOf(userId, sources[0]).path).catch(() => fail(404, 'That picture is gone.'))); if (first) ratio = first[0] / first[1];
  if (isCloud(asked.engine) && !hasKey(asked.engine)) fail(503, `Add ${CLOUDS[asked.engine].a} in Settings first.`);
  if (asked.engine === 'codex' && words) await needCodex();
  if (words) {
    who = await pick(asked.engine, isCloud(asked.engine) ? text(b.model, 160) || asked.model : asked.model, op); if (op === 'edit' && sources.length > (who.can.max || 1)) fail(400, `${who.name} takes at most ${who.can.max} ${who.can.max === 1 ? 'picture' : 'pictures'}.`);
    if (prompt.length > who.can.limit) fail(400, `${who.name} reads at most ${who.can.limit.toLocaleString('en')} characters. Make the text shorter.`);
    set = fit(who.can, { ...b, ...(engineOnly && shapeFor(who.can, engineOnly.width, engineOnly.height)) }); if (set.width) ratio = set.width / set.height; else if (/^[\d.]+:[\d.]+$/.test(set.shape || set.wish || '')) { const [x, y] = (set.shape || set.wish).split(':').map(Number); ratio = x / y; }
  } else {
    const t = (await tools())[op].find((x) => x.engine === asked.engine && (!b.model || x.model === b.model)) || fail(400, op === 'upscale' ? 'This can not make pictures larger. Choose Venice.' : 'This can not remove a background. Choose Venice or OpenRouter.'); who = { id: t.model, name: t.name };
    if (op === 'upscale') { set.scale = Number(b.scale) === 4 ? 4 : 2; price = t.price[set.scale] ?? null; if (first && first[0] * first[1] * set.scale ** 2 > t.most) fail(400, `This picture is too large to make ${set.scale} times as big.`); }
  }
  const spec = { prompt, sources, mask, parent: get('SELECT id FROM studio_pictures WHERE id=? AND user_id=?', String(b.parent || ''), userId)?.id || '', ratio, price, note: text(b.note, 80), parts: [...sources, mask].filter((x) => x && fileOf(userId, x)?.source === 'part'), settings: set, asked: b.seed !== undefined && b.seed !== '' && b.seed !== null };
  const count = words ? Math.min(4, Math.max(1, Math.round(Number(b.count)) || 1)) : 1; const row = { id: id(), user_id: userId, status: 'queued', op, engine: asked.engine, model: who.id, name: who.name, agent_id: agent?.id || '', spec: JSON.stringify(spec), count, created: now() }; insert('studio_jobs', row); changed(userId); return row.id;
}

// One at a time on this computer, and a few at once for what others do.
function pump() {
  if (closing) return; const busy = [...live.values()]; let here = busy.filter((l) => l.engine === 'local').length; const away = {}; for (const l of busy) if (l.engine !== 'local') away[l.user] = (away[l.user] || 0) + 1;
  for (const j of all("SELECT * FROM studio_jobs WHERE status='queued' ORDER BY created,rowid")) { if (j.engine === 'local' ? here : (away[j.user_id] || 0) >= 3) continue; if (j.engine === 'local') here++; else away[j.user_id] = (away[j.user_id] || 0) + 1; work(j); }
}
const waiting = new Map(); // who wants to hear when a job ends
const finish = (jobId) => { for (const ok of waiting.get(jobId) || []) ok(); waiting.delete(jobId); };
async function dropParts(j) { for (const x of parse(j.spec).parts || []) { const f = get("SELECT * FROM files WHERE id=? AND source='part'", x); if (f) { run('DELETE FROM files WHERE id=?', f.id); await rm(f.path, { force: true }); } } }
async function work(j) {
  const stop = new AbortController(); const l = { user: j.user_id, engine: j.engine, stop, progress: null, told: 0 }; live.set(j.id, l); update('studio_jobs', j.id, { status: 'running', started: now(), code: '', error: '' }); changed(j.user_id);
  const s = parse(j.spec); const results = parse(j.results, []); const signal = stop.signal; let cost = j.cost; let trouble = null;
  try {
    const use = cleanUse('image', { engine: j.engine, model: j.engine === 'local' ? j.model : '' }); const words = j.op === 'make' || j.op === 'edit'; const who = words ? await pick(j.engine, j.model, j.op) : { engine: j.engine, name: j.name, can: null }; const load = async (x) => readFile((fileOf(j.user_id, x) || fail(404, 'One of the pictures is gone.')).path).catch(() => fail(404, 'One of the pictures is gone.'));
    const images = await Promise.all(s.sources.map(load)); const mask = s.mask ? await load(s.mask) : null; const settings = { ...s.settings }; const local = j.engine === 'local' ? localModel('image', use) : null;
    const one = async (i) => {
      const began = now(); const set = { ...settings }; if (who.can?.seed) set.seed = s.asked ? (settings.seed + i) % 1_000_000_000 : randomInt(1, 999_999_999);
      const r = await paint(who, { ...set, op: j.op, prompt: s.prompt, images, mask, local, price: s.price }, { signal, onStep: (p) => { l.progress = (results.length + p) / j.count; if (now() - l.told > 900) { l.told = now(); emit(j.user_id, 'changed', { what: 'studio-jobs' }); } } });
      log({ userId: j.user_id }, { kind: 'image', engine: j.engine, model: j.engine === 'local' ? j.name : who.can?.id || j.model, output: 1, cost: r.cost, ms: now() - began }); cost += r.cost; let bytes = r.bytes;
      if (mask) bytes = await blend(bytes, await toSend(images[0], { edge: 20_000, bytes: MAX }), mask);
      if (!get('SELECT 1 x FROM studio_jobs WHERE id=?', j.id)) return; const file = await saveFile(j.user_id, { name: nameFor(s.prompt || get('SELECT prompt FROM studio_pictures WHERE id=?', s.parent)?.prompt, bytes), bytes, source: 'made', prompt: s.prompt });
      const shown = s.sources.filter((x) => !s.parts?.includes(x)); keep(j.user_id, file, { parent: s.parent, kind: 'made', prompt: s.prompt || get('SELECT prompt FROM studio_pictures WHERE id=?', s.parent)?.prompt || '', bytes, settings: { op: j.op, engine: j.engine, model: j.model, name: j.name, ...set, ...(shown.length && { sources: shown }), ...(mask && { masked: true }), ...(s.note && { note: s.note }), ...(r.blurred && { blurred: true }) } });
      results.push(file.id); update('studio_jobs', j.id, { results: JSON.stringify(results), cost }); changed(j.user_id);
    };
    const left = Array.from({ length: j.count - results.length }, (_, i) => results.length + i);
    if (j.engine === 'local') for (const i of left) { signal.throwIfAborted(); await one(i); } else for (const r of await Promise.allSettled(left.map(one))) if (r.status === 'rejected') trouble ||= r.reason;
    if (trouble) throw trouble; update('studio_jobs', j.id, { status: 'done', ended: now() }); await dropParts(j);
  } catch (e) {
    if (closing && !signal.reason?.cancelled) return; if (signal.aborted && signal.reason?.cancelled) { update('studio_jobs', j.id, { status: 'cancelled', ended: now(), code: '', error: '' }); await dropParts(j); }
    else { if (!e.status && !e.code) console.error(e); update('studio_jobs', j.id, { status: 'failed', ended: now(), code: typeof e.code === 'string' ? e.code : 'other', error: `${results.length ? `${results.length} of ${j.count} came through. ` : ''}${e.status || e.code || /^The picture could not be made/.test(e.message) ? String(e.message).slice(0, 400) : 'Something went wrong while making this picture. Try again.'}` }); }
  } finally { live.delete(j.id); changed(j.user_id); finish(j.id); pump(); }
}
function cancel(j) { if (j.status === 'queued') { update('studio_jobs', j.id, { status: 'cancelled', ended: now() }); dropParts(j); changed(j.user_id); finish(j.id); } else live.get(j.id)?.stop.abort(Object.assign(new Error('Stopped.'), { cancelled: true })); }

// For who waits: the old address for pictures, and the tool of an agent. Without `signal` it goes on when nobody waits any more.
export async function make(userId, b, { agent, signal, width = 1024, height = 1024 } = {}) {
  const jobId = await begin(userId, b, { agent, engineOnly: { width, height } }); const end = () => { const j = get('SELECT * FROM studio_jobs WHERE id=?', jobId); if (j) cancel(j); }; signal?.addEventListener('abort', end, { once: true });
  const done = new Promise((ok) => waiting.set(jobId, [ok])); pump(); if (signal?.aborted) end(); await done; signal?.removeEventListener('abort', end); const j = get('SELECT * FROM studio_jobs WHERE id=?', jobId); const r = parse(j?.results, []);
  if (!r.length) { if (j) run('DELETE FROM studio_jobs WHERE id=?', jobId); throw Object.assign(new Error(j?.error || 'This was stopped.'), { status: { refused: 422, credit: 402, key: 503, setup: 503, limit: 429 }[j?.code] || 502 }); }
  const f = fileOf(userId, r[0]); return { id: f.id, name: f.name, mime: f.mime, size: f.size };
}

// After a restart: what was being made has to be asked again by you, because the provider may have charged for it. What was still waiting goes on.
export function startStudio() {
  run("UPDATE studio_jobs SET status='failed',ended=?,code='stopped',error='Qowdi stopped while this was being made. Trying again may cost money a second time.' WHERE status='running'", now());
  run(`DELETE FROM studio_jobs WHERE status IN ('done','cancelled') AND ended<?`, now() - 7 * 86400_000);
  for (const f of all("SELECT id,path FROM files WHERE source='part' AND created<?", now() - 7 * 86400_000)) { run('DELETE FROM files WHERE id=?', f.id); rm(f.path, { force: true }); }
  for (const u of all('SELECT id FROM users')) adopt(u.id); const t = thumbs(); for (const x of readdirSync(t)) if (!get('SELECT 1 x FROM files WHERE id=?', x.split('.')[0])) rm(join(t, x), { force: true }); pump();
}
export function stopStudio() { closing = true; for (const l of live.values()) l.stop.abort(new Error('Qowdi stops.')); stopCodex(); }

let small = 0; const line = []; const turn = async () => { while (small >= 2) await new Promise((r) => line.push(r)); small++; }; const next = () => { small--; line.shift()?.(); };
async function thumb(f, size) {
  const name = join(thumbs(), `${f.id}.${size}`); if (existsSync(name)) return readFile(name); const b = await readFile(f.path).catch(() => fail(404, 'That picture is gone.')); const d = sizeOf(b); if (!d || (Math.max(...d) <= size && b.length < 300_000)) return b;
  await turn(); try { if (existsSync(name)) return await readFile(name); const out = await smaller(b, size, 4).catch(() => null); if (!out) return b; await writeFile(name, out, { mode: 0o600 }); return out; } finally { next(); }
}
async function remove(userId, rows) { for (const r of rows) { const f = fileOf(userId, r.id); run('DELETE FROM studio_pictures WHERE id=? AND user_id=?', r.id, userId); if (f) { run('DELETE FROM files WHERE id=?', f.id); await rm(f.path, { force: true }); } for (const s of SIZES) await rm(join(thumbs(), `${r.id}.${s}`), { force: true }); } }
const SIZES = [160, 480, 1280];

// Who can make pictures right now
export async function picturesBy() { return [...(config.local.image?.model ? ['local'] : []), ...['venice', 'openrouter'].filter(hasKey), ...(await codexReady() ? ['codex'] : [])]; }

export const studioApi = {
  // Every provider that can make pictures here, with its models and what each of them can do
  async 'GET /api/studio/models'(c) {
    const now = resolve('image'); const engines = await Promise.all(['venice', 'openrouter', 'codex', 'local'].map(async (engine) => { if (engine === 'codex') { const why = codexLack(await codexState()); return { engine, ready: !why, models: why ? [] : await models(engine), ...(why && { why }) }; } const ready = engine === 'local' ? !!config.local.image?.model : hasKey(engine); if (!ready) return { engine, ready, models: [] }; try { return { engine, ready, models: await models(engine) }; } catch (e) { return { engine, ready, models: [], error: e.message }; } }));
    const styles = hasKey('venice') ? await listed('venice', '/image/styles').catch(() => []) : []; const use = now.engine === 'local' ? now.model || config.library.find((m) => m.kind === 'image' && m.settings.model === config.local.image?.model)?.id || '' : now.engine === 'codex' ? 'gpt-image' : now.model || config[now.engine].image;
    c.send(200, { engines, styles: styles.filter((s) => typeof s === 'string'), tools: await tools(), masks: canDraw(), usual: { engine: now.engine, model: use }, most: MAX });
  },
  async 'GET /api/studio/price'(c) { const model = text(c.query.get('model'), 160); if (!/^[\w.~-]+\/[\w.:~-]+$/.test(model)) fail(400, 'That is not the name of a model.'); c.send(200, { price: hasKey('openrouter') ? await openrouterPrice(model).catch(() => null) : null }); },
  'GET /api/studio/jobs'(c) { c.send(200, all(`SELECT * FROM studio_jobs WHERE user_id=? AND (status IN ('queued','running','failed') OR ended>?) ORDER BY created DESC LIMIT 60`, c.user.id, now() - 60_000).map(jobView)); },
  async 'POST /api/studio/jobs'(c) { const jobId = await begin(c.user.id, await c.json()); pump(); c.send(200, jobView(get('SELECT * FROM studio_jobs WHERE id=?', jobId))); },
  'POST /api/studio/jobs/:id/cancel'(c) { const j = ownJob(c); if (!['queued', 'running'].includes(j.status)) fail(409, 'This is already finished.'); cancel(j); c.send(200, { ok: true }); },
  'POST /api/studio/jobs/:id/retry'(c) { const j = ownJob(c); if (!['failed', 'cancelled'].includes(j.status)) fail(409, 'This is still going on, or already done.'); const s = parse(j.spec); if ([...s.sources, s.mask].some((x) => x && !fileOf(c.user.id, x))) fail(409, 'One of the pictures is gone, so this can not be done again.'); update('studio_jobs', j.id, { status: 'queued', code: '', error: '', ended: null, started: null }); changed(c.user.id); pump(); c.send(200, jobView(get('SELECT * FROM studio_jobs WHERE id=?', j.id))); },
  async 'DELETE /api/studio/jobs/:id'(c) { const j = ownJob(c); if (['queued', 'running'].includes(j.status)) fail(409, 'Stop this first.'); await dropParts(j); run('DELETE FROM studio_jobs WHERE id=?', j.id); changed(c.user.id); c.send(200, { ok: true }); },
  // A picture and its versions are one place in the gallery; the newest one is shown.
  async 'GET /api/studio/pictures'(c) {
    adopt(c.user.id); const u = c.user.id; const q = text(c.query.get('q'), 200).replace(/[\\%_]/g, '\\$&'); const show = c.query.get('show'); const before = Number(c.query.get('before')) || Number.MAX_SAFE_INTEGER; const limit = Math.min(100, Math.max(1, Number(c.query.get('limit')) || 40)); const where = []; const args = [];
    if (q) { where.push("EXISTS(SELECT 1 FROM studio_pictures x WHERE x.root=p.root AND x.user_id=p.user_id AND (x.prompt LIKE ? ESCAPE '\\'))"); args.push(`%${q}%`); }
    if (show === 'favourites') where.push('p.favourite=1'); if (show === 'made' || show === 'uploads') { where.push("(SELECT x.kind FROM studio_pictures x WHERE x.root=p.root AND x.user_id=p.user_id ORDER BY x.n LIMIT 1)=?"); args.push(show === 'made' ? 'made' : 'upload'); }
    const rows = all(`SELECT p.*,f.name,f.mime,f.size,(SELECT COUNT(*) FROM studio_pictures y WHERE y.root=p.root AND y.user_id=p.user_id) AS versions FROM studio_pictures p JOIN files f ON f.id=p.id WHERE p.user_id=? AND p.n<? AND p.n=(SELECT MAX(z.n) FROM studio_pictures z WHERE z.root=p.root AND z.user_id=p.user_id) ${where.map((w) => `AND ${w}`).join(' ')} ORDER BY p.n DESC LIMIT ?`, u, before, ...args, limit + 1); const more = rows.length > limit; if (more) rows.pop();
    c.send(200, { pictures: (await Promise.all(rows.map(measured))).map(pictureView), next: more ? rows.at(-1).n : null });
  },
  async 'GET /api/studio/pictures/:id'(c) { adopt(c.user.id); const p = own(c); const rows = all('SELECT p.*,f.name,f.mime,f.size FROM studio_pictures p JOIN files f ON f.id=p.id WHERE p.user_id=? AND p.root=? ORDER BY p.n', c.user.id, p.root); c.send(200, { id: p.id, versions: (await Promise.all(rows.map(measured))).map(pictureView) }); },
  async 'PATCH /api/studio/pictures/:id'(c) { const p = own(c); const b = await c.json(); if (typeof b.favourite === 'boolean') run('UPDATE studio_pictures SET favourite=? WHERE user_id=? AND root=?', b.favourite ? 1 : 0, c.user.id, p.root); changed(c.user.id); c.send(200, { ok: true }); },
  // A picture of your own, a version you made on your device, or a part that only a job needs, such as a mask
  async 'POST /api/studio/pictures'(c) {
    const as = ['edit', 'part'].includes(c.query.get('as')) ? c.query.get('as') : 'upload'; const b = await c.raw(MAX); const d = sizeOf(b); if (!b.length) fail(400, 'That file is empty.'); if (!d) fail(415, 'That is not a picture that can be used. Use a PNG, JPEG, WebP or GIF.'); if (d[0] * d[1] > 120_000_000) fail(413, 'That picture has too many pixels.');
    let name = 'Picture'; try { name = decodeURIComponent(c.req.headers['x-name'] || '') || name; } catch { /* as it is */ } const from = as === 'edit' ? own(c, c.query.get('parent')) : null; const file = await saveFile(c.user.id, { name: as === 'edit' ? nameFor(from.prompt || name, b) : name, bytes: b, source: as === 'part' ? 'part' : as, prompt: from?.prompt || '' });
    if (as === 'part') return c.send(200, { id: file.id, width: d[0], height: d[1] }); keep(c.user.id, file, { parent: from?.id, kind: as, prompt: from?.prompt || '', bytes: b, settings: as === 'edit' ? { op: 'hand', note: text(c.query.get('note'), 80) } : {} }); changed(c.user.id); c.send(200, pictureView({ ...get('SELECT * FROM studio_pictures WHERE id=?', file.id), ...{ name: file.name, mime: file.mime, size: file.size } }));
  },
  async 'POST /api/studio/delete'(c) { const b = await c.json(); const ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, 200).map(String); const rows = ids.map((x) => get('SELECT * FROM studio_pictures WHERE id=? AND user_id=?', x, c.user.id)).filter(Boolean); await remove(c.user.id, b.versions ? rows.flatMap((r) => all('SELECT * FROM studio_pictures WHERE user_id=? AND root=?', c.user.id, r.root)) : rows); changed(c.user.id); c.send(200, { ok: true, deleted: rows.length }); },
  async 'GET /api/studio/thumb/:id'(c) { const f = fileOf(c.user.id, c.params.id); if (!f?.mime.startsWith('image/')) fail(404, 'That picture is gone.'); const size = SIZES.find((s) => s >= Number(c.query.get('size') || 480)) || SIZES.at(-1); const b = await thumb(f, size); c.bytes(b, sniff(b) || f.mime, { 'Cache-Control': 'private, max-age=31536000, immutable', 'Content-Security-Policy': "sandbox; default-src 'none'" }); },
  // A fuller description from the model that runs the chats
  async 'POST /api/studio/words'(c) {
    const b = await c.json(); const prompt = text(b.prompt, 4000); if (!prompt) fail(400, 'Write a few words first.'); const ask = b.edit ? 'The person gives an instruction to change a picture. Rewrite it as one short, exact instruction that says what changes and what stays the same.' : 'The person gives an idea for a picture. Rewrite it as one vivid description for an image model: subject, setting, light, framing and mood, at most 70 words. Add nothing that goes against the idea.';
    const r = await withEngine(resolve('chat'), () => chat({ messages: [{ role: 'system', content: `${ask} Keep the language of the person. Answer with only the new text.` }, { role: 'user', content: prompt }], maxTokens: 400, signal: c.signal, meta: { userId: c.user.id } })); const t = r.text.trim().replace(/^["“](.*)["”]$/s, '$1').trim(); if (!t) fail(502, 'Nothing came back. Try again.'); c.send(200, { prompt: t });
  },
};
