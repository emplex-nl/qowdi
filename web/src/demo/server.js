// Stands in for the server in the demo: every answer comes from this page, and everything is forgotten when you reload. No model, no network.
import { CONNECTORS, AGENTS, SKILLS } from '../../../server/catalog.js';
import { describe, nextRun } from '../../../server/schedule.js';
import * as d from './data.js';

window.qowdiDemo = true;
const real = window.fetch.bind(window); const HOME = 'https://qowdi.emplex.nl';
class No extends Error { constructor(status, message) { super(message); this.status = status; } }
const only = (what) => { throw new No(400, `This is a demo. ${what}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const clone = (x) => structuredClone(x);
let n = 0; const fresh = (p) => `${p}-${Date.now().toString(36)}${++n}`;

// Live updates
const lines = new Set(); const emit = (type, data) => { for (const l of lines) l.onmessage?.({ data: JSON.stringify({ type, ...data }) }); }; const changed = (what, threadId) => emit('changed', { what, threadId });
window.EventSource = class { constructor() { this.readyState = 0; setTimeout(() => { if (this.readyState === 2) return; this.readyState = 1; lines.add(this); this.onopen?.({}); }); } close() { this.readyState = 2; lines.delete(this); } };

const settings = { ...d.status }; let agents = d.agents; const skills = SKILLS.slice(0, 3).map((s) => ({ id: s.name, ...s })); let connectors = d.connectors; let keys = d.keys;
const threadOf = (id) => d.threads.find((t) => t.thread.id === id) || (() => { throw new No(404, 'This chat is not there any more. The demo forgets everything when you reload.'); })();
const waiting = () => d.threads.flatMap((t) => t.approvals.map((a) => ({ ...a, agentId: t.thread.agentId, threadId: t.thread.id })));
const views = (f = () => true) => d.threads.map((t) => t.thread).filter(f).sort((a, b) => b.updated - a.updated);
const settle = (ms) => wait(ms);
const planned = ({ trigger: t, base }) => ({ when: { push: `When ${base} gets a push`, pull: 'When a pull request opens', issue: t.label ? `When an issue gets the label ${t.label}` : 'When an issue opens', checks: `When checks fail on ${base}`, release: 'When a release comes out' }[t.kind] || describe(t.rule), next: t.kind === 'time' ? nextRun(t.rule) : null });
for (const a of d.automations) a.next = planned(a).next;
const short = (s, max) => s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, '')}…` : s;

// Plays an answer the way a model would write it
const runs = new Map();
async function play(t, script) {
  const run = { stopped: false }; runs.set(t.thread.id, run); const threadId = t.thread.id; const m = { id: d.nextId(), role: 'assistant', content: '', created: Date.now(), running: true, steps: [] };
  t.messages.push(m); t.thread.busy = true; const show = () => emit('message', { threadId, message: clone(m) }); show(); changed('threads'); await settle(500);
  for (const s of script) {
    if (run.stopped) break; const step = { text: '', calls: [] }; const at = m.steps.push(step) - 1; show();
    if (s.text) for (const part of s.text.match(/\s*\S+/g)) { if (run.stopped) break; step.text += part; emit('delta', { threadId, messageId: m.id, step: at, kind: 'text', text: part }); await settle(s.fast ? 4 : 24); }
    for (const c of s.calls || []) { if (run.stopped) break; const { ms = 900, ...call } = c; const live = { ...call, status: 'running', files: undefined, item: undefined }; step.calls.push(live); show(); await settle(ms); Object.assign(live, call, run.stopped && { status: 'stopped' }); if (call.item && !run.stopped) { d.schedules.unshift({ ...plan(call), agentId: t.thread.agentId }); changed('schedules'); } show(); }
  }
  m.running = false; if (run.stopped) m.stopped = true; m.content = m.steps.map((s) => s.text).filter(Boolean).join('\n\n'); t.thread.busy = false; t.thread.updated = Date.now(); runs.delete(threadId); show(); changed('threads');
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
  const q = text.toLowerCase();
  if (t.thread.kind === 'code') return [{ text: 'I would start by reading the project and making a plan.', calls: [d.act('list_files', 'Looked at the project')] }, { text: `In the demo no code is changed. ${END}` }];
  if (/\b(news|today)\b/.test(q)) return [{ calls: [d.act('web_search', 'Searched the news', { args: { query: 'news today' } }), d.act('web_read', 'Read three front pages', { ms: 1200 })] }, { text: `Here you would get five lines, each with a link to where it comes from.\n\n${END}` }];
  if (/\b(draw|picture|image|photo|paint)\b/.test(q)) return [{ calls: [d.act('make_image', 'Made a picture', { ms: 3200, args: { prompt: text }, files: [d.pic('lighthouse')] })] }, { text: `A lighthouse in a storm, drawn by Qowdi on a Mac mini. The demo always shows this one. ${END}` }];
  if (/\b(page|site|html|timer|app)\b/.test(q)) return [{ text: `\`\`\`html\n${PAGE}\n\`\`\``, fast: true }, { text: `Open the preview to try it. The circle grows for four seconds and shrinks for four.\n\n${END}` }];
  if (/\b(every|morning|remind|watch|weekday|tomorrow)\b/.test(q)) return [{ calls: [d.act('plan_later', 'Planned it', { item: { id: fresh('w'), kind: 'do', title: 'Morning overview', when: 'Weekdays at 8:00' } })] }, { text: `Planned. At home you would get it on your phone at eight. ${END}` }];
  return [{ text: END }];
}
const newThread = (b = {}) => { const code = b.kind === 'code'; const t = { thread: { ...clone(d.threads[0].thread), id: fresh('t'), agentId: b.agentId || '', kind: code ? 'code' : 'chat', title: b.title || '', pinned: false, busy: false, app: false, place: code && b.cloud ? 'cloud' : 'local', provider: b.provider || 'local', ...(b.deviceId && { place: 'device', deviceId: b.deviceId, device: 'MacBook Air', online: true, cwd: b.cwd, folder: b.cwd.replace('/Users/sam', '~') }), repo: b.repo || '', base: b.base || '', branch: b.repo ? 'qowdi/new' : '', project: b.project || '', created: Date.now(), updated: Date.now() }, messages: [], approvals: [] }; d.threads.push(t); changed('threads'); return t; };

const POUR = '/demo/pourover/'; const PARTS = ['app.js', 'index.html', 'recipe.js', 'recipe.test.js', 'style.css']; const textOf = async (p) => (await real(p)).text();
const sse = (parts) => new Response(new ReadableStream({ async start(c) { const e = new TextEncoder(); for (const p of parts) { await wait(28); c.enqueue(e.encode(`data: ${JSON.stringify(p)}\n\n`)); } c.close(); } }), { headers: { 'Content-Type': 'text/event-stream' } });
const wordsOf = (text) => text.match(/\s*\S+/g);
const terminals = new Map();

const routes = {
  'GET hello': () => ({ name: 'qowdi', ready: true, setup: false }),
  'GET parts': () => ({ memoryGB: 24, freeGB: 210, keepFreeGB: 20, local: true, work: null, parts: [{ id: 'chat', kind: 'chat', title: 'Chat', name: 'Gemma 4 26B', gb: 15.5, ready: true }] }),
  'GET me': () => ({ user: { name: 'Sam', email: 'sam@example.com' }, agents, plain: d.plain, status: settings, unseen: d.feed.filter((f) => !f.seen).length, needs: waiting().length }),
  'PATCH me': () => only('Your name stays Sam.'), 'POST sign-out': () => { location.href = HOME; return {}; }, 'POST password': () => only('There is no password here.'),
  'GET threads': (b, q) => views((t) => q.get('kind') === 'all' || t.kind === (q.get('kind') || 'chat')).filter((t) => !t.automation),
  'POST threads': (b) => newThread(b).thread,
  'GET threads/:id': (b, q, id) => clone(threadOf(id)),
  'PATCH threads/:id'(b, q, id) { const { thread } = threadOf(id); Object.assign(thread, b); changed('threads'); changed('projects'); return thread; },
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
  'GET agents/:id/chat'(b, q, id) { const l = d.threads.filter((t) => t.thread.agentId === id && t.thread.kind !== 'code' && !t.thread.project).sort((x, y) => x.thread.created - y.thread.created); const until = q.get('until'); const before = q.get('before'); const to = before ? l.findIndex((t) => t.thread.id === before) : until ? l.findIndex((t) => t.thread.id === until) + 1 : l.length; return { latest: l.at(-1)?.thread.id || '', more: false, chats: clone(l.slice(0, Math.max(0, to))) }; },
  'GET agents/:id/vault': (b, q, id) => d.vault[id] || [],
  'POST agents/:id/vault'(b, q, id) { const v = { id: `v${Date.now()}`, kind: b.kind, name: b.name || b.site || 'Card', site: b.site || '', hint: b.kind === 'login' ? b.username || '' : b.kind === 'card' ? `•••• ${String(b.number).slice(-4)}` : '', code: !!b.otp, created: Date.now() }; (d.vault[id] ||= []).push(v); changed('vault'); return v; },
  'PATCH vault/:id'(b, q, id) { const v = Object.values(d.vault).flat().find((x) => x.id === id); if (v) Object.assign(v, { name: b.name || v.name, site: b.site || v.site, hint: v.kind === 'login' ? b.username || '' : v.hint }); changed('vault'); return v || {}; },
  'DELETE vault/:id'(b, q, id) { for (const k in d.vault) d.vault[k] = d.vault[k].filter((x) => x.id !== id); changed('vault'); return {}; },
  'GET agents/:id/memories': (b, q, id) => (d.memories[id] || []).map((text, i) => ({ id: `${id}${i}`, text, created: Date.now() - (i + 2) * d.DAY })),
  'DELETE memories/:id'(b, q, id) { for (const k in d.memories) d.memories[k] = d.memories[k].filter((_, i) => `${k}${i}` !== id); changed('memories'); return {}; },
  'POST agents'(b) { const a = { ...d.plain, plain: undefined, ...b, look: { shape: 'robot', color: 'blue', ...b.look }, id: fresh('a') }; agents = [...agents, a]; changed('agents'); return a; },
  'PATCH agents/:id'(b, q, id) { agents = agents.map((a) => a.id === id ? { ...a, ...b } : a); changed('agents'); return agents.find((a) => a.id === id); },
  'DELETE agents/:id'(b, q, id) { agents = agents.filter((a) => a.id !== id); changed('agents'); return {}; },
  'GET activity': () => ({ approvals: waiting(), feed: d.feed, goals: d.goals, schedules: d.schedules }),
  'POST feed/seen'() { for (const f of d.feed) f.seen = true; changed('seen'); return {}; },
  'DELETE feed/:id'(b, q, id) { d.feed.splice(d.feed.findIndex((f) => f.id === id), 1); changed('feed'); return {}; },
  'GET mailboxes': () => d.mailboxes, 'GET mailboxes/:id': (b, q, id) => d.mailboxes.find((x) => x.id === id), 'POST mailboxes': () => only('It does not open real mailboxes.'), 'POST mailboxes/:id/check': () => ({}), 'GET connectors/:id/mail': (b, q, id) => ({ tool: '', tools: connectors.find((x) => x.id === id).tools.map((t) => ({ name: t.name, args: {} })) }),
  'PATCH mailboxes/:id'(b, q, id) { const m = d.mailboxes.find((x) => x.id === id); Object.assign(m, { name: b.name || m.name, enabled: b.enabled ?? m.enabled }); for (const l of d.mail) if (l.mailboxId === id) Object.assign(l, { enabled: m.enabled, mailbox: m.name }); changed('mailboxes'); return m; },
  'DELETE mailboxes/:id'(b, q, id) { d.mailboxes.splice(d.mailboxes.findIndex((x) => x.id === id), 1); for (let i = d.mail.length; i--;) if (d.mail[i].mailboxId === id) d.mail.splice(i, 1); changed('mailboxes'); return {}; },
  'GET mail': () => d.mail, 'GET agents/:id/mail': (b, q, id) => d.mail.filter((l) => l.agentId === id),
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
  'GET projects': () => d.projects.map((p) => ({ id: p.id, name: p.name, updated: p.updated, chats: views((t) => t.project === p.id).length })),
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
  'GET devices': () => ({ on: false, fingerprint: '', links: [], hosts: [] }), 'GET downloads': () => ({ mac: '', terminal: 'curl -fsSL https://qowdi.emplex.nl/install.sh | sh' }), 'GET updates': () => ({ running: 'demo', restart: false, web: '', terminal: '', mac: 0 }), 'GET push': () => ({ key: '' }), 'GET restart': () => ({ working: 0 }),
  'GET audit': () => d.audit, 'GET keys': () => keys, 'POST keys'(b) { const k = { id: fresh('k'), name: b.name || 'Key', prefix: 'qw-demo', created: Date.now(), used: 0 }; keys = [k, ...keys]; changed('keys'); return { ...k, key: 'qw-demo-this-key-opens-nothing' }; }, 'DELETE keys/:id'(b, q, id) { keys = keys.filter((k) => k.id !== id); changed('keys'); return {}; },
  'GET usage': (b, q) => d.usage(Number(q.get('days')) || 30), 'GET export': () => only('There is nothing to take home.'),
  'GET github': () => ({ connected: true, login: 'sam-demo', repos: [{ name: 'sam-demo/pourover', base: 'main' }, { name: 'sam-demo/invoices', base: 'main' }, { name: 'sam-demo/website', base: 'main' }] }), 'GET github/branches': () => ['main', 'qowdi/more-cups', 'qowdi/dark-mode'],
  'GET openrouter/models': () => [], 'PATCH settings'(b) { if (b.engine === 'openrouter') only('At home you paste your OpenRouter key here.'); Object.assign(settings, b.engine && { engine: b.engine }, b.memory && { memory: b.memory }); changed('status'); return settings; },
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
};
const uploads = new Map();
const table = Object.entries(routes).map(([key, run]) => { const [method, path] = key.split(' '); return { method, run, re: new RegExp(`^${path.replace(/:\w+/g, '([^/]+)')}$`) }; });
window.fetch = async (input, o = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.origin); if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return real(input, o);
  const method = o.method || 'GET'; const path = url.pathname.slice(5); if (/^(files|previews)\/[\w-]+$/.test(path) && method === 'GET') return real(input, o);
  const send = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  try {
    const hit = table.find((r) => r.method === method && r.re.test(path)); if (!hit) return send(400, { error: 'This is a demo. That part only works at home.' });
    const [, id, sub] = hit.re.exec(path); const body = typeof o.body === 'string' ? JSON.parse(o.body || '{}') : o.body; const r = await hit.run(body || {}, url.searchParams, id, sub, o); return r instanceof Response ? r : send(200, r);
  } catch (e) { if (!e.status) console.error(e); return send(e.status || 500, { error: e.status ? e.message : 'The demo tripped. Reload the page.' }); }
};
