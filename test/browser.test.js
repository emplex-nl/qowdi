// The browser panel with real pages on this computer: typing, tabs, links, the fence, and who may see what.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

const home = mkdtempSync(join(tmpdir(), 'qowdi-browser-')); process.env.QOWDI_HOME = home; symlinkSync(join(homedir(), '.qowdi', 'browsers'), join(home, 'browsers'));
const { browserInstalled, door, act, isOpen, closeBrowser } = await import('../server/browser.js'); const { tabsApi, closeAll, sleepNow, userTab, readUserTab } = await import('../server/tabs.js'); const { insert, now } = await import('../server/db.js'); const { proxyFor, checkUrl } = await import('../server/net.js');
const { linkOf } = await import('../web/src/links.js');
const skip = !browserInstalled() && 'Chromium is not installed';
const PAGES = {
  '/': '<title>Front</title><h1>Front</h1><a id=go href="/next" style="position:absolute;left:20px;top:100px;width:200px;height:40px">Next</a><a href="/next" target=_blank rel=noopener style="position:absolute;left:20px;top:160px;width:200px;height:40px">New</a>',
  '/next': '<title>Next page</title><h1>Next</h1>',
  '/form': '<title>Form</title><style>*{margin:0}input,textarea,select{position:absolute;left:10px;width:300px;height:30px}</style><input id=a style="top:10px"><input id=b style="top:60px" type=password><textarea id=c style="top:110px"></textarea><select id=d style="top:160px"><option>One<option>Two<option>Three</select><button style="position:absolute;top:210px;left:10px;width:100px;height:30px" onclick="document.title=confirm(\'Sure?\')?\'yes\':\'no\'">Ask</button><script>window.keys=[];addEventListener("keydown",e=>keys.push(e.key));setInterval(()=>{},50)</script>',
  '/agent': '<title>Work</title><button onclick="document.title=\'done\'">Finish</button>',
  '/popup': '<title>Pops</title><script>open("/next")</script>',
  '/away': ['302', 'http://127.0.0.1:1/'],
  '/file': ['file'],
};
const site = createServer((q, r) => { const p = PAGES[q.url]; if (p?.[0] === '302') return r.writeHead(302, { Location: p[1] }).end(); if (p?.[0] === 'file') return r.writeHead(200, { 'Content-Disposition': 'attachment; filename=a.zip', 'Content-Type': 'application/zip' }).end('zip'); r.writeHead(p ? 200 : 404, { 'Content-Type': 'text/html' }).end(`<!doctype html>${p || ''}`); });
await new Promise((ok) => site.listen(0, '127.0.0.1', ok)); const at = `127.0.0.1:${site.address().port}`; const url = (p) => `http://${at}${p}`;
const proxy = await proxyFor(at); door.proxy = async () => proxy.url; door.check = async (u) => { try { if (new URL(u).host === at && /^http:/.test(u)) return new URL(u).href; } catch { /* the real check says it */ } return checkUrl(u); };
after(async () => { await closeAll(); proxy.close(); site.close(); rmSync(home, { recursive: true, force: true }); });

const t0 = now(); const user = (id) => { insert('users', { id, name: id, email: `${id}@example.com`, pw: '', created: t0 }); insert('sessions', { hash: `h-${id}`, user_id: id, created: t0, seen: t0, label: '' }); return { id, hash: `h-${id}` }; }; const sam = user('sam'); const kim = user('kim');
const agent = (id, user_id, plain = 0) => { const a = { id, user_id, name: id, created: t0, plain }; insert('agents', a); return a; }; const ada = agent('ada', 'sam'); const samPlain = agent('sam-plain', 'sam', 1); const kimPlain = agent('kim-plain', 'kim', 1);
async function api(key, params = {}, { body, query = {}, as = sam } = {}) {
  let out; const ac = new AbortController(); await tabsApi[key]({ params, user: as, signal: ac.signal, query: new URLSearchParams(query), json: async () => body, send: (s, d) => { out = d; }, bytes: (b) => { const n = b.readUInt32BE(0); out = { ...JSON.parse(b.subarray(4, 4 + n)), jpeg: b.subarray(4 + n) }; } }); return out;
}
const link = (a, u, more) => api('POST /api/browser/:id/tabs', { id: a.id }, { body: { url: u }, ...more }); const tabs = (a, more) => api('GET /api/browser/:id/tabs', { id: a.id }, more);
const view = (a, tab, q = {}, more) => api('GET /api/browser/:id/view', { id: a.id }, { query: { tab, v: 'one', w: 700, h: 600, dpr: 1, ...q }, ...more });
let n = 0; const send = (a, tab, events, more = {}) => api('POST /api/browser/:id/input', { id: a.id }, { body: { tab, v: 'one', n: ++n, events, ...more } });
// Looks until the page is as expected, the way the panel does
async function until(a, tab, ok, q) { let s = {}; const end = Date.now() + 15_000; while (Date.now() < end) { s = await view(a, tab, { of: s.of || '', after: s.rev || 0, ...q }); if (ok(s)) return s; } throw new Error(`Timed out at ${JSON.stringify({ ...s, jpeg: s.jpeg?.length })}`); }
const size = (b) => { let i = 2; while (b[i + 1] < 0xc0 || b[i + 1] > 0xc3) i += 2 + b.readUInt16BE(i + 2); return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; };
const click = (x, y) => [{ t: 'down', x, y }, { t: 'up', x, y }]; const all = { t: 'key', k: 'a', m: [process.platform === 'darwin' ? 'Meta' : 'Control'], mac: process.platform === 'darwin' };
const value = async (a, tab) => { await send(a, tab, [all]); return (await send(a, tab, [{ t: 'copy' }])).copied; };

test('a link opens in a tab of your own, laid out for the panel and sharp', { skip, timeout: 60_000 }, async () => {
  const { id } = await link(samPlain, url('/')); const s = await until(samPlain, id, (x) => x.title === 'Front' && x.jpeg.length, { dpr: 2 }); assert.deepEqual([s.w, s.h], [700, 600]);
  await until(samPlain, id, (x) => x.jpeg.length && size(x.jpeg)[0] === 1400, { dpr: 2 }); await until(samPlain, id, (x) => x.jpeg.length && size(x.jpeg)[0] === 1000, { dpr: 2, w: 500 });
  assert.equal((await link(samPlain, url('/'))).id, id); assert.deepEqual((await tabs(samPlain)).tabs.map((t) => t.url), [url('/')]);
  await send(samPlain, id, click(60, 120)); const there = await until(samPlain, id, (x) => x.title === 'Next page'); assert.ok(there.back); await send(samPlain, id, [{ t: 'back' }]); const again = await until(samPlain, id, (x) => x.title === 'Front' && x.forward); assert.ok(!again.back);
});
test('typing keeps every letter in order, with accents, paste, keys and a password that stays put', { skip, timeout: 60_000 }, async () => {
  const { id } = await link(samPlain, url('/form')); await until(samPlain, id, (x) => x.fields.length >= 3); await send(samPlain, id, click(50, 25)); const text = 'The quick brown fox jumps over the lazy dog 0123456789 '.repeat(4);
  await Promise.all([...text].map((s) => send(samPlain, id, [{ t: 'text', s }]))); assert.equal(await value(samPlain, id), text);
  await send(samPlain, id, [all, { t: 'text', s: 'Zażółć gęślą jaźń é ü ñ 日本' }]); assert.equal(await value(samPlain, id), 'Zażółć gęślą jaźń é ü ñ 日本');
  await send(samPlain, id, [all, { t: 'ime', s: 'に' }, { t: 'ime', s: 'にほ' }, { t: 'said', s: '日本' }]); assert.equal(await value(samPlain, id), '日本');
  await send(samPlain, id, [all, { t: 'text', s: 'abc' }]); const batch = { n: ++n, events: [{ t: 'text', s: 'd' }] }; await Promise.all([0, 1].map(() => api('POST /api/browser/:id/input', { id: samPlain.id }, { body: { tab: id, v: 'one', ...batch } }))); assert.equal(await value(samPlain, id), 'abcd');
  await send(samPlain, id, [{ t: 'key', k: 'End' }, { t: 'key', k: 'Backspace' }, { t: 'key', k: 'Tab' }, { t: 'text', s: 'secret' }]); assert.equal(await value(samPlain, id), ''); await until(samPlain, id, (x) => x.focus === 'password');
  await send(samPlain, id, [...click(50, 125), { t: 'paste', s: 'one\ntwo' }, { t: 'key', k: 'Enter' }, { t: 'text', s: 'three' }]); await send(samPlain, id, [all]); assert.equal((await send(samPlain, id, [{ t: 'cut' }])).copied, 'one\ntwo\nthree'); assert.equal(await value(samPlain, id), '');
  const list = (await send(samPlain, id, click(50, 175))).choose; assert.deepEqual(list.options.map((o) => o[0]), ['One', 'Two', 'Three']); await send(samPlain, id, [{ t: 'choose', i: 2 }]); assert.equal((await send(samPlain, id, click(50, 175))).choose.at, 2);
  // A question of the page waits for you
  const asked = send(samPlain, id, click(50, 225)); const q = await until(samPlain, id, (x) => x.ask); assert.equal(q.ask.text, 'Sure?'); await send(samPlain, id, [{ t: 'answer', yes: true }]); await asked; await until(samPlain, id, (x) => x.title === 'yes' && !x.ask);
});
test('new windows become a tab, only when you asked for them, and there is an end to it', { skip, timeout: 60_000 }, async () => {
  const { id } = await link(samPlain, url('/')); await until(samPlain, id, (x) => x.title === 'Front'); await send(samPlain, id, click(60, 180)); const s = await until(samPlain, id, (x) => x.next); await until(samPlain, s.next, (x) => x.title === 'Next page'); assert.ok((await tabs(samPlain)).tabs.some((t) => t.id === s.next));
  const was = (await tabs(samPlain)).tabs.length; const p = await link(samPlain, url('/popup')); await until(samPlain, p.id, (x) => x.title === 'Pops'); await new Promise((r) => setTimeout(r, 500)); assert.equal((await tabs(samPlain)).tabs.length, was + 1);
  for (let i = 0; i < 9; i++) await link(samPlain, url(`/?${i}`)); assert.equal((await tabs(samPlain)).tabs.length, 8);
  const last = (await tabs(samPlain)).tabs.at(-1).id; await api('DELETE /api/browser/:id/tabs/:tab', { id: samPlain.id, tab: last }); await assert.rejects(view(samPlain, last), /closed/);
});
test('the fence: no home network, also not by a redirect, and no other kinds of address', { skip, timeout: 60_000 }, async () => {
  for (const u of ['http://192.168.0.0/', 'http://localhost:4747/', 'http://127.0.0.1:1/', 'file:///etc/hosts', 'javascript:alert(1)', 'data:text/html,hi', 'http://[::1]/', 'view-source:http://x.com']) await assert.rejects(link(samPlain, u), (e) => e.status === 400, u);
  const { id } = await link(samPlain, url('/away')); const s = await until(samPlain, id, (x) => x.error); assert.match(s.error, /private network/); assert.equal((await send(samPlain, id, [{ t: 'open', url: 'file:///etc/hosts' }])).error, 'Only http and https addresses are allowed.');
  const f = await link(samPlain, url('/file')); await until(samPlain, f.id, (x) => /file/.test(x.notice) && x.file === url('/file'));
});
test('nobody else gets in', { skip, timeout: 60_000 }, async () => {
  const { id } = await link(samPlain, url('/next')); for (const go of [() => view(samPlain, id, {}, { as: kim }), () => view(kimPlain, id, {}, { as: kim }), () => tabs(samPlain, { as: kim }), () => link(samPlain, url('/'), { as: kim }), () => link(ada, url('/'), { as: kim }), () => api('DELETE /api/browser/:id/tabs/:tab', { id: kimPlain.id, tab: id }, { as: kim }), () => view(ada, id)]) await assert.rejects(go(), (e) => e.status === 404);
  assert.deepEqual((await tabs(kimPlain, { as: kim })).tabs, []); assert.ok(!existsSync(join(home, 'profiles', 'me-kim')));
});
test('the agent goes on undisturbed next to your tabs, and sees them only through the tool that asks you', { skip, timeout: 90_000 }, async () => {
  const text = await act.open(ada, { url: url('/agent') }); const ref = /\[(\d+)\] button "Finish"/.exec(text)[1]; const { id } = await link(ada, url('/next')); await until(ada, id, (x) => x.title === 'Next page');
  assert.equal((await tabs(ada)).agent.url, url('/agent')); assert.match(await act.read(ada), /Page: Work/); assert.doesNotMatch(await act.read(ada), /Next/);
  // Watching lays the page out again for the panel. The numbers the agent has stay good.
  const again = /\[(\d+)\] button "Finish"/.exec(await act.read(ada))[1]; assert.equal(again, ref); await until(ada, 'agent', (x) => x.w === 420 && x.jpeg.length, { w: 420, h: 500 }); assert.match(await act.click(ada, { ref }), /Page: done/);
  assert.equal(userTab(ada).id, id); assert.match(await readUserTab(ada, id), /Page: Next page/); await assert.rejects(readUserTab(ada, 'other'), /another page/); assert.equal(userTab(samPlain)?.id === id, false);
  const { TOOLS } = await import('../server/tools.js').then((m) => ({ TOOLS: m.toolsFor({ agent: ada, thread: { kind: 'chat' }, depth: 0 }) })); assert.equal(TOOLS.find((t) => t.name === 'browser_user_tab').access, 'always');
  await api('DELETE /api/browser/:id/tabs/:tab', { id: 'ada', tab: 'agent' }); assert.ok(!isOpen('ada')); assert.ok((await tabs(ada)).tabs.length); await closeBrowser('ada');
});
test('a browser that sleeps opens its tabs again when you look, and clearing leaves nothing', { skip, timeout: 60_000 }, async () => {
  const { id } = await link(samPlain, url('/next')); await until(samPlain, id, (x) => x.title === 'Next page'); await sleepNow('sam'); assert.ok((await tabs(samPlain)).tabs.some((t) => t.id === id)); await until(samPlain, id, (x) => x.title === 'Next page' && x.jpeg.length);
  assert.ok(existsSync(join(home, 'profiles', 'me-sam'))); await api('DELETE /api/browser-data'); assert.deepEqual((await tabs(samPlain)).tabs, []); assert.ok(!existsSync(join(home, 'profiles', 'me-sam')));
});

test('only a plain click on another website opens in the panel', () => {
  const at = (href, more, download) => linkOf({ button: 0, target: { closest: () => ({ href, hasAttribute: () => !!download }) }, ...more }, 'https://qowdi.example.com');
  assert.equal(at('https://example.org/a'), 'https://example.org/a'); assert.equal(at('http://example.org/a'), 'http://example.org/a');
  for (const more of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, { defaultPrevented: true }]) assert.equal(at('https://example.org/a', more), '');
  for (const href of ['https://qowdi.example.com/chat/1', 'mailto:kim@example.com', 'tel:123', 'javascript:alert(1)', 'data:text/html,x', 'http://192.168.0.0/', 'http://studio.local/', 'http://localhost:3000/', 'http://[::1]/', 'http://100.90.1.1/']) assert.equal(at(href), '', href);
  assert.equal(at('https://example.org/a.zip', {}, true), ''); assert.equal(linkOf({ button: 0, target: { closest: () => null } }, ''), '');
});
