// The picture studio and Venice, against a pretend Venice. Nothing here costs money or leaves this computer.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { mock } from './mock.js';
import { KEY, asked, dot, mood, png, venice } from './venice.js';

const ROOT = resolve(import.meta.dirname, '..'); const home = realpathSync(mkdtempSync(join(tmpdir(), 'qowdi-studio-'))); process.env.QOWDI_HOME = join(home, 'unit'); const at = join(home, 'server'); let B; let child; let model; let pretend; let jar; let other; let log = ''; let answers = ''; let env;
const until = async (f, what, ms = 20_000) => { const end = Date.now() + ms; for (;;) { const r = await f(); if (r) return r; if (Date.now() > end) throw new Error(`Waited too long for ${what}.\n${log.slice(-1500)}`); await new Promise((ok) => setTimeout(ok, 30)); } };
const call = async (method, path, body, { who = jar, headers } = {}) => fetch(`${B}/api/${path}`, { method, headers: { 'X-Qowdi': '1', Cookie: who || '', ...(body && !Buffer.isBuffer(body) && { 'Content-Type': 'application/json' }), ...headers }, ...(body && { body: Buffer.isBuffer(body) ? body : JSON.stringify(body) }) });
async function api(method, path, body, status = 200, o) { const r = await call(method, path, body, o); const t = await r.text(); answers += t; assert.equal(r.status, status, `${method} ${path}: ${t}`); return JSON.parse(t); }
const job = async (id) => (await api('GET', 'studio/jobs')).find((j) => j.id === id); const ended = (id) => until(async () => { const j = await job(id); return j && !['queued', 'running'].includes(j.status) && j; }, 'the picture');
const ask = async (b) => ended((await api('POST', 'studio/jobs', b)).id); const upload = (b, as = 'upload', more = '') => api('POST', `studio/pictures?as=${as}${more}`, b, 200, { headers: { 'x-name': 'holiday.png' } }); const bytes = async (id) => Buffer.from(await (await call('GET', `files/${id}`)).arrayBuffer());
const up = async () => { child = spawn(process.execPath, ['bin/qowdi.js', 'up'], { cwd: ROOT, env }); child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; }); await until(() => fetch(`${B}/api/hello`).then((r) => r.ok, () => false), 'the server'); }; const down = async (how) => { const gone = new Promise((r) => child.once('exit', r)); child.kill(how); await gone; };
const db = (sql, ...a) => { const d = new DatabaseSync(join(at, readdirSync(at).find((f) => f.endsWith('.db'))), { readOnly: true }); try { return d.prepare(sql).all(...a); } finally { d.close(); } };

before(async () => {
  const list = await Promise.all([1, 2, 3].map(() => new Promise((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => ok(s)); }))); const [port, lanPort, previewPort] = list.map((s) => s.address().port); await Promise.all(list.map((s) => new Promise((ok) => s.close(ok)))); B = `http://127.0.0.1:${port}`;
  model = await mock(); pretend = await venice(); mkdirSync(at, { recursive: true }); mkdirSync(join(home, 'web')); writeFileSync(join(home, 'web', 'index.html'), 'app'); writeFileSync(join(at, 'config.json'), JSON.stringify({ port, lanPort, previewPort, engine: 'openrouter' }));
  env = { ...process.env, QOWDI_HOME: at, QOWDI_PARTNER: join(ROOT, 'test', 'partner.js'), QOWDI_NO_LIGHT: '1', QOWDI_WEB: join(home, 'web'), XPC_SERVICE_NAME: '', INVOCATION_ID: '', OPENROUTER_API_KEY: 'sk-or-test', OPENROUTER_BASE_URL: `http://127.0.0.1:${model.address().port}`, VENICE_BASE_URL: `http://127.0.0.1:${pretend.address().port}`, QOWDI_PICTURE_WAIT: '4000' }; delete env.VENICE_API_KEY;
  await up(); const r = await fetch(`${B}/api/setup`, { method: 'POST', headers: { 'X-Qowdi': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'sam@example.com', name: 'Sam', password: 'correct horse' }) }); jar = r.headers.get('set-cookie').split(';')[0];
});
after(async () => { if (child.exitCode === null) await down(); for (const s of [model, pretend]) { s.closeAllConnections(); s.close(); } rmSync(home, { recursive: true, force: true }); });

test('a Venice key is checked, kept shut, and can be removed', async () => {
  await api('POST', 'studio/jobs', { engine: 'venice', prompt: 'a fox' }, 503); await api('PATCH', 'settings', { engine: 'venice' }, 400); await api('PATCH', 'settings', { veniceKey: 'wrong' }, 400); assert.equal((await api('GET', 'me')).status.hasVenice, false);
  await api('PATCH', 'settings', { veniceKey: KEY }); assert.equal((await api('GET', 'me')).status.hasVenice, true); await api('PATCH', 'settings', { veniceKey: '' }); assert.equal((await api('GET', 'me')).status.hasVenice, false); await api('PATCH', 'settings', { veniceKey: KEY });
  assert.ok(!readFileSync(join(at, 'config.json'), 'utf8').includes(KEY)); const chats = await api('GET', 'venice/models?kind=chat'); assert.deepEqual(chats.map((m) => [m.id, m.input, m.output, m.sees]), [['qwen-4-35b-a3b', 0.04, 0.3, true]]); assert.equal((await api('GET', 'venice/models?kind=image')).length, 3); assert.equal((await api('GET', 'venice/models?kind=transcribe'))[0].hour.toFixed(2), '0.36');
});

test('the screen hears what each model can do', async () => {
  const d = await api('GET', 'studio/models'); const of = (e) => d.engines.find((x) => x.engine === e); assert.equal(of('local').ready, false); assert.ok(of('openrouter').models.length); const list = of('venice').models; const nano = list.find((m) => m.id === 'nano-banana-pro'); const z = list.find((m) => m.id === 'z-image-turbo');
  assert.equal(nano.edit.max, 14); assert.deepEqual(nano.make.sizes, ['1K', '2K', '4K']); assert.ok(!nano.make.steps && !nano.make.negative); assert.equal(nano.make.price.sizes['2K'], 0.23); assert.deepEqual(z.make.steps, { min: 1, max: 8, usual: 8 }); assert.ok(z.make.negative && z.make.guidance && z.make.canvas && !z.edit); assert.ok(!list.some((m) => m.id === 'sleeping'));
  assert.deepEqual(d.styles, ['3D Model', 'Analog Film', 'Anime']); assert.equal(d.tools.upscale[0].price[4], 0.08); assert.ok(d.tools.background.some((t) => t.engine === 'venice'));
});

test('several pictures with every detail, and the details are kept', async () => {
  asked.length = 0; const j = await ask({ engine: 'venice', model: 'z-image-turbo', prompt: 'a lighthouse', count: 3, shape: '16:9', steps: 99, guidance: 5, negative: 'people', style: 'Analog Film', seed: 7, quality: 'high' }); assert.equal(j.status, 'done', j.error); assert.equal(j.results.length, 3); assert.ok(Math.abs(j.cost - 0.03) < 1e-9);
  assert.equal(asked.length, 3); const a = asked.find((x) => x.seed === 7); assert.deepEqual([a.width, a.height, a.steps, a.cfg_scale, a.negative_prompt, a.style_preset, a.safe_mode, a.model], [1280, 720, 8, 5, 'people', 'Analog Film', true, 'z-image-turbo']); assert.ok(!('quality' in a)); assert.deepEqual(asked.map((x) => x.seed).sort(), [7, 8, 9]);
  const { pictures } = await api('GET', 'studio/pictures?q=lighthouse'); assert.equal(pictures.length, 3); const s = pictures[0].settings; assert.deepEqual([s.engine, s.model, s.steps, s.negative, s.style, s.guidance], ['venice', 'z-image-turbo', 8, 'people', 'Analog Film', 5]); assert.ok(s.seed >= 7); assert.deepEqual([pictures[0].width, pictures[0].height], [160, 90]);
  assert.equal(db("SELECT COUNT(*) n, SUM(cost) c FROM usage WHERE engine='venice' AND kind='image'")[0].n, 3); const t = await call('GET', `studio/thumb/${pictures[0].id}?size=160`); assert.equal(t.status, 200); assert.match(t.headers.get('content-type'), /^image\//);
});

test('a change makes a version, and only the marked part is touched', async () => {
  const photo = await upload(png(300, 200, [250, 0, 0, 255])); assert.equal(photo.width, 300); asked.length = 0; const j = await ask({ op: 'edit', engine: 'venice', model: 'nano-banana-pro', prompt: 'make it blue', sources: [photo.id], parent: photo.id }); assert.equal(j.status, 'done', j.error); assert.equal(asked[0].path, '/image/multi-edit'); assert.equal(asked[0].modelId, 'nano-banana-pro-edit'); assert.equal(asked[0].images.length, 1);
  let f = await api('GET', `studio/pictures/${photo.id}`); assert.deepEqual(f.versions.map((v) => v.kind), ['upload', 'made']); assert.equal(f.versions[1].parent, photo.id); assert.deepEqual(f.versions[1].settings.sources, [photo.id]);
  // The mask is see-through on the left half: only there may it change
  const mask = await upload(png(300, 200, [], (x) => [0, 0, 0, x < 150 ? 0 : 255]), 'part'); const m = await ask({ op: 'edit', engine: 'venice', model: 'nano-banana-pro', prompt: 'blue on the left', sources: [photo.id], mask: mask.id, parent: photo.id }); assert.equal(m.status, 'done', m.error); const out = await bytes(m.results[0]); assert.equal(out.readUInt32BE(16), 300);
  const [l, r] = [dot(out, 20, 100), dot(out, 280, 100)]; assert.ok(l[2] > 240 && l[0] < 12, String(l)); assert.ok(r[0] > 240 && r[2] < 12, String(r)); assert.equal(asked.at(-1).images.length, 2); const shown = Buffer.from(asked.at(-1).images[1], 'base64'); assert.ok(dot(shown, 20, 100)[0] > 240 && dot(shown, 280, 100)[0] < 12); assert.equal((await call('GET', `files/${mask.id}`)).status, 404);
  // A model that only makes new ones hands the change to one that can
  const z = await ask({ op: 'edit', engine: 'venice', model: 'z-image-turbo', prompt: 'green', sources: [photo.id] }); assert.equal(z.name, 'FireRed'); assert.equal(asked.at(-1).modelId, 'firered-image-edit');
  const big = await ask({ op: 'upscale', engine: 'venice', scale: 4, sources: [photo.id], parent: photo.id }); assert.equal(big.status, 'done', big.error); assert.equal(big.cost, 0.08); assert.equal(asked.at(-1).scale, 4); const cut = await ask({ op: 'background', engine: 'venice', sources: [photo.id], parent: photo.id }); assert.equal(cut.status, 'done', cut.error);
  const mine = await upload(png(150, 200), 'edit', `&parent=${photo.id}&note=Crop`); f = await api('GET', `studio/pictures/${photo.id}`); assert.equal(f.versions.length, 6); assert.equal(f.versions.at(-1).id, mine.id); const top = (await api('GET', 'studio/pictures?show=uploads')).pictures; assert.equal(top.length, 1); assert.deepEqual([top[0].id, top[0].versions], [mine.id, 6]); assert.equal((await bytes(photo.id)).length, photo.size);
  await api('PATCH', `studio/pictures/${photo.id}`, { favourite: true }); assert.equal((await api('GET', 'studio/pictures?show=favourites')).pictures[0].id, mine.id);
});

test('where a photo was taken does not go along', async () => {
  const tiff = Buffer.concat([Buffer.from('MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x01\0\0\0\0\0\0', 'latin1'), Buffer.from('GPS 52.3702 4.8952')]); const exif = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]); const plain = Buffer.from('ffd8ffe000104a46494600010100000100010000', 'hex'); const len = Buffer.alloc(2); len.writeUInt16BE(exif.length + 2);
  const frame = Buffer.from('ffc0000b080190019001011100', 'hex'); const scan = Buffer.from('ffda0008010100003f00d2cf20ffd9', 'hex'); const photo = Buffer.concat([plain, Buffer.from([0xff, 0xe1]), len, exif, frame, scan, Buffer.from('GPS after the end')]); const p = await upload(photo); assert.ok((await bytes(p.id)).includes('GPS')); asked.length = 0;
  const j = await ask({ op: 'edit', engine: 'venice', prompt: 'rain', sources: [p.id] }); assert.equal(j.status, 'done', j.error); const sent = Buffer.from(asked[0].images[0], 'base64'); assert.ok(!sent.includes('GPS') && sent[0] === 0xff && sent.length > 30);
});

test('every trouble has its own plain sentence', async () => {
  for (const [word, code, says] of [['NUDE', 'refused', /safety rules/], ['POOR', 'credit', /not enough credit at Venice/], ['BUSY', 'busy', /busy/], ['HEAVY', 'large', /too large/], ['NOMODEL', 'gone', /no longer offered/], ['HANG', 'late', /took too long/], ['JUNK', 'empty', /No picture came back/]]) { const j = await ask({ engine: 'venice', prompt: word }); assert.deepEqual([j.status, j.code], ['failed', code], j.error); assert.match(j.error, says); }
  await api('POST', 'studio/jobs', { engine: 'venice', model: 'never-was', prompt: 'x' }, 400); await api('POST', 'studio/jobs', { engine: 'venice', prompt: '' }, 400); await api('POST', 'studio/jobs', { engine: 'venice', op: 'edit', prompt: 'x' }, 400); await api('POST', 'studio/jobs', { engine: 'venice', prompt: 'x'.repeat(7600) }, 400); await api('POST', 'studio/pictures?as=upload', Buffer.from('<svg onload="x">'), 415);
});

test('stop, and try again without paying twice for what came through', async () => {
  const s = await api('POST', 'studio/jobs', { engine: 'venice', prompt: 'SLOW stop' }); await until(async () => (await job(s.id)).status === 'running', 'the start'); await api('POST', `studio/jobs/${s.id}/cancel`); assert.equal((await ended(s.id)).status, 'cancelled'); await api('POST', `studio/jobs/${s.id}/cancel`, undefined, 409);
  const h = await ask({ engine: 'venice', prompt: 'HALF done', count: 3 }); assert.equal(h.status, 'failed'); assert.equal(h.results.length, 2); assert.match(h.error, /^2 of 3 came through/); const before = asked.length; await api('POST', `studio/jobs/${h.id}/retry`); const r = await ended(h.id); assert.equal(r.status, 'done'); assert.equal(r.results.length, 3); assert.equal(asked.length, before + 1);
});

test('a restart loses nothing and never pays by itself', async () => {
  const run = await Promise.all([1, 2, 3].map((n) => api('POST', 'studio/jobs', { engine: 'venice', prompt: `SLOW one ${n}` }))); const wait = await api('POST', 'studio/jobs', { engine: 'venice', prompt: 'waits its turn' }); await until(async () => (await job(run[0].id)).status === 'running', 'the start'); assert.equal((await job(wait.id)).status, 'queued'); await down('SIGKILL'); const n = asked.length; await up();
  const r = await job(run[0].id); assert.deepEqual([r.status, r.code], ['failed', 'stopped']); assert.match(r.error, /may cost money/); assert.equal((await ended(wait.id)).status, 'done'); assert.ok(!asked.slice(n).some((a) => a.prompt.startsWith('SLOW'))); await api('POST', `studio/jobs/${run[0].id}/retry`); assert.equal((await ended(run[0].id)).status, 'done'); for (const x of run.slice(1)) await api('DELETE', `studio/jobs/${x.id}`);
});

test('the old address and the tool of an agent use the same engine', async () => {
  const f = await api('POST', 'images', { prompt: 'a small boat', shape: 'wide' }); assert.equal(f.mime, 'image/png'); const { pictures } = await api('GET', 'studio/pictures?q=small boat'); assert.equal(pictures[0].id, f.id); assert.equal(pictures[0].settings.engine, 'openrouter');
  const a = await api('POST', 'agents', { name: 'Robin' }); const t = await api('POST', 'threads', { agentId: a.id }); await api('POST', `threads/${t.id}/messages`, { content: 'TOOL make_image {"prompt":"a kite for the agent"}' }); await until(async () => { const d = await api('GET', `threads/${t.id}`); return !d.thread.busy && d.messages.some((m) => m.role === 'assistant' && !m.running && /Done\. The picture/.test(JSON.stringify(m))); }, 'the tool'); assert.equal((await api('GET', 'studio/pictures?q=kite')).pictures.length, 1);
  await api('PATCH', 'settings', { engine: 'venice' }); await api('POST', `threads/${t.id}/messages`, { content: 'good morning' }); await until(async () => JSON.stringify(await api('GET', `threads/${t.id}`)).includes('Venice said: '), 'a chat with Venice'); const c = asked.findLast((a) => a.path === '/chat/completions'); assert.equal(c.venice_parameters.include_venice_system_prompt, false); assert.ok(c.tools.length);
  assert.ok(db("SELECT SUM(cost) c FROM usage WHERE engine='venice' AND kind='chat'")[0].c > 0.0003); assert.equal((await api('POST', 'studio/words', { prompt: 'fox' })).prompt, 'A red fox in fresh snow, low morning light.');
});

test('nobody reaches the pictures or jobs of somebody else', async () => {
  const mine = (await api('GET', 'studio/pictures')).pictures[0]; const j = await api('POST', 'studio/jobs', { engine: 'venice', prompt: 'SLOW private' }); // There is no second person yet in Qowdi, so this one comes in by the back door.
  const d = new DatabaseSync(join(at, readdirSync(at).find((x) => x.endsWith('.db')))); const copy = (table, change) => { const row = { ...d.prepare(`SELECT * FROM ${table} LIMIT 1`).get(), ...change }; const k = Object.keys(row); d.prepare(`INSERT INTO ${table}(${k.join(',')}) VALUES(${k.map(() => '?').join(',')})`).run(...Object.values(row)); }; copy('users', { id: 'kim', email: 'kim@example.com', name: 'Kim' }); copy('sessions', { hash: createHash('sha256').update('kim-token').digest('hex'), user_id: 'kim' }); d.close(); other = { who: `${jar.split('=')[0]}=kim-token` };
  assert.deepEqual((await api('GET', 'studio/pictures', undefined, 200, other)).pictures, []); assert.deepEqual(await api('GET', 'studio/jobs', undefined, 200, other), []);
  for (const [m, p, b] of [['GET', `studio/pictures/${mine.id}`], ['GET', `studio/thumb/${mine.id}`], ['PATCH', `studio/pictures/${mine.id}`, { favourite: true }], ['POST', `studio/jobs/${j.id}/cancel`], ['POST', `studio/jobs/${j.id}/retry`], ['DELETE', `studio/jobs/${j.id}`], ['POST', 'studio/jobs', { op: 'edit', engine: 'venice', prompt: 'x', sources: [mine.id] }], ['POST', `studio/pictures?as=edit&parent=${mine.id}`, png(200, 200)]]) await api(m, p, b, 404, other);
  await api('POST', 'studio/delete', { ids: [mine.id], versions: true }, 200, other); assert.equal((await api('GET', `studio/pictures/${mine.id}`)).id, mine.id); await ended(j.id); await api('POST', 'studio/delete', { ids: [mine.id], versions: true }); await api('GET', `studio/pictures/${mine.id}`, undefined, 404); assert.equal((await call('GET', `files/${mine.id}`)).status, 404);
  for (const p of ['studio/models', 'studio/pictures', 'studio/jobs', 'venice/models']) assert.equal((await call('GET', p, undefined, { who: 'x=1' })).status, 401);
});

test('the key is in no answer and in no log', async () => { mood.broken = true; assert.equal((await ask({ engine: 'venice', prompt: 'broken' })).code, 'down'); mood.broken = false; await api('GET', 'me'); await api('GET', 'settings').catch(() => {}); assert.ok(!answers.includes(KEY)); assert.ok(!log.includes(KEY)); });
