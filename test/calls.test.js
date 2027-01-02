// Live calls: the real server, a pretend live model and words instead of sound.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { live, mock } from './mock.js';

const ROOT = resolve(import.meta.dirname, '..'); const home = mkdtempSync(join(tmpdir(), 'qowdi-calls-')); let model; let child; let jar = ''; let agent; let log = ''; let B;
const free = () => new Promise((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const raw = (method, path, body, signal) => fetch(`${B}/api/${path}`, { method, signal, headers: { 'X-Qowdi': '1', ...(jar && { Cookie: jar }), 'Content-Type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json' }, body: Buffer.isBuffer(body) ? body : body && JSON.stringify(body) });
async function api(method, path, body, want = 200) { const r = await raw(method, path, body); const d = await r.json(); assert.equal(r.status, want, `${method} ${path}: ${JSON.stringify(d)}`); return { d, r }; }
const until = async (check, what) => { for (let i = 0; i < 160; i++) { const v = await check(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } throw new Error(`Timed out: ${what}\n${log}`); };
const open = async (id) => (await api('GET', `threads/${id}`)).d;
// The device: reads what comes back and says words.
async function call(extra = {}) {
  const t = (await api('POST', 'threads', { agentId: agent.id, ...extra })).d; const off = new AbortController(); const heard = []; const r = await raw('POST', `threads/${t.id}/live`, { language: 'en' }, off.signal); assert.equal(r.status, 200, r.status !== 200 && await r.text()); let over = false;
  (async () => { let rest = ''; try { for await (const b of r.body.pipeThrough(new TextDecoderStream())) { const list = (rest + b).split('\n'); rest = list.pop(); heard.push(...list.map((l) => JSON.parse(l))); } } catch { /* hung up */ } over = true; })(); await until(() => over || heard.some((e) => e.t === 'said'), 'hello');
  return { id: t.id, heard, over: () => over, hangUp: () => off.abort(), text: () => heard.filter((e) => e.t === 'said').map((e) => e.text).join(''), say: (w, want) => { const b = Buffer.from(`SAY ${w}`); return api('POST', `threads/${t.id}/live/sound`, b.length % 2 ? Buffer.concat([b, Buffer.from(' ')]) : b, want); } };
}
before(async () => {
  model = await mock(); const port = await free(); B = `http://127.0.0.1:${port}`; mkdirSync(join(home, 'web')); writeFileSync(join(home, 'web', 'index.html'), 'x');
  writeFileSync(join(home, 'config.json'), JSON.stringify({ port, lanPort: await free(), previewPort: 20000 + Math.floor(Math.random() * 500) * 40, engine: 'openrouter' }));
  child = spawn(process.execPath, ['bin/qowdi.js', 'up'], { cwd: ROOT, env: { ...process.env, QOWDI_NO_LIGHT: '1', QOWDI_HOME: home, QOWDI_WEB: join(home, 'web'), XPC_SERVICE_NAME: '', INVOCATION_ID: '', OPENROUTER_API_KEY: 'sk-or-test', OPENROUTER_BASE_URL: `http://127.0.0.1:${model.address().port}` } });
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { log += d; }); await until(() => fetch(`${B}/api/hello`).then((r) => r.ok, () => false), 'the server');
  const { r } = await api('POST', 'setup', { email: 'sam@example.com', name: 'Sam', password: 'correct horse' }); jar = r.headers.get('set-cookie').split(';')[0]; agent = (await api('POST', 'agents', { name: 'Pepper', role: 'Helper' })).d;
});
after(async () => { child.kill(); await new Promise((r) => child.once('exit', r)); model.close(); model.closeAllConnections(); rmSync(home, { recursive: true, force: true }); });

test('live calls are off until you choose a model, and only real ones can be chosen', async () => {
  const t = (await api('POST', 'threads', { agentId: agent.id })).d; assert.equal((await api('GET', 'me')).d.status.live.openrouter, ''); await api('POST', `threads/${t.id}/live`, {}, 409);
  const { d } = await api('GET', 'live/models'); assert.deepEqual(d, [{ id: 'openai/gpt-realtime-2.1-mini', name: 'OpenAI: GPT Realtime 2.1 Mini', price: { input: 10, output: 20 } }, { id: 'x-ai/grok-voice', name: 'xAI: Grok Voice', price: { minute: 0.08 } }]);
  for (const bad of [{ openrouter: 'maker/no-tools' }, { local: 'x' }, 'x', null]) await api('PATCH', 'settings', { live: bad }, 400);
  assert.equal((await api('PATCH', 'settings', { live: { openrouter: 'openai/gpt-realtime-2.1-mini' } })).d.live.openrouter, 'openai/gpt-realtime-2.1-mini');
});
test('a live call says hello, answers, and keeps both sides in the chat', async () => {
  const c = await call(); await until(() => c.text().includes('Hi, good to hear you.'), 'hello'); await c.say('What time is it?'); await until(() => c.text().includes('You said: What time is it?'), 'an answer');
  const m = await until(async () => { const l = (await open(c.id)).messages; return l.length === 2 && !l[1].running && l; }, 'both messages'); assert.deepEqual(m.map((x) => [x.role, x.content]), [['user', 'What time is it?'], ['assistant', 'You said: What time is it?']]); assert.equal(m[0].voice, true); assert.equal(m[0].greeting, 'Hi, good to hear you.');
  const s = live.sessions.at(-1); assert.match(s.instructions, /You are Pepper/); assert.match(s.instructions, /live voice call/); assert.ok(s.tools.some((t) => t.name === 'remember')); assert.deepEqual(s.audio.input.transcription, { model: 'gpt-transcribe' }); assert.equal(live.keys.at(-1), 'Bearer sk-or-test'); assert.ok(c.heard.some((e) => e.t === 'sound' && e.data)); assert.ok(!JSON.stringify(c.heard).includes('sk-or'));
  await api('POST', `threads/${c.id}/messages`, { content: 'And this?' }); await until(() => c.text().includes('You typed: And this?'), 'an answer to what was typed'); await until(async () => (await open(c.id)).messages.length === 4, 'four messages');
  await c.say('HUH'); c.hangUp(); await until(async () => !(await open(c.id)).thread.busy, 'the end'); assert.equal((await open(c.id)).messages.length, 4, 'a noise is no message'); await c.say('late', 409);
  const u = (await api('GET', 'usage')).d.models.find((x) => x.kind === 'live'); assert.equal(u.requests, 1); assert.ok(u.cost >= 0.03); assert.equal(u.engine, 'openrouter');
});
test('an interruption stops the voice, and the chat keeps what was really heard', async () => {
  const c = await call(); await c.say('LONG'); await until(() => c.text().includes('ten.'), 'a long answer'); const item = c.heard.findLast((e) => e.t === 'sound').item; await c.say('Stop, something else');
  await until(() => c.heard.some((e) => e.t === 'hush'), 'silence'); await api('POST', `threads/${c.id}/live/heard`, { item, ms: 500 }); await until(() => live.frames.some((f) => f.type === 'conversation.item.truncate' && f.item_id === item && f.audio_end_ms === 500), 'the cut');
  const l = await until(async () => { const x = (await open(c.id)).messages; return x.length === 4 && !x[3].running && /…$/.test(x[1].content) && x; }, 'the messages'); assert.match(l[1].content, /^One two three four.*…$/); assert.ok(!l[1].content.includes('ten')); assert.equal(l[1].stopped, true); assert.equal(l[3].content, 'You said: Stop, something else'); c.hangUp();
});
test('a tool asks for the same OK as in a chat, and the answer goes on after it', async () => {
  const c = await call(); await c.say('TOOL run_command {"command":"echo live","purpose":"test"}'); const ask = await until(async () => (await open(c.id)).approvals[0], 'a question'); assert.match(ask.title, /echo live/); await c.say('Yes, do it'); await new Promise((r) => setTimeout(r, 200)); assert.equal((await open(c.id)).approvals.length, 1, 'a spoken yes is no OK');
  await api('POST', `approvals/${ask.id}`, { answer: 'no' }); await until(() => /Tool said: The user declined this/.test(c.text()), 'the word after it'); const l = (await open(c.id)).messages; assert.equal(l[1].steps[0].calls[0].status, 'declined');
  await c.say('TOOL remember {"fact":"Likes trams"}'); await until(() => c.text().match(/Tool said/g)?.length === 2, 'the second tool'); const m = await until(async () => { const x = (await open(c.id)).messages.at(-1); return !x.running && x; }, 'the last message'); assert.equal(m.steps.length, 2); assert.equal(m.steps[0].calls[0].status, 'done'); assert.match(m.content, /^Tool said/); c.hangUp();
});
test('hanging up while it works: the work goes on and the answer comes in the chat', async () => {
  const c = await call(); await c.say('TOOL run_command {"command":"echo later","purpose":"test"}'); const ask = await until(async () => (await open(c.id)).approvals[0], 'a question'); c.hangUp(); await new Promise((r) => setTimeout(r, 200)); await api('POST', `approvals/${ask.id}`, { answer: 'once' });
  const m = await until(async () => { const x = await open(c.id); return !x.thread.busy && x.messages.length === 3 && x.messages[2]; }, 'the answer'); assert.match(m.content, /Tool said:[\s\S]*later/);
});
test('when the live model is gone it says so, and the chat can go on as usual', async () => {
  const c = await call(); await c.say('DROP'); await until(() => c.over(), 'the end'); assert.match(c.heard.at(-1).message, /live line dropped.*usual way/i); await api('POST', `threads/${c.id}/messages`, { content: 'Still there?', voice: true });
  const m = await until(async () => { const x = await open(c.id); return !x.thread.busy && x.messages.at(-1)?.role === 'assistant' && x.messages.at(-1); }, 'the usual answer'); assert.match(m.content, /Still there/);
  live.refuse = 402; const d = await call(); await until(() => d.over(), 'the refusal'); live.refuse = 0; assert.match(d.heard.at(-1).message, /not enough credit/);
});
test('after its goodbye the agent hangs up and says nothing more; in a chat there is nothing to hang up', async () => {
  const c = await call(); await c.say('BYE'); const l = await until(async () => { const x = (await open(c.id)).messages; return x.length === 2 && !x[1].running && x; }, 'the goodbye'); assert.deepEqual(l[1].steps.flatMap((s) => s.calls).map((x) => [x.name, x.status]), [['hang_up', 'done']]); assert.equal(l[1].content, 'You said: BYE');
  await until(() => c.heard.findLast((e) => e.t === 'busy')?.on === false, 'quiet'); assert.ok(!/Tool said/.test(c.text())); await c.say('Oh, one more thing'); await until(() => c.text().includes('You said: Oh, one more thing'), 'an answer on the same line'); await until(() => c.heard.findLast((e) => e.t === 'busy')?.on === false, 'quiet'); const from = c.heard.length;
  await c.say('TOOL hang_up {}'); await until(() => /Tool said: The call ends/.test(c.text()), 'the goodbye after it'); const at = c.heard.findLastIndex((e) => e.t === 'sound'); assert.ok(!c.heard.slice(from, at).some((e) => e.t === 'busy' && !e.on), 'busy until the goodbye');
  c.hangUp(); await until(async () => !(await open(c.id)).thread.busy, 'the end');
  const t = (await api('POST', 'threads', { agentId: agent.id })).d; const last = async (n) => until(async () => { const x = (await open(t.id)).messages; return x.length === n && !x.at(-1).running && x.at(-1).steps.flatMap((s) => s.calls)[0]; }, 'the answer');
  await api('POST', `threads/${t.id}/messages`, { content: 'TOOL hang_up {}' }); assert.equal((await last(2)).status, 'failed'); await api('POST', `threads/${t.id}/messages`, { content: 'CALL<<hang_up {}>>', voice: true }); assert.equal((await last(4)).status, 'done');
});
test('a live call belongs to one person and one chat', async () => {
  const c = await call(); await api('POST', `threads/${c.id}/live`, {}, 409); const mine = jar; jar = ''; assert.equal((await raw('POST', `threads/${c.id}/live/sound`, Buffer.alloc(2))).status, 401); jar = mine; await api('POST', 'threads/nothing/live', {}, 404); c.hangUp();
  await api('PATCH', 'settings', { live: { openrouter: '' } }); await until(async () => !(await open(c.id)).thread.busy, 'the end'); await api('POST', `threads/${c.id}/live`, {}, 409);
});
