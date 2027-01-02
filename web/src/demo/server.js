// Stands in for the server in the demo: every answer comes from this page, and everything is forgotten when you reload. No model, no network.
import { CONNECTORS, AGENTS, PLUGINS, SKILLS } from '../../../server/catalog.js';
import { describe, nextRun } from '../../../server/schedule.js';
import { calendarRoutes } from './calendar.js';
import { contextOf } from './context.js';
import * as d from './data.js';
import * as post from './mail.js';
import { pagesDemo } from './pages.js';
import { workRoutes } from './work.js';
import { browserDemo } from './browser.js';
import { studio } from './studio.js';

window.qowdiDemo = true;
const real = window.fetch.bind(window); const HOME = 'https://qowdi.emplex.nl';
class No extends Error { constructor(status, message) { super(message); this.status = status; } }
const only = (what) => { throw new No(400, `This is a demo. ${what}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const clone = (x) => structuredClone(x);
let n = 0; const fresh = (p) => `${p}-${Date.now().toString(36)}${++n}`;

// Live updates
const lines = new Set(); const emit = (type, data) => { for (const l of lines) l.onmessage?.({ data: JSON.stringify({ type, ...data }) }); }; const changed = (what, threadId) => emit('changed', { what, threadId });
window.EventSource = class { constructor() { this.readyState = 0; setTimeout(() => { if (this.readyState === 2) return; this.readyState = 1; lines.add(this); this.onopen?.({}); }); } close() { this.readyState = 2; lines.delete(this); } };

const settings = { ...d.status }; let agents = d.agents; let folders = d.folders; const skills = SKILLS.slice(0, 3).map((s) => ({ id: s.name, ...s })); let connectors = d.connectors; let keys = d.keys;
const threadOf = (id) => d.threads.find((t) => t.thread.id === id) || (() => { throw new No(404, 'This chat is not there any more. The demo forgets everything when you reload.'); })();
const waiting = () => d.threads.flatMap((t) => t.approvals.map((a) => ({ ...a, agentId: t.thread.agentId, threadId: t.thread.id })));
const views = (f = () => true) => d.threads.map((t) => t.thread).filter(f).sort((a, b) => b.updated - a.updated);
const settle = (ms) => wait(ms);
let learns = true; const factOf = (id) => Object.values(d.memories).flat().find((m) => m.id === id) || (() => { throw new No(404, 'That does not exist any more.'); })();
const planned = ({ trigger: t, base }) => ({ when: { push: `When ${base} gets a push`, pull: 'When a pull request opens', issue: t.label ? `When an issue gets the label ${t.label}` : 'When an issue opens', checks: `When checks fail on ${base}`, release: 'When a release comes out' }[t.kind] || describe(t.rule), next: t.kind === 'time' ? nextRun(t.rule) : null });
for (const a of d.automations) a.next = planned(a).next;
const short = (s, max) => s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, '')}…` : s;

// Plays an answer the way a model would write it
const runs = new Map();
async function play(t, script) {
  const run = { stopped: false }; runs.set(t.thread.id, run); const threadId = t.thread.id; const m = { id: d.nextId(), role: 'assistant', content: '', created: Date.now(), running: true, steps: [] };
  t.messages.push(m); t.thread.busy = true; t.thread.news = ''; const show = () => emit('message', { threadId, message: clone(m) }); show(); changed('threads'); await settle(500);
  for (const s of script) {
    if (run.stopped) break; const step = { text: '', calls: [] }; const at = m.steps.push(step) - 1; show();
    if (s.text) for (const part of s.text.match(/\s*\S+/g)) { if (run.stopped) break; step.text += part; emit('delta', { threadId, messageId: m.id, step: at, kind: 'text', text: part }); await settle(s.fast ? 4 : 24); }
    for (const c of s.calls || []) { if (run.stopped) break; const { ms = 900, act, ...call } = c; const live = { ...call, status: 'running', files: undefined, item: undefined }; step.calls.push(live); show(); await settle(ms); if (act && !run.stopped) call.item = act(); Object.assign(live, call, run.stopped && { status: 'stopped' }); if (call.item && !call.item.hand && !call.item.type && !run.stopped) { d.schedules.unshift({ ...plan(call), agentId: t.thread.agentId }); changed('schedules'); } show(); }
  }
  m.running = false; if (run.stopped) m.stopped = true; m.content = m.steps.map((s) => s.text).filter(Boolean).join('\n\n'); t.thread.busy = false; t.thread.updated = Date.now(); t.thread.news = run.stopped ? '' : 'reply'; runs.delete(threadId); show(); changed('threads');
}
const plan = (c) => ({ id: c.item.id, kind: c.item.kind, title: c.item.title, prompt: c.item.title, rule: { kind: 'daily', time: '08:00', days: [1, 2, 3, 4, 5] }, when: c.item.when, next: Date.now() + d.DAY / 2, last: 0, enabled: true, note: '', outcome: '', until: 0, nights: false, fails: 0, busy: false });

const PAGE = `<!doctype html>
<title>Breathe</title>
<style>
  body { margin: 0; height: 100vh; display: grid; place-items: center; background: #10201c; color: #dff3ea; font: 500 22px system-ui; }
  div { width: 42vmin; height: 42vmin; border-radius: 50%; background: #2f6f5b; display: grid; place-items: center; animation: breathe 8s ease-in-out infinite; }
  @keyframes breathe { 50% { transform: scale(1.7); } }
</style>
<div id="word">Breathe in</div>
<script>
  let out = false;
  setInterval(() => { out = !out; word.textContent = out ? 'Breathe out' : 'Breathe in'; }, 4000);
</script>`;
const END = `This is the demo, so there is no model behind it. [Put Qowdi on your own computer](${HOME}/#install) and ask me again.`;
function answer(t, text) {
  const q = text.toLowerCase(); const paged = t.thread.kind !== 'code' && settings.plugins.includes('pages') && pages.answer(t, text, END); if (paged) return paged;
  if (t.thread.kind === 'code') return [{ text: 'I would start by reading the project and making a plan.', calls: [d.act('list_files', 'Looked at the project')] }, { text: `In the demo no code is changed. ${END}` }];
  if (/\b(news|today)\b/.test(q)) return [{ calls: [d.act('web_search', 'Searched the news', { args: { query: 'news today' } }), d.act('web_read', 'Read three front pages', { ms: 1200 })] }, { text: `Here you would get five lines, each with a link to where it comes from.\n\n${END}` }];
  if (/\b(draw|picture|image|photo|paint)\b/.test(q)) return [{ calls: [d.act('make_image', 'Made a picture', { ms: 3200, args: { prompt: text }, files: [d.pic('lighthouse')] })] }, { text: `A lighthouse in a storm, drawn by Qowdi on a Mac mini. The demo always shows this one. ${END}` }];
  if (/\b(page|site|html|timer|app)\b/.test(q)) return [{ text: `\`\`\`html\n${PAGE}\n\`\`\``, fast: true }, { text: `Open the preview to try it. The circle grows for four seconds and shrinks for four.\n\n${END}` }];
  if (/\b(diagram|chart|flow|steps)\b/.test(q)) return [{ text: `\`\`\`mermaid\nflowchart LR\n  A[You ask] --> B{Does it need to look something up?}\n  B -->|Yes| C[Reads the web]\n  B -->|No| D[Answers]\n  C --> D\n\`\`\`\n\nThis is how an answer is made. ${END}` }];
  if (/\b(every|morning|remind|watch|weekday|tomorrow)\b/.test(q)) return [{ calls: [d.act('plan_later', 'Planned it', { item: { id: fresh('w'), kind: 'do', title: 'Morning overview', when: 'Weekdays at 8:00' } })] }, { text: `Planned. At home you would get it on your phone at eight. ${END}` }];
  return [{ text: END }];
}
// The page that Pepper keeps open for you
const SIGNUP = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="40 0 1200 800" font-family="system-ui" font-size="22" fill="#2b2b2b"><path fill="#fbf8f1" d="M0 0h1280v800H0z"/><text x="440" y="150" font-size="40" font-weight="700">Join Thymebook</text><g fill="#fff" stroke="#c9c3b4"><rect x="440" y="230" width="400" height="56" rx="8"/><rect x="440" y="340" width="400" height="56" rx="8"/><rect x="440" y="430" width="400" height="84" rx="8"/><rect x="464" y="456" width="32" height="32" rx="4"/></g><text x="440" y="218" font-size="18">Email</text><text x="460" y="266">sam@example.com</text><text x="440" y="328" font-size="18">Password</text><text x="460" y="378">••••••••••••••••••••</text><text x="516" y="480">I am not a robot</text><rect x="440" y="548" width="400" height="60" rx="8" fill="#4c6b3c"/><text x="640" y="586" fill="#fff" text-anchor="middle">Sign up</text></svg>`;
// A pretend download that is done in about twenty seconds
const lib = (told) => { const l = d.library; for (const x of l.downloads) if (x.state === 'on') { x.done = Math.min(x.total, x.done + x.speed * (Date.now() - x.at) / 1000); x.at = Date.now(); x.left = (x.total - x.done) / x.speed; if (x.done === x.total) { l.installed.push({ id: x.id, kind: x.kind, name: x.name, bytes: x.total, active: false, missing: false, ours: true, used: [] }); told = true; } }
  l.downloads = l.downloads.filter((x) => x.done < x.total); settings.library = l.installed.map(({ id, kind, name, active }) => ({ id, kind, name, active })); if (told) changed('status'); return clone(l); };
const newThread = (b = {}) => { const code = b.kind === 'code'; const t = { thread: { ...clone(d.threads[0].thread), id: fresh('t'), agentId: b.agentId || '', page: b.page || '', kind: code ? 'code' : 'chat', title: b.title || '', pinned: false, busy: false, app: false, place: code && b.cloud ? 'cloud' : 'local', provider: b.provider || 'local', model: b.model || '', effort: b.effort || '', modelName: b.model || '', ...(b.deviceId && { place: 'device', deviceId: b.deviceId, device: 'MacBook Air', online: true, cwd: b.cwd, folder: b.cwd.replace('/Users/sam', '~') }), repo: b.repo || '', base: b.base || '', branch: b.repo ? 'qowdi/new' : '', project: b.project || '', created: Date.now(), updated: Date.now() }, messages: [], approvals: [] }; d.threads.push(t); changed('threads'); return t; };

const POUR = '/demo/pourover/'; const PARTS = ['app.js', 'index.html', 'recipe.js', 'recipe.test.js', 'style.css']; const textOf = async (p) => (await real(p)).text();
const sse = (parts) => new Response(new ReadableStream({ async start(c) { const e = new TextEncoder(); for (const p of parts) { await wait(28); c.enqueue(e.encode(`data: ${JSON.stringify(p)}\n\n`)); } c.close(); } }), { headers: { 'Content-Type': 'text/event-stream' } });
const wordsOf = (text) => text.match(/\s*\S+/g);
const terminals = new Map();

// The garden: made-up agents, kept until you reload
let plot = { rev: 0, state: null }; const grow = (state) => { plot = { rev: plot.rev + 1, state }; emit('changed', { what: 'garden', rev: plot.rev }); return { rev: plot.rev }; }; const DOES = { Robin: 'research', Vera: 'write', Otto: 'code', Pepper: 'plan' };
const gardenLife = () => agents.map((a) => { const mine = d.threads.filter((t) => t.thread.agentId === a.id).sort((x, y) => y.thread.updated - x.thread.updated); const asks = mine.find((t) => t.approvals.length); const busy = mine.find((t) => t.thread.busy); const t = (asks || busy || mine[0])?.thread; const plans = d.schedules.filter((x) => x.agentId === a.id && x.enabled);
  return { id: a.id, name: a.name, shape: a.look.shape, color: a.look.color, ...(a.look.kind && { look: a.look }), waiting: !!asks, busy: busy ? DOES[a.name] || 'work' : '', unread: d.feed.filter((f) => f.agentId === a.id && !f.seen).length, goals: d.goals.filter((g) => g.agentId === a.id && g.status === 'working').length, plans: plans.length, next: Math.min(...plans.map((p) => p.next || Infinity), 8e12) % 8e12, worked: mine.length * 14, open: t ? `/${t.kind === 'code' ? 'code' : 'chat'}/${t.id}` : `/chat/new/${a.id}` }; });

const pages = pagesDemo(d, { emit, fresh, No, agents: () => agents });
const uploads = new Map();
let myPicture = ''; let faces = 'lobe'; const TEAPOT = { version: 1, id: 'teapot', name: 'Teapot', body: { path: 'M50 14C55 14 58 17 58 21C58 23 57 25 56 26C70 29 78 41 78 56C78 74 66 85 50 85C34 85 22 74 22 56C22 41 30 29 44 26C43 25 42 23 42 21C42 17 45 14 50 14ZM26 52C19 50 17 44 15 39C14 36 9 37 9 41C10 52 15 64 28 70ZM74 36C85 33 92 41 92 52C92 64 84 72 73 72L74 64C80 64 85 59 85 52C85 46 81 42 75 44Z' }, eyes: { x: 50, y: 53, spacing: 17, scale: 1.15 } }; const door = { on: false, fingerprint: '', links: [], hosts: [] };
const routes = {
  'POST avatar'(b) { URL.revokeObjectURL(myPicture); myPicture = URL.createObjectURL(b); changed('status'); return { avatar: myPicture }; }, 'DELETE avatar'() { URL.revokeObjectURL(myPicture); myPicture = ''; changed('status'); return { avatar: '' }; },
  ...pages.routes,
  ...calendarRoutes(d, { changed, fresh, No }),
  ...workRoutes({ No, changed, fresh, only, agents: () => agents }),
  'GET garden': () => plot, 'GET garden/life': () => gardenLife(), 'DELETE garden': () => grow(null),
  'PUT garden'(b) { if (b.rev !== plot.rev) throw new No(409, 'The garden was changed on another device.'); return grow(b.state); },
  'GET hello': () => ({ name: 'qowdi', ready: true, setup: false }),
  'GET parts': () => ({ memoryGB: 24, freeGB: 210, keepFreeGB: 20, local: true, work: null, parts: [{ id: 'chat', kind: 'chat', title: 'Chat', name: 'Gemma 4 26B', gb: 15.5, ready: true }] }),
  'GET plugins': () => PLUGINS.map((p) => ({ ...p, on: settings.plugins.includes(p.id) })), 'PATCH plugins/:id'(b, q, id) { settings.plugins = [...settings.plugins.filter((x) => x !== id), ...(b.on ? [id] : [])]; changed('status'); return { ok: true }; },
  'GET me': () => ({ user: { name: 'Sam', email: 'sam@example.com', avatar: myPicture, faces }, agents, folders, plain: d.plain, status: settings, unseen: d.feed.filter((f) => !f.seen).length, needs: waiting().length + d.goals.filter((g) => g.status === 'blocked').length }),
  'PATCH me': (b) => b.faces ? (faces = b.faces, {}) : b.look ? {} : only('Your name stays Sam.'), 'POST sign-out': () => { location.href = HOME; return {}; }, 'POST password': () => only('There is no password here.'),
  'GET threads': (b, q) => views((t) => q.get('kind') === 'all' || t.kind === (q.get('kind') || 'chat')).filter((t) => !t.automation && !t.page && t.kind !== 'goal'),
  'GET news': () => d.threads.filter((t) => !t.thread.automation).map((t) => ({ id: t.thread.id, kind: t.thread.kind, agentId: t.thread.agentId, project: t.thread.project, page: t.thread.page || undefined, updated: t.thread.updated, state: t.approvals.length ? 'needs' : t.thread.busy ? 'working' : t.thread.news || '' })).filter((x) => x.state).sort((a, b) => b.updated - a.updated),
  'POST threads/:id/seen'(b, q, id) { threadOf(id).thread.news = ''; changed('news', id); return { ok: true }; },
  'POST threads': (b) => newThread(b).thread,
  'GET threads/:id': (b, q, id) => clone(threadOf(id)),
  'GET threads/:id/context'(b, q, id) { if (!settings.plugins.includes('context')) throw new No(404, 'Add "Context and details" under Plugins first.'); const t = threadOf(id); return contextOf(t, d.memories[t.thread.agentId || 'plain']); },
  async 'POST threads/:id/context/notes'(b, q, id) { await wait(1800); const t = threadOf(id); t.thread.notes = `Sam and the agent talked about "${t.thread.title || 'this'}". Asked so far: ${t.messages.filter((m) => m.role === 'user').slice(0, -1).map((m) => short(m.content, 90)).join(' / ')}`; changed('context', id); return { ok: true }; },
  'PATCH threads/:id'(b, q, id) { const { thread } = threadOf(id); Object.assign(thread, b, b.model !== undefined && { modelName: b.model }); changed('threads'); changed('projects'); return thread; },
  'DELETE threads/:id'(b, q, id) { d.threads.splice(d.threads.indexOf(threadOf(id)), 1); changed('threads'); return {}; },
  'POST threads/:id/messages'(b, q, id) { const t = threadOf(id); const m = { id: d.nextId(), role: 'user', content: b.content, created: Date.now(), running: false, ...(b.files?.length && { files: b.files.map((f) => uploads.get(f)).filter(Boolean) }) }; t.messages.push(m); t.thread.title ||= short(b.content || 'New chat', 48); t.thread.updated = Date.now(); emit('message', { threadId: id, message: m }); setTimeout(play, 50, t, answer(t, b.content || '')); return m; },
  'POST threads/:id/stop'(b, q, id) { const r = runs.get(id); if (r) r.stopped = true; return {}; },
  'POST threads/:id/retry'(b, q, id) { const t = threadOf(id); const at = t.messages.findLastIndex((m) => m.role === 'user'); t.messages.splice(at + 1); emit('rewound', { threadId: id }); play(t, answer(t, t.messages.at(-1)?.content || '')); return {}; },
  'POST threads/:id/edit'(b, q, id) { const t = threadOf(id); const at = t.messages.findIndex((m) => m.id === (b.messageId ?? b.id ?? b.message)); const m = { ...t.messages[at], content: b.content }; t.messages.splice(Math.max(0, at)); t.messages.push(m); emit('rewound', { threadId: id }); play(t, answer(t, b.content)); return m; },
  'POST threads/:id/greet': async () => { await wait(1200); return { text: d.LINE }; },
  'POST speech': async () => real('/demo/hello.m4a'), 'POST transcribe': () => ({ text: '' }),
  'POST approvals/:id'(b, q, id) {
    const t = d.threads.find((x) => x.approvals.some((a) => a.id === id)); if (!t) return {}; t.approvals = []; const m = t.messages.at(-1); const c = m.steps.at(-1).calls.at(-1); c.status = b.answer === 'no' ? 'declined' : 'done'; m.running = false; m.steps.push({ text: b.answer === 'no' ? 'Fine, I leave your calendar alone.' : 'Done. Dentist on Thursday at 9:30, standup at 11:00. Everybody in the standup got the new time.' }); m.content = m.steps.map((s) => s.text).join('\n\n'); t.thread.busy = false;
    emit('message', { threadId: t.thread.id, message: clone(m) }); emit('approval', { threadId: t.thread.id }); changed('threads'); changed('feed'); return {};
  },
  'GET agents/:id/chat'(b, q, id) { const l = d.threads.filter((t) => t.thread.agentId === id && !['code', 'goal'].includes(t.thread.kind) && !t.thread.page && !t.thread.project).sort((x, y) => x.thread.created - y.thread.created); const until = q.get('until'); const before = q.get('before'); const to = before ? l.findIndex((t) => t.thread.id === before) : until ? l.findIndex((t) => t.thread.id === until) + 1 : l.length; return { latest: l.at(-1)?.thread.id || '', more: false, chats: clone(l.slice(0, Math.max(0, to))) }; },
  'GET browser/:id/frame': (b, q, id) => id === 'pepper' ? new Response(new Blob([SIGNUP], { type: 'image/svg+xml' }), { headers: { 'X-Page': encodeURIComponent('https://thymebook.example/join') } }) : only('This agent has no page open.'),
  'GET agents/:id/vault': (b, q, id) => d.vault[id] || [],
  'POST agents/:id/vault'(b, q, id) { const v = { id: `v${Date.now()}`, kind: b.kind, name: b.name || b.site || 'Card', site: b.site || '', hint: b.kind === 'login' ? b.username || '' : b.kind === 'card' ? `•••• ${String(b.number).slice(-4)}` : '', code: !!b.otp, created: Date.now() }; (d.vault[id] ||= []).push(v); changed('vault'); return v; },
  'PATCH vault/:id'(b, q, id) { const v = Object.values(d.vault).flat().find((x) => x.id === id); if (v) Object.assign(v, { name: b.name || v.name, site: b.site || v.site, hint: v.kind === 'login' ? b.username || '' : v.hint }); changed('vault'); return v || {}; },
  'DELETE vault/:id'(b, q, id) { for (const k in d.vault) d.vault[k] = d.vault[k].filter((x) => x.id !== id); changed('vault'); return {}; },
  'GET memory': () => ({ learn: learns, cloud: false, partly: false }), 'PATCH memory'(b) { learns = !!b.learn; changed('memories'); return { learn: learns }; }, 'GET agents/:id/memories': (b, q, id) => d.memories[id] || [],
  'POST agents/:id/memories'(b, q, id) { const l = d.memories[id] ||= []; const text = String(b.text || '').trim(); if (!text) throw new No(400, 'Write something to remember.'); const was = l.find((m) => m.text.toLowerCase() === text.toLowerCase()); if (was) return { ok: true, id: was.id, known: true }; const m = { id: fresh('m'), text, kind: 'fact', subject: '', pinned: false, until: null, over: false, created: Date.now(), from: null, before: [] }; l.unshift(m); changed('memories'); return { ok: true, id: m.id, known: false }; },
  'PATCH memories/:id'(b, q, id) { const m = factOf(id); if (b.undo) { const was = m.before.shift(); if (was) Object.assign(m, { text: was.text, from: null }); } else { if (b.text !== undefined) m.text = b.text.trim(); if (b.kind) m.kind = b.kind; if (b.pinned !== undefined) m.pinned = !!b.pinned; } changed('memories'); return m; },
  'DELETE memories/:id'(b, q, id) { factOf(id); for (const k in d.memories) d.memories[k] = d.memories[k].filter((m) => m.id !== id); changed('memories'); return {}; },
  // A drawing that was made before: nothing here runs a model
  async 'POST faces/draw'(b) { await wait(1200); return { avatar: TEAPOT }; },
  'POST agents'(b) { const a = { ...d.plain, plain: undefined, ...b, look: { shape: 'robot', color: 'geekblue', ...b.look }, id: fresh('a') }; agents = [...agents, a]; changed('agents'); return a; },
  'PUT agents/order'(b) { folders = b.folders; const was = agents; agents = b.agents.map(({ id, folder }) => ({ ...was.find((a) => a.id === id), folder })); changed('agents'); return { folders }; },
  'PATCH agents/:id'(b, q, id) { agents = agents.map((a) => a.id === id ? { ...a, ...b } : a); changed('agents'); return agents.find((a) => a.id === id); },
  'DELETE agents/:id'(b, q, id) { agents = agents.filter((a) => a.id !== id); changed('agents'); return {}; },
  'GET activity': () => ({ approvals: waiting(), feed: d.feed, goals: d.goals, schedules: d.schedules }),
  'POST feed/seen'() { for (const f of d.feed) f.seen = true; changed('seen'); return {}; },
  'DELETE feed/:id'(b, q, id) { d.feed.splice(d.feed.findIndex((f) => f.id === id), 1); changed('feed'); return {}; },
  'GET mailboxes': () => d.mailboxes, 'GET mailboxes/:id': (b, q, id) => d.mailboxes.find((x) => x.id === id), 'POST mailboxes'(b) { if (b.via !== 'here') only('It does not open real mailboxes.'); const m = post.add(b, fresh('mb')); d.mailboxes.push(m); changed('mailboxes'); return m; },
  'POST mail/domain': async (b) => { await settle(500); return post.lookAt(b.domain); }, 'GET mailboxes/:id/check': (b, q, id) => post.look(d.mailboxes.find((x) => x.id === id), d.mail), 'POST mailboxes/:id/check': async (b, q, id) => { const m = d.mailboxes.find((x) => x.id === id); if (!m.here) return {}; await settle(700); return post.look(m, d.mail, true); },
  'GET connectors/:id/mail': (b, q, id) => ({ tool: '', tools: connectors.find((x) => x.id === id).tools.map((t) => ({ name: t.name, args: {} })) }),
  'PATCH mailboxes/:id'(b, q, id) { const m = d.mailboxes.find((x) => x.id === id); Object.assign(m, { name: b.name || m.name, enabled: b.enabled ?? m.enabled }); if (m.here && b.send) { Object.assign(m.here, { forward: !!b.forward, forwarder: b.forwarder || '', send: b.send }); Object.assign(m, { sends: b.send !== 'none', smtp: b.send === 'relay' ? [b.smtpHost || m.smtp?.[0], Number(b.smtpPort) || 465] : null }); } for (const l of d.mail) if (l.mailboxId === id) Object.assign(l, { enabled: m.enabled, mailbox: m.name }); changed('mailboxes'); return m; },
  'DELETE mailboxes/:id'(b, q, id) { d.mailboxes.splice(d.mailboxes.findIndex((x) => x.id === id), 1); for (let i = d.mail.length; i--;) if (d.mail[i].mailboxId === id) d.mail.splice(i, 1); changed('mailboxes'); return {}; },
  'GET mail': () => d.mail, 'GET agents/:id/mail': (b, q, id) => d.mail.filter((l) => l.agentId === id),
  'GET agents/:id/mail/:link/messages': (b, q, id, link) => post.letters(link, q.get('q') || '').map(({ text, files, ...m }) => m), 'GET agents/:id/mail/:link/messages/:key'(b, q, id, link, o, key) { return post.letters(link, '').find((m) => m.id === key) || (() => { throw new No(404, 'This mail is not there any more.'); })(); },
  'POST agents/:id/mail'(b, q, id) { const m = d.mailboxes.find((x) => x.id === b.mailboxId); const l = { ...b, id: fresh('ml'), agentId: id, agent: agents.find((a) => a.id === id).name, kind: m.kind, mailbox: m.name, own: b.address || '', address: b.address || m.address, enabled: m.enabled, sends: m.sends, problem: '', last: null }; d.mail.push(l); m.agents.push({ agent: l.agent }); changed('mailboxes'); return l; },
  'PATCH mail/:id'(b, q, id) { const l = d.mail.find((x) => x.id === id); Object.assign(l, b, { own: b.address ?? l.own, address: b.address || l.address }); changed('mailboxes'); return l; },
  'DELETE mail/:id'(b, q, id) { const [l] = d.mail.splice(d.mail.findIndex((x) => x.id === id), 1); const m = d.mailboxes.find((x) => x.id === l.mailboxId); m.agents = m.agents.filter((a) => a.agent !== l.agent); changed('mailboxes'); return {}; },
  'GET automations': () => d.automations, 'GET automations/:id': (b, q, id) => d.automations.find((a) => a.id === id) || (() => { throw new No(404, 'This automation is not there any more.'); })(),
  'POST automations'(b) { const a = { ...b, id: fresh('auto'), ...planned(b), enabled: true, last: null, outcome: '', note: '', problem: '', busy: false, waiting: 0, runs: [] }; d.automations.unshift(a); changed('automations'); return a; },
  'PATCH automations/:id'(b, q, id) { const a = d.automations.find((x) => x.id === id); Object.assign(a, b, b.trigger && planned(b)); changed('automations'); return a; },
  'DELETE automations/:id'(b, q, id) { d.automations.splice(d.automations.findIndex((x) => x.id === id), 1); changed('automations'); return {}; },
  'POST automations/:id/run'() { only('Here it would start a sandbox and do the work.'); },
  'POST schedules'(b) { const s = { ...plan({ item: { id: fresh('w'), kind: b.kind || 'watch', title: b.title || b.prompt?.slice(0, 60) || 'Something new', when: 'Every day at 8:00' } }), ...b }; d.schedules.unshift(s); changed('schedules'); return s; },
  'PATCH schedules/:id'(b, q, id) { const s = d.schedules.find((x) => x.id === id); Object.assign(s, b); if (b.enabled !== undefined) s.next = b.enabled ? Date.now() + d.DAY / 2 : 0; changed('schedules'); return s; },
  'DELETE schedules/:id'(b, q, id) { d.schedules.splice(d.schedules.findIndex((x) => x.id === id), 1); changed('schedules'); return {}; },
  'POST schedules/:id/run': async (b, q, id) => { const s = d.schedules.find((x) => x.id === id); s.busy = true; changed('schedules'); setTimeout(() => { s.busy = false; s.last = Date.now(); changed('schedules'); }, 2500); return {}; },
  'POST goals': () => only('At home an agent would start on this now.'),
  'GET projects': () => d.projects.map((p) => { const l = views((t) => t.project === p.id); return { id: p.id, name: p.name, updated: p.updated, instructions: p.instructions, files: p.files.length, chats: l.length, agents: [...new Set(l.map((t) => t.agentId).filter(Boolean))].slice(0, 4) }; }),
  'POST projects'(b) { const p = { id: fresh('p'), name: b.name, instructions: '', files: [], updated: Date.now() }; d.projects.unshift(p); changed('projects'); return p; },
  'GET projects/:id'(b, q, id) { const p = d.projects.find((x) => x.id === id); if (!p) throw new No(404, 'This project is not there any more.'); return { ...p, threads: views((t) => t.project === id) }; },
  'PATCH projects/:id'(b, q, id) { const p = d.projects.find((x) => x.id === id); const { files, ...rest } = b; Object.assign(p, rest); if (files) p.files = files.map((f) => p.files.find((x) => x.id === f) || uploads.get(f)).filter(Boolean); changed('projects'); return p; },
  'DELETE projects/:id'(b, q, id) { d.projects.splice(d.projects.findIndex((p) => p.id === id), 1); changed('projects'); return {}; },
  'GET files': () => d.files, 'POST files': (b, q, id, sub, o) => { const f = { id: fresh('f'), name: decodeURIComponent(o.headers?.['X-Name'] || 'File'), mime: b?.type?.startsWith?.('image/') ? 'application/octet-stream' : b?.type || 'application/octet-stream', size: b?.size || 0, source: 'upload', created: Date.now() }; uploads.set(f.id, f); return f; },
  'DELETE files/:id'(b, q, id) { const at = d.files.findIndex((f) => f.id === id); if (at >= 0) d.files.splice(at, 1); changed('files'); return {}; },
  'POST images': async (b) => { await wait(3000); const f = { ...d.pic('lighthouse'), prompt: b.prompt }; if (!d.files.some((x) => x.id === f.id)) d.files.unshift(f); return f; },
  'GET search'(b, q) { const s = (q.get('q') || '').toLowerCase(); return d.threads.filter((t) => s && (t.thread.title + t.messages.map((m) => m.content).join(' ')).toLowerCase().includes(s)).map(({ thread: t, messages }) => { const text = messages.map((m) => m.content).join(' '); const i = Math.max(0, text.toLowerCase().indexOf(s) - 30); return { id: t.id, title: t.title, kind: t.kind, agentId: t.agentId, text: text.slice(i, i + 120), created: t.created }; }); },
  'GET skills': () => skills, 'POST skills'(b) { const s = { id: fresh('s'), ...b }; skills.push(s); changed('skills'); return s; }, 'PATCH skills/:id': (b, q, id) => Object.assign(skills.find((s) => s.id === id), b), 'DELETE skills/:id'(b, q, id) { skills.splice(skills.findIndex((s) => s.id === id), 1); changed('skills'); return {}; },
  'GET catalog': () => ({ agents: AGENTS, skills: SKILLS, connectors: CONNECTORS }),
  'GET connectors': () => connectors, 'POST connectors': () => only('It does not connect to other services.'), 'PATCH connectors/:id'(b, q, id) { connectors = connectors.map((c) => c.id === id ? { ...c, ...b } : c); changed('connectors'); return connectors.find((c) => c.id === id); }, 'DELETE connectors/:id'(b, q, id) { connectors = connectors.filter((c) => c.id !== id); changed('connectors'); return {}; },
  'GET sessions': () => d.sessions, 'DELETE sessions/:id': () => only('These devices are made up.'),
  'GET devices': () => door, 'GET downloads': () => ({ mac: '', terminal: 'curl -fsSL https://qowdi.emplex.nl/install.sh | sh' }), 'GET updates': () => ({ running: 'demo', restart: false, web: '', terminal: '', mac: 0 }), 'GET push': () => ({ key: '' }), 'GET restart': () => ({ working: 0 }),
  'GET audit': () => d.audit, 'GET keys': () => keys, 'POST keys'(b) { const k = { id: fresh('k'), name: b.name || 'Key', prefix: 'qw-demo', created: Date.now(), used: 0 }; keys = [k, ...keys]; changed('keys'); return { ...k, key: 'qw-demo-this-key-opens-nothing' }; }, 'DELETE keys/:id'(b, q, id) { keys = keys.filter((k) => k.id !== id); changed('keys'); return {}; },
  'GET usage': (b, q) => d.usage(Number(q.get('days')) || 30), 'GET export': () => only('There is nothing to take home.'),
  'GET github': () => ({ connected: true, login: 'sam-demo', repos: [{ name: 'sam-demo/pourover', base: 'main' }, { name: 'sam-demo/invoices', base: 'main' }, { name: 'sam-demo/website', base: 'main' }] }), 'GET github/branches': () => ['main', 'qowdi/more-cups', 'qowdi/dark-mode'],
  'GET openrouter/models': () => [], 'GET live/models': () => d.LIVE, 'GET live/way': () => ({ way: 'local', missing: [], spare: false }), 'PATCH settings'(b) { if (b.engine === 'openrouter') only('At home you paste your OpenRouter key here.'); if (b.engine === 'venice' || b.veniceKey !== undefined) only('At home Venice answers with your own key.'); if (b.partnerModel) d.partnerModels[settings.partner.split('@')[0]].model = b.partnerModel; if (b.partnerEffort) d.partnerModels[settings.partner.split('@')[0]].effort = b.partnerEffort; if (b.lan !== undefined) Object.assign(door, b.lan ? { on: true, fingerprint: '7A:41:0C:9E:55:D2:18:B3:6F:EE:04:91:3D:C8:72:AF', links: [{ url: 'https://10.0.0.20:5611', app: HOME }] } : { on: false, links: [] }); Object.assign(settings, b.engine && { engine: b.engine }, b.memory && { memory: b.memory }, b.codeTrust && { codeTrust: b.codeTrust }, b.live && { live: { ...settings.live, ...b.live } }, b.partner !== undefined && { partner: b.partner, partnerOn: b.partner.includes('@') ? 'MacBook Air' : '' }, b.advanced !== undefined && { advanced: b.advanced }, b.uses && { uses: Object.fromEntries(Object.entries({ ...settings.uses, ...b.uses }).filter(([, u]) => u)) }); changed('status'); return settings; },
  'GET library': () => lib(), 'POST library/switch'(b) { const m = d.library.installed.find((x) => x.id === b.id); for (const x of d.library.installed) if (x.kind === m.kind) x.active = x === m; settings.models.local[m.kind] = { name: m.name }; return lib(true); },
  'DELETE library/:id'(b, q, id) { d.library.installed = d.library.installed.filter((x) => x.id !== id); return lib(true); },
  'GET library/hub'(b, q) { const repo = (q.get('repo') || '').replace(/^https:\/\/huggingface\.co\//, ''); if (!/^[\w.-]+\/[\w.-]+/.test(repo)) throw new No(400, 'Write it as owner/name.'); const name = repo.split('/')[1].replace(/-GGUF$/i, ''); return { repo, file: '', mmproj: '', models: [['Q4_K_M', 8.1e9], ['Q8_0', 14.9e9], ['F16', 58e9]].map(([x, bytes]) => ({ file: `${name}-${x}.gguf`, name: `${name} ${x}`, bytes, fits: bytes > 32e9 ? 'no' : 'yes', why: bytes > 32e9 ? 'Needs more memory than the 32 GB this computer has.' : '' })) }; },
  'POST library/downloads'(b) { const o = d.library.offers.find((x) => x.id === b.pack); d.library.downloads.push({ id: fresh('dl'), kind: o?.kind || 'chat', name: o?.name || b.file.replace(/\.gguf$/, ''), state: 'on', done: 0, total: (o?.gb || 8.1) * 1e9, speed: 9e8, left: 20, error: '', at: Date.now() }); d.library.offers = d.library.offers.filter((x) => x !== o); return lib(); },
  'PATCH library/downloads/:id'(b, q, id) { lib(); const x = d.library.downloads.find((y) => y.id === id); if (x) { x.state = b.state; x.at = Date.now(); } return lib(); }, 'DELETE library/downloads/:id'(b, q, id) { const x = d.library.downloads.find((y) => y.id === id); d.library.downloads = d.library.downloads.filter((y) => y !== x); if (x) d.library.offers.push({ id: fresh('of'), kind: x.kind, name: x.name, gb: x.total / 1e9, fits: 'yes', why: '' }); return lib(); },
  'GET partner/models'(b, q) { const p = d.partnerModels[(q.get('engine') || settings.partner || 'claude').split('@')[0]]; return { ...p, model: q.get('model') || p.model }; }, 'GET voices': () => settings.voices,
  'POST memory/free'() { settings.state.ready = {}; changed('status'); return {}; },
  'POST previews': () => ({ id: 'breathe' }),
  // Code
  'GET code/computers': () => [{ id: 'server', name: 'Studio', server: true, online: true, partners: ['claude', 'codex'], folders: [{ path: '/Users/sam/Code/backup', name: '~/Code/backup' }] }, { id: 'macbook', name: 'MacBook Air', online: true, partners: ['claude', 'opencode'], folders: [{ path: '/Users/sam/Code/invoices', name: '~/Code/invoices' }] }],
  'GET code/:id/files': (b, q, id) => threadOf(id).messages.length > 1 ? PARTS : [],
  'GET code/:id/file': async (b, q) => ({ text: PARTS.includes(q.get('path')) ? await textOf(POUR + q.get('path')) : '' }),
  'GET code/:id/diff': async (b, q, id) => ({ git: true, text: id === 'pourover' ? await textOf('/demo/pourover.diff') : '' }),
  'GET code/:id/app': (b, q, id) => { const { app } = threadOf(id).thread; return { state: app ? 'running' : id === 'pourover' ? 'stopped' : 'none', command: id === 'pourover' ? 'npm start' : '', page: id === 'pourover', log: '', why: '', url: app ? `${location.origin}${POUR}index.html` : '' }; },
  'POST code/:id/app'(b, q, id) { if (id !== 'pourover') only('Only the coffee timer runs here.'); threadOf(id).thread.app = true; changed('app', id); changed('threads'); return {}; }, 'DELETE code/:id/app'(b, q, id) { threadOf(id).thread.app = false; changed('app', id); changed('threads'); return {}; },
  'GET code/:id/terminal'(b, q, id) { let line = ''; const e = new TextEncoder(); return new Response(new ReadableStream({ start(c) { const out = (s) => c.enqueue(e.encode(s)); const ask = '\x1b[32mstudio\x1b[0m pourover % '; out(`${ask}node --test\r\n\x1b[32m✔\x1b[0m two cups use half a litre of water (0.6ms)\r\n\x1b[32m✔\x1b[0m the first pour starts after the bloom (0.1ms)\r\nℹ tests 2\r\nℹ pass 2\r\nℹ fail 0\r\n${ask}`); terminals.set(id, (text) => { for (const k of text) { if (k === '\r') { const was = line.trim(); line = ''; out('\r\n'); if (was === 'ls') out(`${PARTS.join('  ')}\r\n`); else if (was === 'clear') out('\x1b[2J\x1b[H'); else if (was) out('This terminal is part of the demo. Try ls.\r\n'); out(ask); } else if (k === '\x7f') { if (line) { line = line.slice(0, -1); out('\b \b'); } } else if (k >= ' ') { line += k; out(k); } } }); } })); },
  'POST code/:id/terminal'(b, q, id) { if (b.text) terminals.get(id)?.(b.text); return {}; }, 'DELETE code/:id/terminal': () => ({}),
  'POST code/:id/pr': () => only('No pull request is made.'), 'POST code/:id/push': () => only('Nothing goes to GitHub.'),
  // API
  'GET platform/logs': (b, q) => d.logs.filter((l) => (!q.get('errors') || l.status >= 400) && (!q.get('before') || l.id < Number(q.get('before')))).slice(0, Number(q.get('limit')) || 50), 'GET platform/limits': () => ({ k1: { minute: 60, day: 0 } }), 'PUT platform/limits/:id': () => only('Limits stay as they are.'),
  'GET platform/v1/models': () => ({ data: d.v1.models }), 'GET platform/v1/files': () => ({ data: d.v1.files }), 'GET platform/v1/vector_stores': () => ({ data: d.v1.stores }), 'GET platform/v1/vector_stores/:id/files': () => ({ data: d.v1.files.slice(0, 2).map((f) => ({ id: f.id, status: 'completed', usage_bytes: f.bytes })) }), 'POST platform/v1/vector_stores/:id/search': () => ({ data: [{ file_id: 'file-manual', filename: 'boiler-manual.pdf', score: .82, content: [{ type: 'text', text: 'Set the flow temperature to 55 °C before you judge whether the radiators are large enough.' }] }] }), 'GET platform/v1/batches': () => ({ data: d.v1.batches }),
  'POST platform/v1/responses'() { const parts = wordsOf('This is the demo, so no model answers here. On your own computer this is a live playground with the same API that OpenAI has: change the base address, keep your code.'); return sse([...parts.map((delta) => ({ type: 'response.output_text.delta', delta })), { type: 'response.completed', response: { usage: { input_tokens: 24, output_tokens: parts.length, total_tokens: 24 + parts.length } } }]); },
  'POST platform/v1/audio/speech': () => real('/demo/hello.m4a'),
  ...browserDemo({ changed, plain: 'plain', fail: (status, message) => { throw new No(status, message); } }),
};
Object.assign(routes, studio({ d, changed, fresh, No, settings, uploads }));
const table = Object.entries(routes).map(([key, run]) => { const [method, path] = key.split(' '); return { method, run, re: new RegExp(`^${path.replace(/:\w+/g, '([^/]+)')}$`) }; });
window.fetch = async (input, o = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.origin); if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return real(input, o);
  const method = o.method || 'GET'; const path = url.pathname.slice(5); if (/^(files|previews)\/[\w-]+$/.test(path) && method === 'GET') return real(input, o);
  const send = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  try {
    const hit = table.find((r) => r.method === method && r.re.test(path)); if (!hit) return send(400, { error: 'This is a demo. That part only works at home.' });
    const [, id, sub, key] = hit.re.exec(path); const body = typeof o.body === 'string' ? JSON.parse(o.body || '{}') : o.body; const r = await hit.run(body || {}, url.searchParams, id, sub, o, key); return r instanceof Response ? r : send(200, r);
  } catch (e) { if (e.name === 'AbortError') throw e; if (!e.status) console.error(e); return send(e.status || 500, { error: e.status ? e.message : 'The demo tripped. Reload the page.' }); }
};
