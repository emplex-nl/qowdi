// Which model does what, and the local models: installed, switched and downloaded. The model program and the download site are pretend ones.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { mock, requests } from './mock.js';

const ROOT = resolve(import.meta.dirname, '..'); const home = realpathSync(mkdtempSync(join(tmpdir(), 'qowdi-models-'))); process.env.QOWDI_HOME = join(home, 'unit');
const at = join(home, 'server'); const bin = join(home, 'bin'); const seen = join(home, 'llama.log'); let B; let child; let model; let site; let jar; let log = ''; let env;
const free = async (n) => { const list = await Promise.all(Array.from({ length: n }, () => new Promise((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => ok(s)); }))); const p = list.map((s) => s.address().port); await Promise.all(list.map((s) => new Promise((ok) => s.close(ok)))); return p; };
const until = async (f, what, ms = 20_000) => { const end = Date.now() + ms; for (;;) { const r = await f(); if (r) return r; if (Date.now() > end) throw new Error(`Waited too long for ${what}.\n${log.slice(-1500)}`); await new Promise((ok) => setTimeout(ok, 40)); } };
async function api(method, path, body, status = 200) { const r = await fetch(`${B}/api/${path}`, { method, headers: { 'X-Qowdi': '1', Cookie: jar || '', ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) }) }); const d = await r.json(); assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(d)}`); return d; }
const say = async (id, content) => { const n = (await api('GET', `threads/${id}`)).messages.length; await api('POST', `threads/${id}/messages`, { content }); return until(async () => { const { thread, messages } = await api('GET', `threads/${id}`); const m = messages.at(-1); return messages.length >= n + 2 && m.role === 'assistant' && !m.running && !thread.busy && m; }, `an answer to ${content}`); };
const started = () => existsSync(seen) ? readFileSync(seen, 'utf8').trim().split('\n') : [];

// The download site: a slow one, so there is something to see
const big = randomBytes(3_000_000); const eye = randomBytes(50_000); const sha = (b) => createHash('sha256').update(b).digest('hex'); const asked = []; let slow = 15;
const REPOS = { 'maker/tiny-GGUF': { 'Tiny-Q4_0.gguf': big, 'Tiny-Q8_0-00001-of-00002.gguf': eye, 'Tiny-Q8_0-00002-of-00002.gguf': eye, 'mmproj-F16.gguf': eye, 'README.md': Buffer.from('hi') }, 'maker/broken-GGUF': { 'Broken.gguf': eye }, 'maker/none': { 'model.safetensors': eye } };
const fixture = () => new Promise((ok) => { const s = createServer(async (req, res) => {
  const tree = /^\/api\/models\/([^/]+\/[^/]+)\/tree/.exec(req.url); if (tree) { const r = REPOS[tree[1]]; res.writeHead(r ? 200 : 404); return res.end(JSON.stringify(Object.entries(r || {}).map(([path, b]) => ({ type: 'file', path, size: b.length, lfs: { oid: path === 'Broken.gguf' ? 'f'.repeat(64) : sha(b) } })))); }
  const m = /^\/([^/]+\/[^/]+)\/resolve\/main\/(.+)$/.exec(req.url); const b = m && REPOS[m[1]]?.[decodeURIComponent(m[2])]; if (!b) return res.writeHead(404).end();
  const from = Number(/bytes=(\d+)-/.exec(req.headers.range || '')?.[1] || 0); asked.push([m[2], from]); res.writeHead(from ? 206 : 200, { 'Content-Length': b.length - from });
  for (let i = from; i < b.length && !res.destroyed; i += 65536) { res.write(b.subarray(i, i + 65536)); if (b === big && slow) await new Promise((r) => setTimeout(r, slow)); } res.end();
}); s.listen(0, '127.0.0.1', () => ok(s)); });

const up = async () => { child = spawn(process.execPath, ['bin/qowdi.js', 'up'], { cwd: ROOT, env }); child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; }); await until(() => fetch(`${B}/api/hello`).then((r) => r.ok, () => false), 'the server'); };
const down = async () => { const gone = new Promise((r) => child.once('exit', r)); child.kill(); await gone; };
before(async () => {
  const [port, lanPort, previewPort] = await free(3); B = `http://127.0.0.1:${port}`; model = await mock(); site = await fixture();
  mkdirSync(bin); mkdirSync(join(home, 'web')); writeFileSync(join(home, 'web', 'index.html'), 'app');
  writeFileSync(join(home, 'llama.mjs'), `import { createServer } from 'node:http'; import { appendFileSync } from 'node:fs'; import { basename } from 'node:path';
    const a = process.argv.slice(2); const of = (k) => a[a.indexOf(k) + 1]; const name = basename(of('-m')); if (a.includes('--help')) process.exit(0); const note = (t) => appendFileSync(${JSON.stringify(seen)}, t + ' ' + name + '\\n'); note('start'); process.on('SIGTERM', () => { note('stop'); process.exit(0); });
    createServer(async (q, r) => { let b = ''; for await (const d of q) b += d; if (q.url === '/health') return r.end('{}'); const slow = b.includes('SLOW'); const send = (d) => r.write('data: ' + JSON.stringify({ choices: [{ delta: { content: d } }] }) + '\\n\\n');
      r.writeHead(200, { 'Content-Type': 'text/event-stream' }); send('Made by '); if (slow) await new Promise((ok) => setTimeout(ok, 1200)); send(name); r.end('data: [DONE]\\n\\n'); }).listen(Number(of('--port')), '127.0.0.1');`);
  writeFileSync(join(bin, 'llama-server'), `#!/bin/sh\nexec '${process.execPath}' '${join(home, 'llama.mjs')}' "$@"\n`); chmodSync(join(bin, 'llama-server'), 0o755);
  mkdirSync(at, { recursive: true }); mkdirSync(join(home, 'mine', 'ernie'), { recursive: true }); writeFileSync(join(home, 'mine', 'qwen.gguf'), randomBytes(2000)); writeFileSync(join(home, 'mine', 'ernie', 'model.safetensors'), randomBytes(1000));
  // As it is on a computer that had local models before there was a list of them
  writeFileSync(join(at, 'config.json'), JSON.stringify({ port, lanPort, previewPort, engine: 'local', keepFreeGB: 1, local: { chat: { name: 'Qwen4 35B A3B (local)', model: join(home, 'mine', 'qwen.gguf'), context: 65536 }, image: { name: 'ERNIE Image Turbo', model: join(home, 'mine', 'ernie') } } }));
  env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, QOWDI_HOME: at, QOWDI_HF: `http://127.0.0.1:${site.address().port}`, QOWDI_PARTNER: join(ROOT, 'test', 'partner.js'), QOWDI_NO_LIGHT: '1', QOWDI_WEB: join(home, 'web'), XPC_SERVICE_NAME: '', INVOCATION_ID: '', OPENROUTER_API_KEY: 'sk-or-test', OPENROUTER_BASE_URL: `http://127.0.0.1:${model.address().port}` };
  await up(); const r = await fetch(`${B}/api/setup`, { method: 'POST', headers: { 'X-Qowdi': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'sam@example.com', name: 'Sam', password: 'correct horse' }) }); jar = r.headers.get('set-cookie').split(';')[0];
});
after(async () => { await down(); model.close(); site.closeAllConnections(); site.close(); rmSync(home, { recursive: true, force: true }); });

test('one place says who does what', async () => {
  const { config } = await import('../server/config.js'); const { cleanUse, localModel, resolve: who } = await import('../server/uses.js'); const plain = { plain: 1, models: '{}' }; const vera = { plain: 0, models: '{"chat":{"engine":"local","model":"b"},"image":{"engine":"openrouter","model":"m/pic"}}' }; const of = (...a) => { const { engine, model: m, effort } = who(...a); return [engine, m, effort].join(' ').trim(); };
  Object.assign(config, { engine: 'local', partner: 'claude@mac', partnerOn: 'MacBook Pro', partnerModels: { claude: { model: 'opus', effort: 'high' } }, uses: { chat: { engine: 'codex', model: '' }, code: { engine: 'openrouter', model: 'm/code' }, agent: { engine: 'openrouter', model: 'm/agent' }, image: { engine: 'openrouter', model: '' } }, library: [{ id: 'b', kind: 'chat', settings: { name: 'B', model: '/b' } }] });
  // Off: the one provider of Settings does everything it can do, also for agents. What an agent has of its own counts anyway.
  assert.equal(of('chat', { agent: plain, thread: { kind: 'chat' } }), 'claude@mac opus high'); assert.equal(who('chat', { agent: plain }).on, 'MacBook Pro'); assert.equal(of('code', { agent: plain, thread: { kind: 'code' } }), 'claude opus high');
  assert.equal(of('chat', { agent: plain, thread: { kind: 'plan' } }), 'claude@mac opus high'); for (const t of [{ kind: 'code', origin: 'automation' }, { kind: 'code', automation: 'x' }]) assert.equal(of('chat', { agent: plain, thread: t }), 'claude opus high');
  assert.equal(of('chat', { agent: { plain: 0, models: '{}' }, thread: { kind: 'chat' } }), 'claude@mac opus high'); assert.equal(of('image', { agent: plain }), 'local');
  assert.equal(of('chat', { agent: vera, thread: { kind: 'chat' } }), 'local b'); assert.equal(of('image', { agent: vera }), 'openrouter m/pic'); assert.equal(of('chat'), 'local'); assert.equal(of('code', { agent: plain, thread: { kind: 'code', provider: 'openrouter' } }), 'openrouter');
  config.advanced = true;
  assert.equal(of('chat', { agent: plain, thread: { kind: 'chat' } }), 'codex'); assert.equal(of('code', { agent: plain, thread: { kind: 'code' } }), 'openrouter m/code'); assert.equal(of('chat'), 'local');
  assert.equal(of('chat', { agent: vera, thread: { kind: 'chat' } }), 'local b'); assert.equal(of('chat', { agent: { plain: 0, models: '{}' }, thread: { kind: 'plan' } }), 'openrouter m/agent'); assert.equal(of('chat', { agent: plain, thread: { kind: 'code', automation: 'x' } }), 'openrouter m/agent');
  assert.equal(of('image', { agent: vera }), 'openrouter m/pic'); assert.equal(of('image'), 'openrouter'); assert.equal(of('speech', { agent: vera }), 'local');
  // What was chosen for the session comes first, and effort belongs to the model it was chosen with
  assert.equal(of('code', { agent: plain, thread: { kind: 'code', provider: 'claude', model: 'haiku', effort: '' } }), 'claude haiku'); assert.equal(of('code', { agent: plain, thread: { kind: 'code', provider: 'claude' } }), 'claude opus high'); assert.equal(of('code', { agent: plain, thread: { kind: 'code', provider: 'openrouter', model: 'm/x' } }), 'openrouter m/x');
  config.local.chat = { model: '/a', name: 'A' }; assert.equal(localModel('chat', { model: 'b' }).name, 'B'); assert.equal(localModel('chat', { model: '' }).name, 'A'); assert.throws(() => localModel('chat', { model: 'gone' }), /no longer installed/);
  for (const [job, v] of [['image', { engine: 'claude' }], ['speech', { engine: 'codex' }], ['chat', { engine: 'nonsense' }], ['chat', { engine: 'claude@../x' }], ['chat', { engine: 'openrouter', model: 'no name' }], ['chat', { engine: 'local', model: 'gone' }], ['constructor', { engine: 'local' }]]) assert.throws(() => cleanUse(job, v), { status: 400 });
  const { repoOf } = await import('../server/library.js'); assert.deepEqual(repoOf('https://huggingface.co/a/b/blob/main/x/c.gguf'), { repo: 'a/b', file: 'x/c.gguf' });
  for (const x of ['http://huggingface.co/a/b', 'https://huggingface.co.evil.example/a/b', 'https://me@huggingface.co/a/b', 'file:///etc/passwd', '../..', 'a', 'a/..', 'a/b/c']) assert.throws(() => repoOf(x), { status: 400 });
});

test('the models that were there are on the list, and every name is a name', async () => {
  const l = await api('GET', 'library'); assert.deepEqual(l.installed.map((m) => [m.kind, m.name, m.active, m.missing]), [['chat', 'Qwen4 35B A3B (local)', true, false], ['image', 'ERNIE Image Turbo', true, false]]); assert.equal(l.installed[0].bytes, 2000); assert.equal(l.installed[1].bytes, 1000);
  assert.ok(l.offers.every((o) => o.name && o.gb > 0 && ['yes', 'tight', 'no'].includes(o.fits))); const { status } = await api('GET', 'me'); assert.equal(status.advanced, false); assert.ok(status.library.every((m) => m.name));
  await api('PATCH', 'settings', { partner: 'claude' }); const p = await api('GET', 'partner/models?engine=codex'); assert.ok([...p.models, ...p.efforts].every((m) => m.id && m.name)); await api('PATCH', 'settings', { partner: '' });
  await api('GET', 'partner/models?engine=local', undefined, 400); await api('GET', 'partner/models?engine=claude@nobody', undefined, 409);
});

test('chats, pictures and agents each follow their own choice', async () => {
  await api('PATCH', 'settings', { advanced: true, uses: { image: { engine: 'openrouter', model: 'maker/pictures' } } }); await api('PATCH', 'settings', { uses: { image: { engine: 'claude' } } }, 400); await api('PATCH', 'settings', { uses: { chat: { engine: 'claude@nobody' } } }, 400);
  const t = await api('POST', 'threads', {}); assert.equal((await say(t.id, 'Hello')).content, 'Made by qwen.gguf'); await api('POST', 'images', { prompt: 'A boat' }); // the log below tells who made it
  const a = await api('POST', 'agents', { name: 'Vera', models: { chat: { engine: 'openrouter', model: 'maker/vera' } } }); assert.equal(a.models.chat.model, 'maker/vera'); const n = requests.length; const own = await api('POST', 'threads', { agentId: a.id }); assert.equal(own.modelName, 'maker/vera'); await say(own.id, 'Hello'); assert.ok(requests.slice(n).filter((r) => r.messages).every((r) => r.model === 'maker/vera') && requests.length > n);
  await api('PATCH', `agents/${a.id}`, { models: { chat: { engine: 'claude@nobody' } } }, 400); await api('PATCH', `agents/${a.id}`, { models: { speech: { engine: 'claude' } } }, 400); assert.equal((await api('PATCH', `agents/${a.id}`, { models: { chat: { engine: 'claude' } } })).use.engine, 'claude'); await api('PATCH', `agents/${a.id}`, { name: 'Vera B' }); assert.equal((await api('PATCH', `agents/${a.id}`, { models: {} })).models.chat, undefined);
  const u = await api('GET', 'usage'); assert.ok(u.log.some((x) => x.engine === 'local' && x.kind === 'chat') && u.log.some((x) => x.engine === 'openrouter' && x.kind === 'image' && x.model === 'maker/pictures'));
});

test('a session has a model of its own, and can get another one', async () => {
  const on = { kind: 'code', cloud: true, repo: '' }; const t = await api('POST', 'threads', { ...on, provider: 'claude', model: 'big', effort: 'high' }); assert.deepEqual([t.provider, t.model, t.effort], ['claude', 'big', 'high']); assert.match((await say(t.id, 'Hi')).content, /big high/);
  const b = await api('PATCH', `threads/${t.id}`, { model: 'small' }); assert.deepEqual([b.model, b.effort, b.modelName], ['small', '', 'small']); assert.match((await say(t.id, 'And now')).content, /small/);
  const o = await api('POST', 'threads', { ...on, provider: 'openrouter', model: 'maker/code' }); await say(o.id, 'Hi'); assert.ok(requests.some((r) => r.model === 'maker/code')); await api('PATCH', `threads/${o.id}`, { model: 'not a model' }, 400);
  await api('POST', 'threads', { ...on, model: 'maker/code' }, 400); const chat = await api('POST', 'threads', {}); await api('PATCH', `threads/${chat.id}`, { model: 'big' }, 400);
});

let tiny;
test('a model comes in with its progress, can wait, and goes on after a restart', async () => {
  const h = await api('GET', 'library/hub?repo=maker%2Ftiny-GGUF'); assert.equal(h.mmproj, 'mmproj-F16.gguf'); assert.deepEqual(h.models.map((m) => [m.name, m.bytes]), [['Tiny-Q8_0', 150_000], ['Tiny-Q4_0', 3_050_000]]);
  await api('GET', 'library/hub?repo=maker%2Fnone', undefined, 400); await api('GET', 'library/hub?repo=maker%2Fnobody', undefined, 400); await api('GET', 'library/hub?repo=https%3A%2F%2Fexample.com%2Fa%2Fb', undefined, 400); await api('POST', 'library/downloads', { repo: 'maker/tiny-GGUF', file: '../../x.gguf' }, 404);
  await api('POST', 'library/downloads', { repo: 'maker/tiny-GGUF', file: 'Tiny-Q4_0.gguf' }); await api('POST', 'library/downloads', { repo: 'maker/tiny-GGUF', file: 'Tiny-Q4_0.gguf' }, 409); const d = await until(async () => { const x = (await api('GET', 'library')).downloads[0]; return x?.done > 300_000 && x; }, 'some progress'); assert.equal(d.state, 'on'); assert.equal(d.total, 3_050_000); assert.ok(d.done < d.total);
  const p = (await api('PATCH', `library/downloads/${d.id}`, { state: 'paused' })).downloads[0]; assert.equal(p.state, 'paused'); assert.ok(p.done >= d.done); const still = asked.length; await new Promise((r) => setTimeout(r, 200)); assert.equal(asked.length, still);
  await api('PATCH', `library/downloads/${d.id}`, { state: 'on' }); await until(async () => (await api('GET', 'library')).downloads[0]?.state === 'on', 'it to go on'); await down(); slow = 0; await up();
  const l = await until(async () => { const x = await api('GET', 'library'); return !x.downloads.length && x; }, 'the model'); tiny = l.installed.find((m) => m.name === 'Tiny-Q4_0'); assert.equal(tiny.active, false); assert.equal(tiny.bytes, 3_050_000); assert.ok(asked.some(([f, from]) => f === 'Tiny-Q4_0.gguf' && from > 0), 'it went on where it was');
  const file = join(at, 'models', 'maker--tiny-GGUF', 'Tiny-Q4_0.gguf'); assert.equal(sha(readFileSync(file)), sha(big)); assert.ok(!existsSync(`${file}.part`));
});
test('a damaged download is thrown away, and a cancelled one leaves nothing', async () => {
  await api('POST', 'library/downloads', { repo: 'maker/broken-GGUF', file: 'Broken.gguf' }); const d = await until(async () => (await api('GET', 'library')).downloads.find((x) => x.state === 'failed'), 'it to fail'); assert.match(d.error, /damaged/); await api('DELETE', `library/downloads/${d.id}`); assert.ok(!existsSync(join(at, 'models', 'maker--broken-GGUF')));
  // The part that lets it see belongs to both versions, so it stays.
  await api('POST', 'library/downloads', { repo: 'maker/tiny-GGUF', file: 'Tiny-Q8_0-00001-of-00002.gguf' }); const l = await until(async () => { const x = await api('GET', 'library'); return !x.downloads.length && x; }, 'the other version'); const m = l.installed.find((x) => x.name === 'Tiny-Q8_0'); assert.equal(m.bytes, 150_000);
  await api('DELETE', `library/${m.id}`); const dir = join(at, 'models', 'maker--tiny-GGUF'); assert.deepEqual(['Tiny-Q8_0-00001-of-00002.gguf', 'Tiny-Q8_0-00002-of-00002.gguf', 'mmproj-F16.gguf', 'Tiny-Q4_0.gguf'].map((f) => existsSync(join(dir, f))), [false, false, true, true]);
});
test('switching stops one model and starts the other, after the answer it is giving', async () => {
  const old = (await api('GET', 'library')).installed.find((m) => m.name.startsWith('Qwen')); const t = await api('POST', 'threads', {}); await say(t.id, 'Hello'); const slowly = say(t.id, 'SLOW please'); await until(async () => (await api('GET', `threads/${t.id}`)).thread.busy, 'it to begin'); await new Promise((r) => setTimeout(r, 300));
  await api('POST', 'library/switch', { id: tiny.id }); assert.match((await slowly).content, /^Made by qwen.gguf$/); assert.equal((await say(t.id, 'And now?')).content, 'Made by Tiny-Q4_0.gguf'); assert.deepEqual(started().slice(-3), ['start qwen.gguf', 'stop qwen.gguf', 'start Tiny-Q4_0.gguf']);
  const { status } = await api('GET', 'me'); assert.equal(status.models.local.chat.name, 'Tiny-Q4_0'); await api('DELETE', `library/${tiny.id}`, undefined, 409); await api('POST', 'library/switch', { id: 'nope' }, 404);
  // One session on the model that is not the usual one
  const s = await api('POST', 'threads', { kind: 'code', cloud: true, repo: '', provider: 'local', model: old.id }); assert.equal(s.modelName, 'Qwen4 35B A3B (local)'); assert.equal((await say(s.id, 'Hi')).content, 'Made by qwen.gguf');
  await api('PATCH', 'settings', { uses: { chat: { engine: 'local', model: old.id } } }); await api('DELETE', `library/${old.id}`, undefined, 409); await api('PATCH', 'settings', { uses: { chat: null } });
  // Files that Qowdi did not download itself stay where they are.
  const l = await api('DELETE', `library/${old.id}`); assert.ok(!l.installed.some((m) => m.id === old.id)); assert.ok(existsSync(join(home, 'mine', 'qwen.gguf'))); assert.equal((await api('GET', `threads/${s.id}`)).thread.model, ''); assert.equal(dirname(seen), home);
});
