// The browser panel: the picture of a page, your hands on it, and the tabs you opened yourself.
// Your tabs live in a browser of your own. No agent shares it, so a page you open next to a chat can neither disturb the agent nor be read by it.
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import * as browser from './browser.js';
import { emit } from './bus.js';
import { HOME } from './config.js';
import { get, id } from './db.js';
import { fail } from './fail.js';

const { VIEW, door, urlHost, within } = browser;
const TABS = 8; const LIVE = 4; // tabs of one person, and how many of those keep their page in memory
const IDLE = 10 * 60_000; const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));
const blank = (u) => !/^https?:/.test(u || '');

// ---- One page that is being looked at. Chromium says when something changed; the picture is made when somebody is ready for it.
const views = new WeakMap(); let tick = Date.now(); // never lower than before, also after a restart
function viewOf(page, tab) {
  if (views.has(page)) return views.get(page);
  const v = { id: id(), page, tab, rev: ++tick, pic: 0, jpeg: null, waiting: new Set(), casts: [], last: new Map(), chain: Promise.resolve(), state: { url: page.url(), title: '', loading: false, back: false, forward: false, error: '', notice: '', fields: [], focus: '' }, size: null };
  views.set(page, v); const set = (x) => { if (Object.entries(x).every(([k, y]) => JSON.stringify(v.state[k]) === JSON.stringify(y))) return; Object.assign(v.state, x); bump(v); }; v.set = set;
  const main = (r) => r.isNavigationRequest() && r.frame() === page.mainFrame();
  page.on('request', (r) => { try { if (main(r)) { v.going = r.url(); set({ loading: true, error: '', notice: '' }); } } catch { /* a page that is just being made */ } });
  page.on('requestfailed', async (r) => { try { if (!main(r)) return; } catch { return; } const why = r.failure()?.errorText || ''; if (/ABORTED/.test(why)) return set({ loading: false }); set({ loading: false, url: r.url(), error: await reason(r.url(), why) }); });
  page.on('framenavigated', async (f) => { if (f !== page.mainFrame() || /^chrome-error:/.test(page.url())) return; const url = page.url(); set({ url, error: '' }); if (tab) { tab.url = url; told(tab.user); } facts(v, true); if (!blank(url)) await door.check(url).catch((e) => page.url() === url && set({ error: e.message })); });
  page.on('load', () => { set({ loading: false }); facts(v, true); }); page.on('domcontentloaded', () => facts(v, true));
  page.on('download', (d) => { set({ loading: false, notice: 'This is a file. Open it outside to save it.', file: d.url() }); d.cancel().catch(() => {}); });
  page.on('filechooser', () => set({ notice: 'Files cannot be added here. Open the page outside for that.', file: '' }));
  page.on('crash', () => set({ loading: false, error: 'This page stopped working.' })); page.on('close', () => { clearTimeout(v.calm); bump(v); });
  // An agent's page answers such questions with no, as before. On your own page you do.
  if (tab) page.on('dialog', (d) => { if (d.type() === 'beforeunload') return d.accept().catch(() => {}); if (d.type() === 'prompt') { d.dismiss().catch(() => {}); return set({ notice: 'This page asks for text in a window of its own. Open it outside for that.', file: '' }); } v.asks = d; set({ ask: { kind: d.type(), text: d.message().slice(0, 600) } }); v.late = setTimeout(() => settle(v, false), 90_000); });
  return v;
}
const settle = (v, yes) => { const d = v.asks; v.asks = null; clearTimeout(v.late); v.set({ ask: undefined }); return d && (yes ? d.accept() : d.dismiss()).catch(() => {}); };
async function reason(url, why) {
  const no = await door.check(url).then(() => '', (e) => e.message); if (no) return no;
  return /CERT|SSL/.test(why) ? 'The connection to this site is not safe.' : /TIMED_OUT/.test(why) ? 'This site takes too long to answer.' : /NAME_NOT|ADDRESS_/.test(why) ? 'This site cannot be found.' : 'This page did not load.';
}
function bump(v) { v.rev = ++tick; for (const f of [...v.waiting]) f(); }

// Runs in the page: its name, where you can type, and whether you are typing now.
function seen() {
  const kind = (e) => !e || e.disabled || e.readOnly ? '' : e.tagName === 'TEXTAREA' || e.isContentEditable ? 'text' : e.tagName === 'INPUT' && !/^(button|submit|reset|image|checkbox|radio|file|range|color|hidden)$/.test(e.type) ? /^(password|email|url|number|tel|search)$/.test(e.type) ? e.type : 'text' : '';
  const fields = []; for (const e of document.querySelectorAll('input,textarea,[contenteditable]')) { const k = kind(e); if (!k) continue; const r = e.getBoundingClientRect(); if (r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < innerHeight) fields.push([r.left, r.top, r.width, r.height, k].map((x) => typeof x === 'number' ? Math.round(x) : x)); if (fields.length > 40) break; }
  let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  return { title: document.title, fields, focus: kind(a) || (a?.tagName === 'IFRAME' ? 'frame' : '') };
}
const KINDS = ['text', 'password', 'email', 'url', 'number', 'tel', 'search']; const kindOf = (k) => KINDS.includes(k) ? k : '';
async function facts(v, now) {
  if (v.asks) return; if (!now && v.known > Date.now() - 400) { v.again ||= setTimeout(() => { v.again = 0; facts(v, true); }, 400); return; } v.known = Date.now();
  try {
    const f = await within(v.page.evaluate(seen), 1500); let focus = f.focus; if (focus === 'frame') focus = await typingIn(v.page);
    // What a page says about itself is only words and numbers to us
    const x = { title: String(f.title || '').slice(0, 200), fields: (Array.isArray(f.fields) ? f.fields : []).slice(0, 41).map((r) => [...[0, 1, 2, 3].map((i) => Number(r[i]) || 0), kindOf(r[4])]), focus: kindOf(focus) };
    if (v.cdp) { const h = await within(v.cdp.send('Page.getNavigationHistory'), 1500); x.back = h.entries.slice(0, h.currentIndex).some((e) => !blank(e.url)); x.forward = h.currentIndex < h.entries.length - 1; }
    if (v.tab && v.tab.title !== x.title) { v.tab.title = x.title; told(v.tab.user); } v.set(x);
  } catch { /* between two pages, or the page is busy */ }
}
// The frame that has the keyboard. Forms to sign in or pay often sit in one.
async function active(page) {
  for (const f of page.frames().slice(0, 30)) if (await within(f.evaluate(() => document.hasFocus() && !!document.activeElement && !/^I?FRAME$/.test(document.activeElement.tagName)), 500).catch(() => false)) return f;
  return page.mainFrame();
}
const typingIn = async (page) => { const f = await active(page); return f === page.mainFrame() ? '' : (await within(f.evaluate(seen), 800).catch(() => ({}))).focus || ''; };

async function cast(v) {
  if (v.casting) return; v.casting = true; v.cdp ||= await v.page.context().newCDPSession(v.page); if (!v.heard) { v.heard = true; v.cdp.on('Page.screencastFrame', (f) => {
    setTimeout(() => v.cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}), 30); // about thirty a second is plenty
    if (f.data === v.was) return; v.was = f.data; v.casts = [...v.casts.filter((t) => t > Date.now() - 300), Date.now()]; v.soft = f.data; v.dirty = true; draw(v); facts(v);
  }); }
  await v.cdp.send('Page.startScreencast', { format: 'jpeg', quality: 78, maxWidth: v.size.w, maxHeight: v.size.h, everyNthFrame: 1 }); v.dirty = true; facts(v, true);
}
async function rest(v) { if (!v.casting) return; v.casting = false; v.was = ''; await v.cdp.send('Page.stopScreencast').catch(() => {}); if (!v.tab && !v.page.isClosed()) { v.size = null; await v.cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {}); await v.page.setViewportSize({ width: VIEW.width - 1, height: VIEW.height }).catch(() => {}); await v.page.setViewportSize(VIEW).catch(() => {}); } }
// While things move the picture Chromium sends along will do. As soon as it is quiet a sharp one follows.
async function draw(v) {
  if (v.drawing || !v.dirty || !v.waiting.size || v.page.isClosed()) return; v.drawing = true;
  try {
    const wait = (v.drawn || 0) + 50 - Date.now(); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    v.dirty = false; const moving = v.casts.filter((t) => t > Date.now() - 300).length > 4; let data = v.soft; const { size } = v; if (!size) return;
    if (!data || (size.dpr > 1 && !moving)) { const shot = (await within(v.cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: size.dpr > 1 ? 72 : 78, optimizeForSpeed: true }), 1500).catch(() => null))?.data; if (shot) data = shot; if (!shot || v.size !== size) { v.dirty = true; clearTimeout(v.calm); v.calm = setTimeout(() => draw(v), 150); if (v.size !== size) return; } } // no picture in the middle of a change: once more
    else if (v.size.dpr > 1) { clearTimeout(v.calm); v.calm = setTimeout(() => { v.dirty = true; draw(v); }, 320); }
    if (data) { v.jpeg = Buffer.from(data, 'base64'); v.shows = { w: size.w, h: size.h }; v.drawn = Date.now(); v.pic = tick + 1; bump(v); }
  } finally { v.drawing = false; } if (v.dirty && v.drawn > Date.now() - 20) draw(v);
}
// The page is laid out for the panel that looks at it. With two screens on one page the one that was used last decides.
async function fit(v, who, q) {
  const mine = v.who === who || !v.who || v.polled < Date.now() - 3000 || (v.fresh || '') === who; v.fresh = ''; if (v.who && !mine) return; v.who = who; v.polled = Date.now();
  const w = Math.round(clamp(q.get('w'), 280, 1920)); const h = Math.round(clamp(q.get('h'), 200, 1600)); const dpr = Math.max(1, Math.min(clamp(q.get('dpr'), 1, 2), 2880 / w, Math.sqrt(6e6 / (w * h))));
  if (v.size && v.size.w === w && v.size.h === h && Math.abs(v.size.dpr - dpr) < .01) return; const less = v.size && h < v.size.h; v.size = { w, h, dpr }; v.casting = false; v.soft = null; v.was = '';
  await within(v.page.setViewportSize({ width: w, height: h })).catch(() => {}); v.cdp ||= await v.page.context().newCDPSession(v.page); await v.cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: false }); await v.cdp.send('Page.stopScreencast').catch(() => {});
  // The keyboard of a phone takes half of the screen: what you type in stays in view
  if (less && v.state.focus && !v.asks) await within((await active(v.page)).evaluate(() => document.activeElement?.scrollIntoViewIfNeeded?.()), 500).catch(() => {});
}
const looking = new Set(); setInterval(() => { for (const v of looking) if (!v.waiting.size && v.asked < Date.now() - 4000) { looking.delete(v); rest(v); } }, 2000).unref();

// ---- Your own tabs
const people = new Map(); const person = (userId) => { if (!people.has(userId)) people.set(userId, { id: userId, tabs: [], used: 0, ctx: null }); return people.get(userId); };
const told = (u) => emit(u.id, 'changed', { what: 'tabs' }); const keyOf = (userId) => `me-${userId}`;
const near = (v) => !!v && (v.waiting.size > 0 || v.asked > Date.now() - 5000);
async function home(u) {
  u.used = Date.now(); if (u.ctx) return u.ctx;
  const p = u.ctx = browser.chrome(keyOf(u.id), { used: () => u.used, idle: () => !u.tabs.some((t) => t.page && near(views.get(t.page))) && u.used < Date.now() - 30_000 }).then((ctx) => { ctx.on('close', () => { if (u.ctx === p) u.ctx = null; for (const t of u.tabs) t.page = null; }); u.spare = ctx.pages()[0]; return ctx; });
  p.catch(() => { if (u.ctx === p) u.ctx = null; }); return p;
}
const live = (u) => u.tabs.filter((t) => t.page && !t.page.isClosed());
// A tab you have not looked at for a while is only an address, until you look at it again.
async function wake(t) {
  if (t.page && !t.page.isClosed()) return t.page;
  return await (t.waking ||= (async () => {
    const u = t.user; const ctx = await home(u); for (const old of live(u).sort((a, b) => a.used - b.used).slice(0, Math.max(0, live(u).length - LIVE + 1))) if (!near(views.get(old.page))) { const p = old.page; old.page = null; p.close().catch(() => {}); }
    const url = t.url; const page = u.spare && !u.spare.isClosed() ? u.spare : await ctx.newPage(); u.spare = null; take(t, page); if (!blank(url)) visit(viewOf(page, t), url); return page;
  })().finally(() => { t.waking = null; }));
}
function take(t, page) {
  t.page = page; const v = viewOf(page, t); page.on('close', () => { if (t.page === page && t.user.ctx) closeTab(t); });
  // A page may open another one when you ask for it. Without your hand on it, it may not.
  page.on('popup', (p) => { if (!(v.hands > Date.now() - 3000)) return p.close().catch(() => {}); const n = add(t.user, t.room, p.url()); take(n, p); n.url = p.url(); p.waitForLoadState('domcontentloaded').catch(() => {}).then(() => { if (!blank(p.url())) { n.url = p.url(); viewOf(p, n).set({ url: n.url }); told(n.user); } }); v.set({ next: n.id }); });
}
function add(u, room, url) {
  const t = { id: id(), user: u, room, url, title: '', used: Date.now(), page: null }; u.tabs.push(t);
  while (u.tabs.length > TABS) closeTab(u.tabs.filter((x) => x !== t).sort((a, b) => a.used - b.used)[0]); told(u); return t;
}
function closeTab(t) { const u = t.user; const i = u.tabs.indexOf(t); if (i < 0) return; u.tabs.splice(i, 1); const p = t.page; t.page = null; if (!u.tabs.length) leave(u); else p?.close().catch(() => {}); told(u); }
async function leave(u) { const ctx = await u.ctx?.catch(() => null); if (ctx && !u.tabs.length) await ctx.close().catch(() => {}); }
const visit = (v, url) => { v.going = url; v.set({ loading: true, error: '', notice: '', url }); v.page.goto(url, { waitUntil: 'commit', timeout: 30_000 }).catch(async (e) => { if (v.page.isClosed() || v.going !== url || /ABORTED|interrupted|Download is starting/i.test(e.message)) return; v.set({ loading: false, url, error: await reason(url, e.name === 'TimeoutError' ? 'TIMED_OUT' : e.message) }); }); };
setInterval(async () => { for (const u of people.values()) if (u.ctx && u.used < Date.now() - IDLE) await sleep(u); }, 30_000).unref();
async function sleep(u) { const ctx = await u.ctx?.catch(() => null); u.ctx = null; for (const t of u.tabs) t.page = null; await ctx?.close().catch(() => {}); }
export const closeAll = async () => { await Promise.all([...people.values()].map(sleep)); await browser.closeAll(); };
export const closeRoom = (userId, room) => { for (const t of person(userId).tabs.filter((x) => x.room === room)) closeTab(t); };
export async function clearData(userId) { const u = person(userId); u.tabs = []; await sleep(u); await rm(join(HOME, 'profiles', keyOf(userId)), { recursive: true, force: true }); told(u); }
// Only after your OK an agent sees the tab you looked at last in its chat: the words, nothing to click.
const latest = (agent) => person(agent.user_id).tabs.filter((t) => t.room === agent.id).sort((a, b) => b.used - a.used)[0];
export const userTab = (agent) => { const t = latest(agent); return t && { id: t.id, url: t.url, title: t.title }; };
export async function readUserTab(agent, was) {
  const t = latest(agent); if (!t || t.id !== was) throw new Error('The user has another page open now.'); const page = await wake(t); await page.waitForLoadState('domcontentloaded', { timeout: 8000 }).catch(() => {});
  const text = await within(page.evaluate(() => (document.body?.innerText || '').replace(/\n{3,}/g, '\n\n').slice(0, 9000))); return `Page: ${t.title}\nAddress: ${page.url()}\n\nText:\n${text}`;
}
export const sleepNow = (userId) => sleep(person(userId)); // for the tests

// ---- Your hands
const web = (u) => { const s = String(u || '').trim(); return /^[a-z][a-z\d+.-]*:\/\/|^(javascript|data|file|blob|about|mailto|tel|view-source|chrome):/i.test(s) ? s : `https://${s}`; };
const KEY = /^(Enter|Tab|Backspace|Delete|Escape|Arrow(Up|Down|Left|Right)|Home|End|PageUp|PageDown|[a-z0-9])$/;
const MAC = process.platform === 'darwin';
// Somebody on Windows holds Ctrl where this Mac wants Cmd, and the other way round.
function combo(e) {
  let m = (Array.isArray(e.m) ? e.m : []).filter((x) => ['Meta', 'Control', 'Alt', 'Shift'].includes(x)); const word = /^(Arrow(Left|Right)|Backspace|Delete)$/.test(e.k);
  if (MAC && !e.mac) m = m.map((x) => x !== 'Control' ? x : word ? 'Alt' : 'Meta'); if (!MAC && e.mac) { if (m.includes('Meta') && /^Arrow(Left|Right)$/.test(e.k)) return [...m.filter((x) => x === 'Shift'), e.k === 'ArrowLeft' ? 'Home' : 'End'].join('+'); m = m.map((x) => x === 'Meta' ? 'Control' : x === 'Alt' && word ? 'Control' : x); }
  return [...new Set(m), e.k].join('+');
}
// What lies under a point, also inside the frames of a page
async function under(page, x, y) {
  let frame = page.mainFrame(); let dx = x; let dy = y;
  for (let i = 0; i < 4; i++) { const h = await frame.evaluateHandle(([a, b]) => document.elementFromPoint(a, b), [dx, dy]); const e = h.asElement(); if (!e) return null; const inner = await e.contentFrame(); if (!inner) return e; const r = await e.evaluate((n) => { const b = n.getBoundingClientRect(); return [b.left + n.clientLeft, b.top + n.clientTop]; }); dx -= r[0]; dy -= r[1]; frame = inner; }
  return null;
}
// The list of a choice is drawn by the system, outside the page. So the panel shows it.
const choices = (e) => e.tagName === 'SELECT' && !e.multiple && !(e.size > 1) && !e.disabled ? { at: e.selectedIndex, options: [...e.options].slice(0, 400).map((o) => [o.text.trim().slice(0, 120), o.disabled ? 1 : 0]) } : null;
const taken = () => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; if (a && 'selectionStart' in a && a.selectionStart !== null) return a.type === 'password' ? '' : a.value.slice(a.selectionStart, a.selectionEnd); return String(getSelection()); };
async function hand(v, e, out) {
  const { page } = v; const { mouse, keyboard } = page; const x = clamp(e.x, 0, v.size?.w || VIEW.width); const y = clamp(e.y, 0, v.size?.h || VIEW.height); const n = clamp(e.n, 1, 3);
  if (e.t === 'move') { await mouse.move(x, y); out.over = [x, y]; }
  else if (e.t === 'down') { v.picked = null; const el = await within(under(page, x, y), 800).catch(() => null); const c = el && await within(el.evaluate(choices), 800).catch(() => null); await mouse.move(x, y); if (c) { v.picked = el; await el.focus().catch(() => {}); out.choose = { x, y, at: Number(c.at), options: c.options.map(([t, d]) => [String(t).slice(0, 120), !!d]) }; return; } await mouse.down({ clickCount: n }); v.held = true; }
  else if (e.t === 'up') { if (v.held) { v.held = false; await mouse.move(x, y); await mouse.up({ clickCount: n }); } }
  else if (e.t === 'wheel') { await mouse.move(x, y); await mouse.wheel(clamp(e.dx, -3000, 3000), clamp(e.dy, -3000, 3000)); }
  else if (e.t === 'text') await keyboard.type(String(e.s).slice(0, 2000));
  else if (e.t === 'paste') await keyboard.insertText(String(e.s).slice(0, 200_000));
  else if (e.t === 'key' && KEY.test(e.k)) await keyboard.press(combo(e));
  else if (e.t === 'ime' && v.cdp) await v.cdp.send('Input.imeSetComposition', { text: String(e.s).slice(0, 500), selectionStart: clamp(e.s?.length, 0, 500), selectionEnd: clamp(e.s?.length, 0, 500) });
  else if (e.t === 'said' && v.cdp) await v.cdp.send('Input.insertText', { text: String(e.s).slice(0, 2000) });
  else if (e.t === 'copy' || e.t === 'cut') { const f = await active(page); out.copied = String(await within(f.evaluate(taken), 1500).catch(() => '') || '').slice(0, 200_000); if (e.t === 'cut' && out.copied) await keyboard.press('Delete'); }
  else if (e.t === 'choose') { const o = v.picked; v.picked = null; if (o) await o.selectOption({ index: clamp(e.i, 0, 400) }, { timeout: 3000 }); }
  else if (e.t === 'open') { const url = await door.check(web(e.url)).catch((x) => { throw Object.assign(new Error(x.message), { say: true }); }); visit(v, url); }
  else if (e.t === 'reload') { const to = v.state.error && !blank(v.state.url) ? v.state.url : ''; if (to) visit(v, to); else page.reload({ waitUntil: 'commit', timeout: 30_000 }).catch(() => {}); }
  else if (e.t === 'stop') { await v.cdp?.send('Page.stopLoading').catch(() => {}); v.set({ loading: false }); }
  else if (e.t === 'back' || e.t === 'forward') page[e.t === 'back' ? 'goBack' : 'goForward']({ waitUntil: 'commit', timeout: 10_000 }).catch(() => {}).then(() => facts(v, true));
  else if (e.t === 'quiet') v.set({ notice: '', file: '' });
}

const mine = (c) => get('SELECT * FROM agents WHERE id=? AND user_id=?', c.params.id, c.user.id) || fail(404, 'That does not exist any more.');
const tabOf = (c, a, key) => person(c.user.id).tabs.find((t) => t.id === key && t.room === a.id) || fail(404, 'This tab is closed.');
// The page behind a tab. "agent" is the one the agent works in, and looking at it moves it to the browser you can take over.
async function pageOf(c, a, key) {
  if (key !== 'agent') { const t = tabOf(c, a, key); t.used = t.user.used = Date.now(); const page = await wake(t); return viewOf(page, t); }
  if (a.plain) fail(404, 'This tab is closed.'); if (!browser.isOpen(a.id)) fail(404, 'This tab is closed.'); return viewOf((await browser.session(a, true)).page);
}
const plainly = (e) => { if (e.status) throw e; fail(e.say || /not installed/.test(e.message) ? 400 : 503, e.say || /not installed/.test(e.message) ? e.message : 'The browser does not answer. Try again.'); };
export const tabsApi = {
  async 'GET /api/browser/:id/tabs'(c) { const a = mine(c); const at = a.plain ? '' : await browser.now(a.id); c.send(200, { installed: browser.browserInstalled(), agent: at ? { url: blank(at) ? '' : at } : null, tabs: person(c.user.id).tabs.filter((t) => t.room === a.id).map((t) => ({ id: t.id, url: blank(t.url) ? '' : t.url, title: t.title })) }); },
  // A link from a chat. The same address twice is the same tab.
  async 'POST /api/browser/:id/tabs'(c) {
    const a = mine(c); const b = await c.json(); if (!browser.browserInstalled()) fail(409, 'The browser is not installed yet.'); const url = await door.check(web(b.url)).catch((e) => fail(400, e.message)); const u = person(c.user.id);
    if (b.agent && !a.plain) { const s = await browser.session(a, true).catch(plainly); browser.remember(a, urlHost(url)); visit(viewOf(s.page), url); return c.send(200, { id: 'agent' }); }
    const t = u.tabs.find((x) => x.room === a.id && x.url === url) || add(u, a.id, url); t.used = Date.now(); c.send(200, { id: t.id });
  },
  async 'DELETE /api/browser/:id/tabs/:tab'(c) { const a = mine(c); if (c.params.tab === 'agent') await browser.closeBrowser(a.id); else closeTab(tabOf(c, a, c.params.tab)); told(person(c.user.id)); c.send(200, { ok: true }); },
  // Waits until there is something new, then answers with what the page is and how it looks. Asking again is what says "I have it", so a slow line gets fewer pictures instead of late ones.
  async 'GET /api/browser/:id/view'(c) {
    const a = mine(c); const { query: q } = c; const who = String(q.get('v')).slice(0, 40);
    try {
      let v = await pageOf(c, a, q.get('tab')); let after = q.get('of') === v.id ? Number(q.get('after')) || 0 : 0; v.asked = Date.now(); if (!after) v.fresh = who; await fit(v, who, q); looking.add(v); await cast(v);
      if (v.rev <= after || (!v.jpeg && !v.state.error)) await new Promise((ok) => { const done = () => { if (v.rev <= after || (!v.jpeg && !v.state.error && !v.page.isClosed())) return; end(); }; const end = () => { clearTimeout(t); v.waiting.delete(done); ok(); }; const t = setTimeout(end, 20_000); v.waiting.add(done); c.signal.addEventListener('abort', end, { once: true }); draw(v); });
      else if (v.dirty) { const f = () => {}; v.waiting.add(f); draw(v).finally(() => v.waiting.delete(f)); }
      v.asked = Date.now(); if (c.signal.aborted) return; if (!get('SELECT 1 FROM sessions WHERE hash=?', c.user.hash)) fail(401, 'Sign in first.'); if (v.page.isClosed()) { if (v.tab && !v.tab.user.tabs.includes(v.tab)) fail(404, 'This tab is closed.'); return c.bytes(Buffer.from([0, 0, 0, 2, 123, 125]), 'application/octet-stream'); }
      const pic = v.pic > after && v.jpeg ? v.jpeg : Buffer.alloc(0); const head = Buffer.from(JSON.stringify({ ...v.state, url: blank(v.state.url) ? '' : v.state.url, of: v.id, rev: v.rev, w: v.shows?.w || v.size.w, h: v.shows?.h || v.size.h })); const n = Buffer.alloc(4); n.writeUInt32BE(head.length); c.bytes(Buffer.concat([n, head, pic]), 'application/octet-stream');
    } catch (e) { plainly(e); }
  },
  // What you did, in order. A batch that is sent again after a bad connection is done once. Nothing of it is kept or written down.
  async 'POST /api/browser/:id/input'(c) {
    const a = mine(c); const b = await c.json(); const list = Array.isArray(b.events) ? b.events.slice(0, 300) : []; const who = String(b.v).slice(0, 40); const out = {};
    try {
      const v = await pageOf(c, a, b.tab); v.hands = Date.now(); if (v.who !== who) v.fresh = who; if (b.tab === 'agent' && list.some((e) => ['down', 'text', 'paste', 'key'].includes(e?.t))) browser.remember(a, urlHost(v.page.url()));
      // The page stands still until its question is answered, so the answer does not wait in line.
      const say = list.find((e) => e?.t === 'answer'); if (say) { await settle(v, !!say.yes); return c.send(200, {}); }
      const n = Number(b.n) || 0; const before = v.last.get(who); if (before && n <= before.n) return c.send(200, await before.done); if (v.last.size > 20) v.last.delete(v.last.keys().next().value);
      const done = v.chain.then(async () => { for (const e of list) if (e && !v.page.isClosed()) { v.hands = Date.now(); await Promise.race([hand(v, e, out).catch((x) => { if (x.say) out.error = x.message; }), new Promise((r) => { const t = setInterval(() => { if (v.asks) { clearInterval(t); r(); } }, 100); setTimeout(() => { clearInterval(t); r(); }, 12_000); })]); }
        if (out.over && !v.asks) { const [x, y] = out.over; out.cursor = await within(v.page.evaluate(([px, py]) => { const e = document.elementFromPoint(px, py); const s = e ? getComputedStyle(e).cursor : ''; return s !== 'auto' ? s : /^(INPUT|TEXTAREA)$/.test(e.tagName) || e.isContentEditable ? 'text' : ''; }, [x, y]), 300).catch(() => ''); out.cursor = /^[a-z-]{1,20}$/.test(out.cursor) ? out.cursor : ''; delete out.over; } facts(v); return out; });
      v.chain = done.catch(() => {}); v.last.set(who, { n, done }); c.send(200, await done);
    } catch (e) { plainly(e); }
  },
  async 'DELETE /api/browser-data'(c) { await clearData(c.user.id); c.send(200, { ok: true }); },
};
