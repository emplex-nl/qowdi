// Agents on Claude, Codex and OpenCode: who answers, what they get to know, and the door to the tools of Qowdi, on the real server with pretend programs and a pretend model.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { mock, requests } from './mock.js';

const ROOT = resolve(import.meta.dirname, '..'); const home = realpathSync(mkdtempSync(join(tmpdir(), 'qowdi-providers-'))); process.env.QOWDI_HOME = join(home, 'unit'); let model; let child; let log = ''; let jar = ''; let B;
const free = () => new Promise((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
async function api(method, path, body, want = 200) { const r = await fetch(`${B}/api/${path}`, { method, headers: { 'X-Qowdi': '1', Cookie: jar, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); const d = await r.json(); assert.equal(r.status, want, `${method} ${path}: ${JSON.stringify(d)}`); return d; }
const until = async (check, what) => { for (let i = 0; i < 240; i++) { const v = await check(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } throw new Error(`Timed out: ${what}\n${log.slice(-2000)}`); };
const db = (sql, ...a) => { const d = new DatabaseSync(join(home, 'qowdi.db')); try { d.exec('PRAGMA busy_timeout=3000'); return d.prepare(sql).all(...a); } finally { d.close(); } };
async function start(key = 'sk-or-test') {
  child = spawn(process.execPath, ['bin/qowdi.js', 'up'], { cwd: ROOT, env: { ...process.env, QOWDI_AUTOMATION_EVERY: '200', QOWDI_NO_LIGHT: '1', QOWDI_HOME: home, XPC_SERVICE_NAME: '', INVOCATION_ID: '', OPENROUTER_API_KEY: key, VENICE_API_KEY: '', OPENROUTER_BASE_URL: `http://127.0.0.1:${model.address().port}`, QOWDI_PARTNER: join(ROOT, 'test', 'partner.js') } });
  child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; }); await until(() => fetch(`${B}/api/hello`).then((r) => r.ok, () => false), 'the server');
}
const stop = () => new Promise((ok) => { child.once('exit', ok); child.kill(); });
const settings = (b) => api('PATCH', 'settings', b); const made = (name, more = {}) => api('POST', 'agents', { name, role: `${name} role`, ...more }); const on = (engine, m = '', effort = '') => ({ models: { chat: { engine, model: m, effort } } });
const chat = (a) => api('POST', 'threads', { agentId: a.id }); const say = (t, content) => api('POST', `threads/${t.id}/messages`, { content }); const see = (id) => api('GET', `threads/${id}`);
const answer = (id) => until(async () => { const d = await see(id); const m = d.messages.at(-1); return m?.role === 'assistant' && !m.running && !d.thread.busy && m; }, 'an answer');
const ask = async (t, content) => { await say(t, content); return answer(t.id); }; const question = (id) => until(async () => (await see(id)).approvals[0], 'a question');
const said = (m) => m.error || m.steps.map((s) => s.text).join(' '); const calls = (m) => m.steps.flatMap((s) => s.calls); const CALL = (name, args) => `CALL<<${name} ${JSON.stringify(args)}>>`; const memories = (a) => db('SELECT text FROM memories WHERE agent_id=?', a.id).map((m) => m.text);
const KINDS = ['claude', 'codex', 'opencode'];

before(async () => {
  model = await mock(); const [port, lanPort] = [await free(), await free()]; B = `http://127.0.0.1:${port}`; writeFileSync(join(home, 'config.json'), JSON.stringify({ port, lanPort, previewPort: 41000 + Math.floor(Math.random() * 400) * 40, engine: 'openrouter' })); await start();
  const r = await fetch(`${B}/api/setup`, { method: 'POST', headers: { 'X-Qowdi': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'sam@example.com', name: 'Sam', password: 'correct horse' }) }); jar = r.headers.get('set-cookie').split(';')[0];
});
after(async () => { await stop(); model.close(); rmSync(home, { recursive: true, force: true }); });

test('one choice in Settings is for agents too, and an agent keeps its own', async () => {
  const ola = await made('Ola'); assert.deepEqual([ola.use.engine, ola.use.provider], ['', 'openrouter']); await settings({ partner: 'claude' });
  const now = async (a) => (await api('GET', 'me')).agents.find((x) => x.id === a.id).use; assert.equal((await now(ola)).engine, 'claude'); const t = await chat(ola); assert.equal(t.engine, 'claude'); assert.match(said(await ask(t, 'hello')), /^claude 1 default \[hello\]$/);
  await api('PATCH', `agents/${ola.id}`, on('codex', 'big', 'high')); const u = await now(ola); assert.deepEqual([u.engine, u.provider, u.model, u.effort], ['codex', 'codex', 'big', 'high']); assert.match(said(await ask(t, 'and now')), /^codex 1 read-only \[This chat started[\s\S]*\|and now\] big high$/);
  await api('PATCH', `agents/${ola.id}`, on('openrouter', 'maker/ola')); const n = requests.length; assert.match(said(await ask(t, 'REPLY<<own>>')), /^own$/); assert.ok(requests.slice(n).some((r) => r.model === 'maker/ola')); await settings({ partner: '' });
});
test('the page of an agent saves each of them, also without the advanced settings', async () => {
  assert.equal((await api('GET', 'me')).status.advanced, false); const a = await made('Noa'); let page = a;
  for (const kind of KINDS) { // as the page sends it: the whole agent as it came in, with what was chosen
    await api('PATCH', `agents/${a.id}`, { ...page, models: { ...page.models, chat: { engine: kind, model: 'big' } } }); page = (await api('GET', 'me')).agents.find((x) => x.id === a.id);
    assert.deepEqual([page.models.chat.engine, page.models.chat.model, page.use.engine, page.use.provider], [kind, 'big', kind, kind]); const t = await chat(a); assert.match(said(await ask(t, 'hello')), new RegExp(`^${kind} 1 .* big`, 's'));
    assert.equal((await made(`New ${kind}`, { models: { chat: { engine: kind, model: '' } } })).use.engine, kind);
  }
  await api('PATCH', `agents/${a.id}`, { ...page, models: { speech: { engine: 'claude', model: '' } } }, 400); await api('PATCH', `agents/${a.id}`, { ...page, models: { chat: { engine: 'claude@nowhere', model: '' } } }, 400);
  await api('PATCH', `agents/${a.id}`, { ...page, models: {} }); assert.equal((await api('GET', 'me')).agents.find((x) => x.id === a.id).use.engine, '');
});
test('what it remembers about your question goes along, when there is more than fits in its instructions', async () => {
  const a = await made('Pia', on('claude')); const t = await chat(a); await ask(t, 'hello'); for (let i = 0; i < 90; i++) await api('POST', `agents/${a.id}/memories`, { text: `Note ${i}: the ${['garden', 'car', 'school', 'boat', 'roof'][i % 5]} was looked after on day ${i}, all was well and nothing more had to be done about it that week` });
  await api('POST', `agents/${a.id}/memories`, { text: 'The accordion is at the repair shop in Utrecht' }); for (let i = 90; i < 160; i++) await api('POST', `agents/${a.id}/memories`, { text: `Note ${i}: the ${['garden', 'car', 'school', 'boat', 'roof'][i % 5]} was looked after on day ${i}, all was well and nothing more had to be done about it that week` });
  const s = await chat(a); assert.match(said(await ask(s, 'Where is my accordion?')), /\([^|]*The accordion is at the repair shop in Utrecht[\s\S]*\)[\s\S]*\|Where is my accordion\?\]/);
});
test('it is still the same agent: its instructions, its memory and its tools', async () => {
  for (const kind of KINDS) {
    const a = await made(`Ada ${kind}`, { instructions: 'Always be brief.', ...on(kind) }); const t = await chat(a); await api('POST', `agents/${a.id}/memories`, { text: 'Sam likes tea' }).catch(() => {});
    const first = said(await ask(t, 'SYSTEM')); const system = kind === 'opencode' ? '' : first; if (system) { assert.match(system, kind === 'claude' ? /"mode":"override"/ : /"mode":"append"/); assert.match(system, new RegExp(`Ada ${kind}`)); assert.match(system, /Always be brief/); assert.match(system, /You run on C/); }
    else assert.match(said(await ask(await chat(a), 'hello')), /\[<instructions>[\s\S]*Ada opencode[\s\S]*Always be brief[\s\S]*<\/instructions>\|hello\]/);
    const tools = said(await ask(t, 'TOOLS')).split(' '); for (const x of ['remember', 'web_read', 'plan_later', 'run_command', 'ask_teammate']) assert.ok(tools.includes(x), `${kind} ${x}`); assert.equal(tools.includes('wait_for_tool'), kind === 'opencode');
    // Shown once, as a card of Qowdi, and not asked twice
    const m = await ask(t, CALL('remember', { fact: `Sam has a cat, says ${kind}` })); assert.deepEqual(calls(m).map((c) => [c.name, c.status]), [['remember', 'done']]); assert.match(said(m), /Tool said: /); assert.ok(memories(a).includes(`Sam has a cat, says ${kind}`)); assert.equal((await see(t.id)).approvals.length, 0);
    // What is new since the start goes along with the next question; another name or instruction starts again
    assert.match(said(await ask(t, 'so')), new RegExp(`From the app[\\s\\S]*Sam has a cat, says ${kind}[\\s\\S]*\\|so\\]`)); assert.match(said(await ask(t, 'next')), /\[next\]/);
    await api('PATCH', `agents/${a.id}`, { instructions: 'Use long words.' }); assert.match(said(await ask(t, 'hm')), new RegExp(`^${kind} 1 `));
  }
});
test('what needs a yes is asked by Qowdi, whoever answers', async () => {
  for (const kind of KINDS) {
    const a = await made(`Bo ${kind}`, on(kind)); const t = await chat(a); const go = CALL('run_command', { command: 'echo done-it', purpose: 'a try' });
    await say(t, go); const q = await question(t.id); assert.equal(q.detail.code, 'echo done-it'); await api('POST', `approvals/${q.id}`, { answer: 'no' }); const no = await answer(t.id); assert.equal(calls(no)[0].status, 'declined'); assert.ok(!/Exit code 0/.test(said(no))); assert.equal(calls(no).length, 1);
    await say(t, go); await api('POST', `approvals/${(await question(t.id)).id}`, { answer: 'once' }); const yes = await answer(t.id); assert.match(said(yes), /Exit code 0\ndone-it/); assert.deepEqual(calls(yes).map((c) => [c.name, c.status]), [['run_command', 'done']]);
    assert.ok(db('SELECT tool FROM audit WHERE agent_id=?', a.id).length >= 2);
    // Its own tools stay as strict as they were, in the work folder of the agent
    await say(t, 'RUN'); const own = await question(t.id); assert.equal(own.detail.code, 'ls -a'); await api('POST', `approvals/${own.id}`, { answer: 'no' }); assert.match(said(await answer(t.id)), /Picked no/);
    // A tool that Qowdi did not give is not one of Qowdi, whatever it is called
    await say(t, CALL('no_such_tool', {})); await api('POST', `approvals/${(await question(t.id)).id}`, { answer: 'once' }); assert.match(said(await answer(t.id)), /no such tool/);
  }
});
test('the door is only open during an answer, for who has the key, on this computer', async () => {
  const a = await made('Cleo', on('claude')); const t = await chat(a); await say(t, 'DOOR WAIT'); const text = await until(async () => /\{"type.*\}/.exec(JSON.parse(JSON.stringify((await see(t.id)).messages.at(-1))).steps?.[0]?.text || '')?.[0], 'the door'); const door = JSON.parse(text); const key = door.headers[0].value;
  assert.match(door.url, /^http:\/\/127\.0\.0\.1:\d+\/api\/door$/); const knock = (h, m = { jsonrpc: '2.0', id: 1, method: 'tools/list' }, method = 'POST') => new Promise((ok, no) => { const r = request(door.url, { method, headers: { 'Content-Type': 'application/json', ...h } }, (res) => { let d = ''; res.on('data', (x) => { d += x; }); res.on('end', () => ok([res.statusCode, d])); }); r.on('error', no); r.end(method === 'POST' ? JSON.stringify(m) : undefined); });
  const [ok, list] = await knock({ Authorization: key }); assert.equal(ok, 200); assert.ok(JSON.parse(list).result.tools.length > 10); assert.equal((await knock({ Authorization: key }, { jsonrpc: '2.0', method: 'notifications/initialized' }))[0], 202); assert.equal(JSON.parse((await knock({ Authorization: key }, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }))[1]).result.protocolVersion, '2025-06-18');
  for (const h of [{}, { Cookie: jar, 'X-Qowdi': '1' }, { Authorization: `${key}x` }, { Authorization: 'Bearer ' }, { Authorization: key, Origin: 'http://evil.example.com' }, { Authorization: key, Host: 'away.example.com' }, { Authorization: key, 'X-Forwarded-For': '203.0.113.1' }]) assert.ok([400, 401, 403, 421].includes((await knock(h))[0]), JSON.stringify(Object.keys(h))); assert.equal((await knock({ Authorization: key }, null, 'GET'))[0], 405);
  await api('POST', `threads/${t.id}/stop`, {}); await answer(t.id); assert.equal((await knock({ Authorization: key }))[0], 403); await ask(t, 'hello'); assert.equal((await knock({ Authorization: key }))[0], 403);
  assert.ok(!log.includes(key.slice(7))); assert.ok(!readdirSync(home).filter((f) => f.endsWith('.log')).some((f) => readFileSync(join(home, f), 'utf8').includes(key.slice(7))));
});
test('a door never opens to the chat of somebody else', async () => {
  const { makeDoor } = await import('../server/door.js'); const { insert } = await import('../server/db.js'); for (const u of ['u1', 'u2']) { insert('users', { id: u, email: `${u}@example.com`, name: u, pw: 'x', created: 1 }); insert('agents', { id: `a-${u}`, user_id: u, name: u, created: 1 }); insert('threads', { id: `t-${u}`, user_id: u, agent_id: `a-${u}`, created: 1, updated: 1 }); }
  const turn = { signal: new AbortController().signal, tools: [{ name: 'x', about: '', schema: {} }], use: async () => ({ text: 'ran' }) }; const go = async (who) => { const d = makeDoor(who); d.open(turn); return d.answer({ id: 1, method: 'tools/call', params: { name: 'x' } }); };
  assert.equal((await go({ userId: 'u1', threadId: 't-u1', agentId: 'a-u1' })).result.content[0].text, 'ran'); for (const who of [{ userId: 'u1', threadId: 't-u2', agentId: 'a-u1' }, { userId: 'u1', threadId: 't-u1', agentId: 'a-u2' }, { userId: 'u2', threadId: 't-u1', agentId: 'a-u1' }]) assert.match((await go(who)).error.message, /over/);
  // A program that does not wait long gets a number to ask again with
  let done; const d = makeDoor({ userId: 'u1', threadId: 't-u1', agentId: 'a-u1' }); d.patience = 30; d.open({ ...turn, use: () => new Promise((ok) => { done = ok; }) }); const late = (await d.answer({ id: 1, method: 'tools/call', params: { name: 'x' } })).result.content[0].text; const id = /id "(\w+)"/.exec(late)[1]; const again = d.answer({ id: 2, method: 'tools/call', params: { name: 'wait_for_tool', arguments: { id } } }); done({ text: 'at last' }); assert.equal((await again).result.content[0].text, 'at last');
});
test('stop ends a tool that is running, and a question nobody answered', async () => {
  for (const kind of KINDS) {
    const a = await made(`Dan ${kind}`, { trust: 'full', ...on(kind) }); const t = await chat(a); const mark = `41.${kind.length}7`; await say(t, CALL('run_command', { command: `sleep ${mark}`, purpose: 'wait' })); await until(async () => (await see(t.id)).messages.at(-1).steps?.some((s) => s.calls.some((c) => c.status === 'running')), 'a running tool');
    await api('POST', `threads/${t.id}/stop`, {}); const m = await answer(t.id); assert.equal(m.stopped, true); assert.ok(calls(m).every((c) => !['running', 'waiting'].includes(c.status))); assert.match(said(await ask(t, 'still there')), new RegExp(`^${kind} `));
    const b = await chat(await made(`Dot ${kind}`, on(kind))); await say(b, CALL('run_command', { command: 'echo no', purpose: 'x' })); await question(b.id); await api('POST', `threads/${b.id}/stop`, {}); await answer(b.id); assert.equal((await see(b.id)).approvals.length, 0);
  }
});
test('a question to a teammate goes to the provider of the teammate, and its tools ask in the same chat', async () => {
  await made('Eve', on('codex')); const a = await made('Finn', on('claude')); const t = await chat(a); assert.match(said(await ask(t, CALL('ask_teammate', { name: 'Eve', task: 'who are you' }))), /Tool said: codex 1 read-only \[[\s\S]*Finn, your teammate[\s\S]*who are you/);
  await made('Gil', on('openrouter', 'maker/gil')); assert.match(said(await ask(t, CALL('ask_teammate', { name: 'Gil', task: 'REPLY<<gil here>>' }))), /gil here/); const own = await made('Hal', on('openrouter')); assert.match(said(await ask(await chat(own), `TOOL ask_teammate ${JSON.stringify({ name: 'Eve', task: 'who are you' })}`)), /codex 1/);
  assert.equal(db("SELECT id FROM threads WHERE agent_id=(SELECT id FROM agents WHERE name='Eve')").length, 0);
});
test('plans, tasks and watching work on them too', async () => {
  const a = await made('Ida', on('claude')); const p = await api('POST', 'schedules', { agentId: a.id, title: 'Tea', prompt: CALL('remember', { fact: 'It was tea time' }), rule: { kind: 'daily', time: '08:00' } }); await api('POST', `schedules/${p.id}/run`, {}); await until(() => memories(a).includes('It was tea time'), 'the plan');
  const g = await api('POST', 'goals', { agentId: a.id, title: 'Long one', task: CALL('remember', { fact: 'The task ran' }) }); await until(() => memories(a).includes('The task ran'), 'the task'); await until(async () => !(await see(g.threadId)).thread.busy, 'the task to rest'); await api('POST', `goals/${g.id}/stop`, {});
  // A look that may only look is for a model of Qowdi itself
  const n = requests.length; const w = await api('POST', 'schedules', { agentId: a.id, kind: 'watch', title: 'Door', prompt: 'REPLY<<all quiet>>', rule: { kind: 'daily', time: '08:00' } }); await api('POST', `schedules/${w.id}/run`, {}); await until(() => requests.slice(n).some((r) => JSON.stringify(r).includes('all quiet')), 'the check');
});
test('what began with text from strangers is not for them, also when it is passed on', async () => {
  const a = await made('Jan', on('claude')); const t = await chat(a); await ask(t, 'hello'); db("UPDATE threads SET origin='mail' WHERE id=?", t.id); const m = await ask(t, 'REPLY<<by mail>>'); assert.equal(said(m), 'by mail'); assert.equal((await see(t.id)).thread.engine, '');
  // A run of an automation reads what others write on GitHub, and a teammate it asks gets that text as well
  await made('Jet', on('codex')); for (const set of ["origin='automation'", "origin='',automation='x'", "origin='mail-team'"]) { const s = await chat(a); await ask(s, 'hello'); db(`UPDATE threads SET ${set} WHERE id=?`, s.id); assert.equal(said(await ask(s, 'REPLY<<by own>>')), 'by own', set); const d = await see(s.id); assert.equal(d.thread.engine, '', set); await say(s, `TOOL ask_teammate ${JSON.stringify({ name: 'Jet', task: 'who are you' })}`); if (set.includes('mail')) await api('POST', `approvals/${(await question(s.id)).id}`, { answer: 'once' }); const r = said(await answer(s.id)); assert.match(r, /who are you/, set); assert.doesNotMatch(r, /codex 1/, set); }
  await settings({ partner: 'claude' }); const p = await api('POST', 'threads', {}); db("UPDATE threads SET origin='automation',automation='x' WHERE id=?", p.id); assert.equal(said(await ask(p, 'REPLY<<plain own>>')), 'plain own'); await settings({ partner: '' });
});
test('after a restart the chat goes on, and hears what was said', async () => {
  const a = await made('Kim', on('codex')); const t = await chat(a); await ask(t, 'the word is plum'); await stop(); await start(); assert.match(said(await ask(t, 'which word')), /^codex 1 read-only \[This chat started[\s\S]*the word is plum[\s\S]*\|which word\]/); assert.match(said(await ask(t, CALL('remember', { fact: 'plum' }))), /Tool said/);
});
test('with only Claude there, and no model of Qowdi itself', async () => {
  await stop(); await start(''); await settings({ partner: 'claude' }); const n = requests.length; const plain = await api('POST', 'threads', {}); assert.match(said(await ask(plain, 'hello you')), /^claude 1/); await until(async () => (await see(plain.id)).thread.title === 'hello you', 'a title');
  const a = await made('Lea'); const t = await chat(a); assert.match(said(await ask(t, CALL('remember', { fact: 'only Claude' }))), /Tool said/); await until(async () => (await see(t.id)).thread.title, 'a title'); const tools = said(await ask(t, 'TOOLS')).split(' '); assert.ok(tools.includes('plan_later') && !tools.includes('watch'));
  const g = await api('POST', 'goals', { agentId: a.id, title: 'One', task: CALL('remember', { fact: 'a task' }) }); await until(() => memories(a).includes('a task'), 'the task'); await api('POST', `goals/${g.id}/stop`, {});
  db("UPDATE threads SET origin='mail' WHERE id=?", t.id); assert.match(said(await ask(t, 'hi')), /^This needs a model of Qowdi itself, because Claude has tools of its own, and this began with text that anyone can write\. Add a key/);
  const s = await chat(a); assert.match(said(await ask(s, 'LOGIN')), /^Sign in to Claude on .+ run claude once/); assert.equal(requests.length, n); assert.ok(!/TypeError|ReferenceError/.test(log), log.slice(-1500));
});
