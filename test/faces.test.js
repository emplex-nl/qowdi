// Three kinds of avatar: the style only decides which maker opens, every kind is checked before it is kept, and your chat model can draw one.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { mock } from './mock.js';

const own = mkdtempSync(join(tmpdir(), 'qowdi-faces-own-')); const home = mkdtempSync(join(tmpdir(), 'qowdi-faces-')); process.env.QOWDI_HOME = own;
const { cleanLook } = await import('../server/agents.js'); const { BOT_EYES, BOT_SHAPES, ITEMS } = await import('../server/looks.js'); const { GALLERY } = await import('../web/src/faces/gallery.js'); const { validateAvatar } = await import('open-bot-avatar');
const free = () => new Promise((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const DROP = { version: 1, id: 'drop', name: 'Drop', body: { path: 'M50 12C62 30 78 44 78 60C78 76 66 88 50 88C34 88 22 76 22 60C22 44 38 30 50 12Z' }, eyes: { x: 50, y: 58, spacing: 17, scale: 1 } };
const BOT = { kind: 'openbot', shape: 'ghost', color: '#3b93f0', eyes: 'curious' }; const ITEM = { kind: 'advanced', shape: 'rocket', color: '#ff6a1a', eyes: '#1a1a1a', finish: 'glass', mood: 'happy', depth: 9 }; const MORE = { about: '', portrait: '' };
let child, model, base, jar = ''; const ask = async (method, path, body) => { const r = await fetch(`${base}/api/${path}`, { method, headers: { 'X-Qowdi': '1', 'Content-Type': 'application/json', Cookie: jar }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null), headers: r.headers }; };
const agent = async (id) => (await ask('GET', 'me')).body.agents.find((a) => a.id === id);

before(async () => {
  model = await mock(); const port = await free(); base = `http://127.0.0.1:${port}`; writeFileSync(join(home, 'config.json'), JSON.stringify({ port, lanPort: await free(), previewPort: 20000 + Math.floor(Math.random() * 500) * 40, engine: 'openrouter' }));
  child = spawn(process.execPath, ['bin/qowdi.js', 'up'], { cwd: resolve(import.meta.dirname, '..'), stdio: 'ignore', env: { ...process.env, QOWDI_HOME: home, QOWDI_NO_LIGHT: '1', XPC_SERVICE_NAME: '', INVOCATION_ID: '', OPENROUTER_API_KEY: 'sk-or-test', OPENROUTER_BASE_URL: `http://127.0.0.1:${model.address().port}` } });
  for (let i = 0; i < 200 && !await ask('GET', 'hello').then((r) => r.status === 200, () => false); i++) await new Promise((r) => setTimeout(r, 50));
  const r = await ask('POST', 'setup', { email: 'sam@example.com', name: 'Sam', password: 'correct horse' }); assert.equal(r.status, 200); jar = r.headers.get('set-cookie').split(';')[0];
});
after(async () => { child?.kill(); await new Promise((ok) => child ? child.once('exit', ok) : ok()); model?.close?.(); for (const d of [own, home]) rmSync(d, { recursive: true, force: true }); });

test('every character that can be chosen can be drawn', () => {
  assert.equal(new Set(BOT_SHAPES).size, 14); assert.equal(new Set(BOT_EYES).size, 16); assert.deepEqual(GALLERY.map((x) => x.id).sort(), [...ITEMS].sort());
  for (const { color, ...x } of GALLERY) { assert.match(color, /^#[\da-f]{6}$/i); assert.deepEqual(validateAvatar(x).errors ?? [], [], x.id); }
});

test('a look keeps only what is known, and an old one stays what it was', () => {
  assert.deepEqual(cleanLook({ shape: 'cat', color: 'red', about: 'x', eyes: '<b>' }), { shape: 'cat', color: 'red', about: 'x', portrait: '' });
  assert.deepEqual(cleanLook({ ...BOT, svg: '<svg>', own: DROP }), { ...BOT, ...MORE });
  assert.deepEqual(cleanLook({ kind: 'openbot', shape: 'cat', color: 'url(x)', eyes: 'x' }), { kind: 'openbot', shape: BOT_SHAPES[0], color: '#0a0a0c', eyes: BOT_EYES[0], ...MORE });
  assert.deepEqual(cleanLook({ ...ITEM, own: DROP }), { ...ITEM, ...MORE }); assert.equal(cleanLook({ ...ITEM, depth: 900 }).depth, 14); assert.equal(cleanLook({ ...ITEM, depth: 'x' }).depth, 6);
  assert.equal(cleanLook({ ...ITEM, shape: 'own', own: DROP }).own.name, 'Drop'); assert.equal(cleanLook({ ...ITEM, shape: 'own', own: { ...DROP, body: { path: '<script>' } } }).shape, ITEMS[0]);
  for (const odd of [null, undefined, 'x', []]) assert.equal(cleanLook(odd).shape, 'lobot');
});

test('another style changes no agent, and the kinds live side by side', async () => {
  assert.equal((await ask('GET', 'me')).body.user.faces, 'lobe');
  const ids = []; for (const look of [{ shape: 'cat', color: 'red' }, BOT, ITEM, { ...ITEM, shape: 'own', own: DROP }]) { const r = await ask('POST', 'agents', { name: `A${ids.length}`, look }); assert.equal(r.status, 200, JSON.stringify(r.body)); ids.push(r.body.id ?? r.body.agent.id); }
  const looks = async () => Promise.all(ids.map(async (id) => (await agent(id)).look)); const was = await looks(); assert.deepEqual(was.map((l) => l.kind), [undefined, 'openbot', 'advanced', 'advanced']); assert.equal(was[3].own.id, 'drop');
  for (const faces of ['openbot', 'advanced', 'lobe', 'openbot']) { assert.equal((await ask('PATCH', 'me', { faces })).status, 200); assert.equal((await ask('GET', 'me')).body.user.faces, faces); assert.deepEqual(await looks(), was); }
  for (const faces of ['pixel', '', null, 7]) assert.equal((await ask('PATCH', 'me', { faces })).status, 400); assert.equal((await ask('GET', 'me')).body.user.name, 'Sam');
  // Something else about the agent leaves its face alone, and it can go from one kind to another
  await ask('PATCH', `agents/${ids[3]}`, { role: 'Tests' }); assert.deepEqual(await looks(), was); await ask('PATCH', `agents/${ids[3]}`, { look: { shape: 'frog', color: 'green' } }); assert.deepEqual((await agent(ids[3])).look, { shape: 'frog', color: 'green', ...MORE });
  const garden = (await ask('GET', 'garden')).body; const life = garden?.agents || garden?.life; if (life) { assert.equal(life.find((a) => a.id === ids[0]).look, undefined); assert.deepEqual(life.find((a) => a.id === ids[1]).look, BOT); }
});

test('a look that cannot be drawn is refused', async () => {
  const long = { ...DROP, body: { path: `M0 0${'L1 1'.repeat(50_000)}Z` } };
  for (const look of [{ kind: 'pixel' }, { kind: '<svg>' }, { ...ITEM, shape: 'own' }, { ...ITEM, shape: 'own', own: '<svg onload=x>' }, { ...ITEM, shape: 'own', own: { ...DROP, body: { path: 'M0 0"><script>' } } }, { ...ITEM, shape: 'own', own: long }]) assert.equal((await ask('POST', 'agents', { name: 'Bad', look })).status, 400, JSON.stringify(look).slice(0, 80));
  assert.ok(!(await ask('GET', 'me')).body.agents.some((a) => a.name === 'Bad'));
});

test('your chat model draws an avatar, and nothing else comes back', async () => {
  const r = await ask('POST', 'faces/draw', { about: `REPLY<<Here it is: ${JSON.stringify(DROP)}>>` }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.avatar.id, 'drop'); assert.deepEqual(validateAvatar(r.body.avatar).ok, true);
  assert.equal((await ask('POST', 'faces/draw', { about: '  ' })).status, 400); const bad = await ask('POST', 'faces/draw', { about: 'REPLY<<<svg onload=alert(1)>>>' }); assert.equal(bad.status, 502); assert.ok(!JSON.stringify(bad.body).includes('svg'));
  const was = jar; jar = ''; assert.equal((await ask('POST', 'faces/draw', { about: 'a cup' })).status, 401); jar = was;
});

test('what came from others has its licence with it', () => {
  const notes = readFileSync(new URL('../THIRD-PARTY.md', import.meta.url), 'utf8'); for (const who of ['Jérémy Perret', 'Dominik Scholz']) assert.ok(notes.includes(who)); assert.match(readFileSync(new URL('../web/src/faces/bloub.js', import.meta.url), 'utf8').slice(0, 2500), /MIT/);
});
