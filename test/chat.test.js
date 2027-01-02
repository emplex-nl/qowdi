import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { home } from './home.js';

let q; before(async () => { q = await home(); }); after(() => q.stop());
const news = async (id) => { const l = await q.api('GET', 'news'); return id ? l.find((x) => x.id === id)?.state : l; }; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, want) => { for (let i = 0; i < 200; i++) { const v = await f(); if (v === want) return; await wait(25); } assert.equal(await f(), want, q.log()); };
const chat = (b = {}) => q.api('POST', 'threads', { kind: 'chat', ...b });

test('an answer is news until somebody has seen it, and a mistake says so', async () => {
  const a = await q.api('POST', 'agents', { name: 'Robin' }); const t = await chat({ agentId: a.id }); assert.equal(await news(t.id), undefined);
  await q.api('POST', `threads/${t.id}/messages`, { content: 'SLOW' }); await until(() => news(t.id), 'working'); await until(() => news(t.id), 'reply');
  const [x] = await news(); assert.equal(x.agentId, a.id); assert.equal(x.kind, 'chat');
  await q.api('POST', `threads/${t.id}/seen`); assert.equal(await news(t.id), undefined);
  const bad = await chat(); await q.say(bad.id, 'BREAK'); assert.equal(await news(bad.id), 'failed'); assert.equal((await news()).find((x) => x.id === bad.id).agentId, '');
  await q.api('POST', `threads/${t.id}/messages`, { content: 'SLOW' }); await until(() => news(t.id), 'working'); await q.api('POST', `threads/${t.id}/stop`); await until(() => news(t.id), undefined);
  await assert.rejects(q.api('POST', 'threads/nothing/seen'), /does not exist/);
});
test('a question waits at its chat, and a long task counts as work of the agent', async () => {
  const a = await q.api('POST', 'agents', { name: 'Vera' }); const key = await q.api('POST', `agents/${a.id}/vault`, { kind: 'secret', name: 'Key', site: 'api.example.com', value: 'sk-not-a-real-one' }); const t = await chat({ agentId: a.id });
  await q.api('POST', `threads/${t.id}/messages`, { content: `TOOL vault_request ${JSON.stringify({ id: key.id, url: 'https://api.example.com/' })}` });
  await until(() => news(t.id), 'needs'); await q.api('POST', `threads/${t.id}/seen`); assert.equal(await news(t.id), 'needs', 'looking is not answering');
  const { approvals: [ask] } = await q.api('GET', `threads/${t.id}`); await q.api('POST', `approvals/${ask.id}`, { answer: 'no' }); await until(() => news(t.id), 'reply');
  await q.api('POST', 'goals', { agentId: a.id, title: 'Long read', task: 'SLOW' }); const goal = async () => (await news()).find((x) => x.kind === 'goal' && x.agentId === a.id)?.state; await until(goal, 'working'); await until(goal, undefined);
});
test('context and details: what fills a chat, what answers took, and notes that lose no message', async () => {
  const a = await q.api('POST', 'agents', { name: 'Otto' }); const t = await chat({ agentId: a.id }); const look = (id = t.id) => q.api('GET', `threads/${id}/context`);
  await q.say(t.id, 'Hello there'); await assert.rejects(look(), /Plugins first/); await q.api('PATCH', 'plugins/context', { on: true });
  let d = await look(); const part = (k) => d.parts.find((p) => p.id === k)?.tokens || 0; assert.equal(d.counted, null, 'ten tokens for all of that can not be right'); assert.ok(part('instructions') > 300 && part('tools') > 300); assert.ok(!part('files') && !part('notes')); assert.equal(d.used, d.parts.reduce((n, p) => n + p.tokens, 0)); assert.equal(d.limit, 90_000);
  const before = part('conversation'); await q.say(t.id, `COUNTED ${'word '.repeat(4000)}`); d = await look(); assert.ok(d.counted > 1000); assert.ok(part('conversation') > before + 3000);
  await q.say(t.id, 'TOOL weather {"city":"Delft"}'); d = await look(); const [last] = d.answers; assert.equal(last.ask.slice(0, 15), 'TOOL weather {"'); assert.equal(last.tools.length, 1); assert.ok(last.ms >= 0 && last.out === 10 && last.in === 20); assert.equal(Math.round(d.totals.cost * 1000), 7, 'four times the model, three times the second look'); assert.equal(d.totals.answers, 3);
  assert.equal(d.canTidy, true); const all = (await q.api('GET', `threads/${t.id}`)).messages.length; await q.api('POST', `threads/${t.id}/context/notes`); d = await look(); assert.ok(d.notes.length > 5 && part('notes')); assert.equal(d.canTidy, false); assert.equal((await q.api('GET', `threads/${t.id}`)).messages.length, all, 'every message stays');
  await assert.rejects(q.api('POST', `threads/${t.id}/context/notes`), /still short/); await assert.rejects(look('nothing'), /does not exist/);
});
test('a partner tells itself how full it is, and waiting for you is not its time', async () => {
  await q.api('PATCH', 'settings', { partner: 'codex' }); const t = await chat(); const look = () => q.api('GET', `threads/${t.id}/context`);
  let d = await look(); assert.equal(d.partner, true); assert.equal(d.used, null); assert.equal(d.asked, false); await q.say(t.id, 'Hi'); d = await look(); assert.equal(d.used, null); assert.equal(d.asked, true); assert.equal(d.answers[0].in, null);
  await q.say(t.id, 'FULL'); d = await look(); assert.deepEqual([d.used, d.limit, d.spent, d.engine], [42_000, 200_000, 0.42, 'codex']); await assert.rejects(q.api('POST', `threads/${t.id}/context/notes`), /own memory/);
  await q.api('POST', `threads/${t.id}/messages`, { content: 'RUN' }); await until(() => news(t.id), 'needs'); await wait(1200); const { approvals: [ask] } = await q.api('GET', `threads/${t.id}`); await q.api('POST', `approvals/${ask.id}`, { answer: 'once' }); await until(async () => !(await q.api('GET', `threads/${t.id}`)).messages.at(-1).running, true);
  d = await look(); assert.ok(d.answers[0].tools[0].ms < 1000, `${d.answers[0].tools[0].ms}`); assert.ok(d.answers[0].ms < 1100, `${d.answers[0].ms}`); await q.api('PATCH', 'settings', { partner: '' });
});
test('agents only hear about diagrams when the plugin is on', async () => {
  const told = async () => { await q.api('PATCH', 'plugins/context', { on: true }); const t = await chat(); await q.say(t.id, 'Hi'); return (await q.api('GET', `threads/${t.id}/context`)).parts.find((p) => p.id === 'instructions').tokens; };
  const off = await told(); await q.api('PATCH', 'plugins/mermaid', { on: true }); assert.ok(await told() > off + 20); await q.api('PATCH', 'plugins/mermaid', { on: false });
});
