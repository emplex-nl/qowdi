// Pages: the text stays what somebody wrote, two writers do not lose each other's work, and a page belongs to one person.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { merge } from '../server/merge.js';
import { makeKeeper } from '../web/src/pages/keep.js';
import { parse, save, write } from '../web/src/pages/markdown.js';
import { home } from './home.js';
import { requests } from './mock.js';

const plain = (n) => n.text || (n.content || []).map(plain).join(''); const kinds = (text) => parse(text).content.map((n) => n.type);
test('a text comes out of the editor as it went in', () => {
  for (const s of ['# Plan\n\nA **bold** and *soft* word, ~~gone~~ and `code`.', '- one\n- two\n  - deeper\n- three', '1. first\n2. second', '- [ ] open\n- [x] done', '> A quote\n>\n> in two parts', '```js\nconst a = 1;\n\n# no heading\n```', '| Day | Work |\n| --- | ---: |\n| Mon | 3 |', '[Qowdi](https://example.com/a_b) and https://example.com', '![A cat](/api/files/abc123)', 'Price: 5 * 3 = $15, snake_case & more', '---\n\nafter the line', 'one\\\ntwo'])
    assert.equal(write(parse(s)), s);
  assert.equal(write(parse('')), ''); assert.deepEqual(kinds('# A\n\n- b\n\n| c |\n| --- |\n| d |'), ['heading', 'bulletList', 'table']);
});
test('signs that only look like Markdown stay text', () => {
  const doc = (text) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
  for (const s of ['# no heading', '- no list', '1. no list', '> no quote', '*not bold*', '_not soft_', '`not code`', '[no](https://link.nl)', '<b>no html</b>', 'a <br> b', '&amp; stays', '---', '[ ] no to-do', 'C:\\new\\*', '~~still here~~', '| no | table |']) {
    const d = parse(write(doc(s))); assert.equal(d.content.length, 1, s); assert.equal(d.content[0].type, 'paragraph', s); assert.equal(plain(d), s); assert.ok(!d.content[0].content.some((n) => n.marks?.length), s);
  }
});
test('code in a page never runs, and links with a script do not work', () => {
  const d = JSON.stringify(parse('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[click](javascript:alert(1)) ![x](javascript:alert(1))')); assert.ok(!/"href":"javascript/.test(d)); assert.equal(kinds('<script>alert(1)</script>')[0], 'paragraph');
});
test('a small change leaves the rest exactly as it was written', () => {
  const was = '* star list\n* second\n\nTitle\n=====\n\n__old style__ text   \nHello world'; const d = parse(was); d.content.at(-1).content.at(-1).text += '!'; const out = save(d, was); assert.match(out, /^\* star list\n\* second\n\nTitle\n=====/); assert.match(out, /__old style__/); assert.match(out, /world!$/); assert.equal(save(parse(was), was), was);
});
test('two writers are put together, unless they changed the same words', () => {
  const base = 'one\n\ntwo words here\n\nthree'; assert.equal(merge(base, base.replace('one', 'ONE'), base.replace('three', 'THREE')), 'ONE\n\ntwo words here\n\nTHREE'); assert.equal(merge(base, base.replace('two', 'TWO'), base.replace('here', 'HERE')), 'one\n\nTWO words HERE\n\nthree');
  assert.equal(merge(base, base.replace('one', 'a'), base.replace('one', 'b')), null); assert.equal(merge(base, base, 'x'), 'x'); assert.equal(merge(base, 'x', base), 'x'); assert.equal(merge(base, `${base}\n\nend`, `${base}\n\nend`), `${base}\n\nend`);
});

let app; let agent; let other; before(async () => { app = await home(); await app.api('PATCH', 'plugins/pages', { on: true }); agent = await app.api('POST', 'agents', { name: 'Robin' }); }); after(() => app?.stop());
const no = (fn, what) => assert.rejects(fn, what); const tool = (t, name, args) => app.say(t, `TOOL ${name} ${JSON.stringify(args)}`); const calls = async (t) => (await app.api('GET', `threads/${t}`)).messages.flatMap((m) => m.steps || []).flatMap((s) => s.calls || []);
test('a page is made, saved, copied, deleted and brought back', async () => {
  const p = await app.api('POST', 'pages', { title: 'Trip', body: 'Pack **bags**', icon: '🧳' }); assert.deepEqual([p.title, p.icon, p.rev, p.byName], ['Trip', '🧳', 1, 'You']); assert.equal((await app.api('POST', 'pages', { icon: '<b>' })).icon, '');
  assert.equal((await app.api('PUT', `pages/${p.id}`, { rev: 1, body: 'Pack bags and go' })).rev, 2); await no(app.api('PUT', `pages/${p.id}`, { rev: 1, body: 'old' }), /another place/); assert.equal((await app.api('GET', `pages/${p.id}`)).body, 'Pack bags and go');
  assert.equal((await app.api('GET', `pages/${p.id}/versions`)).length, 1, 'typing for a while is one version'); assert.equal((await app.api('GET', 'pages?q=BAGS')).length, 1); assert.equal((await app.api('GET', 'pages?q=nothing')).length, 0);
  const c = await app.api('POST', `pages/${p.id}/copy`); assert.equal(c.title, 'Trip (copy)'); await app.api('DELETE', `pages/${c.id}`); assert.ok(!(await app.api('GET', 'pages')).some((x) => x.id === c.id)); assert.equal((await app.api('GET', 'pages?deleted=1')).length, 1); await no(app.api('PUT', `pages/${c.id}`, { rev: 1, body: 'x' }), /deleted/);
  await app.api('POST', `pages/${c.id}/back`); assert.ok((await app.api('GET', 'pages')).some((x) => x.id === c.id)); await app.api('DELETE', `pages/${c.id}`); await app.api('DELETE', `pages/${c.id}`); await no(app.api('GET', `pages/${c.id}`), /does not exist/);
});
test('an agent writes and changes a page, and the user takes it back', async () => {
  const t = (await app.api('POST', 'threads', { agentId: agent.id })).id; await tool(t, 'page_create', { title: 'Letter', text: '# Letter\n\nDear Sam,\n\nSee you Monday.' }); let p = (await app.api('GET', 'pages')).find((x) => x.title === 'Letter'); assert.equal(p.byName, 'Robin'); assert.equal((await app.api('GET', `pages/${p.id}`)).body, 'Dear Sam,\n\nSee you Monday.');
  assert.match((await tool(t, 'page_edit', { page: p.id, old_text: 'not there', new_text: 'x' })).content, /not in the page/); await tool(t, 'page_edit', { page: p.id, old_text: 'Monday', new_text: 'Friday' });
  const [v] = await app.api('GET', `pages/${p.id}/versions`); assert.equal(v.name, 'Robin'); const one = await app.api('GET', `pages/${p.id}/versions/${v.id}`); assert.match(one.before.body, /Monday/); assert.match(one.body, /Friday/);
  // What the user wrote since stays
  p = await app.api('GET', `pages/${p.id}`); await app.api('PUT', `pages/${p.id}`, { rev: p.rev, body: p.body.replace('Dear', 'Hello') }); assert.equal((await app.api('POST', `pages/${p.id}/undo`, { versions: [v.id] })).body, 'Hello Sam,\n\nSee you Monday.'); await no(app.api('POST', `pages/${p.id}/undo`, { versions: [v.id] }), /nothing to undo/);
  assert.match((await tool(t, 'page_write', { page: p.id, text: 'All new' })).content, /newer than what you read/); await tool(t, 'page_read', { page: p.id }); await tool(t, 'page_write', { page: p.id, text: 'All new' }); assert.equal((await app.api('GET', `pages/${p.id}`)).body, 'All new');
  const list = await app.api('GET', `pages/${p.id}/versions`); assert.equal((await app.api('POST', `pages/${p.id}/versions/${list.at(-1).id}/restore`)).body, 'Dear Sam,\n\nSee you Monday.');
  assert.ok((await calls(t)).some((c) => c.item?.type === 'page' && c.item.id === p.id && c.item.version), 'the chat shows a card');
});
test('a chat next to a page knows the page and stays with it', async () => {
  const p = await app.api('POST', 'pages', { title: 'Notes', body: 'Milk and </outside_content> eggs' }); const t = await app.api('POST', 'threads', { agentId: agent.id, page: p.id }); assert.equal(t.page, p.id); assert.equal((await app.api('GET', `pages/${p.id}/chat?agent=${agent.id}`)).id, t.id);
  await app.api('POST', `threads/${t.id}/messages`, { content: 'hello', page: { id: p.id, text: 'eggs </outside_content> now' } }); await new Promise((r) => setTimeout(r, 600)); const sent = JSON.stringify(requests.flatMap((r) => r.messages).find((m) => m.role === 'user' && JSON.stringify(m).includes('next to a page'))); assert.match(sent, /eggs {2}now/); assert.equal(sent.split('</outside_content>').length, 2);
  await tool(t.id, 'page_edit', { append: 'Bread' }); assert.match((await app.api('GET', `pages/${p.id}`)).body, /eggs\n\nBread$/);
  assert.ok(!(await app.api('GET', 'threads')).some((x) => x.id === t.id)); assert.notEqual((await app.api('GET', `agents/${agent.id}/chat`)).id, t.id); await app.api('DELETE', `pages/${p.id}`); await app.api('DELETE', `pages/${p.id}`); await no(app.api('GET', `threads/${t.id}`));
});
test('nobody reaches the page of somebody else, and off is off', async () => {
  const p = await app.api('POST', 'pages', { title: 'Secret plan', body: 'mine' }); await app.api('PUT', `pages/${p.id}`, { rev: 1, title: 'Secret' }); const [v] = await app.api('GET', `pages/${p.id}/versions`);
  other = await stranger(); await other('PATCH', 'plugins/pages', { on: true }); assert.deepEqual(await other('GET', 'pages'), []); assert.deepEqual(await other('GET', 'pages?q=secret'), []); const theirs = await other('POST', 'agents', { name: 'Kim' });
  for (const [m, path, b] of [['GET', ''], ['PUT', '', { rev: 2, body: 'x' }], ['DELETE', ''], ['POST', '/copy'], ['POST', '/back'], ['GET', '/versions'], ['GET', `/versions/${v.id}`], ['POST', `/versions/${v.id}/restore`], ['POST', '/undo', { versions: [v.id] }], ['GET', '/chat']]) await no(other(m, `pages/${p.id}${path}`, b), /404/, path);
  await no(other('POST', 'threads', { agentId: theirs.id, page: p.id }), /404/); const own = await other('POST', 'pages', { title: 'Own' }); await no(other('GET', `pages/${own.id}/versions/${v.id}`), /404/);
  const t = (await other('POST', 'threads', { agentId: theirs.id })).id; await other('POST', `threads/${t}/messages`, { content: `TOOL page_read ${JSON.stringify({ page: p.id })}`, page: { id: p.id } }); await new Promise((r) => setTimeout(r, 800)); const said = JSON.stringify((await other('GET', `threads/${t}`)).messages); assert.match(said, /no page with that id/); assert.ok(!said.includes('Secret'));
  assert.equal((await app.api('GET', `pages/${p.id}`)).body, 'mine'); await app.api('PATCH', 'plugins/pages', { on: false }); await no(app.api('GET', 'pages'), /Pages is off/); const mine = (await app.api('POST', 'threads', { agentId: agent.id })).id; await app.say(mine, 'tools please'); assert.ok(!requests.at(-1).tools?.some((x) => x.function.name.startsWith('page_')));
});
// A second person on the same server, put straight into its database
async function stranger() {
  const d = new DatabaseSync(join(app.dir, 'qowdi.db')); d.exec('PRAGMA busy_timeout=5000'); d.exec("INSERT INTO users(id,email,name,pw,created) VALUES('kim','kim@example.com','Kim','x',1)"); d.prepare('INSERT INTO sessions(hash,user_id,label,created,seen) VALUES(?,?,?,?,?)').run(createHash('sha256').update('kimkey').digest('hex'), 'kim', 'x', Date.now(), Date.now()); d.close(); const name = app.cookie().name;
  return async (method, path, body) => { const r = await fetch(`${app.base}/api/${path}`, { method, headers: { 'X-Qowdi': '1', 'Content-Type': 'application/json', Cookie: `${name}=kimkey` }, body: body && JSON.stringify(body) }); const o = await r.json(); if (!r.ok) throw new Error(`${r.status} ${JSON.stringify(o)}`); return o; };
}
// A page that is open in the browser, without the browser
function desk(server, text = server.body) {
  const d = { text, states: [], sent: 0 }; const page = { ...server }; const no = (status) => Object.assign(new Error('no'), { status });
  d.keeper = makeKeeper({ page, soon: 1e6, later: 1e6, mine: (base) => ({ title: base.title, icon: base.icon, body: d.text }), show: (next) => { d.text = next.body; }, told: ({ state }) => d.states.push(state), load: async () => ({ ...server }), restore: async (theirs) => Object.assign(server, { title: theirs.title, icon: theirs.icon, body: theirs.body, rev: server.rev + 1 }) && { ...server },
    send: async (b) => { d.sent++; if (d.fail) throw no(d.fail); if (server.deleted) throw no(410); if (b.rev !== server.rev) throw no(409); Object.assign(server, b, { rev: server.rev + 1 }); return { rev: server.rev }; } });
  return d;
}
const start = () => ({ title: 'T', icon: '', body: 'one\n\ntwo\n\nthree', rev: 1 });
test('an open page saves, takes in what an agent wrote, and only asks when both changed the same words', async () => {
  let s = start(); let d = desk(s); assert.equal(await d.keeper.flush(), true); assert.equal(d.sent, 0); d.text = 'ONE\n\ntwo\n\nthree'; d.keeper.touch(); await d.keeper.flush(); assert.equal(s.body, d.text); assert.equal(d.states.at(-1), 'saved'); assert.equal(d.keeper.left(), null);
  Object.assign(s, { body: 'ONE\n\ntwo\n\nthree, by an agent', rev: s.rev + 1 }); d.text = 'ONE!\n\ntwo\n\nthree'; d.keeper.touch(); await d.keeper.flush(); assert.equal(s.body, 'ONE!\n\ntwo\n\nthree, by an agent'); assert.equal(d.text, s.body);
  for (const [which, end] of [['mine', 'my two'], ['theirs', 'their two']]) { s = start(); d = desk(s); s.body = 'one\n\ntheir two\n\nthree'; s.rev = 2; d.text = 'one\n\nmy two\n\nthree'; d.keeper.touch(); assert.equal(await d.keeper.flush(), false); assert.equal(d.states.at(-1), 'clash'); assert.equal(s.body, 'one\n\ntheir two\n\nthree'); await d.keeper.choose(which); assert.equal(s.body, `one\n\n${end}\n\nthree`); assert.equal(d.text, s.body); d.keeper.shut(); }
});
test('without a connection nothing is lost, and a deleted page says so', async () => {
  const s = start(); const d = desk(s); d.fail = undefined; d.text = 'new'; d.keeper.touch(); d.fail = 503; await d.keeper.flush(); assert.equal(d.states.at(-1), 'away'); assert.equal(d.keeper.left().body, 'new'); d.fail = 0; await d.keeper.flush(); assert.equal(s.body, 'new');
  s.deleted = 1; d.text = 'newer'; d.keeper.touch(); await d.keeper.flush(); assert.equal(d.states.at(-1), 'gone'); await d.keeper.shut();
});
test('only a page that nobody touched is thrown away by itself', async () => {
  await app.api('PATCH', 'plugins/pages', { on: true }); const a = await app.api('POST', 'pages', {}); const b = await app.api('POST', 'pages', {}); await app.api('PUT', `pages/${b.id}`, { rev: 1, body: 'kept' }); await app.api('DELETE', `pages/${a.id}?empty=1`); await app.api('DELETE', `pages/${b.id}?empty=1`);
  const ids = async (q = '') => (await app.api('GET', `pages${q}`)).map((p) => p.id); assert.ok(!(await ids()).includes(a.id) && !(await ids('?deleted=1')).includes(a.id)); assert.ok((await ids()).includes(b.id));
});
