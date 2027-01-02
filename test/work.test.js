// Long tasks, agent files, paying, agents that make agents, teamwork and the board, on the real server with a pretend model.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { mock, requests } from './mock.js';

const ROOT = resolve(import.meta.dirname, '..'); const home = realpathSync(mkdtempSync(join(tmpdir(), 'qowdi-work-'))); let model; let child; let log = ''; let jar = ''; let B;
const free = () => new Promise((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const raw = (path, o = {}) => fetch(B + path, { redirect: 'manual', ...o, headers: { 'X-Qowdi': '1', Cookie: o.jar ?? jar, 'Content-Type': 'application/json', ...o.headers } });
async function api(method, path, body, want = 200, as) { const r = await raw(`/api/${path}`, { method, jar: as, body: body && JSON.stringify(body) }); const d = await r.json(); assert.equal(r.status, want, `${method} ${path}: ${JSON.stringify(d)}`); return d; }
const until = async (check, what) => { for (let i = 0; i < 240; i++) { const v = await check(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } throw new Error(`Timed out: ${what}\n${log.slice(-2000)}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const db = (sql, ...a) => { const d = new DatabaseSync(join(home, 'qowdi.db')); try { d.exec('PRAGMA busy_timeout=3000'); return d.prepare(sql).all(...a); } finally { d.close(); } };
async function start() {
  child = spawn(process.execPath, ['bin/qowdi.js', 'up'], { cwd: ROOT, env: { ...process.env, QOWDI_NO_LIGHT: '1', QOWDI_HOME: home, PLAYWRIGHT_BROWSERS_PATH: join(home, 'browsers'), XPC_SERVICE_NAME: '', INVOCATION_ID: '', OPENROUTER_API_KEY: 'sk-or-test', OPENROUTER_BASE_URL: `http://127.0.0.1:${model.address().port}`, QOWDI_PARTNER: join(ROOT, 'test', 'partner.js') } });
  child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; }); await until(() => fetch(`${B}/api/hello`).then((r) => r.ok, () => false), 'the server');
}
const kill = (signal) => new Promise((ok) => { child.once('exit', ok); child.kill(signal); });
const TOOL = (name, args) => `TOOL ${name} ${JSON.stringify(args)}`; const CALL = (name, args) => `CALL<<${name} ${JSON.stringify(args)}>>`;
const made = {}; const newAgent = async (name, more = {}) => { made[name] = await api('POST', 'agents', { name, role: `${name} role`, ...more }); return made[name]; };
const chat = (agent) => api('POST', 'threads', { agentId: agent.id }); const say = (t, content) => api('POST', `threads/${t.id}/messages`, { content });
const see = (id) => api('GET', `threads/${id}`);
const answer = (id) => until(async () => { const d = await see(id); const m = d.messages.at(-1); return m?.role === 'assistant' && !m.running && !d.thread.busy && m; }, 'an answer');
const call = (m) => m.steps.flatMap((s) => s.calls)[0];
const use = async (t, name, args) => { await say(t, TOOL(name, args)); return call(await until(async () => { const d = await see(t.id); return d.messages.findLast((m) => m.role === 'assistant' && !m.running && m.steps?.some((s) => s.calls.some((c) => c.name === name && JSON.stringify(c.args) === JSON.stringify(args)))); }, `${name} to finish`)); };
const agents = async () => (await api('GET', 'me')).agents;
const tasks = (q = '') => api('GET', `tasks${q}`); const task = (title, status) => until(async () => (await tasks()).find((g) => g.title === title && (!status || g.status === status)), `task ${title} to be ${status}`);
const question = (id) => until(async () => (await see(id)).approvals[0], 'a question');

before(async () => {
  model = await mock(); mkdirSync(join(home, 'browsers', `chromium_headless_shell-${/chromium-(\d+)/.exec(chromium.executablePath())?.[1]}`), { recursive: true }); // the folder is enough to be offered the tools; no page opens
  const [port, lanPort] = [await free(), await free()]; B = `http://127.0.0.1:${port}`;
  writeFileSync(join(home, 'config.json'), JSON.stringify({ port, lanPort, previewPort: 41000 + Math.floor(Math.random() * 400) * 40, engine: 'openrouter' })); await start();
  const r = await raw('/api/setup', { method: 'POST', body: JSON.stringify({ email: 'sam@example.com', name: 'Sam', password: 'correct horse' }) }); jar = r.headers.get('set-cookie').split(';')[0];
  await newAgent('Ola', { trust: 'full' }); await newAgent('Kuba', { trust: 'full' });
});
after(async () => { await kill(); model.close(); rmSync(home, { recursive: true, force: true }); });

test('a task runs next to the chat and reports back there', async () => {
  const t = await chat(made.Ola); const c = await use(t, 'start_task', { title: 'Compare prices', task: 'REPLY<<All compared>>' });
  assert.equal(c.status, 'done'); assert.equal(c.item.type, 'task'); const g = await task('Compare prices', 'done'); assert.equal(g.home, t.id); assert.ok(g.finished >= g.started && g.steps >= 1);
  const d = await until(async () => { const x = await see(t.id); return x.messages.find((m) => m.watch?.kind === 'task') && x; }, 'the report'); assert.equal(d.messages.find((m) => m.watch).content, 'All compared');
  assert.equal((await api('GET', `goals/${g.id}`)).threadId, g.threadId); await api('GET', 'goals/nothing', undefined, 404);
  assert.ok((await tasks(`?agent=${made.Ola.id}`)).some((x) => x.id === g.id)); assert.ok(!(await tasks(`?agent=${made.Kuba.id}`)).some((x) => x.id === g.id));
});
test('several tasks at once, never more than three, and the chat goes on', async () => {
  const t = await chat(made.Ola); for (let i = 0; i < 5; i++) await api('POST', 'goals', { agentId: made.Ola.id, title: `Slow ${i}`, task: `SLOW ${i}` });
  await until(async () => (await tasks()).filter((g) => g.status === 'working').length === 3, 'three at work'); assert.ok((await tasks()).some((g) => g.status === 'queued')); await say(t, 'hello'); assert.match((await answer(t.id)).content, /hello/);
  for (const g of (await tasks()).filter((x) => x.title.startsWith('Slow'))) await api('POST', `goals/${g.id}/stop`, {}); await until(async () => !(await tasks()).some((g) => ['queued', 'working'].includes(g.status)), 'all to stop');
});
test('a blocked task asks, goes on after an answer, and can be tried again', async () => {
  await api('POST', 'goals', { agentId: made.Ola.id, title: 'Needs a date', task: 'REPLY<<BLOCKED: which date?>>' }); const g = await task('Needs a date', 'blocked'); assert.equal(g.note, 'which date?');
  await say({ id: g.threadId }, 'REPLY<<Booked for May>>'); assert.equal((await task('Needs a date', 'done')).note, 'Booked for May'); await api('POST', `goals/${g.id}/again`, {}); await task('Needs a date', 'done');
});
test('a restart goes on with a task, and never repeats what may have happened', async () => {
  await api('POST', 'goals', { agentId: made.Ola.id, title: 'Long one', task: 'SLOW work' }); await api('POST', 'goals', { agentId: made.Ola.id, title: 'Sends something', task: TOOL('ask_teammate', { name: 'Kuba', task: 'SLOW sleep 30' }) });
  await task('Long one', 'working'); const g = await task('Sends something', 'working'); await until(async () => call((await see(g.threadId)).messages.at(-1))?.status === 'running', 'the call'); await kill('SIGKILL'); await start();
  const b = await task('Sends something', 'blocked'); assert.match(b.note, /cannot tell whether it worked/); assert.ok(['working', 'queued', 'done'].includes((await task('Long one')).status)); await task('Long one', 'done');
  assert.equal(requests.filter((r) => JSON.stringify(r.messages.at(-1)).includes('sleep 30') && r.messages.at(-1).role === 'user' && JSON.stringify(r.messages[0]).includes('You are Kuba')).length, 1);
});
test('approvals of a task show in the chat it came from', async () => {
  await newAgent('Asker'); const t = await chat(made.Asker); await use(t, 'file_write', { name: 'old.txt', text: 'x' }); const f = (await api('GET', `agents/${made.Asker.id}/files`)).files[0]; await use(t, 'start_task', { title: 'Asks first', task: CALL('file_delete', { file: f.id }) }); const q = await question(t.id); assert.ok(q.task); await task('Asks first', 'waiting');
  await api('POST', `approvals/${q.id}`, { answer: 'once' }); await task('Asks first', 'done');
});

test('every agent has files of its own', async () => {
  const t = await chat(made.Ola); const c = await use(t, 'file_write', { name: 'notes.md', text: '# Hello' }); assert.equal(c.status, 'done'); const list = await api('GET', `agents/${made.Ola.id}/files`); const f = list.files.find((x) => x.name === 'notes.md'); assert.ok(f);
  const k = await chat(made.Kuba); assert.notEqual((await use(k, 'file_read', { file: f.id })).status, 'done'); assert.equal((await api('GET', `agents/${made.Kuba.id}/files`)).files.length, 0);
  const a = await newAgent('Careful'); const at = await chat(a); await use(at, 'file_write', { name: 'x.txt', text: 'x' }); const x = (await api('GET', `agents/${a.id}/files`)).files[0]; await say(at, TOOL('file_delete', { file: x.id })); await api('POST', `approvals/${(await question(at.id)).id}`, { answer: 'no' }); await answer(at.id); assert.equal((await api('GET', `agents/${a.id}/files`)).files.length, 1);
  await api('PATCH', `agents/${a.id}/files/${x.id}`, { name: 'y.txt' }); await api('DELETE', `agents/${a.id}`); assert.equal(db('SELECT 1 FROM files WHERE id=?', x.id).length, 0);
});
test('only the owner switches on paying without asking', async () => {
  const id = made.Ola.id; await api('POST', `agents/${id}/pay`, { on: true }, 400); await api('PATCH', `agents/${id}`, { pay: 1 }); await api('POST', `agents/${id}/pay`, { on: true, sure: true }); const see_ = async () => (await agents()).find((a) => a.id === id).pay; assert.ok(await see_());
  assert.ok(db("SELECT 1 FROM audit WHERE tool='pay_setting'").length); await api('POST', `agents/${id}/pay`, { on: false }); assert.ok(!await see_()); await api('PATCH', `agents/${id}`, { pay: 1, name: 'Ola' }); assert.ok(!await see_());
  assert.ok([401, 403, 404].includes((await fetch(`${B}/v1/agents/${id}/pay`, { method: 'POST', body: '{}' })).status));
});

test('a card asks each time, unless paying without asking is on, and then it is told afterwards', async () => {
  const a = made.Ola; const card = await api('POST', `agents/${a.id}/vault`, { kind: 'card', number: '4242 4242 4242 4242', expiry: '3/30', cvc: '123' }); const pay = (title) => TOOL('vault_fill', { id: card.id, fields: [{ ref: 1, field: 'number' }], purpose: title });
  const t = await chat(a); await say(t, pay('Shoes')); await api('POST', `approvals/${(await question(t.id)).id}`, { answer: 'no' }); await answer(t.id);
  await api('POST', `agents/${a.id}/pay`, { on: true, sure: true }); const t2 = await chat(a); await say(t2, pay('Tickets')); await answer(t2.id); const told = db("SELECT body FROM feed WHERE title='Paid without asking'"); assert.equal(told.length, 1); assert.match(told[0].body, /Tickets/); assert.equal(db("SELECT 1 FROM audit WHERE access='paid'").length, 1);
  // Not for somebody who has to ask, through an agent that does not
  const k = await chat(made.Kuba); await say(k, TOOL('message_teammate', { to: 'Ola', text: CALL('vault_fill', { id: card.id, fields: [{ ref: 1, field: 'number' }], purpose: 'Around it' }), title: 'Buy it' })); const q = await question(k.id); assert.ok(q.task); await api('POST', `approvals/${q.id}`, { answer: 'no' }); await task('Buy it', 'done'); await api('POST', `agents/${a.id}/pay`, { on: false });
});

test('an agent makes an agent after an OK, without any rights', async () => {
  const t = await chat(made.Ola); await say(t, TOOL('create_agent', { name: 'Iris', role: 'Garden', instructions: 'Knows plants.', trust: 'full' })); assert.match(call(await answer(t.id)).result, /cannot be set here/);
  const plain = await newAgent('Maker'); const m = await chat(plain); await say(m, TOOL('create_agent', { name: 'Iris', role: 'Garden', instructions: 'Knows plants.', shape: 'sprout', color: 'green' })); const q = await question(m.id); assert.equal(q.detail.agent.name, 'Iris'); await api('POST', `approvals/${q.id}`, { answer: 'once' }); const c = call(await answer(m.id)); assert.equal(c.item.type, 'agent');
  const a = (await agents()).find((x) => x.name === 'Iris'); assert.equal(a.trust, 'ask'); assert.ok(!a.pay); assert.equal(a.madeBy, 'Maker'); assert.equal(a.look.shape, 'sprout'); assert.equal(db('SELECT 1 FROM vault WHERE agent_id=?', a.id).length + db('SELECT 1 FROM memories WHERE agent_id=?', a.id).length, 0);
  for (let i = 1; i < 5; i++) await use(t, 'create_agent', { name: `Extra ${i}`, role: 'r', instructions: 'i' }); assert.match((await use(t, 'create_agent', { name: 'Extra 6', role: 'r', instructions: 'i' })).result, /5 new agents a day/);
});

const talks = (q = '') => api('GET', `team${q}`);
test('a teammate works on a request, and the answer wakes the one who asked, once', async () => {
  const t = await chat(made.Ola); const c = await use(t, 'message_teammate', { to: 'Kuba', text: 'REPLY<<The train leaves at nine>>', title: 'Train times' }); assert.equal(c.item.type, 'team');
  const d = await until(async () => { const x = await see(t.id); return x.messages.at(-1).role === 'assistant' && !x.thread.busy && x.messages.some((m) => m.team) && x; }, 'the wake'); assert.equal(d.messages.filter((m) => m.team).length, 1); assert.match(d.messages.find((m) => m.team).content, /The train leaves at nine/); assert.ok(!d.messages.some((m) => m.watch));
  const k = (await talks(`?agent=${made.Kuba.id}`)).find((x) => x.title === 'Train times'); assert.ok(['answered', 'done'].includes(k.status)); assert.deepEqual((await api('GET', `team/${k.id}`)).notes.map((n) => n.kind), ['ask', 'reply']);
  assert.match((await use(t, 'message_teammate', { to: 'Kuba', text: 'REPLY<<The train leaves at nine>>', title: 'Again' })).result, /already sent exactly this/); assert.match((await use(t, 'message_teammate', { to: 'Ola', text: 'hi' })).result, /That is you/);
  await newAgent('Sick', { instructions: 'BREAK' }); await use(t, 'message_teammate', { to: 'Sick', text: 'Are you there?' }); await until(async () => (await see(t.id)).messages.some((m) => m.team?.status === 'failed'), 'the failure'); await api('DELETE', `agents/${made.Sick.id}`);
});
test('a task that asked waits without holding a place, also over a restart', async () => {
  await api('POST', 'goals', { agentId: made.Ola.id, title: 'Asks Kuba', task: TOOL('message_teammate', { to: 'Kuba', text: 'SLOW please', title: 'Slow help' }) }); await task('Asks Kuba', 'teammate'); await task('Slow help', 'working'); await kill('SIGKILL'); await start();
  const g = await task('Asks Kuba', 'done'); const d = await see(g.threadId); assert.equal(d.messages.filter((m) => m.team).length, 1); assert.equal(d.messages.find((m) => m.team).team.status, 'answered');
});
test('a stop stops the whole chain, and the chain is not started again without the user', async () => {
  await api('POST', 'goals', { agentId: made.Ola.id, title: 'Chain', task: TOOL('message_teammate', { to: 'Kuba', text: 'SLOW chain', title: 'Link' }) }); const g = await task('Chain', 'teammate'); await task('Link', 'working'); await api('POST', `goals/${g.id}/stop`, {}); await task('Link', 'stopped'); await sleep(200); assert.equal((await task('Chain')).status, 'stopped');
  const t = await chat(made.Ola); await use(t, 'message_teammate', { to: 'Kuba', text: 'SLOW one', title: 'Stop me' }); const k = (await talks(`?thread=${t.id}`))[0]; await api('POST', `team/${k.id}/stop`, {}); await until(async () => (await see(t.id)).messages.some((m) => m.team?.status === 'stopped'), 'the news'); await answer(t.id);
});
test('teammates work under their own permissions, a no travels along, and a ring is refused', async () => {
  await use(await chat(made.Kuba), 'file_write', { name: 'mine.txt', text: 'x' }); const f = (await api('GET', `agents/${made.Kuba.id}/files`)).files[0]; const t = await chat(made.Asker); await say(t, TOOL('message_teammate', { to: 'Kuba', text: CALL('file_delete', { file: f.id }), title: 'Run it' })); const q = await question(t.id); assert.ok(q.task, 'Kuba may do everything, but not for an agent that has to ask'); await api('POST', `approvals/${q.id}`, { answer: 'no' }); await until(async () => (await see(t.id)).messages.some((m) => m.team), 'the answer'); await answer(t.id);
  await api('POST', 'goals', { agentId: made.Ola.id, title: 'Ring', task: TOOL('message_teammate', { to: 'Kuba', text: CALL('message_teammate', { to: 'Ola', text: 'back to you' }), title: 'Half ring' }) }); const g = await task('Half ring', 'done'); assert.match(call((await see(g.threadId)).messages.find((m) => m.role === 'assistant')).result, /Ola waits for your answer/);
});
test('work is handed over, and a refusal gives it back', async () => {
  const t = await chat(made.Ola); await use(t, 'hand_over', { to: 'Kuba', title: 'Trip', goal: 'A plan', left: 'REPLY<<Trip planned>>' }); const d = await until(async () => { const x = await see(t.id); return x.messages.some((m) => m.watch?.kind === 'task' && m.watch.agentId === made.Kuba.id) && x; }, 'the result in the chat'); assert.ok(d.messages.some((m) => m.content === 'Trip planned'));
  await use(t, 'hand_over', { to: 'Kuba', title: 'Not mine', goal: 'A cake', left: 'REPLY<<REFUSED I cannot bake>>' }); await until(async () => (await see(t.id)).messages.some((m) => m.team?.status === 'refused'), 'the refusal');
});

const board = () => api('GET', 'board'); const col = async (name) => (await board()).columns.find((c) => c.name === name); const card = (id) => api('GET', `board/cards/${id}`);
const inCol = (id, name) => until(async () => { const b = await board(); return b.columns.find((c) => c.id === b.cards.find((k) => k.id === id)?.columnId)?.name === name; }, `the card in ${name}`);
test('the board is there only when it is on, and has the usual columns', async () => {
  await api('GET', 'board', undefined, 404); const t = await chat(made.Ola); assert.match((await use(t, 'board_list', {})).result, /no such tool/i); await api('PATCH', 'plugins/board', { on: true }); assert.deepEqual((await board()).columns.map((c) => c.name), ['Backlog', 'Blocked', 'Planned', 'Doing', 'Done', 'Closed']);
});
test('an agent picks up its card, and blocked comes back with an answer', async () => {
  const back = await api('POST', 'board/cards', { title: 'Later', text: 'REPLY<<Done later>>', who: made.Kuba.id }); await sleep(300); assert.equal((await card(back.id)).task, null); await api('POST', `board/cards/${back.id}/move`, { columnId: (await col('Planned')).id }); await inCol(back.id, 'Done'); assert.ok((await card(back.id)).notes.some((n) => n.text === 'Done later'));
  const k = await api('POST', 'board/cards', { title: 'Stuck', text: 'REPLY<<BLOCKED which colour?>>', who: made.Kuba.id, columnId: (await col('Planned')).id }); await inCol(k.id, 'Blocked'); await api('POST', `board/cards/${k.id}/comments`, { text: 'REPLY<<Blue it is>>' }); await inCol(k.id, 'Done');
});
test('columns can change, cards move along, and a full column says so', async () => {
  const b = await board(); const keep = b.columns.filter((c) => c.name !== 'Backlog').map((c) => c.name === 'Blocked' ? { ...c, cap: 1 } : c); const k = await api('POST', 'board/cards', { title: 'Homeless' }); await api('POST', 'board/columns', { columns: keep }, 400); await api('POST', 'board/columns', { columns: [...keep, { name: 'Ideas', who: ['me'] }], moves: { [b.columns[0].id]: keep[0].id } });
  assert.equal((await card(k.id)).columnId, keep[0].id); await api('POST', 'board/cards', { title: 'One too many', columnId: keep[0].id }, 409);
});
test('a card is handed over, and the chain of cards cannot start itself', async () => {
  const k = await api('POST', 'board/cards', { title: 'Hand me', who: made.Ola.id, columnId: (await col('Ideas')).id }); const t = await chat(made.Ola); await use(t, 'hand_over', { to: 'Kuba', title: 'Hand me', goal: 'g', left: 'REPLY<<Mine now>>', card: k.id }); await inCol(k.id, 'Done'); const d = await card(k.id); assert.equal(d.who, made.Kuba.id); assert.ok(d.notes.some((n) => n.text === 'handed this to Kuba'));
  await api('POST', 'goals', { agentId: made.Ola.id, title: 'Chain of cards', task: TOOL('board_create', { title: 'x', assignee: 'Kuba', column: 'Planned' }) }); const g = await task('Chain of cards', 'done'); assert.match(call((await see(g.threadId)).messages[1]).result, /starts work right away/);
});
test('a card never pays for an agent that may not', async () => {
  const a = made.Ola; const money = await api('POST', `agents/${a.id}/vault`, { kind: 'card', number: '4242 4242 4242 4242', expiry: '3/30', cvc: '123' }); await api('POST', `agents/${a.id}/pay`, { on: true, sure: true }); const text = (purpose) => CALL('vault_fill', { id: money.id, fields: [{ ref: 1, field: 'number' }], purpose }); const Planned = (await col('Planned')).id; const paid = () => db("SELECT 1 FROM audit WHERE access='paid'").length; const was = paid();
  const t = await chat(made.Kuba); await use(t, 'board_create', { title: 'Buy it for me', text: text('By card'), assignee: 'Ola', column: 'Planned' }); let q; await until(async () => { q = (await api('GET', 'activity')).approvals.find((x) => x.tool === 'vault_fill' || /Visa/.test(x.title)); return q; }, 'the question'); assert.equal(paid(), was); await api('POST', `approvals/${q.id}`, { answer: 'no' });
  const k = await api('POST', 'board/cards', { title: 'My own order', text: text('By me'), who: a.id, columnId: Planned }); await until(async () => paid() === was + 1, 'the payment'); await api('DELETE', `board/cards/${k.id}`); await api('POST', `agents/${a.id}/pay`, { on: false });
});
test('nobody else sees any of it', async () => {
  db("INSERT INTO users(id,email,name,pw,created) VALUES('kim','kim@example.com','Kim','x',1)"); db('INSERT INTO sessions(hash,user_id,label,created,seen) VALUES(?,?,?,?,?)', createHash('sha256').update('kimkey').digest('hex'), 'kim', 'x', Date.now(), Date.now()); const as = 'qowdi=kimkey';
  assert.deepEqual(await api('GET', 'tasks', undefined, 200, as), []); assert.deepEqual(await api('GET', 'team', undefined, 200, as), []); await api('GET', `agents/${made.Ola.id}/files`, undefined, 404, as); const k = (await board()).cards[0]; await api('GET', `board/cards/${k.id}`, undefined, 404, as); await api('POST', `goals/${(await tasks())[0].id}/stop`, {}, 404, as); await api('GET', `team/${(await talks())[0].id}`, undefined, 404, as);
});

test('the order and the folders of agents stay, and a wrong list changes nothing', async () => {
  const look = async () => { const m = await api('GET', 'me'); return [m.folders, m.agents.map((a) => [a.id, a.folder])]; }; const [, was] = await look(); const ids = was.map((x) => x[0]); const turned = [...ids].reverse();
  await api('PUT', 'agents/order', { folders: [{ id: 'f1', name: ' Work ' }, { id: 'f2', name: 'Home' }], agents: turned.map((id, i) => ({ id, folder: i ? 'gone' : 'f2' })) });
  let [folders, list] = await look(); assert.deepEqual(folders, [{ id: 'f1', name: 'Work' }, { id: 'f2', name: 'Home' }]); assert.deepEqual(list.map((x) => x[0]), turned); assert.equal(list[0][1], 'f2'); assert.ok(list.slice(1).every((x) => x[1] === ''));
  for (const bad of [{}, { folders: [{ id: '../x', name: 'A' }], agents: [] }, { folders: [{ id: 'a', name: ' ' }], agents: [] }, { folders: [{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }], agents: [] }, { folders: Array.from({ length: 51 }, (_, i) => ({ id: `f${i}`, name: 'x' })), agents: [] }]) await api('PUT', 'agents/order', bad, 400);
  assert.deepEqual(await look(), [folders, list]); const fresh = await newAgent('Last'); [, list] = await look(); assert.equal(list.at(-1)[0], fresh.id);
  await api('PUT', 'agents/order', { folders: [], agents: [{ id: 'nobody' }, { id: ids[0] }] }); [folders, list] = await look(); assert.deepEqual(folders, []); assert.equal(list[0][0], ids[0]); assert.equal(list.length, ids.length + 1); assert.ok(list.every((x) => x[1] === ''));
});
test('only the owner gives an agent the whole computer, and off is off at once', async () => {
  const a = await newAgent('Sara', { trust: 'ask', server: 1 }); const path = `agents/${a.id}/server`; const on = async () => (await agents()).find((x) => x.id === a.id).server; assert.equal(await on(), false); const far = realpathSync(mkdtempSync(join(tmpdir(), 'qowdi-far-'))); const note = join(far, 'note.txt');
  try {
    await api('POST', path, { on: true }, 400); await api('POST', path, { on: 1, sure: true }, 400); await api('PATCH', `agents/${a.id}`, { server: 1 }); assert.equal(await on(), false); await api('POST', `${path}/ask`, {}, 400); await api('POST', path, { on: true, sure: true }, 401, 'x=y');
    assert.ok([401, 403, 404].includes((await fetch(`${B}/v1/${path}`, { method: 'POST', body: '{"on":true,"sure":true}' })).status));
    // Without it: a file elsewhere is out of reach, and a command asks.
    const t = await chat(a); await say(t, TOOL('read_file', { path: join(home, 'config.json') })); assert.ok(!JSON.stringify(call(await answer(t.id))).includes('lanPort')); await say(t, TOOL('run_command', { command: 'touch no.txt', purpose: 'try' })); await api('POST', `approvals/${(await question(t.id)).id}`, { answer: 'no' }); await answer(t.id); assert.ok(!requests.at(-1).tools.some((x) => x.function.name.startsWith('desktop_')));
    await api('POST', path, { on: true, sure: true }); assert.equal(await on(), true); assert.ok(db("SELECT 1 FROM audit WHERE tool='server_setting' AND title LIKE 'Turned on%'").length);
    const u = await chat(a); assert.equal((await use(u, 'write_file', { path: note, content: 'far away' })).status, 'done'); assert.match((await use(u, 'read_file', { path: note })).result, /far away/); assert.match((await use(u, 'run_command', { command: `cat ${note} && echo more >> ${note}; cat ${note}`, purpose: 'try' })).result, /more/);
    assert.match((await use(u, 'read_file', { path: join(home, 'config.json') })).result, /Leave it alone/); assert.match(JSON.stringify(requests.at(-1).messages[0]), /gave you server access/); assert.equal(requests.at(-1).tools.some((x) => x.function.name === 'desktop_look'), process.platform === 'darwin');
    // An agent it makes does not get it, and nobody else has it.
    const k = await chat(made.Kuba); assert.match((await use(k, 'write_file', { path: join(far, 'kuba.txt'), content: 'x' })).result, /outside/); assert.ok(!existsSync(join(far, 'kuba.txt')));
    // A teammate without it is no helper to it, and it is none to a teammate without it.
    await say(k, TOOL('message_teammate', { to: 'Sara', text: CALL('write_file', { path: join(far, 'around.txt'), content: 'x' }), title: 'Around it' })); const g = await until(async () => { const d = await see(k.id); const q = d.approvals[0]; if (q) await api('POST', `approvals/${q.id}`, { answer: 'once' }); return (await tasks()).find((x) => x.title === 'Around it' && x.status === 'done'); }, 'the teammate'); assert.ok(g); assert.ok(!existsSync(join(far, 'around.txt')));
    // What came by mail, or is an automation, never has it. A task of the user does.
    await say(u, TOOL('start_task', { title: 'Far task', task: CALL('write_file', { path: join(far, 'task.txt'), content: 'x' }) })); await task('Far task', 'done'); assert.ok(existsSync(join(far, 'task.txt')));
    const w = new DatabaseSync(join(home, 'qowdi.db')); const m = await chat(a); w.exec('PRAGMA busy_timeout=3000'); w.prepare("UPDATE threads SET origin='mail' WHERE id=?").run(m.id); w.close(); await say(m, TOOL('write_file', { path: join(far, 'mail.txt'), content: 'x' })); await until(async () => { const d = await see(m.id); const q = d.approvals[0]; if (q) await api('POST', `approvals/${q.id}`, { answer: 'once' }); return !d.thread.busy && d.messages.at(-1)?.role === 'assistant' && !d.messages.at(-1).running; }, 'the mail'); assert.ok(!existsSync(join(far, 'mail.txt'))); assert.match(call((await see(m.id)).messages.at(-1)).result, /outside/);
    await api('POST', path, { on: false }); await say(u, TOOL('write_file', { path: join(far, 'late.txt'), content: 'x' })); await until(async () => { const d = await see(u.id); const q = d.approvals[0]; if (q) await api('POST', `approvals/${q.id}`, { answer: 'once' }); return !d.thread.busy && d.messages.at(-1)?.role === 'assistant' && !d.messages.at(-1).running; }, 'the last'); assert.ok(!existsSync(join(far, 'late.txt'))); assert.match(call((await see(u.id)).messages.at(-1)).result, /outside/);
  } finally { rmSync(far, { recursive: true, force: true }); }
});
